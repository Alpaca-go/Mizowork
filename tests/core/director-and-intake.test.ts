import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import {
  applyDirectorGuardrails,
  composeDeterministicVisualPrompt,
  distillDirectorPrompt,
} from '../../core/director/index.ts';
import { assertInside, detectFileSignature, sanitizeOriginalName } from '../../core/intake/mime.ts';
import { prepareAnalysisImages, prepareReferenceImageForModel } from '../../core/intake/prepare.ts';
import { formatSeedreamNegativePrompt, resolveSeedreamSize } from '../../core/providers/image-seedream.ts';
import { extractJsonFromText } from '../../core/providers/types.ts';
import { DesignSpecSchema, type DesignSpec } from '../../core/types/index.ts';
import { timingSafeTokenEqual } from '../../server/security/credentials.ts';

const SAMPLE_RESTAURANT_SPEC: DesignSpec = {
  schemaVersion: '1.0',
  spatialConcept: '暖黄偏暗的社区街边川味小馆，红砖旧木与明档烟火气并存。',
  architecturalForm: ['深木梁柱天花与拱形砖墙门洞', '后景暖光通道自然延伸'],
  architectureAndLayout: ['开放式明档备餐台居于视觉中景', '紧密而通畅的木桌就餐区'],
  furnitureAndStaging: ['前景实木方桌与藤编餐椅', '铜锅明档与手工陶器陈列架'],
  materials: [
    { name: '红砖与深色旧木', finishAndLight: '哑光温润吸光', usage: '主墙与天花木构' },
  ],
  lighting: { mood: 'warm_dim', strategy: '低垂暖黄吊灯聚焦桌面，保留暗部层次', avoid: ['冷白光', '均匀强亮'] },
  colors: [
    { name: '暖木棕与砖红', role: 'base', surfaces: '墙面与地面' },
    { name: '朱砂品牌红', role: 'accent', surfaces: '门头木牌与局部点缀' },
  ],
  brandAndAtmosphere: {
    density: 'dense',
    textDensity: 'minimal',
    pricePolicy: 'none',
    peoplePresence: 'lively',
    signatureElements: ['铜锅蒸汽与开放明档'],
  },
  brandCopy: {
    englishName: 'FENG TANGTANG',
    slogan: '人间烟火川味小馆',
    motif: '红砖铜锅',
    wayfindingTerms: ['明档取餐', '堂食区'],
  },
  mustInclude: ['开放明档', '暖黄吊灯'],
  mustAvoid: ['整店白墙', '商场快餐感'],
};

test('detectFileSignature validates magic bytes and rejects unknown payloads', () => {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const jpgHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  const pdfHeader = Buffer.from('%PDF-1.7\n');
  const fakeScript = Buffer.from('<script>alert(1)</script>');

  assert.equal(detectFileSignature(pngHeader)?.mimeType, 'image/png');
  assert.equal(detectFileSignature(jpgHeader)?.mimeType, 'image/jpeg');
  assert.equal(detectFileSignature(pdfHeader)?.mimeType, 'application/pdf');
  assert.equal(detectFileSignature(fakeScript), null);
});

test('assertInside blocks path traversal and sanitizeOriginalName strips unsafe chars', () => {
  assert.throws(() => assertInside('D:/tmp/root', 'D:/tmp/root/../secret.txt'), /PATH_TRAVERSAL_REJECTED/);
  assert.equal(sanitizeOriginalName('../../bad<name>.png'), 'bad_name_.png');
});

test('Prompt Director deterministic composer produces clean visual prose with zero meta-noise or cross-industry leaks', async () => {
  const out = await distillDirectorPrompt({
    brandName: '冯烫烫',
    industry: '社区川菜小馆',
    spec: SAMPLE_RESTAURANT_SPEC,
    sceneType: 'dining',
    shotType: 'three_quarter_wide',
    aspectRatio: '16:9',
    logoMode: 'in_image',
    pricePolicy: 'none',
    hasSpaceRef: false,
    hasIpRef: false,
    hasLogoRef: false,
  });

  assert.equal(out.distilledByLlm, false);
  assert.match(out.prompt, /冯烫烫/);
  assert.match(out.negativePrompt, /数字价格/);
  // Must NOT leak medical aesthetic / clinic terms into restaurant prompts
  assert.doesNotMatch(out.prompt + out.negativePrompt, /clinic|medical aesthetic/iu);
  // Must NOT contain bureaucratic program metadata
  assert.doesNotMatch(out.prompt, /proposal_only|area ratio|phase9b/iu);
  assert.equal(out.warnings.length, 0);
});

test('applyDirectorGuardrails catches logoMode contradiction and enforces IP anti-flattening', () => {
  const checked = applyDirectorGuardrails(
    {
      prompt: '现代炭锅餐厅入口空间，不画文字与招牌，明亮水磨石地面。',
      negativePrompt: '杂乱陈设',
    },
    {
      brandName: '蛙耶',
      logoMode: 'in_image',
      pricePolicy: 'none',
      hasIpRef: true,
      hasLogoRef: true,
    },
  );

  assert.ok(checked.warnings.some((w) => w.includes('未出现品牌名')));
  assert.ok(checked.warnings.some((w) => w.includes('冲突')));
  assert.match(checked.prompt, /3D 实体/);
  assert.match(checked.negativePrompt, /平面插画感/);
  assert.match(checked.negativePrompt, /数字价格/);
});

test('composeDeterministicVisualPrompt respects reserved logo mode', () => {
  const out = composeDeterministicVisualPrompt({
    brandName: '九州美学',
    industry: '高端医美',
    spec: SAMPLE_RESTAURANT_SPEC,
    sceneType: 'reception',
    shotType: 'three_quarter_wide',
    aspectRatio: '4:3',
    logoMode: 'reserved',
    pricePolicy: 'none',
    hasSpaceRef: true,
    hasIpRef: false,
    hasLogoRef: false,
  });
  assert.match(out.prompt, /保留干净构图位供后期合成/);
  assert.match(out.prompt, /弧形肌理造型/);
  assert.match(out.prompt, /建筑形体与纵深/);
  assert.match(out.negativePrompt, /伪造品牌文字/);
});

test('Seedream sizes, JSON extraction, and constant-time token check work accurately', () => {
  assert.equal(resolveSeedreamSize('16:9', '2K'), '2816x1584');
  assert.equal(resolveSeedreamSize('4:3', '1K'), '1216x912');
  assert.deepEqual(extractJsonFromText('```json\n{"ok":true}\n```'), { ok: true });
  assert.equal(timingSafeTokenEqual('abc123', 'abc123'), true);
  assert.equal(timingSafeTokenEqual('abc123', 'abc124'), false);
  assert.equal(timingSafeTokenEqual('abc123', 'short'), false);
});

test('composeDeterministicVisualPrompt incorporates atlas entries and avoids', () => {
  const out = composeDeterministicVisualPrompt({
    brandName: '冯烫烫',
    industry: '社区餐饮',
    spec: SAMPLE_RESTAURANT_SPEC,
    sceneType: 'dining',
    shotType: 'eye_level',
    aspectRatio: '16:9',
    logoMode: 'in_image',
    pricePolicy: 'none',
    hasSpaceRef: false,
    hasIpRef: false,
    hasLogoRef: false,
    atlasEntries: [
      {
        title: '老城红砖小馆',
        likes: '低垂暖光与烟火肌理',
        preconditions: '街边底商',
        avoidBoundaries: '过度精装大理石',
      },
    ],
  });
  assert.match(out.prompt, /老城红砖小馆/);
  assert.match(out.prompt, /低垂暖光与烟火肌理/);
  assert.match(out.negativePrompt, /过度精装大理石/);
});

test('prepareAnalysisImages packs >6 images into contact sheets and prepareReferenceImageForModel preserves logo alpha', async () => {
  const sampleBuf = await sharp({
    create: { width: 200, height: 150, channels: 4, background: { r: 210, g: 120, b: 80, alpha: 0.5 } },
  })
    .png()
    .toBuffer();

  const many = Array.from({ length: 8 }, (_, idx) => ({
    name: `img-${idx + 1}.png`,
    buffer: sampleBuf,
  }));
  const prepared = await prepareAnalysisImages(many, 6);
  // 4 direct + 1 contact sheet for the remaining 4 images
  assert.equal(prepared.length, 5);
  assert.match(prepared[4]!.label, /contact-sheet-1/);

  const bigLogo = await sharp({
    create: { width: 2200, height: 1200, channels: 4, background: { r: 10, g: 180, b: 90, alpha: 0.25 } },
  })
    .png()
    .toBuffer();
  const ref = await prepareReferenceImageForModel(bigLogo, 'image/png', 'brand_logo', 1600);
  assert.equal(ref.mimeType, 'image/png');
  const meta = await sharp(ref.data).metadata();
  assert.equal(meta.hasAlpha, true);
  assert.ok((meta.width ?? 0) <= 1600);
});

test('DesignSpecSchema remains backward-compatible and Seedream negative prompt caps bloated lists', () => {
  const legacySpec = DesignSpecSchema.parse({
    spatialConcept: '旧版规格测试',
    lighting: { mood: 'balanced' },
    brandAndAtmosphere: {},
  });
  assert.deepEqual(legacySpec.architecturalForm, []);
  assert.deepEqual(legacySpec.furnitureAndStaging, []);
  assert.equal(legacySpec.brandCopy, undefined);

  const longNeg = Array.from({ length: 20 }, (_, i) => `缺陷项${i + 1}`).join('，');
  const capped = formatSeedreamNegativePrompt(longNeg, 10);
  assert.equal(capped.split('，').length, 10);
});
