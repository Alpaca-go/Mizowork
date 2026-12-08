import {
  classifyFetchError,
  classifyHttpError,
  parseJsonResponse,
  ProviderError,
  withSingleTransientRetry,
  type ImageProvider,
} from './types.ts';

export interface GeminiImageConfig {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  maxReferences?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export function createGeminiImageProvider(config: GeminiImageConfig): ImageProvider {
  const fetchFn = config.fetchImpl ?? fetch;
  const base = config.baseUrl.replace(/\/+$/u, '');
  const endpoint = `${base}/models/${encodeURIComponent(config.model)}:generateContent`;
  const timeoutMs = config.timeoutMs ?? 180_000;
  const maxReferences = config.maxReferences ?? 4;

  return {
    id: config.providerId,
    model: config.model,
    maxReferences,
    async generate({ prompt, negativePrompt, aspectRatio, references = [], signal }) {
      const started = performance.now();
      const combinedPrompt = negativePrompt?.trim()
        ? `${prompt.trim()}\n\nAspect ratio: ${aspectRatio}.\nAvoid: ${negativePrompt.trim()}`
        : `${prompt.trim()}\n\nAspect ratio: ${aspectRatio}.`;

      const parts: Array<Record<string, unknown>> = [{ text: combinedPrompt }];
      for (const ref of references.slice(0, maxReferences)) {
        parts.push({
          inlineData: {
            mimeType: ref.mimeType,
            data: ref.data.toString('base64'),
          },
        });
      }

      const result = await withSingleTransientRetry(
        async () => {
          const controller = new AbortController();
          let timedOut = false;
          const timer = setTimeout(() => {
            timedOut = true;
            controller.abort(new Error('TIMEOUT'));
          }, timeoutMs);
          const onAbort = () => controller.abort(signal?.reason);
          if (signal?.aborted) {
            clearTimeout(timer);
            throw new ProviderError('CANCELLED', 'Gemini 生图请求已取消');
          }
          signal?.addEventListener('abort', onAbort, { once: true });
          try {
            const response = await fetchFn(endpoint, {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'x-goog-api-key': config.apiKey,
              },
              body: JSON.stringify({
                contents: [{ role: 'user', parts }],
                generationConfig: {
                  responseModalities: ['IMAGE'],
                },
              }),
              signal: controller.signal,
            });
            const text = await response.text();
            if (!response.ok) throw classifyHttpError(response.status, text);
            return parseJsonResponse<{
              candidates?: Array<{
                content?: {
                  parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }>;
                };
              }>;
            }>(text, 'Gemini 生图');
          } catch (error) {
            throw classifyFetchError(error, { signal, timedOut, label: 'Gemini 生图请求' });
          } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
          }
        },
        1500,
        signal,
      );

      const imagePart = result.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (!imagePart?.inlineData?.data) {
        throw new ProviderError('MALFORMED_RESPONSE', 'Gemini 未返回图像数据');
      }
      return {
        imageBuffer: Buffer.from(imagePart.inlineData.data, 'base64'),
        mimeType: imagePart.inlineData.mimeType || 'image/png',
        durationMs: Math.round(performance.now() - started),
      };
    },

    async testConnection(signal?: AbortSignal) {
      const started = performance.now();
      const response = await fetchFn(`${base}/models/${encodeURIComponent(config.model)}`, {
        headers: { 'x-goog-api-key': config.apiKey },
        signal,
      });
      if (!response.ok) throw classifyHttpError(response.status, await response.text());
      return { ok: true as const, latencyMs: Math.round(performance.now() - started) };
    },
  };
}
