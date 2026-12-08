import {
  DesignSpecSchema,
  MaterialAnalysisOutputSchema,
  type DesignSpec,
  type DirectionCard,
  type MaterialAnalysisOutput,
  type ProjectFacts,
} from '../types/index.ts';
import type { AnalysisImageInput, AnalysisProvider } from '../providers/types.ts';

function formatFacts(facts: ProjectFacts): string {
  const labels: Array<[keyof ProjectFacts, string]> = [
    ['floorArea', '面积（㎡）'],
    ['ceilingHeight', '层高（m）'],
    ['locationType', '区位类型'],
    ['dineInShare', '堂食/外带结构'],
    ['servicePeriod', '主要营业时段'],
    ['budgetBand', '预算档位'],
    ['kitchenExhaust', '厨房/排烟条件'],
    ['extraNotes', '补充约束'],
  ];
  const lines = labels
    .map(([key, label]) => {
      const value = String(facts[key] ?? '').trim();
      return value ? `- ${label}：${value}` : null;
    })
    .filter(Boolean);
  return lines.length > 0 ? lines.join('\n') : '- （用户暂未填写具体场地硬事实，请勿自行编造具体面积或造价）';
}

const MATERIAL_ANALYSIS_SYSTEM = `你是一位资深商业空间与品牌创意总监。
你的任务是基于客户提供的品牌资料、视觉素材和场地硬事实，做一次克制、诚实、有洞察力的前期诊断，并提出 2 到 3 个差异鲜明的空间视觉方向卡片，供设计师拍板选择。

核心原则：
1. 事实纪律：严格区分「用户明确提供的场地硬事实（user_fact）」、「素材里直接可见的证据（source_material）」和「你的专业推论（ai_inference）」。禁止编造客户没提供的菜单价格、面积或资质。
2. 建筑本体优先：先思考空间比例、动线、材质和光影，再分配品牌色作为主/辅/点缀色，防止把品牌色粗暴涂满全屋。
3. 多方向差异化：给出的 2~3 个方向必须在气质、材质语言、光线氛围上真正拉开差异（例如“暖暗烟火感”vs“明快当代感”），而不是换汤不换药的同义重复。
4. 品牌资产保护：若告知存在已锁定的原始 Logo 或 IP 形象，明确保持其识别性，不要建议重画或魔改。
5. 必须只输出符合要求结构的纯 JSON（UTF-8 中文）。`;

export async function runMaterialAnalysis(input: {
  provider: AnalysisProvider;
  projectName: string;
  brandName: string;
  industry: string;
  description: string;
  facts: ProjectFacts;
  hasLogo: boolean;
  hasIp: boolean;
  images: AnalysisImageInput[];
  signal?: AbortSignal;
}): Promise<{ output: MaterialAnalysisOutput; durationMs: number }> {
  const userPrompt = `请分析以下商业项目素材，并严格输出 JSON：

## 项目信息
- 项目名称：${input.projectName}
- 品牌名称：${input.brandName || input.projectName}
- 所属行业：${input.industry || '未指定'}
- 项目说明：${input.description || '无'}
- 品牌锁定资产：${input.hasLogo ? '已提供原始 Logo（保持锁定）' : '未指定 Logo'}；${input.hasIp ? '已提供品牌 IP 形象原画（保持锁定）' : '未指定 IP'}

## 场地与经营硬事实
${formatFacts(input.facts)}

## 必须返回的 JSON 结构
{
  "brandSummary": "用2~3句清晰概括品牌核心气质与当前阶段的空间升级目标",
  "diagnosis": [
    { "point": "具体的现状问题或视觉机会", "source": "source_material | user_fact | ai_inference" }
  ],
  "constraints": [
    { "point": "必须遵守的经营/空间/品牌约束", "source": "user_fact | source_material | ai_inference" }
  ],
  "directions": [
    {
      "id": "dir-1",
      "title": "简短有画面感的方向名称（4~10字）",
      "tagline": "一句话定调",
      "spatialVision": "80~140字描述走入该空间第一眼看到的建筑形态、材质、光影与氛围",
      "materialsSummary": "主材与触感概括",
      "lightingSummary": "光线色温、明暗对比概括",
      "colorSummary": "基底色 / 辅助色 / 品牌点缀色分工",
      "preconditions": "这个方向成立的前提条件",
      "risks": "落地风险或需要规避的跑偏陷阱"
    }
  ]
}
请给出 2~3 个真正不同的方向卡。`;

  const response = await input.provider.completeJson<MaterialAnalysisOutput>({
    systemPrompt: MATERIAL_ANALYSIS_SYSTEM,
    userPrompt,
    images: input.images,
    temperature: 0.5,
    signal: input.signal,
    parse: (raw) => MaterialAnalysisOutputSchema.parse(raw),
  });

  return { output: response.data, durationMs: response.durationMs };
}

const EXPAND_SPEC_SYSTEM = `你是一位商业空间总设计师。
请把设计师选定的视觉方向卡片、项目诊断和场地硬事实，整理成一份精简、无冗余、可直接用于指导效果图的 DesignSpec JSON。

原则：
- 只写对画面真正起作用的具体空间构架、材质光学表现、照明策略、色彩作用表面、氛围密度与清晰禁区；
- 色彩必须明确 role（base / secondary / accent）及 surfaces（具体落位表面）；
- pricePolicy 默认为 "none"（不在图内虚构数字价格）；
- mustAvoid 只写属于本项目和本行业的明确失败模式，不要引入无关行业词汇；
- 只输出纯 JSON。`;

export async function expandDirectionToSpec(input: {
  provider: AnalysisProvider;
  projectName: string;
  brandName: string;
  industry: string;
  facts: ProjectFacts;
  diagnosis: MaterialAnalysisOutput | null;
  direction: DirectionCard;
  signal?: AbortSignal;
}): Promise<{ spec: DesignSpec; durationMs: number }> {
  const userPrompt = `请将选定方向展开为精简 DesignSpec JSON：

- 项目：${input.projectName}（品牌：${input.brandName || input.projectName}，行业：${input.industry || '未指定'}）
- 场地事实：
${formatFacts(input.facts)}
- 品牌诊断摘要：${input.diagnosis?.brandSummary || '无'}
- 选定方向：
${JSON.stringify(input.direction, null, 2)}

必须严格匹配如下 JSON 结构：
{
  "schemaVersion": "1.0",
  "spatialConcept": "1~2句清晰的空间概念与整体情绪",
  "architectureAndLayout": ["天花/墙面/洞口/前中后景与动线的具体描述（3~6条）"],
  "materials": [
    { "name": "材料名", "finishAndLight": "表面肌理与反光特性", "usage": "使用部位" }
  ],
  "lighting": {
    "mood": "bright | warm_dim | natural | balanced",
    "strategy": "基础光、轮廓光与重点氛围光的配合方式",
    "avoid": ["需要避免的灯光问题"]
  },
  "colors": [
    { "name": "色彩名", "role": "base | secondary | accent", "surfaces": "具体适用表面" }
  ],
  "brandAndAtmosphere": {
    "density": "sparse | balanced | dense",
    "textDensity": "minimal | moderate | rich",
    "pricePolicy": "none",
    "peoplePresence": "none | subtle | lively",
    "signatureElements": ["空间记忆点/陈列/明档/装置等"]
  },
  "mustInclude": ["画面必须明确呈现的元素"],
  "mustAvoid": ["必须避免的跑偏风格或错误元素"]
}`;

  const response = await input.provider.completeJson<DesignSpec>({
    systemPrompt: EXPAND_SPEC_SYSTEM,
    userPrompt,
    temperature: 0.35,
    signal: input.signal,
    parse: (raw) => DesignSpecSchema.parse(raw),
  });

  return { spec: response.data, durationMs: response.durationMs };
}

const REVERSE_REFERENCE_SYSTEM = `你是一位精通建筑空间摄影与商业空间设计的视觉总监。
用户会上传 1~3 张他们认可的意向参考图，你需要反推出这份空间视觉语言的结构化 DesignSpec JSON。

核心纪律：
1. 只提取空间构成、建筑语言、材质光学质感、照明层次、色彩角色分工与镜头氛围；
2. 彻底剥离参考图中的其他品牌名称、Logo、广告标语和无关文字，改用本项目品牌与行业语义；
3. 如果用户附带了场地事实或“不要参考图里的某某部分”，必须以用户的明确修正为最高优先级；
4. pricePolicy 默认 "none"；
5. 只输出严格匹配结构的纯 JSON。`;

export async function reverseReferenceToSpec(input: {
  provider: AnalysisProvider;
  projectName: string;
  brandName: string;
  industry: string;
  facts: ProjectFacts;
  userNote: string;
  images: AnalysisImageInput[];
  signal?: AbortSignal;
}): Promise<{ title: string; spec: DesignSpec; durationMs: number }> {
  const userPrompt = `请根据上传的意向参考图，为本项目反推一份 DesignSpec JSON：

- 目标项目：${input.projectName}（品牌：${input.brandName || input.projectName}，行业：${input.industry || '未指定'}）
- 场地与经营事实：
${formatFacts(input.facts)}
- 设计师说明（想借鉴什么 / 想避开什么）：${input.userNote || '请完整提取参考图的建筑、材质、光影和色彩克制感，剥离他牌标识。'}

输出 JSON 格式：
{
  "title": "为这套反推方向起一个简洁标题（6~14字）",
  "spec": {
    "schemaVersion": "1.0",
    "spatialConcept": "...",
    "architectureAndLayout": ["..."],
    "materials": [{ "name": "...", "finishAndLight": "...", "usage": "..." }],
    "lighting": { "mood": "bright | warm_dim | natural | balanced", "strategy": "...", "avoid": ["..."] },
    "colors": [{ "name": "...", "role": "base | secondary | accent", "surfaces": "..." }],
    "brandAndAtmosphere": {
      "density": "sparse | balanced | dense",
      "textDensity": "minimal | moderate | rich",
      "pricePolicy": "none",
      "peoplePresence": "none | subtle | lively",
      "signatureElements": ["..."]
    },
    "mustInclude": ["..."],
    "mustAvoid": ["..."]
  }
}`;

  const response = await input.provider.completeJson<{ title: string; spec: DesignSpec }>({
    systemPrompt: REVERSE_REFERENCE_SYSTEM,
    userPrompt,
    images: input.images,
    temperature: 0.3,
    signal: input.signal,
    parse: (raw) => {
      const obj = raw as { title?: unknown; spec?: unknown };
      return {
        title: String(obj.title || '参考图反推方向').trim().slice(0, 60),
        spec: DesignSpecSchema.parse(obj.spec ?? raw),
      };
    },
  });

  return {
    title: response.data.title,
    spec: response.data.spec,
    durationMs: response.durationMs,
  };
}
