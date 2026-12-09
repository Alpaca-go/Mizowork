import { z } from 'zod';

export const ASSET_ROLES = [
  'analysis_source',
  'brand_logo',
  'brand_ip',
  'space_reference',
] as const;
export type AssetRole = (typeof ASSET_ROLES)[number];

export const LOGO_MODES = ['in_image', 'reserved', 'none'] as const;
export type LogoMode = (typeof LOGO_MODES)[number];

export const PRICE_POLICIES = ['none', 'real_menu', 'placeholder'] as const;
export type PricePolicy = (typeof PRICE_POLICIES)[number];

export const GENERATION_ROUTES = [
  'text_only',
  'space_reference',
  'brand_reference',
] as const;
export type GenerationRoute = (typeof GENERATION_ROUTES)[number];

export const REJECT_REASONS = [
  { code: 'fabricated_info', label: '编造信息（价格 / 文字 / 道具）' },
  { code: 'reference_ignored', label: '参考图未生效或画面被拉平' },
  { code: 'brand_asset_wrong', label: '品牌资产不对（Logo / IP 形象）' },
  { code: 'space_implausible', label: '空间不合理（动线 / 尺度 / 材质）' },
  { code: 'atmosphere_off', label: '氛围不对，说不出具体原因' },
] as const;
export type RejectReasonCode = (typeof REJECT_REASONS)[number]['code'];

export const ProjectFactsSchema = z.object({
  floorArea: z.string().optional(),
  ceilingHeight: z.string().optional(),
  locationType: z.enum(['street', 'mall', 'other', '']).optional(),
  dineInShare: z.enum(['mostly_dine_in', 'mixed', 'mostly_takeaway', '']).optional(),
  servicePeriod: z.enum(['breakfast', 'lunch', 'dinner', 'late_night', 'all_day', '']).optional(),
  budgetBand: z.enum(['low', 'mid', 'high', '']).optional(),
  kitchenExhaust: z.enum(['open_flame', 'electric_only', 'restricted', '']).optional(),
  extraNotes: z.string().optional(),
});
export type ProjectFacts = z.infer<typeof ProjectFactsSchema>;

export const BrandCopySchema = z.object({
  englishName: z.string().default(''),
  slogan: z.string().default(''),
  motif: z.string().default(''),
  wayfindingTerms: z.array(z.string()).default([]),
});
export type BrandCopy = z.infer<typeof BrandCopySchema>;

export const DesignSpecSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  spatialConcept: z.string().min(1),
  architecturalForm: z.array(z.string().min(1)).default([]),
  architectureAndLayout: z.array(z.string().min(1)).default([]),
  furnitureAndStaging: z.array(z.string().min(1)).default([]),
  materials: z
    .array(
      z.object({
        name: z.string().min(1),
        finishAndLight: z.string().default(''),
        usage: z.string().default(''),
      }),
    )
    .default([]),
  lighting: z.object({
    mood: z.enum(['bright', 'warm_dim', 'natural', 'balanced']).default('balanced'),
    strategy: z.string().default(''),
    avoid: z.array(z.string()).default([]),
  }),
  colors: z
    .array(
      z.object({
        name: z.string().min(1),
        role: z.enum(['base', 'secondary', 'accent']),
        surfaces: z.string().default(''),
      }),
    )
    .default([]),
  brandAndAtmosphere: z.object({
    density: z.enum(['sparse', 'balanced', 'dense']).default('balanced'),
    textDensity: z.enum(['minimal', 'moderate', 'rich']).default('minimal'),
    pricePolicy: z.enum(PRICE_POLICIES).default('none'),
    peoplePresence: z.enum(['none', 'subtle', 'lively']).default('subtle'),
    signatureElements: z.array(z.string()).default([]),
  }),
  brandCopy: BrandCopySchema.optional(),
  mustInclude: z.array(z.string()).default([]),
  mustAvoid: z.array(z.string()).default([]),
});
export type DesignSpec = z.infer<typeof DesignSpecSchema>;

export const DiagnosisItemSchema = z.object({
  point: z.string().min(1),
  source: z.enum(['user_fact', 'source_material', 'ai_inference']),
});

export const DirectionCardSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  tagline: z.string().min(1),
  spatialVision: z.string().min(1),
  materialsSummary: z.string().default(''),
  lightingSummary: z.string().default(''),
  colorSummary: z.string().default(''),
  preconditions: z.string().default(''),
  risks: z.string().default(''),
});
export type DirectionCard = z.infer<typeof DirectionCardSchema>;

export const MaterialAnalysisOutputSchema = z.object({
  brandSummary: z.string().min(1),
  brandCopy: BrandCopySchema.optional(),
  diagnosis: z.array(DiagnosisItemSchema).default([]),
  constraints: z.array(DiagnosisItemSchema).default([]),
  directions: z.array(DirectionCardSchema).min(1).max(3),
});
export type MaterialAnalysisOutput = z.infer<typeof MaterialAnalysisOutputSchema>;

export interface ProjectRecord {
  id: string;
  name: string;
  brandName: string;
  industry: string;
  description: string;
  facts: ProjectFacts;
  activeSpecId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssetRecord {
  id: string;
  projectId: string;
  role: AssetRole;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  sha256: string;
  relativePath: string;
  createdAt: string;
}

export interface AnalysisRecord {
  id: string;
  projectId: string;
  mode: 'material_analysis' | 'reference_reverse';
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  provider: string;
  model: string;
  inputFingerprint: string;
  diagnosis: MaterialAnalysisOutput | null;
  directions: DirectionCard[];
  selectedDirectionId: string | null;
  durationMs: number | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DesignSpecRecord {
  id: string;
  projectId: string;
  sourceAnalysisId: string | null;
  version: number;
  title: string;
  spec: DesignSpec;
  createdAt: string;
  updatedAt: string;
}

export interface GenerationReferenceRecord {
  assetId: string;
  source?: 'project_asset' | 'atlas_image';
  role: 'space' | 'brand_ip' | 'brand_logo';
  originalName: string;
  sha256: string;
  order: number;
}

export interface GenerationRecord {
  id: string;
  projectId: string;
  specId: string | null;
  parentGenerationId: string | null;
  status: 'compiling' | 'generating' | 'succeeded' | 'failed' | 'cancelled';
  route: GenerationRoute;
  sceneType: string;
  shotType: string;
  aspectRatio: string;
  logoMode: LogoMode;
  pricePolicy: PricePolicy;
  directorPrompt: string;
  finalPrompt: string;
  negativePrompt: string;
  references: GenerationReferenceRecord[];
  atlasIds: string[];
  provider: string;
  model: string;
  outputPath: string | null;
  outputMimeType?: string | null;
  thumbPath: string | null;
  outputSha256: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  errorMessage: string | null;
  createdAt: string;
  acceptance?: AcceptanceRecord | null;
}

export interface AcceptanceRecord {
  id: string;
  generationId: string;
  projectId: string;
  decision: 'accepted' | 'rejected';
  reasons: RejectReasonCode[];
  note: string;
  promotedAtlasId: string | null;
  decidedAt: string;
}

export interface AtlasImageRecord {
  id: string;
  atlasId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  relativePath: string;
  sortOrder: number;
  createdAt: string;
}

export interface AtlasItemRecord {
  id: string;
  slug: string;
  kind: 'reference_atlas' | 'accepted_case';
  title: string;
  industry: string;
  styleTags: string[];
  likes: string;
  preconditions: string;
  avoidBoundaries: string;
  sourceGenerationId: string | null;
  createdAt: string;
  updatedAt: string;
  images: AtlasImageRecord[];
}

export type ModelPurpose = 'analysis' | 'image_generation';
export type ProviderKind =
  | 'volcengine'
  | 'dashscope'
  | 'openai'
  | 'google'
  | 'openai_compatible';
export type ModelProtocol =
  | 'openai-chat-multimodal'
  | 'seedream-image'
  | 'openai-image'
  | 'gemini-image';

export interface ModelProfileRecord {
  id: string;
  name: string;
  purpose: ModelPurpose;
  provider: ProviderKind;
  protocol: ModelProtocol;
  modelId: string;
  baseUrl: string;
  maxReferences: number;
  isDefault: boolean;
  isEnabled: boolean;
  hasApiKey: boolean;
  createdAt: string;
  updatedAt: string;
}

export const SCENE_OPTIONS = [
  { id: 'reception', label: '前台接待区' },
  { id: 'dining', label: '用餐区' },
  { id: 'storefront', label: '门店外立面 / 门头' },
  { id: 'entrance', label: '入口空间' },
  { id: 'lobby', label: '大堂 / 中庭' },
  { id: 'consultation', label: '咨询室 / 洽谈区' },
  { id: 'exhibition', label: '展陈空间' },
  { id: 'treatment_room', label: '服务操作间' },
] as const;

export const SHOT_OPTIONS = [
  { id: 'three_quarter_wide', label: '三分之二广角透视' },
  { id: 'entrance_view', label: '入口到达视角' },
  { id: 'eye_level', label: '人眼平视' },
  { id: 'wide_angle', label: '空间大广角' },
  { id: 'detail_closeup', label: '局部材质细节' },
] as const;

export const ASPECT_RATIOS = ['16:9', '4:3', '3:4', '1:1', '9:16'] as const;
