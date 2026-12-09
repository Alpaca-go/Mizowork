import type {
  AcceptanceRecord,
  AnalysisRecord,
  AssetRecord,
  AssetRole,
  AtlasItemRecord,
  DesignSpec,
  DesignSpecRecord,
  GenerationRecord,
  LogoMode,
  ModelProfileRecord,
  ModelProtocol,
  ModelPurpose,
  PricePolicy,
  ProjectFacts,
  ProjectRecord,
  ProviderKind,
  RejectReasonCode,
} from '@core/types/index';

export interface ProjectSummary extends ProjectRecord {
  assetCount: number;
  generationCount: number;
}

export interface ProjectBundle {
  project: ProjectRecord;
  assets: AssetRecord[];
  analyses: AnalysisRecord[];
  specs: DesignSpecRecord[];
  generations: GenerationRecord[];
}

export interface DirectorPromptResponse {
  prompt: string;
  negativePrompt: string;
  warnings: string[];
  distilledByLlm: boolean;
  durationMs: number;
  specId?: string;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!response.ok) {
    throw new Error(data.message || data.error || `请求失败（HTTP ${response.status}）`);
  }
  return data as T;
}

export const api = {
  health: () =>
    requestJson<{ ok: boolean; app: string; version: string; lanProtected: boolean }>('/api/health'),

  exchangeToken: (token: string) =>
    requestJson<{ ok: boolean }>('/api/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),

  listProfiles: () => requestJson<{ profiles: ModelProfileRecord[] }>('/api/settings/profiles'),

  saveProfile: (input: {
    id?: string;
    name: string;
    purpose: ModelPurpose;
    provider: ProviderKind;
    protocol: ModelProtocol;
    modelId: string;
    baseUrl: string;
    maxReferences?: number;
    isDefault?: boolean;
    isEnabled?: boolean;
    apiKey?: string;
  }) =>
    requestJson<{ profile: ModelProfileRecord }>('/api/settings/profiles', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateProfile: (
    id: string,
    patch: Partial<{
      name: string;
      purpose: ModelPurpose;
      provider: ProviderKind;
      protocol: ModelProtocol;
      modelId: string;
      baseUrl: string;
      maxReferences: number;
      isDefault: boolean;
      isEnabled: boolean;
      apiKey: string;
    }>,
  ) =>
    requestJson<{ profile: ModelProfileRecord }>(`/api/settings/profiles/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  setDefaultProfile: (id: string) =>
    requestJson<{ profile: ModelProfileRecord }>(
      `/api/settings/profiles/${encodeURIComponent(id)}/default`,
      { method: 'POST' },
    ),

  deleteProfile: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/settings/profiles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  testProfile: (id: string) =>
    requestJson<{ ok: boolean; latencyMs: number }>(
      `/api/settings/profiles/${encodeURIComponent(id)}/test`,
      { method: 'POST' },
    ),

  listProjects: () => requestJson<{ projects: ProjectSummary[] }>('/api/projects'),

  createProject: (input: {
    name: string;
    brandName?: string;
    industry?: string;
    description?: string;
    facts?: ProjectFacts;
  }) =>
    requestJson<{ project: ProjectRecord }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getProject: (id: string) => requestJson<ProjectBundle>(`/api/projects/${encodeURIComponent(id)}`),

  updateProject: (
    id: string,
    patch: {
      name?: string;
      brandName?: string;
      industry?: string;
      description?: string;
      facts?: ProjectFacts;
      activeSpecId?: string | null;
    },
  ) =>
    requestJson<{ project: ProjectRecord }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteProject: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  uploadAssets: (
    projectId: string,
    role: AssetRole,
    files: File[],
    options?: { replace?: boolean },
  ) => {
    const form = new FormData();
    form.set('role', role);
    if (options?.replace) form.set('replace', '1');
    for (const file of files) form.append('files', file);
    return requestJson<{ assets: AssetRecord[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/assets`,
      { method: 'POST', body: form },
    );
  },

  deleteAsset: (projectId: string, assetId: string) =>
    requestJson<{ deleted: boolean }>(
      `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}`,
      { method: 'DELETE' },
    ),

  analyzeProject: (projectId: string) =>
    requestJson<{ analysis: AnalysisRecord }>(
      `/api/projects/${encodeURIComponent(projectId)}/analyze`,
      { method: 'POST', body: JSON.stringify({}) },
    ),

  selectDirection: (projectId: string, analysisId: string, directionId: string) =>
    requestJson<{ spec: DesignSpecRecord }>(
      `/api/projects/${encodeURIComponent(projectId)}/analyses/${encodeURIComponent(analysisId)}/select`,
      { method: 'POST', body: JSON.stringify({ directionId }) },
    ),

  reverseDirection: (
    projectId: string,
    payload: { assetIds?: string[]; atlasImageIds?: string[]; userNote: string },
  ) =>
    requestJson<{ analysis: AnalysisRecord; spec: DesignSpecRecord }>(
      `/api/projects/${encodeURIComponent(projectId)}/reverse-direction`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  updateSpec: (projectId: string, specId: string, patch: { title?: string; spec?: DesignSpec }) =>
    requestJson<{ spec: DesignSpecRecord }>(
      `/api/projects/${encodeURIComponent(projectId)}/specs/${encodeURIComponent(specId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    ),

  distillPrompt: (
    projectId: string,
    payload: {
      mode: 'distill' | 'refine';
      specId?: string;
      sceneType: string;
      shotType: string;
      aspectRatio: string;
      logoMode: LogoMode;
      pricePolicy: PricePolicy;
      hasSpaceRef: boolean;
      hasIpRef: boolean;
      hasLogoRef: boolean;
      extraInstruction?: string;
      atlasIds?: string[];
      useLlm?: boolean;
      imageProfileId?: string;
      targetLanguage?: 'zh' | 'en';
      currentPrompt?: string;
      currentNegativePrompt?: string;
      refinement?: string;
    },
  ) =>
    requestJson<DirectorPromptResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/director-prompt`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  generate: (
    projectId: string,
    payload: {
      specId?: string | null;
      parentGenerationId?: string | null;
      sceneType: string;
      shotType: string;
      aspectRatio: string;
      logoMode: LogoMode;
      pricePolicy: PricePolicy;
      directorPrompt: string;
      finalPrompt: string;
      negativePrompt: string;
      spaceReferenceAssetId?: string | null;
      spaceReferenceAtlasImageId?: string | null;
      ipAssetId?: string | null;
      logoAssetId?: string | null;
      atlasIds?: string[];
      profileId?: string;
    },
  ) =>
    requestJson<{ generation: GenerationRecord; warnings: string[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/generate`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  cancelTask: (taskId: string) =>
    requestJson<{ cancelled: boolean }>(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, {
      method: 'POST',
    }),

  acceptGeneration: (
    generationId: string,
    payload: { decision: 'accepted' | 'rejected'; reasons: RejectReasonCode[]; note: string },
  ) =>
    requestJson<{ acceptance: AcceptanceRecord }>(
      `/api/generations/${encodeURIComponent(generationId)}/accept`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  promoteToAtlas: (
    generationId: string,
    payload?: { title?: string; likes?: string; preconditions?: string; avoidBoundaries?: string },
  ) =>
    requestJson<{ atlasItem: AtlasItemRecord; alreadyPromoted?: boolean }>(
      `/api/generations/${encodeURIComponent(generationId)}/promote-to-atlas`,
      { method: 'POST', body: JSON.stringify(payload ?? {}) },
    ),

  listAtlas: (q?: string) =>
    requestJson<{ items: AtlasItemRecord[] }>(
      q ? `/api/atlas?q=${encodeURIComponent(q)}` : '/api/atlas',
    ),

  createAtlas: (payload: {
    title: string;
    industry?: string;
    styleTags?: string[];
    likes?: string;
    preconditions?: string;
    avoidBoundaries?: string;
  }) =>
    requestJson<{ item: AtlasItemRecord }>('/api/atlas', {
      method: 'POST',
      body: JSON.stringify({ ...payload, kind: 'reference_atlas' }),
    }),

  updateAtlas: (
    atlasId: string,
    patch: {
      title?: string;
      industry?: string;
      styleTags?: string[];
      likes?: string;
      preconditions?: string;
      avoidBoundaries?: string;
    },
  ) =>
    requestJson<{ item: AtlasItemRecord }>(`/api/atlas/${encodeURIComponent(atlasId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  uploadAtlasImages: (atlasId: string, files: File[]) => {
    const form = new FormData();
    for (const file of files) form.append('files', file);
    return requestJson<{ item: AtlasItemRecord }>(
      `/api/atlas/${encodeURIComponent(atlasId)}/images`,
      { method: 'POST', body: form },
    );
  },

  deleteAtlasImage: (atlasId: string, imageId: string) =>
    requestJson<{ deleted: boolean; item: AtlasItemRecord }>(
      `/api/atlas/${encodeURIComponent(atlasId)}/images/${encodeURIComponent(imageId)}`,
      { method: 'DELETE' },
    ),

  deleteAtlas: (atlasId: string) =>
    requestJson<{ deleted: boolean }>(`/api/atlas/${encodeURIComponent(atlasId)}`, {
      method: 'DELETE',
    }),
};

export const fileUrls = {
  asset: (assetId: string, thumb = false) =>
    `/api/files/assets/${encodeURIComponent(assetId)}${thumb ? '?thumb=1' : ''}`,
  generation: (genId: string, thumb = false) =>
    `/api/files/generations/${encodeURIComponent(genId)}${thumb ? '?thumb=1' : ''}`,
  atlasImage: (imgId: string) => `/api/files/atlas/${encodeURIComponent(imgId)}`,
};
