import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import type { AnalysisProvider, ImageProvider } from '../../core/providers/types.ts';
import { createMizoworkApp } from '../../server/app.ts';

async function makePng(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: { width: 120, height: 80, channels: 4, background: { r, g, b, alpha: 1 } },
  })
    .png()
    .toBuffer();
}

test('Offline E2E Smoke: project -> assets -> multi-direction analysis -> reverse -> director -> brand_reference generate -> accept -> promote to atlas', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mizowork-smoke-'));
  const generatedPng = await makePng(195, 165, 145);
  let capturedImageRefs: Array<{ role: string }> = [];

  const mockAnalysis: AnalysisProvider = {
    id: 'mock-analysis',
    model: 'mock-doubao',
    async completeJson<T>({ userPrompt, parse }: Parameters<AnalysisProvider['completeJson']>[0]) {
      let raw: unknown;
      if (userPrompt.includes('directions')) {
        raw = {
          brandSummary: '蛙耶是面向年轻客群的商场炭锅牛蛙品牌，核心记忆点是潮酷青蛙 IP 与鲜明撞色。',
          diagnosis: [
            { point: '需避免全墙高饱和紫色喧宾夺主', source: 'source_material' },
            { point: '商场店铺需兼顾明亮识别与排烟条件', source: 'user_fact' },
          ],
          constraints: [{ point: '保留原始 IP 角色与字标识别', source: 'user_fact' }],
          directions: [
            {
              id: 'dir-1',
              title: '潮酷写实水磨石明档',
              tagline: '克制撞色下的高质感年轻炭锅空间',
              spatialVision: '水磨石地面配浅灰肌理墙面，品牌紫绿黄三色分层落在门头、灯带与软装，入口设 3D 青蛙 IP 雕塑。',
              materialsSummary: '水磨石、拉丝金属、亚克力导光板',
              lightingSummary: '明亮通透基础光配局部品牌色灯带',
              colorSummary: '浅灰白基底 + 紫绿黄分层点缀',
              preconditions: '商场中庭或街面商铺',
              risks: '注意防止参考图拉平空间写实感',
            },
            {
              id: 'dir-2',
              title: '暖暗炭火夜市剧场',
              tagline: '低照度高氛围聚餐体验',
              spatialVision: '深色砖木包裹用餐区，炭锅热气与暖吊灯形成焦点。',
              materialsSummary: '深木、暗砖、黑铁',
              lightingSummary: '暖暗局部聚光',
              colorSummary: '深棕基底 + 荧光绿点缀',
              preconditions: '晚餐与夜宵为主',
              risks: '商场白天客流辨识度略低',
            },
          ],
        };
      } else if (userPrompt.includes('反推')) {
        raw = {
          title: '反推高端建筑空间方向',
          spec: {
            schemaVersion: '1.0',
            spatialConcept: '奶油白连续曲面天花与弧形石材前台的极简空间。',
            architectureAndLayout: ['右侧弧形前台', '左侧等候沙发区'],
            materials: [{ name: '浅米白石材', finishAndLight: '柔和自然反射', usage: '地面与台面' }],
            lighting: { mood: 'bright', strategy: '温暖漫反射隐藏灯槽', avoid: ['冷蓝光'] },
            colors: [{ name: '暖奶油白', role: 'base', surfaces: '墙面天花' }],
            brandAndAtmosphere: {
              density: 'balanced',
              textDensity: 'minimal',
              pricePolicy: 'none',
              peoplePresence: 'none',
              signatureElements: ['局部半透明艺术装置'],
            },
            mustInclude: ['弧形前台'],
            mustAvoid: ['廉价镜面'],
          },
        };
      } else if (userPrompt.includes('DesignSpec JSON')) {
        raw = {
          schemaVersion: '1.0',
          spatialConcept: '写实商业水磨石空间，紫绿黄三色分层，入口设置 3D 品牌 IP 雕塑。',
          architectureAndLayout: ['入口右侧设置 3D IP 装置', '中景为开放明档与品牌门头'],
          materials: [{ name: '浅灰水磨石', finishAndLight: '柔和反射', usage: '地面' }],
          lighting: { mood: 'bright', strategy: '明亮均匀商业照明配亚克力发光天花', avoid: ['过暗'] },
          colors: [
            { name: '浅灰白', role: 'base', surfaces: '墙地面' },
            { name: '品牌绿与紫', role: 'accent', surfaces: '门头与灯带' },
          ],
          brandAndAtmosphere: {
            density: 'balanced',
            textDensity: 'minimal',
            pricePolicy: 'none',
            peoplePresence: 'subtle',
            signatureElements: ['入口 3D 青蛙 IP 雕塑'],
          },
          mustInclude: ['入口 3D 青蛙 IP', '门头蛙耶字标'],
          mustAvoid: ['平面插画感', '整面杂乱菜单墙'],
        };
      } else {
        raw = {
          prompt:
            '专业商业室内空间写实效果图，商场餐厅「蛙耶」入口与接待视角。浅灰水磨石地面与亚克力导光天花营造真实进深与反光；入口处按参考图 1 还原 3D 实体青蛙 IP 雕塑并真实接收空间光影；门头按参考图 2 清晰呈现绿色圆体「蛙耶」原生字标。',
          negativePrompt: '平面插画感，任何数字价格，虚构菜单金额，透视畸变',
        };
      }
      return {
        data: parse ? (parse(raw) as T) : (raw as T),
        rawText: JSON.stringify(raw),
        durationMs: 12,
      };
    },
    async testConnection() {
      return { ok: true as const, latencyMs: 5 };
    },
  };

  const mockImage: ImageProvider = {
    id: 'mock-seedream',
    model: 'doubao-seedream-5-0-pro-260628',
    maxReferences: 4,
    async generate(req) {
      capturedImageRefs = (req.references ?? []).map((r) => ({ role: r.role }));
      return {
        imageBuffer: generatedPng,
        mimeType: 'image/png',
        width: 120,
        height: 80,
        durationMs: 20,
      };
    },
    async testConnection() {
      return { ok: true as const, latencyMs: 5 };
    },
  };

  const ctx = createMizoworkApp({
    dataDir: tmpDir,
    disableDpapi: true,
    providerOverrides: { analysis: mockAnalysis, image: mockImage },
  });

  try {
    // 1. Health check
    const healthRes = await ctx.app.request('http://127.0.0.1/api/health');
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean; app: string };
    assert.equal(health.app, 'Mizowork');

    // 2. Create project with venue hard facts
    const createRes = await ctx.app.request('http://127.0.0.1/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: '蛙耶',
        brandName: '蛙耶',
        industry: '商场炭锅牛蛙',
        facts: { locationType: 'mall', floorArea: '180' },
      }),
    });
    assert.equal(createRes.status, 201);
    const { project } = (await createRes.json()) as { project: { id: string } };

    // 3. Multipart upload: analysis_source, brand_ip, brand_logo, space_reference
    async function uploadOne(role: string, name: string, rgb: [number, number, number]) {
      const form = new FormData();
      form.set('role', role);
      const buf = await makePng(rgb[0], rgb[1], rgb[2]);
      form.append('files', new File([new Uint8Array(buf)], name, { type: 'image/png' }));
      const res = await ctx.app.request(`http://127.0.0.1/api/projects/${project.id}/assets`, {
        method: 'POST',
        body: form,
      });
      assert.equal(res.status, 201);
      const json = (await res.json()) as { assets: Array<{ id: string }> };
      return json.assets[0]!.id;
    }

    await uploadOne('analysis_source', 'vi-board.png', [120, 80, 190]);
    const ipAssetId = await uploadOne('brand_ip', 'IP.png', [90, 200, 110]);
    const logoAssetId = await uploadOne('brand_logo', 'logo.png', [240, 220, 60]);
    const spaceRefId = await uploadOne('space_reference', 'mood.png', [220, 215, 205]);

    // 4. Entry A: Material multi-direction analysis -> select dir-1 -> DesignSpec
    const analyzeRes = await ctx.app.request(`http://127.0.0.1/api/projects/${project.id}/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(analyzeRes.status, 200);
    const { analysis } = (await analyzeRes.json()) as {
      analysis: { id: string; directions: Array<{ id: string }> };
    };
    assert.equal(analysis.directions.length, 2);

    const selectRes = await ctx.app.request(
      `http://127.0.0.1/api/projects/${project.id}/analyses/${analysis.id}/select`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ directionId: 'dir-1' }),
      },
    );
    assert.equal(selectRes.status, 200);
    const { spec } = (await selectRes.json()) as { spec: { id: string } };

    // 5. Entry B: Reference image reverse-engineering also works cleanly
    const revRes = await ctx.app.request(
      `http://127.0.0.1/api/projects/${project.id}/reverse-direction`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ assetIds: [spaceRefId], userNote: '保留材质克制感' }),
      },
    );
    assert.equal(revRes.status, 200);

    // 6. Prompt Director distillation + one-sentence refinement
    const distillRes = await ctx.app.request(
      `http://127.0.0.1/api/projects/${project.id}/director-prompt`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'distill',
          specId: spec.id,
          sceneType: 'reception',
          shotType: 'three_quarter_wide',
          aspectRatio: '16:9',
          logoMode: 'in_image',
          pricePolicy: 'none',
          hasIpRef: true,
          hasLogoRef: true,
        }),
      },
    );
    assert.equal(distillRes.status, 200);
    const distilled = (await distillRes.json()) as { prompt: string; negativePrompt: string };
    assert.match(distilled.prompt, /蛙耶/);

    // 7. Controlled generation with [IP, Logo] references
    const genRes = await ctx.app.request(`http://127.0.0.1/api/projects/${project.id}/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        specId: spec.id,
        sceneType: 'reception',
        shotType: 'three_quarter_wide',
        aspectRatio: '16:9',
        logoMode: 'in_image',
        pricePolicy: 'none',
        directorPrompt: distilled.prompt,
        finalPrompt: distilled.prompt,
        negativePrompt: distilled.negativePrompt,
        ipAssetId,
        logoAssetId,
      }),
    });
    assert.equal(genRes.status, 201);
    const { generation } = (await genRes.json()) as {
      generation: { id: string; route: string; references: Array<{ role: string }> };
    };
    assert.equal(generation.route, 'brand_reference');
    assert.deepEqual(capturedImageRefs, [{ role: 'brand_ip' }, { role: 'brand_logo' }]);

    // Verify immutable snapshot.json on disk & binary image stream
    const snapshotText = await fs.readFile(
      path.join(tmpDir, 'projects', project.id, 'generations', generation.id, 'snapshot.json'),
      'utf8',
    );
    assert.match(snapshotText, /brand_reference/);

    const fileRes = await ctx.app.request(`http://127.0.0.1/api/files/generations/${generation.id}`);
    assert.equal(fileRes.status, 200);
    assert.equal(fileRes.headers.get('content-type'), 'image/png');

    // Verify promote-to-atlas requires acceptance first
    const promoteBeforeAccept = await ctx.app.request(
      `http://127.0.0.1/api/generations/${generation.id}/promote-to-atlas`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    assert.equal(promoteBeforeAccept.status, 400);

    // 8. Human acceptance & idempotent promotion to Atlas
    const acceptRes = await ctx.app.request(
      `http://127.0.0.1/api/generations/${generation.id}/accept`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision: 'accepted', reasons: [], note: 'IP 与门头均准确' }),
      },
    );
    assert.equal(acceptRes.status, 200);

    const promoteRes = await ctx.app.request(
      `http://127.0.0.1/api/generations/${generation.id}/promote-to-atlas`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    assert.equal(promoteRes.status, 201);

    const promoteAgain = await ctx.app.request(
      `http://127.0.0.1/api/generations/${generation.id}/promote-to-atlas`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    assert.equal(promoteAgain.status, 200);

    const atlasRes = await ctx.app.request('http://127.0.0.1/api/atlas');
    const { items } = (await atlasRes.json()) as {
      items: Array<{ id: string; kind: string; images: Array<{ id: string }> }>;
    };
    assert.equal(items.length, 1);
    assert.equal(items[0]!.kind, 'accepted_case');
    assert.equal(items[0]!.images.length, 1);

    const atlasImageId = items[0]!.images[0]!.id;

    // 8b. Use Atlas image directly for Entry B reverse-direction and space_reference generation
    const revFromAtlas = await ctx.app.request(
      `http://127.0.0.1/api/projects/${project.id}/reverse-direction`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ atlasImageIds: [atlasImageId], userNote: '复现已验收案例质感' }),
      },
    );
    assert.equal(revFromAtlas.status, 200);

    const genFromAtlas = await ctx.app.request(`http://127.0.0.1/api/projects/${project.id}/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        specId: spec.id,
        sceneType: 'reception',
        shotType: 'three_quarter_wide',
        aspectRatio: '16:9',
        logoMode: 'reserved',
        pricePolicy: 'none',
        directorPrompt: distilled.prompt,
        finalPrompt: distilled.prompt,
        negativePrompt: distilled.negativePrompt,
        spaceReferenceAtlasImageId: atlasImageId,
      }),
    });
    assert.equal(genFromAtlas.status, 201);
    const atlasGenData = (await genFromAtlas.json()) as {
      generation: { route: string; references: Array<{ source?: string; role: string }> };
    };
    assert.equal(atlasGenData.generation.route, 'space_reference');
    assert.equal(atlasGenData.generation.references[0]?.source, 'atlas_image');

    // Delete single atlas image works
    const delAtlasImg = await ctx.app.request(
      `http://127.0.0.1/api/atlas/${items[0]!.id}/images/${items[0]!.images[0]!.id}`,
      { method: 'DELETE' },
    );
    assert.equal(delAtlasImg.status, 200);
    const delJson = (await delAtlasImg.json()) as { item: { images: unknown[] } };
    assert.equal(delJson.item.images.length, 0);

    // 9. Security: non-local Origin rejected, cross-project asset delete rejected, PDF upload rejected
    const badOrigin = await ctx.app.request('http://127.0.0.1/api/projects', {
      headers: { origin: 'https://evil.example.com' },
    });
    assert.equal(badOrigin.status, 403);

    const otherProjRes = await ctx.app.request('http://127.0.0.1/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:5175' },
      body: JSON.stringify({ name: 'Other Project' }),
    });
    assert.equal(otherProjRes.status, 201);
    const { project: otherProj } = (await otherProjRes.json()) as { project: { id: string } };

    const crossDelete = await ctx.app.request(
      `http://127.0.0.1/api/projects/${otherProj.id}/assets/${ipAssetId}`,
      { method: 'DELETE' },
    );
    assert.equal(crossDelete.status, 404);

    const pdfForm = new FormData();
    pdfForm.set('role', 'analysis_source');
    pdfForm.append('files', new File([Buffer.from('%PDF-1.7\n')], 'deck.pdf', { type: 'application/pdf' }));
    const pdfRes = await ctx.app.request(`http://127.0.0.1/api/projects/${project.id}/assets`, {
      method: 'POST',
      body: pdfForm,
    });
    assert.equal(pdfRes.status, 400);

    // Replace slot cleans up old logo
    const replaceForm = new FormData();
    replaceForm.set('role', 'brand_logo');
    replaceForm.set('replace', '1');
    replaceForm.append('files', new File([new Uint8Array(await makePng(10, 20, 30))], 'logo-v2.png', { type: 'image/png' }));
    const repRes = await ctx.app.request(`http://127.0.0.1/api/projects/${project.id}/assets`, {
      method: 'POST',
      body: replaceForm,
    });
    assert.equal(repRes.status, 201);
    const bundleRes = await ctx.app.request(`http://127.0.0.1/api/projects/${project.id}`);
    const bundleData = (await bundleRes.json()) as { assets: Array<{ role: string; originalName: string }> };
    const logos = bundleData.assets.filter((a) => a.role === 'brand_logo');
    assert.equal(logos.length, 1);
    assert.equal(logos[0]!.originalName, 'logo-v2.png');
  } finally {
    ctx.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('LAN token gate rejects unauthorized requests and allows exchanged cookie', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mizowork-lan-'));
  const ctx = createMizoworkApp({
    dataDir: tmpDir,
    lanToken: 'secret-lan-token-value-1234567890',
    disableDpapi: true,
  });
  try {
    const blocked = await ctx.app.request('http://192.168.1.10/api/projects');
    assert.equal(blocked.status, 401);

    // Malformed URI cookie must return 401 cleanly instead of throwing 500
    const badCookie = await ctx.app.request('http://192.168.1.10/api/projects', {
      headers: { cookie: 'mizowork_token=%E0%A4%A' },
    });
    assert.equal(badCookie.status, 401);

    const exchange = await ctx.app.request('http://192.168.1.10/api/auth/exchange', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'secret-lan-token-value-1234567890' }),
    });
    assert.equal(exchange.status, 200);
    const cookie = exchange.headers.get('set-cookie');
    assert.ok(cookie && cookie.includes('mizowork_token='));

    const allowed = await ctx.app.request('http://192.168.1.10/api/projects', {
      headers: { cookie: cookie.split(';')[0]! },
    });
    assert.equal(allowed.status, 200);
  } finally {
    ctx.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
