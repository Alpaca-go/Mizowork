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

const MATERIAL_ANALYSIS_SYSTEM = `你是一位具备国际一线商业空间与品牌设计水准的创意总监。
你的任务是基于客户提供的品牌 VI 资料、视觉素材和场地硬事实，做一次克制、诚实、有审美品位的前期诊断，并提出 2 到 3 个真正契合该品牌基因的差异化空间视觉方向卡。

通用设计公理（适用于任何商业业态，严禁套用模板化网红风格）：
1. 事实纪律与 VI 提取：
   - 严格区分「用户明确提供的场地硬事实（user_fact）」、「素材里直接可见的证据（source_material）」和「专业推论（ai_inference）」，禁止编造菜单价格、面积或资质。
   - 准确提取素材中可见的品牌文字与符号资产：英文名（englishName）、标语（slogan）、核心图腾（motif），以及该业态克制自然的功能导视词。
2. 审美与色彩基因严格忠于品牌自身：
   - 空间的色彩纯度、材质精细度与光影气质必须直接从该品牌的 VI 与行业定位生长出来，绝不强行套用无关的“万能网红模板”（例如不要把精致通透的品牌做成粗野侘寂风，也不要把烟火气街边小馆做成冷清展厅）。
   - 材质精细度必须匹配品牌档次：精致高定/美学/精品类空间强调细腻克制的工艺肌理、流畅无生硬边框的建筑面与通透光感；市井/自然/工业类空间则可采用粗粝、原始或重质感的材料。
3. 建筑转译优先，拒绝字面化贴图与廉价空壳：
   - 绝不把品牌图腾生硬贴成平顶发光灯片或地面激光线，而是转化为优雅的建筑几何语言、空间比例、克制的发光介质或精致艺术装置。
   - 严格区分「公共体验/接待空间」与「纯功能操作间」，确保每个方向都有完整的建筑层次、光影氛围与功能陈设，杜绝空洞毛坯或冷冰冰的办公室玻璃隔断感。
4. 品牌资产保护：若告知已锁定原始 Logo 或 IP 形象，明确保持其识别性，绝不重画或魔改。
5. 只输出严格符合结构的纯 JSON（UTF-8 中文）。`;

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
  "brandSummary": "用2~3句清晰概括品牌核心气质、视觉符号与空间升级目标",
  "brandCopy": {
    "englishName": "从素材直接识别到的英文品牌名（没有则留空）",
    "slogan": "从素材直接识别到的品牌标语（没有则留空）",
    "motif": "核心品牌视觉图腾或意象",
    "wayfindingTerms": ["符合该业态的克制功能导视词（没有可留空数组）"]
  },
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
      "spatialVision": "100~150字清晰描述走入该空间第一眼看到的建筑形态、色彩纯度、材质精细度、光影气质与核心陈设",
      "materialsSummary": "与品牌档次高度契合的主材与表面质感概括",
      "lightingSummary": "与该空间气质匹配的色温、明暗层次与品牌色光影角色",
      "colorSummary": "基底色 / 辅助色 / 品牌点缀色分工与载体",
      "preconditions": "这个方向成立的前提条件",
      "risks": "落地风险或需要规避的跑偏陷阱"
    }
  ]
}
请给出 2~3 个气质拉开差异、且均高度统一高级的空间方向卡。`;

  const response = await input.provider.completeJson<MaterialAnalysisOutput>({
    systemPrompt: MATERIAL_ANALYSIS_SYSTEM,
    userPrompt,
    images: input.images,
    temperature: 0.45,
    signal: input.signal,
    parse: (raw) => MaterialAnalysisOutputSchema.parse(raw),
  });

  return { output: response.data, durationMs: response.durationMs };
}

const EXPAND_SPEC_SYSTEM = `你是一位商业空间总设计师。
请把设计师选定的视觉方向卡、完整诊断、VI 品牌文字资产与场地硬事实，整理成一份精炼、高度统一、可直接指导商业建筑表现级效果图的 DesignSpec JSON。

通用设计规范：
1. 高度克制与风格统一（少即是多，拒绝元素打架）：
   - 全空间严格围绕「1 个主视觉中心（主体台面/主场景 + 浑然一体的品牌主背景墙）+ 1 个配套功能区 + 1 处清晰的空间纵深（门洞/走廊/壁龛/入口景深）」展开，所有材质、色相与家具严格服从同一套品牌色系，严禁混入与品牌气质冲突的杂色、笨重边框或突兀绿植。
2. 材质精细度匹配品牌气质（materials）：
   - 给出 3~4 组彼此和谐且有反光层次的主材（哑光墙面、主台面/立面的精致或契合业态的肌理、地面柔和倒影、软装/发光艺术介质），确保触感精细度完全匹配该品牌定位，不强行引入粗野毛石或违和重金属。
3. 家具与陈设简洁考究（furnitureAndStaging）：
   - 只写真正服务于该业态且色彩材质统一的 3~4 组核心陈设（含克制的日常运营细节与 1 件点睛主题艺术装置/花艺），绝不堆砌过多互抢焦点的杂物。
4. 照明基调精准匹配（lighting）：
   - 仅当方案本身是暗调餐饮/夜间酒馆/深色私密空间时才用 "warm_dim"；明亮通透的接待大厅、精品美学、零售空间应使用 "bright" 或 "balanced"，通过干净柔顺的建筑间接全局光与克制的品牌氛围光塑造空间层次，避免生硬日光切影或灰脏暗角。
5. 精炼禁区（mustAvoid）：只写 4~6 条真正针对本项目的失败模式，不写反噬空间质感的禁词。
6. pricePolicy 默认为 "none"，只输出纯 JSON。`;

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
  const diagnosisNotes = input.diagnosis?.diagnosis?.length
    ? input.diagnosis.diagnosis.map((d) => `- [${d.source}] ${d.point}`).join('\n')
    : '- 无';
  const constraintNotes = input.diagnosis?.constraints?.length
    ? input.diagnosis.constraints.map((c) => `- [${c.source}] ${c.point}`).join('\n')
    : '- 无';
  const brandCopyBlock = input.diagnosis?.brandCopy
    ? JSON.stringify(input.diagnosis.brandCopy, null, 2)
    : '无';

  const userPrompt = `请将选定方向展开为精炼、风格高度统一的 DesignSpec JSON：

- 项目：${input.projectName}（品牌：${input.brandName || input.projectName}，行业：${input.industry || '未指定'}）
- 场地事实：
${formatFacts(input.facts)}
- 品牌诊断摘要：${input.diagnosis?.brandSummary || '无'}
- 关键视觉诊断：
${diagnosisNotes}
- 项目约束：
${constraintNotes}
- 从 VI 素材提取的品牌文字与图腾：
${brandCopyBlock}
- 选定方向：
${JSON.stringify(input.direction, null, 2)}

必须严格匹配如下 JSON 结构：
{
  "schemaVersion": "1.0",
  "spatialConcept": "1~2句清晰的空间概念、色彩纯度与整体情绪",
  "architecturalForm": ["天花舒展曲线/结构、主墙无缝造型、门洞/壁龛/走廊纵深等核心建筑形体（3~4条，轻盈统一）"],
  "architectureAndLayout": ["主视觉中心、配套功能区与空间纵深的构图关系（2~4条）"],
  "furnitureAndStaging": ["风格高度统一的 3~4 组核心家具、运营陈设与 1 件点睛艺术装置/花艺（克制不堆砌）"],
  "materials": [
    { "name": "材料名", "finishAndLight": "与品牌档次匹配的细腻肌理与反光表现", "usage": "使用部位" }
  ],
  "lighting": {
    "mood": "bright | warm_dim | natural | balanced",
    "strategy": "干净柔顺的全局间接照明、重点洗墙光与克制品牌氛围光的配合方式",
    "avoid": ["2~4条具体灯光败笔"]
  },
  "colors": [
    { "name": "色彩名", "role": "base | secondary | accent", "surfaces": "具体适用表面" }
  ],
  "brandAndAtmosphere": {
    "density": "sparse | balanced | dense",
    "textDensity": "minimal | moderate | rich",
    "pricePolicy": "none",
    "peoplePresence": "none | subtle | lively",
    "signatureElements": ["2~3个高度统一的标志性空间视觉元素"]
  },
  "brandCopy": {
    "englishName": "从素材继承的英文品牌名（无则留空）",
    "slogan": "从素材继承的品牌标语（无则留空，建议保留简洁中文主标语）",
    "motif": "核心视觉图腾",
    "wayfindingTerms": ["克制的功能导视短词"]
  },
  "mustInclude": ["3~5条画面必须明确呈现的核心空间锚点"],
  "mustAvoid": ["4~6条精准跑偏模式"]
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

const REVERSE_REFERENCE_SYSTEM = `你是一位精通商业建筑可视化与空间设计的视觉总监。
用户会上传 1~3 张他们认可的意向参考图，你需要反推出这份空间视觉语言的结构化 DesignSpec JSON，精准捕捉它的色彩纯度、材质精细度、建筑曲线与光影质感。

核心纪律：
1. 提取参考图的建筑形体语言、色彩比例与色相纯度、材质精细度与反光对比、柔顺光影层次及核心功能陈设；
2. 彻底剥离参考图中的其他品牌名称、Logo、广告标语和无关文字，改用本项目品牌与行业语义；
3. 如果用户附带了场地事实或明确修正要求，以用户要求为最高优先级；
4. pricePolicy 默认 "none"；mustAvoid 保持精炼（4~6 条）；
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
  const userPrompt = `请根据上传的意向参考图，为本项目反推一份精炼统一的 DesignSpec JSON：

- 目标项目：${input.projectName}（品牌：${input.brandName || input.projectName}，行业：${input.industry || '未指定'}）
- 场地与经营事实：
${formatFacts(input.facts)}
- 设计师说明（想借鉴什么 / 想避开什么）：${input.userNote || '请完整提取参考图的色彩纯度、材质精细度、建筑曲线、光影氛围与空间层次，剥离他牌标识。'}

输出 JSON 格式：
{
  "title": "为这套反推方向起一个简洁标题（6~14字）",
  "spec": {
    "schemaVersion": "1.0",
    "spatialConcept": "...",
    "architecturalForm": ["..."],
    "architectureAndLayout": ["..."],
    "furnitureAndStaging": ["..."],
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
    "brandCopy": { "englishName": "", "slogan": "", "motif": "", "wayfindingTerms": [] },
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
