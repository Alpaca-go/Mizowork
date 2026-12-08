# Mizowork（妙作）详细开发文档

- **项目名称**：`Mizowork`（中文副名：妙作 — 品牌视觉分析与受控生图工作台）
- **项目目录**：`D:\Mizowork`
- **文档版本**：`v1.0`
- **编制日期**：`2026-12-08`
- **当前阶段范围**：**仅聚焦第一大核心功能「视觉分析与受控生图」**；「创意策划」与「视觉迁移」作为后续阶段目标记录在 §10，现阶段不提前编写其业务代码。

---

## 1. 背景、定位与设计哲学

### 1.1 为什么要重起新项目

上一代项目在真实商业案例（餐饮、IP 连锁、高端医美）中沉淀出了极有价值的业务认知，但也积累了过重的架构与治理负担：

- 双轨拷贝式隔离（270 文件的独立包 + 外围 500+ 文件的共享包）导致平行维护债务；
- 9,000 字符的 14 区块规则拼接编译器把大量程序审计元数据（`proposal_only`、`area ratio: unknown`、`block ownership`）直接喂给生图模型，反而稀释了视觉表现力；
- 单次盲猜唯一方向 + 十几栏强校验表单，把工具做成了“工程师调试台”而非“设计师工作台”；
- 在核心出图质量尚未稳定验收前引入了 15+ 治理门禁和 589 行 SHA-256 文件锁，拖慢迭代速度。

**Mizowork 的核心目标**：保留上一代项目经真金白银验证的设计规律，扔掉所有过早官僚化与历史包袱，用 **不到 80 个核心文件** 构建一个**出图上限更高、交互更轻、代码极易维护**的新一代工作台。

### 1.2 资产分拣清单：明确“继承”与“废弃”

| 维度 | 坚决继承（保留精华） | 坚决废弃（扔掉包袱） |
|---|---|---|
| **事实与边界** | 区分客户硬事实 / 场地约束 / 人工确认 / AI 提案；价格默认不出数字（Policy A） | 把程序元数据、未知比例声明、审计标签直接拼进生图 Prompt |
| **资产管理** | 原始 Logo / 品牌 IP 原画与分析素材分离，不污染分析、不触发重跑；保留 `IP + Logo` 双参考路由 | 混杂的隐式参考规则、相互打架的新旧 UI 提示文案 |
| **空间方法论** | 建筑与空间本体优先，色彩按主/辅/点缀与作用载体分离，防止品牌色铺满全屋 | 跨行业硬编码负向词污染（如全局写死 `AI clinic`）、僵硬的 14 区块固定模板 |
| **方向探索** | 尊重设计师拍板权，把“参考图反推”与“多方向筛选”作为起点 | 强制分析阶段“一次猜中唯一方向”、禁止提供多方向备选 |
| **质量观** | **人工看图验收是唯一质量真理**；记录结构化通过/否决原因与历史对比 | 过度迷信自动校验 `passed`；589 行 SHA-256 文件锁与 15 个互相缠绕的治理门禁 |
| **技术形态** | 本地优先 Web + Node（无 Electron，支持本机零配置与可选 LAN 共享） | 16 个 workspaces 包、273 个 RPC 通道、64 MiB Base64 JSON 传大文件、35 个 `useState` 上帝组件 |

---

## 2. 产品核心闭环（Phase 1 唯一聚焦范围）

Mizowork Phase 1 围绕一条清晰、流畅、低阻力的工作流展开：

```mermaid
flowchart LR
  A["1. 项目建档与资产槽\n(分析素材 / 场地事实 / Logo / IP 原画)"] --> B1["2A. 多模态分析\n1 份事实诊断 + 2~3 张视觉方向卡"]
  A --> B2["2B. 参考图反推\n上传 1~3 张意向图直接提取方向"]
  B1 --> C["3. Design Spec\n精简结构化设计规格\n(人看 / 程序做事实护栏)"]
  B2 --> C
  C --> D["4. Prompt Director\nLLM 视觉蒸馏层\n(800~1500 字纯视觉导演词\n透明可编辑)"]
  E["内置参考图集 / 风格锚点\n(点选注入，不手工翻文档)"] -.-> D
  D --> F["5. 受控生图\n(纯文生图 / 空间参考 / 品牌 IP+Logo 参考)"]
  F --> G["6. 画布对比与人工验收\n(并排对比 / 通过或 5 类否决标签)"]
  G -->|"验收通过：一键沉淀"| E
  G -->|"需要微调：局部改词或局部重绘"| D
```

### 关键体验原则（面向真实设计师）

1. **双入口平等**：
   - 有完整品牌资料/现状照 → 走 **2A 多模态分析**，先看诊断和 2–3 个轻量方向卡，选中 1 个再展开细节；
   - 客户或设计师已有明确意向图（如九州美学案例）→ 走 **2B 参考图反推**，直接从图提取 `Design Spec`，删改忌讳项即可开画。
2. **界面零研发黑话**：全站禁用“任务书”“反漂移信号”“独立配置”“编译契约”“vNext”等工程术语；统一使用设计师语言（项目资料、品牌资产、空间方向、导演提示词、参考槽位、版本对比、定稿入库）。
3. **透明可控**：Prompt Director 生成的最终生图提示词直接可见、可直接手改、可一句话让 AI 局部调整，告别黑盒拼接。

---

## 3. 系统架构与目录结构

### 3.1 技术栈选型

| 层级 | 选型 | 理由 |
|---|---|---|
| **Runtime** | Node.js >= 22 + TypeScript (`strict: true`) | 原生 ESM、稳定、零历史兼容负担 |
| **后端框架** | `Hono` 或 `Fastify` + `@fastify/multipart`（或 Hono 原生 `parseBody`） | 轻量、标准 REST、原生流式文件上传与静态图片输出，告别 64 MiB Base64 JSON |
| **数据存储** | `SQLite`（`better-sqlite3` 或 Node 22 内置 `node:sqlite`）+ 本地文件目录 | 彻底告别满地 `project.json` 扫描与并发写锁；支持快速检索、版本历史、图集筛选与一键备份 |
| **图像处理** | `sharp`（锁定明确版本） | 缩略图、Contact Sheet 拼图、EXIF/尺寸读取、格式校验 |
| **前端框架** | React 19 + Vite + TypeScript + Tailwind CSS | 开发效率高、样式干净可控 |
| **前端状态** | `@tanstack/react-query`（服务端状态）+ `zustand`（画布/编辑态） | 杜绝单组件 35 个 `useState` 的失控状态 |
| **测试框架** | `vitest`（或 `node --test` + `tsx`） | 快速、原生 TS 支持 |

### 3.2 极简三目录单仓结构（目标核心源码 < 80 文件）

不再拆分 16 个内部包，也不设“双轨隔离”，保持单一清晰内核：

```text
D:\Mizowork\
├── package.json                  # 单根配置与常用脚本（dev / build / test / typecheck / lan）
├── tsconfig.json                 # 严格 TypeScript 配置
├── README.md
├── DEVELOPMENT_DOC.md            # 本文档
├── core/                         # 纯领域内核（零 HTTP、零 React、零框架耦合，可独立测试）
│   ├── types/                    # 核心领域类型（Project / Asset / DesignSpec / Generation / Acceptance / Atlas）
│   ├── intake/                   # 素材盘点、PDF/图片预处理、Contact Sheet 生成、MIME 文件签名校验
│   ├── analysis/                 # 多模态项目诊断 + 多方向提案 + 参考图反推方向
│   ├── director/                 # 核心创新：DesignSpec → 纯视觉导演提示词蒸馏器 + 风格锚点 + 事实护栏检查
│   ├── providers/                # 统一 AnalysisProvider & ImageProvider 接口（Volcengine / Qwen / OpenAI / Gemini）
│   └── evaluation/               # 运行快照打包、验收统计、离线对比工具
├── server/                       # Node 本地 Web 宿主
│   ├── index.ts                  # 启动入口（本机 127.0.0.1 / LAN 0.0.0.0）
│   ├── db/                       # SQLite 初始化、Schema 迁移、Repository 层
│   ├── storage/                  # 本地项目文件与图集目录管理（防路径穿越、原子写入）
│   ├── security/                 # LAN Bearer Token（timingSafeEqual）+ 凭据存储（环境变量 / OS DPAPI）
│   ├── routes/                   # 模块化 REST API（projects / assets / analysis / generations / atlas / settings / files）
│   └── sse.ts                    # 轻量 SSE 进度广播（分析进度 / 生图状态）
├── web/                          # React 19 设计师工作台
│   ├── index.html
│   └── src/
│       ├── api/                  # 类型安全的 REST & SSE 客户端
│       ├── store/                # Zustand 轻量 UI 状态
│       ├── components/           # 通用基础 UI 原语
│       └── features/
│           ├── projects/         # 项目列表、建档、场地硬事实与分类资产槽（素材/Logo/IP）
│           ├── direction/        # 诊断报告、2~3 方向卡、参考图反推、精简 Design Spec 编辑器
│           ├── studio/           # 导演提示词区、3 个参考图槽位、比例/镜头、生图画布、并排对比与人工验收
│           ├── atlas/            # 内置参考图集与已验收案例库（拖拽建卡、筛选、一键注入生图）
│           └── settings/         # 单一模型与 Provider 配置中心（分析模型 + 生图模型）
└── tests/                        # 精简高价值测试套件
    ├── core/                     # Spec 校验、Director 蒸馏契约、Provider 协议与错误分类、文件签名校验
    └── smoke/                    # 1 条离线端到端 Smoke（启动服务 + Mock Provider 走通完整闭环）
```

### 3.3 本地用户数据目录布局（与代码仓库完全解耦）

默认存储于 `%APPDATA%\mizowork\`（Windows）或 `~/Library/Application Support/mizowork/`（macOS），支持 `MIZOWORK_DATA_DIR` 覆盖：

```text
%APPDATA%\mizowork\
├── mizowork.db                  # SQLite 主数据库（索引、Spec、运行历史、验收、图集元数据）
├── credentials.enc               # 加密凭据（Windows 优先 DPAPI 保护；环境变量优先）
├── lan-token                     # 仅 LAN 模式自动生成（64 位随机 hex）
├── projects/
│   └── <project-id>/
│       ├── assets/               # 原始上传文件（按 asset-id 存储，保留原始文件名在 DB）
│       ├── prepared/             # 缩略图 / Contact Sheet / PDF 渲染页
│       └── generations/
│           └── <gen-id>/
│               ├── output.png    # 生成原图
│               ├── thumb.webp    # 预览缩略图
│               └── snapshot.json # 当次运行的不可变完整证据快照（Spec + Prompt + 参考图 SHA-256 + 参数）
└── atlas/
    └── <atlas-id>/
        └── images/               # 参考图集与已验收沉淀案例图片
```

---

## 4. 核心数据模型（SQLite Schema）

> 设计原则：**数据库存结构化事实与关系，磁盘存二进制大文件，每次生成额外落一份不可变 `snapshot.json` 作为证据备份。**

### 4.1 核心数据表定义

```sql
-- 1. 项目表
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand_name TEXT NOT NULL DEFAULT '',
  industry TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  -- 经营与场地硬事实（JSON：floorArea, ceilingHeight, locationType, dineInShare, servicePeriod, budgetBand, kitchenExhaust）
  facts_json TEXT NOT NULL DEFAULT '{}',
  active_spec_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 2. 资产表（分析素材与品牌资产明确按 role 分离）
CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  -- 'analysis_source' | 'brand_logo' | 'brand_ip' | 'space_reference'
  role TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  sha256 TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 3. 分析与方向提案表（支持多方向选择 & 参考图反推）
CREATE TABLE analyses (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  -- 'material_analysis' | 'reference_reverse'
  mode TEXT NOT NULL,
  status TEXT NOT NULL, -- 'running' | 'completed' | 'failed' | 'cancelled'
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_fingerprint TEXT NOT NULL,
  -- 事实诊断与问题拆解（Markdown / JSON，带来源标注）
  diagnosis_json TEXT,
  -- 2~3 张轻量视觉方向卡（JSON 数组）
  directions_json TEXT,
  selected_direction_id TEXT,
  duration_ms INTEGER,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 4. 结构化设计规格表（版本化，供人编辑和程序做事实护栏）
CREATE TABLE design_specs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_analysis_id TEXT REFERENCES analyses(id) ON DELETE SET NULL,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  -- 精简核心设计字段（见 §5.2 TypeScript 接口定义）
  spec_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 5. 生图运行表（记录完整输入、蒸馏提示词、用户编辑词、参考图与输出）
CREATE TABLE generations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  spec_id TEXT REFERENCES design_specs(id) ON DELETE SET NULL,
  parent_generation_id TEXT REFERENCES generations(id) ON DELETE SET NULL,
  status TEXT NOT NULL, -- 'compiling' | 'generating' | 'succeeded' | 'failed' | 'cancelled'
  route TEXT NOT NULL,  -- 'text_only' | 'space_reference' | 'brand_reference' | 'inpaint_edit'
  scene_type TEXT NOT NULL,
  shot_type TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL,
  logo_mode TEXT NOT NULL, -- 'in_image' | 'reserved' | 'none'
  price_policy TEXT NOT NULL DEFAULT 'none', -- 'none' | 'real_menu' | 'placeholder'
  -- Prompt Director 蒸馏稿 & 用户微调后的最终发送稿
  director_prompt TEXT NOT NULL,
  final_prompt TEXT NOT NULL,
  negative_prompt TEXT NOT NULL DEFAULT '',
  -- 实际发送给模型的参考图清单（JSON：[{assetId, role, sha256, order}]）
  references_json TEXT NOT NULL DEFAULT '[]',
  -- 使用的参考图集/知识条目 ID
  atlas_ids_json TEXT NOT NULL DEFAULT '[]',
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  output_path TEXT,
  thumb_path TEXT,
  output_sha256 TEXT,
  width INTEGER,
  height INTEGER,
  duration_ms INTEGER,
  error_message TEXT,
  created_at TEXT NOT NULL
);

-- 6. 人工验收记录表（唯一质量结论来源）
CREATE TABLE acceptances (
  id TEXT PRIMARY KEY,
  generation_id TEXT NOT NULL UNIQUE REFERENCES generations(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  decision TEXT NOT NULL, -- 'accepted' | 'rejected'
  -- 否决标签数组：fabricated_info | reference_ignored | brand_asset_wrong | space_implausible | atmosphere_off
  reasons_json TEXT NOT NULL DEFAULT '[]',
  note TEXT NOT NULL DEFAULT '',
  promoted_atlas_id TEXT REFERENCES atlas_items(id) ON DELETE SET NULL,
  decided_at TEXT NOT NULL
);

-- 7. 参考图集与已验收案例库（统一管理，可按行业/标签/氛围检索与点选注入）
CREATE TABLE atlas_items (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  -- 'reference_atlas'（外部收集图集）| 'accepted_case'（本项目已验收沉淀案例）
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  industry TEXT NOT NULL DEFAULT '',
  style_tags_json TEXT NOT NULL DEFAULT '[]',
  -- 精炼可复用视觉语言：喜欢的三点 / 成立前提 / 禁用边界
  likes TEXT NOT NULL DEFAULT '',
  preconditions TEXT NOT NULL DEFAULT '',
  avoid_boundaries TEXT NOT NULL DEFAULT '',
  source_generation_id TEXT REFERENCES generations(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE atlas_images (
  id TEXT PRIMARY KEY,
  atlas_id TEXT NOT NULL REFERENCES atlas_items(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- 8. 单一模型配置中心
CREATE TABLE model_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  purpose TEXT NOT NULL, -- 'analysis' | 'image_generation'
  provider TEXT NOT NULL, -- 'volcengine' | 'dashscope' | 'openai' | 'google' | 'openai_compatible'
  protocol TEXT NOT NULL, -- 'openai-chat-multimodal' | 'seedream-image' | 'openai-image' | 'gemini-image'
  model_id TEXT NOT NULL,
  base_url TEXT NOT NULL,
  max_references INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

---

## 5. AI 核心链路与 Prompt Director 设计（核心竞争力）

### 5.1 两大上游入口：让方向在生图前就对齐

#### 入口 A：素材多模态分析（Material Analysis）
1. **输入准备**：仅读取 `role = 'analysis_source'` 的素材（图片超 6 张自动用 `sharp` 合成清晰 Contact Sheet，PDF 转高可读页面图）+ 项目名称/行业 + `facts_json`（场地硬事实）。**品牌 Logo/IP 原画不强行混入分析，只告知模型“已锁定原始 Logo / IP，不可重设计”。**
2. **输出结构（严格 JSON，单次调用完成）**：
   - `diagnosis`：品牌定位理解、现有视觉资产诊断、与场地硬事实的约束分析（每条带 `source: 'user_fact' | 'source_material' | 'ai_inference'`）。
   - `directions`：**2–3 张差异化空间视觉方向卡**（例如餐饮项目可给出“社区烟火暖暗方向” vs “现代明快效率方向” vs “地域材质升级方向”），每张卡包含：
     - 标题 & 一句话气质定位
     - 核心空间意象（80–120 字）
     - 主材 / 光照 / 色彩分工摘要
     - 适用前提 & 风险提示
3. **设计师动作**：点选 1 张方向卡（或混合微调）→ 系统自动展开生成初版 `DesignSpec`。

#### 入口 B：参考图反推方向（Reference Reverse — 一等入口）
1. **场景**：设计师已有心仪的参考图（或客户发来“我就想要这种感觉”的图）。
2. **输入**：1–3 张参考图 + 本项目基础信息与场地硬事实 + 一句话说明（“参考它的哪些部分，不要哪些部分”）。
3. **输出**：多模态模型直接反推结构化 `DesignSpec`（空间架构语汇、材质光学表现、照明策略、色彩比例分工、镜头与景深、避免项清单），并明确剥离原图里的他牌 Logo、文字与无关道具。
4. **设计师动作**：核对/删改后直接进入生图工作台。

### 5.2 精简结构化 `DesignSpec`（IR 层）

告别旧项目十几栏复杂校验表单，只保留真正决定空间画面的 **7 个高信噪比维度**：

```typescript
export interface DesignSpec {
  schemaVersion: '1.0';
  spatialConcept: string;        // 一段清晰的空间整体定位与氛围描述
  architectureAndLayout: string[]; // 天花、墙面、洞口、前中后景区域关系、人流动线
  materials: Array<{
    name: string;                // 如：浅米白凹凸肌理石材、红砖旧木
    finishAndLight: string;      // 哑光/柔光反射/肌理表现
    usage: string;               // 适用部位（前台立面、地面、主墙等）
  }>;
  lighting: {
    mood: 'bright' | 'warm_dim' | 'natural' | 'balanced';
    strategy: string;            // 基础光、轮廓灯带、重点氛围光
    avoid: string[];             // 如：冷白光、过曝、高饱和霓虹紫
  };
  colors: Array<{
    name: string;
    role: 'base' | 'secondary' | 'accent'; // 基底色 / 辅助色 / 点缀色
    surfaces: string;            // 明确作用载体（防止品牌色铺满全屋）
  }>;
  brandAndAtmosphere: {
    density: 'sparse' | 'balanced' | 'dense';
    textDensity: 'minimal' | 'moderate' | 'rich';
    pricePolicy: 'none' | 'real_menu' | 'placeholder';
    peoplePresence: 'none' | 'subtle' | 'lively';
    signatureElements: string[]; // 品牌记忆点（装置、明档、IP 落位等）
  };
  mustInclude: string[];
  mustAvoid: string[];           // 项目级硬禁区（不混入其他行业词！）
}
```

### 5.3 核心创新层：`Prompt Director`（视觉语言蒸馏器）

**这是新项目相比旧项目在“产出质量”上最大的代差来源。**

- **职责**：将 `DesignSpec` + 当前镜头参数（`sceneType`, `shotType`, `aspectRatio`）+ 品牌资产模式（`logoMode`, 是否启用 `IP` 参考图）+ 设计师勾选的参考图集文字摘要，**通过一次快速 LLM 调用蒸馏成一段 800–1,500 字的高密度视觉渲染提示词**。
- **硬性蒸馏准则（写进 Director System Prompt）**：
  1. **纯画面语言**：只写相机能拍到的东西（空间尺度、前景/中景/背景层次、材质物理纹理、光源色温与明暗过渡、构图视角与焦段如 24mm 水平广角）。
  2. **零程序元噪音**：严禁输出任何 JSON 键名、权威声明（`proposal_only` / `user_confirmed`）、`unknown`、区块归属解释或内部规范编号。
  3. **按目标生图模型适配语感**：面向 Seedream 5.0 Pro 等中文理解极强的模型，直接输出凝练流畅的中文建筑空间摄影描述；面向英文原生模型（如 GPT Image）输出地道英文建筑可视化描述。
  4. **确定性事实护栏（代码层轻校验，不拼噪音）**：
     - 若 `pricePolicy === 'none'`：确保负向词包含“无数字价格、无标价牌、无虚构菜单数字”；
     - 若 `logoMode === 'in_image'`：确保正向词出现准确的品牌全称，且**不包含**“不要画文字/Logo”的矛盾句；
     - 若 `logoMode === 'reserved'`：确保正向词说明“品牌墙预留干净构图位置”，负向词禁止虚构字标；
     - 若挂了 `brand_ip` 参考图：注入明确的角色保真指令（“严格保持参考图 1 中 IP 角色的服装、配色、五官与动作，以真实 3D 实体雕塑/装置材质融入空间光影，禁止将写实空间拉平为平面插画”）；
     - 若挂了 `brand_logo` 参考图 + `in_image`：明确“参考图 2 为原始品牌字标，严格还原字形与图形结构”；
     - **严禁跨行业负向词泄露**：绝不在基础负向词里写死 `AI clinic` 或 `medical aesthetic`。
  5. **用户一句话微调**：设计师对出图不满意时（如“前景太暗”“把拱门减少到一个”“增加一点蒸汽和人气”），可直接在前端输入框写一句话，由 Prompt Director 基于上一版提示词做**精准增量改写**（保留其余满意部分），而非推倒重写。

---

## 6. Provider 抽象层与安全/部署边界

### 6.1 统一 Provider 接口（`core/providers/`）

```typescript
export interface AnalysisProvider {
  id: string;
  completeJson<T>(request: {
    systemPrompt: string;
    userPrompt: string;
    images?: Array<{ mimeType: string; data: Buffer }>;
    schemaName: string;
    signal?: AbortSignal;
  }): Promise<{ data: T; rawText: string; usage?: TokenUsage; durationMs: number }>;
}

export interface ImageProvider {
  id: string;
  maxReferences: number;
  generate(request: {
    prompt: string;
    negativePrompt?: string;
    aspectRatio: string;
    resolution?: '2K' | '1K';
    references?: Array<{ role: 'space' | 'brand_ip' | 'brand_logo'; mimeType: string; data: Buffer }>;
    signal?: AbortSignal;
  }): Promise<{ imageBuffer: Buffer; mimeType: string; width?: number; height?: number; durationMs: number }>;
}
```

- **首批原生适配**：
  - 分析：`Volcengine`（豆包多模态）+ `DashScope`（Qwen 多模态）+ 通用 `OpenAI-compatible`；
  - 生图：`Volcengine Seedream 5.0 Pro`（主基线，原生支持多图参考）+ `OpenAI GPT Image` + `Google Gemini Image`。
- **受控错误处理**：明确区分 `AUTH_ERROR` / `INVALID_REQUEST` / `RATE_LIMITED` / `TIMEOUT` / `UPSTREAM_5XX` / `CONTENT_BLOCKED`；仅对瞬时网络/限流错误做最多 1 次退避重试，绝不静默切换模型导致预算失控。

### 6.2 安全与部署模式

1. **个人本机模式（默认）**：`npm run dev` 或双击 `start-mizowork.cmd`，仅绑定 `127.0.0.1`，严格校验 `Host` 与 `Origin`，无需登录或 Token。
2. **局域网团队模式**：`npm run lan` 绑定 `0.0.0.0`，首次自动生成随机 64 位十六进制 Token：
   - API 鉴权使用 `Authorization: Bearer <token>`（服务端使用 `crypto.timingSafeEqual` 常量时间比对）；
   - 浏览器首次打开引导页输入/兑换一次 Token，换取 `HttpOnly; SameSite=Strict` Cookie 用于图片流与 SSE，避免 Token 长期暴露在 URL Query 中；
   - 文档与启动终端明确提示仅限可信局域网，不暴露公网。
3. **API Key 存储安全**：
   - 环境变量（`MIZOWORK_API_KEY_<PROVIDER>`）优先级最高；
   - 本地持久化在 Windows 上调用系统 **DPAPI**（`ProtectedData`）加密当前用户凭据，杜绝“明文 `master.key` 与密文 `.bin` 放在同一个目录”的伪加密隐患；明文 Key 永远不返回给浏览器前端。

---

## 7. REST API 与 SSE 接口规范

取代旧项目 273 个自定义 RPC 通道，全部收敛为 **~25 个标准资源化 REST 接口 + 1 个 SSE 流**：

| 模块 | 方法与路径 | 说明 |
|---|---|---|
| **健康与事件** | `GET /api/health` | 服务健康检查 |
| | `GET /api/events` | SSE 实时进度流（`analysis:progress`, `generation:progress`） |
| **模型设置** | `GET /api/settings/profiles` | 列出模型配置（不含明文 Key） |
| | `POST /api/settings/profiles` / `PATCH` / `DELETE` | 增删改配置、设默认分析/生图模型 |
| | `POST /api/settings/profiles/:id/test` | 测试 Provider 连通性 |
| **项目管理** | `GET /api/projects` / `POST /api/projects` | 列表、新建项目 |
| | `GET /api/projects/:id` / `PATCH` / `DELETE` | 详情（含资产/最新分析/当前 Spec）、更新基础信息与场地硬事实 |
| **资产管理** | `POST /api/projects/:id/assets` | `multipart/form-data` 上传文件，指定 `role`（`analysis_source` / `brand_logo` / `brand_ip` / `space_reference`） |
| | `PATCH /api/projects/:id/assets/:assetId` / `DELETE` | 切换资产角色或删除 |
| **分析与方向** | `POST /api/projects/:id/analyze` | 启动素材多方向分析（支持取消） |
| | `POST /api/projects/:id/reverse-direction` | 上传/指定 1–3 张意向参考图反推 `DesignSpec` |
| | `POST /api/projects/:id/analyses/:aid/select` | 选中某张方向卡并展开生成 `DesignSpec` |
| **设计规格** | `GET /api/projects/:id/specs` / `POST` / `PATCH` | 读取、保存或微调精简 `DesignSpec` |
| **导演与生图** | `POST /api/projects/:id/director-prompt` | 调用 Prompt Director 生成或按一句话增量改写渲染提示词 |
| | `POST /api/projects/:id/generate` | 执行生图（接收最终提示词、参考图槽位、比例、Logo/价格策略） |
| | `GET /api/projects/:id/generations` | 获取历史生成记录（含验收状态） |
| | `POST /api/generations/:id/cancel` | 取消进行中的生图 |
| **人工验收** | `POST /api/generations/:id/accept` | 记录通过/不通过、5 类否决标签与备注 |
| | `POST /api/generations/:id/promote-to-atlas` | 一键将已验收作品沉淀为参考图集/案例卡 |
| **参考图集** | `GET /api/atlas` / `POST` / `PATCH` / `DELETE` | 图集与案例 CRUD、按行业/标签/关键词检索 |
| | `POST /api/atlas/:id/images` | `multipart/form-data` 批量拖拽上传参考图 |
| **文件流** | `GET /api/files/assets/:assetId` / `generations/:genId` / `atlas/:imgId` | 带 `Cache-Control` 和防路径穿越的二进制流式响应（支持 `?thumb=1`） |

---

## 8. 前端工作台（UX）设计规范

彻底摆脱旧项目单页长表单，采用专业设计软件式的 **三栏工作室布局**：

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ TopBar: Mizowork  [项目切换 ▼]   [工作台 | 参考图集]   [模型设置] [主题]   │
├─────────────────┬────────────────────────────────────┬─────────────────────┤
│ 左栏 (260px)    │ 中栏：主画布与验收区 (Flex)         │ 右栏 (380px)        │
│                 │                                    │                     │
│ • 项目信息与    │ [Step 视图切换]                    │ [方向 / 生图控制台] │
│   场地硬事实    │  1) 诊断与方向卡 (2~3 张卡片对比)  │                     │
│   (折叠卡片)    │  2) 生图画布                       │ • 场景 / 镜头 / 比例│
│                 │     - 大图预览 + 缩放              │ • 3 个直观参考槽位: │
│ • 品牌资产槽    │     - 左右分屏历史版本对比         │   [空间参考][IP][Logo]│
│   [Logo 槽位]   │     - 底部悬浮人工验收条:          │ • 品牌文字/价格开关 │
│   [IP 原画槽位] │       [✓ 通过] [✕ 不通过+5标签]   │ • 可折叠 Design Spec│
│                 │       [★ 沉淀入图集]               │ • 透明导演提示词框  │
│ • 分析素材库    │                                    │   [一键蒸馏][微调]  │
│   (拖拽上传     │ • 底部横向胶片带 (历史版本缩略图)  │ • [主按钮: 生成图像]│
│    缩略图网格)  │                                    │                     │
└─────────────────┴────────────────────────────────────┴─────────────────────┘
```

### 前端代码纪律
- 单组件文件严格控制在 **200 行以内**，严禁堆叠超过 8 个 `useState`；
- 所有表单操作有明确的乐观提示或加载态，杜绝新旧提示文案冲突；
- 上传资产和历史图全部走流式缩略图 URL，保证 20+ 历史版本切换零卡顿。

---

## 9. 精简质量防线与验证策略

不再维护 15 个复杂治理脚本，只保留 **3 条高性价比自动化防线 + 1 条人工真实项目验收红线**：

1. **静态类型防线**：`npm run typecheck`（`tsc --noEmit`，`strict: true`，覆盖 `core/`、`server/`、`web/`）。
2. **内核单测防线**：`npm test` 重点覆盖：
   - SQLite Schema 与数据读写隔离；
   - 文件签名 MIME 校验与防路径穿越；
   - Prompt Director 事实护栏校验（价格策略、Logo `in_image` 与 `reserved` 不自相矛盾、IP 参考图顺序与证据记录、零跨行业负向词）；
   - Provider 请求构造与错误分类；
   - LAN Token 常量时间校验与 Origin 防护。
3. **离线端到端 Smoke**：`npm run smoke` 启动真实 Server + Mock Provider，走通“建项目 → Multipart 上传素材/IP/Logo → 分析/反推 → 蒸馏提示词 → 生图 → 记录人工验收 → 沉淀图集”全链路，0 外部网络调用。
4. **人工真实项目验收红线（M1 准出标准）**：
   用上一代项目的 **3 个跨行业真实标杆项目** 做实测验收，必须全部拿到人工看图“通过”才宣告 M1 闭环：
   - **标杆 1（烟火气餐饮）**：冯烫烫 —— 验证暗暖烟火氛围、无编造价格、文字密度可控；
   - **标杆 2（IP 连锁餐饮）**：蛙耶 —— 验证 `IP + Logo` 双参考路由准确还原角色与字标且空间不被拉平；
   - **标杆 3（高端医美空间）**：九州美学 —— 验证“参考图反推 + Prompt Director 蒸馏”能在本系统内复现并超越外部 GPT 手写提示词的建筑空间质感。

---

## 10. 研发里程碑与长期演进路线

### 里程碑 M1：核心出图闭环 MVP（优先级最高）
- [ ] 搭建 `D:\Mizowork` 工程骨架（`core/`、`server/`、`web/`、SQLite、Multipart 上传、SSE、统一模型配置）
- [ ] 实现项目建档、场地硬事实、分类资产槽（分析素材 / Logo / IP 原画）
- [ ] 实现**入口 A（素材诊断 + 2–3 方向卡）** 与 **入口 B（参考图反推 `DesignSpec`）**
- [ ] 实现 **Prompt Director 视觉蒸馏器**（含事实护栏 + 透明编辑 + 一句话增量微调）
- [ ] 接入 Volcengine（豆包分析 + Seedream 5.0 Pro 生图，支持纯文本 / 空间参考 / 品牌 IP+Logo 参考）与 Qwen 分析备选
- [ ] 实现画布预览、历史版本并排对比与结构化人工验收
- [ ] 完成 **冯烫烫 / 蛙耶 / 九州美学** 三项目真实 Provider 人工验收

### 里程碑 M2：知识闭环与局部精修
- [ ] 上线内置**参考图集与案例库**（拖拽建卡、行业/标签筛选、生图右侧一键点选注入）
- [ ] 打通**已验收作品一键沉淀为案例/图集**，形成“验收 → 复用”闭环
- [ ] 接入生图模型原生 **Inpainting / 局部编辑**，解决局部换道具、真实菜单替换、Logo/IP 融合问题
- [ ] 扩展更多生图 Provider（OpenAI GPT Image / Google Gemini Image）

### 里程碑 M3：团队使用与场景扩展
- [ ] 完善局域网团队模式（`npm run lan`、Token 一次性兑换 Cookie）与 Windows 一键启动脚本 `start-mizowork.cmd`
- [ ] 按需引入**同空间多角度延展（Continuation）**：以已验收主图为空间世界观参考，生成入口/包间/咨询室等关联镜头（复用同一个 `DesignSpec → Prompt Director` 内核）

---

### 未来两大功能目标（Phase 2+ 备忘，现阶段严禁提前开发）

> **原则**：只有等 M1–M2 的「视觉分析与受控生图」在多个真实项目上稳定交付后，才启动以下两个功能；并且它们将**直接挂载在 Mizowork 统一的 `Project`、`DesignSpec` 和 `Atlas` 内核之上**，绝不再通过复制整套代码库来实现隔离。

1. **未来目标 2：创意策划（Creative Direction）**
   - **目标**：在只有文字 Brief / 商业企划书（尚无成熟视觉方案）时，通过「策略推演（品牌定位、人群洞察、差异化命题）」与「视觉研究（对标参考搜集、偏好提炼）」双通道综合产出最终创意方向；
   - **与当前架构的衔接点**：确认后的创意方向直接输出为标准的 `DesignSpec`，无缝进入现有的 Prompt Director 与生图工作台。
2. **未来目标 3：视觉迁移（Visual Transfer）**
   - **目标**：对 4–8 张目标风格参考图进行深层视觉机制拆解（结构比例、光影语法、材质逻辑而非表层元素抄袭），沉淀为可跨项目复用的结构化风格胶囊（Style Capsule / Reference Pack）；
   - **与当前架构的衔接点**：直接升级现有 `atlas_items` 表，作为可插拔的风格参考胶囊输入给 Prompt Director 与 `space_reference` 生图路由。
