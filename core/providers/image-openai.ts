import {
  classifyFetchError,
  classifyHttpError,
  parseJsonResponse,
  ProviderError,
  withSingleTransientRetry,
  type ImageProvider,
} from './types.ts';

export interface OpenAiImageConfig {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  maxReferences?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const OPENAI_SIZES: Record<string, string> = {
  '16:9': '1536x1024',
  '4:3': '1536x1024',
  '3:4': '1024x1536',
  '1:1': '1024x1024',
  '9:16': '1024x1536',
};

export function createOpenAiImageProvider(config: OpenAiImageConfig): ImageProvider {
  const fetchFn = config.fetchImpl ?? fetch;
  const base = config.baseUrl.replace(/\/+$/u, '');
  const timeoutMs = config.timeoutMs ?? 180_000;
  const maxReferences = config.maxReferences ?? 4;

  return {
    id: config.providerId,
    model: config.model,
    maxReferences,
    async generate({ prompt, negativePrompt, aspectRatio, references = [], signal }) {
      const started = performance.now();
      const combinedPrompt = negativePrompt?.trim()
        ? `${prompt.trim()}\n\nAvoid: ${negativePrompt.trim()}`
        : prompt.trim();
      const size = OPENAI_SIZES[aspectRatio] ?? '1536x1024';

      const result = await withSingleTransientRetry(
        async () => {
          const controller = new AbortController();
          let timedOut = false;
          const timer = setTimeout(() => {
            timedOut = true;
            controller.abort(new Error('TIMEOUT'));
          }, timeoutMs);
          const onAbort = () => controller.abort(signal?.reason);
          if (signal?.aborted) {
            clearTimeout(timer);
            throw new ProviderError('CANCELLED', 'OpenAI 生图请求已取消');
          }
          signal?.addEventListener('abort', onAbort, { once: true });
          try {
            let response: Response;
            if (references.length > 0) {
              const form = new FormData();
              form.set('model', config.model);
              form.set('prompt', combinedPrompt);
              form.set('size', size);
              for (const [idx, ref] of references.slice(0, maxReferences).entries()) {
                const bytes = new Uint8Array(ref.data);
                const blob = new Blob([bytes], { type: ref.mimeType });
                const ext =
                  ref.mimeType === 'image/jpeg'
                    ? '.jpg'
                    : ref.mimeType === 'image/webp'
                      ? '.webp'
                      : '.png';
                form.append('image[]', blob, `ref-${idx + 1}${ext}`);
              }
              response = await fetchFn(`${base}/images/edits`, {
                method: 'POST',
                headers: { authorization: `Bearer ${config.apiKey}` },
                body: form,
                signal: controller.signal,
              });
            } else {
              response = await fetchFn(`${base}/images/generations`, {
                method: 'POST',
                headers: {
                  'content-type': 'application/json',
                  authorization: `Bearer ${config.apiKey}`,
                },
                body: JSON.stringify({
                  model: config.model,
                  prompt: combinedPrompt,
                  size,
                }),
                signal: controller.signal,
              });
            }
            const text = await response.text();
            if (!response.ok) throw classifyHttpError(response.status, text);
            return parseJsonResponse<{ data?: Array<{ b64_json?: string; url?: string }> }>(
              text,
              'OpenAI 生图',
            );
          } catch (error) {
            throw classifyFetchError(error, { signal, timedOut, label: 'OpenAI 生图请求' });
          } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
          }
        },
        1500,
        signal,
      );

      const first = result.data?.[0];
      if (!first?.b64_json && !first?.url) {
        throw new ProviderError('MALFORMED_RESPONSE', 'OpenAI 生图响应缺少图像数据');
      }
      if (first.b64_json) {
        return {
          imageBuffer: Buffer.from(first.b64_json, 'base64'),
          mimeType: 'image/png',
          durationMs: Math.round(performance.now() - started),
        };
      }
      const downloaded = await fetchFn(first.url!, { signal });
      if (!downloaded.ok) {
        throw new ProviderError('NETWORK_ERROR', `下载生成图失败（HTTP ${downloaded.status}）`, {
          status: downloaded.status,
        });
      }
      return {
        imageBuffer: Buffer.from(await downloaded.arrayBuffer()),
        mimeType: downloaded.headers.get('content-type') || 'image/png',
        durationMs: Math.round(performance.now() - started),
      };
    },

    async testConnection(signal?: AbortSignal) {
      const started = performance.now();
      const response = await fetchFn(`${base}/models`, {
        headers: { authorization: `Bearer ${config.apiKey}` },
        signal,
      });
      if (!response.ok) throw classifyHttpError(response.status, await response.text());
      return { ok: true as const, latencyMs: Math.round(performance.now() - started) };
    },
  };
}
