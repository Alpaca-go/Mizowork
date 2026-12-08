import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createOpenAiCompatibleAnalysisProvider } from '../../core/providers/analysis-openai.ts';
import { createOpenAiImageProvider } from '../../core/providers/image-openai.ts';
import { createSeedreamImageProvider } from '../../core/providers/image-seedream.ts';
import { extractJsonFromText, ProviderError, withSingleTransientRetry } from '../../core/providers/types.ts';
import { MizoworkDatabase } from '../../server/db/database.ts';
import { createCredentialStore } from '../../server/security/credentials.ts';

test('extractJsonFromText throws ProviderError MALFORMED_RESPONSE on invalid brace content', () => {
  assert.throws(
    () => extractJsonFromText('prefix { not valid json } suffix'),
    (err: unknown) => err instanceof ProviderError && err.code === 'MALFORMED_RESPONSE',
  );
});

test('withSingleTransientRetry aborts immediately without retrying when signal is cancelled', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(
    () =>
      withSingleTransientRetry(
        async () => {
          calls += 1;
          controller.abort(new Error('USER_CANCELLED'));
          throw new ProviderError('NETWORK_ERROR', 'aborted');
        },
        10,
        controller.signal,
      ),
    (err: unknown) => err instanceof ProviderError && err.code === 'CANCELLED',
  );
  assert.equal(calls, 1);
});

test('OpenAI analysis provider does not retry on HTTP 200 HTML or user cancellation', async () => {
  let htmlCalls = 0;
  const htmlProvider = createOpenAiCompatibleAnalysisProvider({
    providerId: 'openai_compatible',
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'test-key',
    model: 'test-model',
    fetchImpl: (async () => {
      htmlCalls += 1;
      return new Response('<html>gateway error</html>', { status: 200 });
    }) as typeof fetch,
  });

  await assert.rejects(
    () =>
      htmlProvider.completeJson({
        systemPrompt: 'sys',
        userPrompt: 'usr',
      }),
    (err: unknown) => err instanceof ProviderError && err.code === 'MALFORMED_RESPONSE',
  );
  assert.equal(htmlCalls, 1);

  let abortCalls = 0;
  const controller = new AbortController();
  const abortProvider = createOpenAiCompatibleAnalysisProvider({
    providerId: 'openai_compatible',
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'test-key',
    model: 'test-model',
    fetchImpl: (async (_url, init) => {
      abortCalls += 1;
      controller.abort(new Error('USER_CANCELLED'));
      throw init?.signal?.reason ?? new Error('USER_CANCELLED');
    }) as typeof fetch,
  });

  await assert.rejects(
    () =>
      abortProvider.completeJson({
        systemPrompt: 'sys',
        userPrompt: 'usr',
        signal: controller.signal,
      }),
    (err: unknown) => err instanceof ProviderError && err.code === 'CANCELLED',
  );
  assert.equal(abortCalls, 1);
});

test('Seedream testConnection rejects 404/500 instead of false-positive ok', async () => {
  const provider = createSeedreamImageProvider({
    providerId: 'volcengine',
    baseUrl: 'https://example.invalid/api/v3',
    apiKey: 'test-key',
    model: 'seedream',
    fetchImpl: (async () => new Response('Not Found', { status: 404 })) as typeof fetch,
  });

  await assert.rejects(
    () => provider.testConnection(),
    (err: unknown) => err instanceof ProviderError && err.code === 'INVALID_REQUEST',
  );
});

test('OpenAI image provider validates downloaded URL status and uses matching ref filename extension', async () => {
  let capturedFilename = '';
  const provider = createOpenAiImageProvider({
    providerId: 'openai',
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'test-key',
    model: 'gpt-image-1',
    fetchImpl: (async (url, init) => {
      if (String(url).endsWith('/images/edits')) {
        const form = init?.body as FormData;
        const entry = form.get('image[]') as File | null;
        capturedFilename = entry?.name ?? '';
        return new Response(JSON.stringify({ data: [{ url: 'https://cdn.invalid/out.png' }] }), {
          status: 200,
        });
      }
      return new Response('Forbidden', { status: 403 });
    }) as typeof fetch,
  });

  await assert.rejects(
    () =>
      provider.generate({
        prompt: 'commercial cafe interior',
        aspectRatio: '16:9',
        references: [{ role: 'space', mimeType: 'image/jpeg', data: Buffer.from([0xff, 0xd8, 0xff]) }],
      }),
    (err: unknown) => err instanceof ProviderError && err.code === 'NETWORK_ERROR',
  );
  assert.equal(capturedFilename, 'ref-1.jpg');
});

test('CredentialStore isolates per-entry encryption modes and recovers DB interrupted jobs on startup', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mizowork-cred-db-'));
  try {
    const credPath = path.join(tmpDir, 'credentials.enc.json');
    const store = createCredentialStore(credPath, {}, { disableDpapi: true });
    store.write('p1', 'secret-one');
    store.write('p2', 'secret-two');

    // Reload from disk with a fresh instance
    const store2 = createCredentialStore(credPath, {}, { disableDpapi: true });
    assert.equal(store2.read('p1'), 'secret-one');
    assert.equal(store2.read('p2'), 'secret-two');
    const raw = JSON.parse(await fs.readFile(credPath, 'utf8')) as {
      version: number;
      entries: Record<string, { mode: string; value: string }>;
    };
    assert.equal(raw.version, 2);
    assert.equal(raw.entries.p1?.mode, 'aes-local');

    // Database startup recovery + profile default promotion
    const dbFile = path.join(tmpDir, 'test.db');
    const db1 = new MizoworkDatabase(dbFile, store2);
    const proj = db1.createProject({ name: 'Recovery Test' });
    const orphanAnalysis = db1.createAnalysis({
      projectId: proj.id,
      mode: 'material_analysis',
      provider: 'volcengine',
      model: 'm',
      inputFingerprint: 'fp',
    });
    const orphanGen = db1.createGeneration({
      projectId: proj.id,
      route: 'text_only',
      sceneType: 'reception',
      shotType: 'wide_angle',
      aspectRatio: '16:9',
      logoMode: 'reserved',
      pricePolicy: 'none',
      directorPrompt: 'prompt text long enough',
      finalPrompt: 'prompt text long enough',
      negativePrompt: '',
      references: [],
      atlasIds: [],
      provider: 'volcengine',
      model: 'm',
    });

    const pA = db1.saveProfile({
      name: 'Model A',
      purpose: 'analysis',
      provider: 'volcengine',
      protocol: 'openai-chat-multimodal',
      modelId: 'a',
      baseUrl: 'https://example.com/v1',
      isDefault: true,
    });
    const pB = db1.saveProfile({
      name: 'Model B',
      purpose: 'analysis',
      provider: 'dashscope',
      protocol: 'openai-chat-multimodal',
      modelId: 'b',
      baseUrl: 'https://example.com/v1',
      isDefault: false,
    });
    assert.equal(pA.isDefault, true);
    assert.equal(pB.isDefault, false);
    db1.deleteProfile(pA.id);
    assert.equal(db1.getProfile(pB.id)?.isDefault, true);
    db1.close();

    // Reopen DB: orphaned jobs must be recovered to failed
    const db2 = new MizoworkDatabase(dbFile, store2);
    assert.equal(db2.getAnalysis(orphanAnalysis.id)?.status, 'failed');
    assert.equal(db2.getGeneration(orphanGen.id)?.status, 'failed');
    const counts = db2.listProjectsWithCounts();
    assert.equal(counts[0]?.generationCount, 1);
    db2.close();
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
