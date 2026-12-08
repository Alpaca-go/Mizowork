import { z } from 'zod';
import {
  SCENE_OPTIONS,
  SHOT_OPTIONS,
  type AtlasItemRecord,
  type DesignSpec,
  type LogoMode,
  type PricePolicy,
} from '../types/index.ts';
import type { AnalysisProvider } from '../providers/types.ts';

export interface DirectorPromptInput {
  brandName: string;
  industry: string;
  spec: DesignSpec;
  sceneType: string;
  shotType: string;
  aspectRatio: string;
  logoMode: LogoMode;
  pricePolicy: PricePolicy;
  hasSpaceRef: boolean;
  hasIpRef: boolean;
  hasLogoRef: boolean;
  extraInstruction?: string;
  atlasEntries?: Array<Pick<AtlasItemRecord, 'title' | 'likes' | 'preconditions' | 'avoidBoundaries'>>;
  targetLanguage?: 'zh' | 'en';
}

export interface DirectorPromptOutput {
  prompt: string;
  negativePrompt: string;
  warnings: string[];
  distilledByLlm: boolean;
  durationMs: number;
}

const DirectorJsonSchema = z.object({
  prompt: z.string().min(20),
  negativePrompt: z.string().default(''),
});

const META_NOISE_PATTERNS = [
  /proposal_only/iu,
  /user_confirmed_design_intent/iu,
  /area ratio:\s*unknown/iu,
  /evidenceClass/iu,
  /execution authority/iu,
  /phase9b/iu,
];

function sceneLabel(id: string): string {
  return SCENE_OPTIONS.find((item) => item.id === id)?.label ?? id;
}

function shotLabel(id: string): string {
  return SHOT_OPTIONS.find((item) => item.id === id)?.label ?? id;
}

/**
 * Lightweight deterministic guardrail check + clean negative enforcement.
 * Never appends bureaucratic meta-noise into the positive visual prompt.
 */
export function applyDirectorGuardrails(
  raw: { prompt: string; negativePrompt: string },
  input: Pick<
    DirectorPromptInput,
    'brandName' | 'logoMode' | 'pricePolicy' | 'hasIpRef' | 'hasLogoRef'
  >,
): { prompt: string; negativePrompt: string; warnings: string[] } {
  let prompt = raw.prompt.trim();
  const negativeParts = raw.negativePrompt
    .split(/[，,、;\n]+/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const warnings: string[] = [];

  for (const pattern of META_NOISE_PATTERNS) {
    if (pattern.test(prompt)) {
      warnings.push(`检测到内部程序元词（${pattern.source}），建议删去以防稀释视觉权重。`);
    }
  }

  if (input.pricePolicy === 'none') {
    const hasPriceGuard = /价格|标价|数字价格|price|numerals/iu.test(negativeParts.join(' '));
    if (!hasPriceGuard) {
      negativeParts.push('任何数字价格', '虚构标价牌', '编造的菜单金额');
    }
  }

  if (input.logoMode === 'in_image') {
    if (input.brandName && !prompt.includes(input.brandName)) {
      warnings.push(`当前为“图内出字”模式，但提示词未出现品牌名「${input.brandName}」。`);
    }
    if (/不画文字|不绘制品牌|no rendered brand name|do not render logo/iu.test(prompt)) {
      warnings.push('提示词同时出现“不画文字/Logo”描述，与“图内出字”模式冲突，请手动删除冲突句。');
    }
  } else if (input.logoMode === 'reserved') {
    const hasReservedGuard = /伪造|杜撰|乱码|字标|logo/iu.test(negativeParts.join(' '));
    if (!hasReservedGuard) {
      negativeParts.push('杜撰品牌字样', '变形乱码文字', '多余假Logo');
    }
  }

  if (input.hasIpRef) {
    if (!/参考图|IP|角色|形象/iu.test(prompt)) {
      prompt +=
        '\n\n品牌 IP 角色严格保持参考原画的造型、服装、配色与动作特征，以真实 3D 实体雕塑/空间装置质感自然融入现场光影，绝不将写实空间拉平为平面插画。';
    }
    if (!/拉平|平面插画|卡通风格/iu.test(negativeParts.join(' '))) {
      negativeParts.push('平面插画感', '卡通渲染风格');
    }
  }

  if (input.hasLogoRef && input.logoMode === 'in_image' && !/Logo|字标/iu.test(prompt)) {
    prompt += `\n\n品牌标识严格还原所提供的原始 Logo 字标与图形结构，清晰呈现「${input.brandName}」。`;
  }

  const dedupedNegatives = [...new Set(negativeParts)];
  return {
    prompt,
    negativePrompt: dedupedNegatives.join('，'),
    warnings,
  };
}

/**
 * Clean, readable deterministic prompt composer (used as offline fallback or
 * when the user skips LLM distillation). Zero meta-noise, pure visual prose.
 */
export function composeDeterministicVisualPrompt(input: DirectorPromptInput): {
  prompt: string;
  negativePrompt: string;
} {
  const { spec } = input;
  const sections: string[] = [];

  sections.push(
    `专业商业室内建筑空间写实效果图，${input.industry || '商业品牌'}「${input.brandName}」的${sceneLabel(input.sceneType)}。${spec.spatialConcept}`,
  );

  if (spec.architectureAndLayout.length > 0) {
    sections.push(`空间构成与布局：${spec.architectureAndLayout.join('；')}。`);
  }

  if (spec.materials.length > 0) {
    const matLines = spec.materials.map((m) =>
      [m.name, m.usage ? `用于${m.usage}` : '', m.finishAndLight].filter(Boolean).join('，'),
    );
    sections.push(`材质与质感：${matLines.join('；')}。`);
  }

  if (spec.colors.length > 0) {
    const roleLabel = { base: '空间基底色', secondary: '辅助色', accent: '局部点缀色' } as const;
    const colorLines = spec.colors.map(
      (c) => `${roleLabel[c.role]}为${c.name}${c.surfaces ? `（仅用于${c.surfaces}）` : ''}`,
    );
    sections.push(`色彩分工：${colorLines.join('；')}。`);
  }

  const moodMap = {
    bright: '温暖明亮、通透清晰的商业照明',
    warm_dim: '暖黄偏暗的沉浸氛围照明，保留真实暗部层次与重点聚光',
    natural: '自然日光主导、柔和阴影过渡的漫反射照明',
    balanced: '明暗有度、层次柔和的商业建筑照明',
  } as const;
  sections.push(
    `照明设计：${moodMap[spec.lighting.mood]}${spec.lighting.strategy ? `，${spec.lighting.strategy}` : ''}。`,
  );

  const atmosphereParts: string[] = [];
  if (spec.brandAndAtmosphere.signatureElements.length > 0) {
    atmosphereParts.push(`空间视觉亮点：${spec.brandAndAtmosphere.signatureElements.join('、')}`);
  }
  const peopleMap = {
    none: '画面无人物，保持纯净建筑摄影构图',
    subtle: '点缀少量自然活动的顾客或店员，不遮挡主视觉',
    lively: '自然饱满的消费与运营烟火气，人物与器物比例真实',
  } as const;
  atmosphereParts.push(peopleMap[spec.brandAndAtmosphere.peoplePresence]);

  if (input.logoMode === 'in_image') {
    atmosphereParts.push(
      input.hasLogoRef
        ? `门头或品牌形象墙严格还原参考图中的原始字标与图形，清晰呈现「${input.brandName}」`
        : `品牌形象墙或主门头清晰、克制地呈现中文品牌名「${input.brandName}」，字形端正可读`,
    );
  } else if (input.logoMode === 'reserved') {
    atmosphereParts.push('品牌形象墙位置保持干净留白与合理灯光，预留给后期合成原始 Logo，画面中不绘制任何文字字标');
  }

  if (input.hasIpRef) {
    atmosphereParts.push(
      '空间内以真实 3D 实体雕塑/装置形态还原参考图中的品牌 IP 角色（保持原画造型、配色、服饰与姿态），真实接收环境反射与阴影',
    );
  }
  if (input.hasSpaceRef) {
    atmosphereParts.push('参考所提供的空间氛围参考图的材质肌理、光影对比与构图质感，但空间格局与功能完全服务于本项目');
  }
  if (input.atlasEntries && input.atlasEntries.length > 0) {
    const atlasNotes = input.atlasEntries
      .map((entry) => (entry.likes ? `参考「${entry.title}」的${entry.likes}` : `参考「${entry.title}」的氛围克制感`))
      .filter(Boolean);
    if (atlasNotes.length > 0) {
      atmosphereParts.push(`参考图集借鉴：${atlasNotes.join('；')}`);
    }
  }
  if (spec.mustInclude.length > 0) {
    atmosphereParts.push(`画面必须清晰呈现：${spec.mustInclude.join('、')}`);
  }
  if (input.extraInstruction?.trim()) {
    atmosphereParts.push(`本轮补充要求：${input.extraInstruction.trim()}`);
  }
  sections.push(atmosphereParts.join('。') + '。');

  sections.push(
    `镜头与渲染：建筑室内摄影，${shotLabel(input.shotType)}，画幅比例 ${input.aspectRatio}，真实人体尺度与准确透视，物理级材质纹理与自然全局光照，超写实高清建筑渲染品质。`,
  );

  const atlasAvoids = (input.atlasEntries ?? [])
    .map((entry) => entry.avoidBoundaries.trim())
    .filter(Boolean);
  const negatives = [
    ...spec.mustAvoid,
    ...spec.lighting.avoid,
    ...atlasAvoids,
    '透视畸变',
    '比例失衡',
    '廉价塑料感',
    '过度柔焦',
    '杂乱无序陈设',
  ];
  if (input.pricePolicy === 'none') {
    negatives.push('任何数字价格', '虚构菜单标价');
  }
  if (spec.brandAndAtmosphere.textDensity === 'minimal') {
    negatives.push('整面密集菜单墙', '大段杂乱文字');
  }
  if (input.logoMode === 'reserved') {
    negatives.push('伪造品牌文字', '乱码招牌', '假Logo');
  }

  return {
    prompt: sections.join('\n\n'),
    negativePrompt: [...new Set(negatives.filter(Boolean))].join('，'),
  };
}

const DIRECTOR_SYSTEM_PROMPT = `你是顶级建筑与商业空间可视化摄影导演（Prompt Director）。
你的唯一职责：把结构化的设计规格（DesignSpec）蒸馏成一段 600~1300 字、高画面感、结构清晰、可直接交给图像生成模型（如 Seedream 5.0 Pro）渲染的纯视觉摄影提示词。

严格遵守：
1. 只写“镜头里真实能拍到的东西”：空间比例与构图层次（前/中/后景）、建筑轮廓、具体材质与表面光学质感、光源位置与明暗层次、色彩在具体载体上的克制分布、镜头焦段与视角。
2. 严禁出现任何程序元数据、审核术语、英文标签或内部编号（如 proposal_only、unknown、Block、IR、schema 等）。
3. 严禁出现跨行业无关词汇（比如餐饮空间里绝不要提诊所或医美）。
4. 严格服从品牌文字模式（in_image vs reserved）、价格策略（pricePolicy=none 时绝不出现数字价格）以及参考图角色说明。
5. 输出严格 JSON：{ "prompt": "正向视觉渲染提示词（分段清晰）", "negativePrompt": "逗号分隔的精炼避免项" }。`;

export async function distillDirectorPrompt(
  input: DirectorPromptInput,
  provider?: AnalysisProvider | null,
  signal?: AbortSignal,
): Promise<DirectorPromptOutput> {
  const started = performance.now();

  if (!provider) {
    const composed = composeDeterministicVisualPrompt(input);
    const guarded = applyDirectorGuardrails(composed, input);
    return {
      ...guarded,
      distilledByLlm: false,
      durationMs: Math.round(performance.now() - started),
    };
  }

  const atlasBlock =
    input.atlasEntries && input.atlasEntries.length > 0
      ? `\n## 设计师勾选的参考图集语言（仅借鉴其氛围与材质克制感，不照搬他牌元素）\n${input.atlasEntries
          .map(
            (entry) =>
              `- 「${entry.title}」喜欢：${entry.likes || '无'}；避开：${entry.avoidBoundaries || '无'}`,
          )
          .join('\n')}`
      : '';

  const userPrompt = `请将以下设计规格蒸馏为高质量商业空间摄影提示词（目标语言：${input.targetLanguage === 'en' ? '英文' : '中文'}）：

- 品牌：${input.brandName}（行业：${input.industry || '商业空间'}）
- 目标场景：${sceneLabel(input.sceneType)}
- 镜头视角：${shotLabel(input.shotType)} | 画幅：${input.aspectRatio}
- 品牌文字模式：${input.logoMode === 'in_image' ? '图内直接渲染准确品牌名/字标' : input.logoMode === 'reserved' ? '品牌墙预留干净构图位给后期合成，画面不画文字/Logo' : '不强制呈现品牌字标'}
- 价格政策：${input.pricePolicy === 'none' ? '画面严禁出现任何数字价格或虚构菜单金额' : input.pricePolicy}
- 本次将附带的参考图：${
    [
      input.hasSpaceRef ? '空间氛围参考图（借材质光影质感，不照搬格局）' : '',
      input.hasIpRef ? '品牌 IP 角色原画（3D 实体化融入真实空间光影，绝不拉平画面）' : '',
      input.hasLogoRef ? '品牌原始 Logo 原画（严格还原字形结构）' : '',
    ]
      .filter(Boolean)
      .join('；') || '无参考图（纯文生图）'
  }
- 本轮设计师补充要求：${input.extraInstruction?.trim() || '无'}
${atlasBlock}

## DesignSpec
${JSON.stringify(input.spec, null, 2)}`;

  const response = await provider.completeJson<{ prompt: string; negativePrompt: string }>({
    systemPrompt: DIRECTOR_SYSTEM_PROMPT,
    userPrompt,
    temperature: 0.35,
    signal,
    parse: (raw) => DirectorJsonSchema.parse(raw),
  });

  const guarded = applyDirectorGuardrails(response.data, input);
  return {
    ...guarded,
    distilledByLlm: true,
    durationMs: response.durationMs,
  };
}

export async function refineDirectorPrompt(input: {
  provider: AnalysisProvider;
  currentPrompt: string;
  currentNegativePrompt: string;
  refinement: string;
  brandName: string;
  logoMode: LogoMode;
  pricePolicy: PricePolicy;
  hasIpRef: boolean;
  hasLogoRef: boolean;
  signal?: AbortSignal;
}): Promise<DirectorPromptOutput> {
  const response = await input.provider.completeJson<{ prompt: string; negativePrompt: string }>({
    systemPrompt: `你是商业空间可视化摄影导演。用户对上一版生图提示词提出了一句话微调意见。
请**只针对用户指出的部分做精准修改**，尽量完整保留其他原本满意的空间、材质、光影与镜头描述。
严禁输出任何程序元数据或解释文字，只返回 JSON：{ "prompt": "...", "negativePrompt": "..." }。`,
    userPrompt: `## 上一版提示词
${input.currentPrompt}

## 上一版避免项
${input.currentNegativePrompt}

## 设计师的一句话微调要求
${input.refinement}`,
    temperature: 0.25,
    signal: input.signal,
    parse: (raw) => DirectorJsonSchema.parse(raw),
  });

  const guarded = applyDirectorGuardrails(response.data, input);
  return {
    ...guarded,
    distilledByLlm: true,
    durationMs: response.durationMs,
  };
}
