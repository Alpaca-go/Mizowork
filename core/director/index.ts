import { z } from 'zod';
import {
  SCENE_OPTIONS,
  SHOT_OPTIONS,
  type AtlasItemRecord,
  type DesignSpec,
  type LogoMode,
  type ModelProtocol,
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
  targetProtocol?: ModelProtocol;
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
 * Lightweight deterministic guardrail check + concise negative enforcement.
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
  const baseNegatives = raw.negativePrompt
    .split(/[，,、;\n]+/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const mandatoryNegatives: string[] = [];
  const warnings: string[] = [];

  for (const pattern of META_NOISE_PATTERNS) {
    if (pattern.test(prompt)) {
      warnings.push(`检测到内部程序元词（${pattern.source}），建议删去以防稀释视觉权重。`);
    }
  }

  if (input.pricePolicy === 'none') {
    const hasPriceGuard = /价格|标价|数字价格|price|numerals/iu.test(baseNegatives.join(' '));
    if (!hasPriceGuard) {
      mandatoryNegatives.push('任何数字价格', '虚构标价牌');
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
    const hasReservedGuard = /伪造|杜撰|乱码|字标|logo/iu.test(baseNegatives.join(' '));
    if (!hasReservedGuard) {
      mandatoryNegatives.push('杜撰品牌字样', '乱码招牌', '多余假Logo');
    }
  }

  if (input.hasIpRef) {
    if (!/参考图|IP|角色|形象/iu.test(prompt)) {
      prompt +=
        '\n\n品牌 IP 角色严格保持参考原画的造型、服装、配色与动作特征，以真实 3D 实体雕塑/空间装置质感自然融入现场光影，绝不将写实空间拉平为平面插画。';
    }
    if (!/拉平|平面插画|卡通风格/iu.test(baseNegatives.join(' '))) {
      mandatoryNegatives.push('平面插画感', '卡通渲染风格');
    }
  }

  if (input.hasLogoRef && input.logoMode === 'in_image' && !/Logo|字标/iu.test(prompt)) {
    prompt += `\n\n品牌标识严格还原所提供的原始 Logo 字标与图形结构，清晰呈现「${input.brandName}」。`;
  }

  // Keep negative prompts surgical (max 10 terms) with mandatory guardrails prioritized
  const merged = [...new Set([...mandatoryNegatives, ...baseNegatives])].slice(0, 10);
  return {
    prompt,
    negativePrompt: merged.join('，'),
    warnings,
  };
}

/**
 * Clean, cohesive deterministic prompt composer (used as offline fallback or
 * when the user skips LLM distillation). Zero meta-noise, zero hardcoded clichés.
 */
export function composeDeterministicVisualPrompt(input: DirectorPromptInput): {
  prompt: string;
  negativePrompt: string;
} {
  const { spec } = input;
  const sections: string[] = [];

  sections.push(
    `高端商业建筑室内表现效果图（顶级 V-Ray / Corona 建筑可视化质感），${input.industry || '商业品牌'}「${input.brandName}」的${sceneLabel(input.sceneType)}。${spec.spatialConcept}`,
  );

  if (spec.architecturalForm && spec.architecturalForm.length > 0) {
    sections.push(`建筑形体与纵深：${spec.architecturalForm.join('；')}。`);
  }

  if (spec.architectureAndLayout.length > 0) {
    sections.push(`空间构图与动线：${spec.architectureAndLayout.join('；')}。`);
  }

  if (spec.furnitureAndStaging && spec.furnitureAndStaging.length > 0) {
    sections.push(`核心陈设与视觉焦点：${spec.furnitureAndStaging.join('；')}。`);
  }

  if (spec.materials.length > 0) {
    const matLines = spec.materials.map((m) =>
      [m.name, m.usage ? `用于${m.usage}` : '', m.finishAndLight].filter(Boolean).join('，'),
    );
    sections.push(`材质与工艺质感：${matLines.join('；')}。`);
  }

  if (spec.colors.length > 0) {
    const roleLabel = { base: '空间基底色', secondary: '辅助色', accent: '局部点缀色' } as const;
    const colorLines = spec.colors.map(
      (c) => `${roleLabel[c.role]}为${c.name}${c.surfaces ? `（仅用于${c.surfaces}）` : ''}`,
    );
    sections.push(`色彩分工：${colorLines.join('；')}。`);
  }

  const moodMap = {
    bright: '整体画面明亮通透、曝光干净均匀，柔和漫反射全局光照与细腻地面倒影',
    warm_dim: '暖黄偏暗的沉浸氛围照明，保留真实暗部层次与重点聚光',
    natural: '自然日光主导、柔和阴影过渡的通透明亮漫反射照明',
    balanced: '整体明亮温润、明暗过渡柔顺干净的建筑间接全局照明，无灰脏暗角',
  } as const;
  sections.push(
    `光影与色温：${moodMap[spec.lighting.mood]}${spec.lighting.strategy ? `，${spec.lighting.strategy}` : ''}。`,
  );

  const atmosphereParts: string[] = [];
  if (spec.brandAndAtmosphere.signatureElements.length > 0) {
    atmosphereParts.push(`空间记忆点：${spec.brandAndAtmosphere.signatureElements.join('、')}`);
  }
  const peopleMap = {
    none: '画面无人物，保持纯净优雅的建筑表现构图',
    subtle: '可点缀极少自然景深虚化人物，不遮挡主视觉',
    lively: '自然饱满的消费与运营烟火气，人物与器物比例真实',
  } as const;
  atmosphereParts.push(peopleMap[spec.brandAndAtmosphere.peoplePresence]);

  const brandCopy = spec.brandCopy;
  const copySuffix = [
    brandCopy?.englishName ? `英文「${brandCopy.englishName}」` : '',
    brandCopy?.slogan ? `标语「${brandCopy.slogan}」` : '',
  ]
    .filter(Boolean)
    .join('与');

  if (input.logoMode === 'in_image') {
    atmosphereParts.push(
      input.hasLogoRef
        ? `主形象墙严格还原参考图中的原始品牌图形与字标，精致呈现「${input.brandName}」${copySuffix ? `及${copySuffix}` : ''}`
        : `主形象墙居中精致呈现品牌名「${input.brandName}」${copySuffix ? `与${copySuffix}` : ''}，字形端正清晰`,
    );
    if (brandCopy?.wayfindingTerms && brandCopy.wayfindingTerms.length > 0) {
      atmosphereParts.push(`配以极简克制的功能导视（${brandCopy.wayfindingTerms.slice(0, 3).join('、')}）`);
    }
  } else if (input.logoMode === 'reserved') {
    atmosphereParts.push(
      '主形象墙保持精致的弧形肌理造型与柔和洗墙光影，仅在中央视觉焦点区域保留干净构图位供后期合成原始 Logo（不画任何文字或假字标），空间其余软装、陈设与纵深保持完整协调',
    );
  }

  if (input.hasIpRef) {
    atmosphereParts.push(
      '空间内以真实 3D 实体雕塑/装置形态还原参考图中的品牌 IP 角色（保持原画造型、配色、服饰与姿态），真实接收环境反射与阴影',
    );
  }
  if (input.hasSpaceRef) {
    atmosphereParts.push('深度借鉴所提供的空间氛围参考图的材质精细度、光影气质与构图比例，同时格局功能完全服务于本项目');
  }
  if (input.atlasEntries && input.atlasEntries.length > 0) {
    const atlasNotes = input.atlasEntries
      .map((entry) => (entry.likes ? `参考「${entry.title}」的${entry.likes}` : `参考「${entry.title}」的空间氛围与材质克制感`))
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
    `镜头与渲染：商业建筑室内表现图，${shotLabel(input.shotType)}，画幅比例 ${input.aspectRatio}，准确垂直透视与真实人体尺度，干净柔顺的物理全局光照与精致收口细节，超高清成片。`,
  );

  const atlasAvoids = (input.atlasEntries ?? [])
    .map((entry) => entry.avoidBoundaries.trim())
    .filter(Boolean);
  const negatives = [
    ...spec.mustAvoid.slice(0, 4),
    ...spec.lighting.avoid.slice(0, 2),
    ...atlasAvoids.slice(0, 2),
    '廉价塑料感',
    '透视畸变',
  ];
  if (input.pricePolicy === 'none') {
    negatives.unshift('任何数字价格', '虚构标价牌');
  }
  if (spec.brandAndAtmosphere.textDensity === 'minimal') {
    negatives.push('大段杂乱文字');
  }
  if (input.logoMode === 'reserved') {
    negatives.unshift('伪造品牌文字', '乱码招牌', '假Logo');
  }

  return {
    prompt: sections.join('\n\n'),
    negativePrompt: [...new Set(negatives.filter(Boolean))].slice(0, 10).join('，'),
  };
}

const DIRECTOR_SYSTEM_PROMPT = `你是顶级商业建筑空间可视化导演（Prompt Director）。
你的职责：把 DesignSpec 蒸馏成一段 **450~700 字、高度凝练、风格高度统一、零废话** 的纯视觉渲染提示词，直接交给图像生成模型产出提案级商业空间效果图。

通用视觉导演法则（严禁夹带任何与本项目无关的默认材质或道具套话）：
1. 表现媒介与光线纯度：
   - 以顶级商业室内设计表现图（V-Ray / Corona 商业空间渲染大片质感）为基调：光线干净柔顺、全局漫反射均匀通透、倒影丝滑、收口精致；
   - 严格服从 DesignSpec 的色彩纯度与明暗基调——除非方案明确是暗调餐饮/夜间会所，否则确保画面明亮通透、无生硬斜射日光切影、无灰脏暗角；让品牌点缀色自然融入灯光、软装或核心艺术品，保持全画色调高度统一。
2. 少而精的空间秩序（拒绝堆料打架）：
   - 全画面清晰组织为 3 个呼吸感分明的层次：① 中景主视觉焦点（主体家具/台面 + 无生硬边框、浑然一体的建筑主背景墙）② 一侧协调的配套功能区（如等候/就餐/展示）③ 通透的建筑纵深（拱门/走廊/壁龛/入口景深）；
   - 严禁塞入过多互抢焦点的杂物，严禁把大块失焦前景物体怼在镜头前遮挡画面，严禁把流线型背景墙用粗重方框框成死板展板。
3. 材质精细度忠于 DesignSpec：
   - 严格按 DesignSpec 定义的材质与工艺细腻度描写，不私自替换成粗野毛石、土黄微水泥或突兀热带绿植；文字简洁精准，把注意力留给建筑比例、优雅曲线、材质反光与光影氛围。
4. 严格服从品牌文字模式与价格策略：
   - in_image 模式：主墙居中以考究的视觉比例呈现准确中文品牌名（及简洁英文名/主标语，过长双语时优先保留清晰易读的主次排版），若附带原始 Logo 参考图则明确要求严格还原参考图形与配色结构；
   - reserved 模式：主墙保持完整建筑造型、肌理与柔光洗墙，仅中央焦点区预留干净位供后期合成（不画文字与假 Logo），空间其他功能陈设完整保留；
   - pricePolicy = none 时严禁出现任何数字价格或标价牌。
5. 零程序元数据 & 精炼避免项：
   - 只写画面中真实可见的空间、建筑、材质、陈设、光影与镜头；
   - negativePrompt 严格控制在 **6~8 个精准缺陷词**，绝不塞入过长列表。
6. 输出严格 JSON：{ "prompt": "3~4段精炼凝练的纯视觉渲染提示词（450~700字）", "negativePrompt": "6~8个逗号分隔的精准避免项" }。`;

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
      ? `\n## 设计师勾选的参考图集语言（吸收其氛围与材质克制感，不照搬他牌标识）\n${input.atlasEntries
          .map(
            (entry) =>
              `- 「${entry.title}」亮点：${entry.likes || '无'}；避开：${entry.avoidBoundaries || '无'}`,
          )
          .join('\n')}`
      : '';

  const brandCopy = input.spec.brandCopy;
  const brandCopyLine =
    brandCopy && (brandCopy.englishName || brandCopy.slogan || brandCopy.motif)
      ? `- 品牌文字与图腾：英文名「${brandCopy.englishName || '无'}」｜标语「${brandCopy.slogan || '无'}」｜图腾「${brandCopy.motif || '无'}」｜导视词：${brandCopy.wayfindingTerms.join('、') || '无'}`
      : '';

  const protocolNote =
    input.targetProtocol === 'openai-image'
      ? '- 输出语言与引擎：面向 OpenAI GPT Image，输出精炼地道的英文商业建筑可视化提示词。'
      : '- 输出语言与引擎：输出凝练流畅的中文商业建筑可视化提示词（450~700字），重点把建筑曲线优雅度、色彩纯度、材质精细度与干净柔顺的全局光照写透，避免冗余道具堆砌。';

  const userPrompt = `请将以下 DesignSpec 蒸馏为高度统一、精炼高级的商业空间效果图提示词（目标语言：${input.targetLanguage === 'en' ? '英文' : '中文'}）：

- 品牌：${input.brandName}（行业：${input.industry || '商业空间'}）
${brandCopyLine}
${protocolNote}
- 目标场景：${sceneLabel(input.sceneType)} | 镜头视角：${shotLabel(input.shotType)} | 画幅：${input.aspectRatio}
- 品牌文字模式：${
    input.logoMode === 'in_image'
      ? '图内直接呈现准确品牌名/字标（排版克制考究）'
      : input.logoMode === 'reserved'
        ? '主形象墙中央预留干净构图位供后期合成 Logo，不画文字/Logo；墙体造型与空间陈设保持完整'
        : '不强制呈现品牌字标'
  }
- 价格政策：${input.pricePolicy === 'none' ? '严禁出现任何数字价格或标价牌' : input.pricePolicy}
- 本次附带的参考图：${
    [
      input.hasSpaceRef ? '空间氛围参考图（借用其材质精细度、光影气质与构图质感，格局服务本项目）' : '',
      input.hasIpRef ? '品牌 IP 原画（3D 实体化融入真实空间光影，绝不拉平画面）' : '',
      input.hasLogoRef ? '品牌原始 Logo 原画（严格还原图形与色彩结构，精致呈现在主背景墙中央）' : '',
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
    systemPrompt: `你是商业空间可视化导演。用户对上一版生图提示词提出了一句话微调意见。
请**只针对用户指出的部分做精准修改**，保持提示词精炼凝练（450~700字），尽量完整保留其他原本满意的空间、材质与光影描述。
negativePrompt 保持 6~8 个精准缺陷词。只返回 JSON：{ "prompt": "...", "negativePrompt": "..." }。`,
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
