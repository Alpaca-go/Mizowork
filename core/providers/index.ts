import type { ModelProfileRecord } from '../types/index.ts';
import { createOpenAiCompatibleAnalysisProvider } from './analysis-openai.ts';
import { createGeminiImageProvider } from './image-gemini.ts';
import { createOpenAiImageProvider } from './image-openai.ts';
import { createSeedreamImageProvider } from './image-seedream.ts';
import { ProviderError, type AnalysisProvider, type ImageProvider } from './types.ts';

export function resolveAnalysisProvider(
  profile: ModelProfileRecord,
  apiKey: string,
  fetchImpl?: typeof fetch,
): AnalysisProvider {
  if (profile.purpose !== 'analysis') {
    throw new ProviderError('INVALID_REQUEST', '所选模型不是视觉分析模型');
  }
  if (!apiKey.trim()) {
    throw new ProviderError('AUTH_ERROR', `模型「${profile.name}」尚未配置 API Key`);
  }
  return createOpenAiCompatibleAnalysisProvider({
    providerId: profile.provider,
    baseUrl: profile.baseUrl,
    apiKey,
    model: profile.modelId,
    fetchImpl,
  });
}

export function resolveImageProvider(
  profile: ModelProfileRecord,
  apiKey: string,
  fetchImpl?: typeof fetch,
): ImageProvider {
  if (profile.purpose !== 'image_generation') {
    throw new ProviderError('INVALID_REQUEST', '所选模型不是图像生成模型');
  }
  if (!apiKey.trim()) {
    throw new ProviderError('AUTH_ERROR', `模型「${profile.name}」尚未配置 API Key`);
  }
  switch (profile.protocol) {
    case 'seedream-image':
      return createSeedreamImageProvider({
        providerId: profile.provider,
        baseUrl: profile.baseUrl,
        apiKey,
        model: profile.modelId,
        maxReferences: profile.maxReferences || 4,
        fetchImpl,
      });
    case 'openai-image':
      return createOpenAiImageProvider({
        providerId: profile.provider,
        baseUrl: profile.baseUrl,
        apiKey,
        model: profile.modelId,
        maxReferences: profile.maxReferences || 4,
        fetchImpl,
      });
    case 'gemini-image':
      return createGeminiImageProvider({
        providerId: profile.provider,
        baseUrl: profile.baseUrl,
        apiKey,
        model: profile.modelId,
        maxReferences: profile.maxReferences || 4,
        fetchImpl,
      });
    default:
      throw new ProviderError('INVALID_REQUEST', `不支持的生图协议：${profile.protocol}`);
  }
}

export * from './types.ts';
