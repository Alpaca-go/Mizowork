import {
  classifyFetchError,
  classifyHttpError,
  parseJsonResponse,
  ProviderError,
  withSingleTransientRetry,
  type ImageProvider,
} from './types.ts';

export interface SeedreamImageConfig {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  maxReferences?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const SEEDREAM_SIZES: Record<string, string> = {
  '16:9': '2816x1584',
  '4:3': '2432x1824',
  '3:4': '1824x2432',
  '1:1': '2048x2048',
  '9:16': '1584x2816',
};

export function resolveSeedreamSize(aspectRatio: string, resolution: '2K' | '1K' = '2K'): string {
  if (resolution === '1K') {
    const map1k: Record<string, string> = {
      '16:9': '1408x792',
      '4:3': '1216x912',
      '3:4': '912x1216',
      '1:1': '1024x1024',
      '9:16': '792x1408',
    };
    return map1k[aspectRatio] ?? '1408x792';
  }
  return SEEDREAM_SIZES[aspectRatio] ?? '2816x1584';
}

export function formatSeedreamNegativePrompt(negativePrompt?: string, maxItems = 10): string {
  if (!negativePrompt?.trim()) return '';
  const items = [
    ...new Set(
      negativePrompt
        .split(/[，,、;\n]+/u)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, maxItems);
  return items.join('，');
}

export function createSeedreamImageProvider(config: SeedreamImageConfig): ImageProvider {
  const fetchFn = config.fetchImpl ?? fetch;
  const endpoint = `${config.baseUrl.replace(/\/+$/u, '')}/images/generations`;
  const timeoutMs = config.timeoutMs ?? 180_000;
  const maxReferences = config.maxReferences ?? 4;

  return {
    id: config.providerId,
    model: config.model,
    maxReferences,
    async generate({
      prompt,
      negativePrompt,
      aspectRatio,
      resolution = '2K',
      references = [],
      signal,
    }) {
      const started = performance.now();
      const conciseNegative = formatSeedreamNegativePrompt(negativePrompt, 10);
      const combinedPrompt = conciseNegative
        ? `${prompt.trim()}\n\n避免：${conciseNegative}`
        : prompt.trim();

      const body: Record<string, unknown> = {
        model: config.model,
        prompt: combinedPrompt,
        size: resolveSeedreamSize(aspectRatio, resolution),
        response_format: 'b64_json',
        watermark: false,
      };

      if (references.length > 0) {
        const sliced = references.slice(0, maxReferences);
        const dataUrls = sliced.map(
          (ref) => `data:${ref.mimeType};base64,${ref.data.toString('base64')}`,
        );
        body.image = dataUrls.length === 1 ? dataUrls[0] : dataUrls;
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
            throw new ProviderError('CANCELLED', '生图请求已取消');
          }
          signal?.addEventListener('abort', onAbort, { once: true });
          try {
            const response = await fetchFn(endpoint, {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${config.apiKey}`,
              },
              body: JSON.stringify(body),
              signal: controller.signal,
            });
            const text = await response.text();
            if (!response.ok) throw classifyHttpError(response.status, text);
            return parseJsonResponse<{
              data?: Array<{ b64_json?: string; url?: string }>;
            }>(text, 'Seedream 生图');
          } catch (error) {
            throw classifyFetchError(error, { signal, timedOut, label: 'Seedream 生图请求' });
          } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
          }
        },
        1500,
        signal,
      );

      const first = result.data?.[0];
      if (!first) {
        throw new ProviderError('MALFORMED_RESPONSE', '生图接口未返回图像数据');
      }
      if (first.b64_json) {
        return {
          imageBuffer: Buffer.from(first.b64_json, 'base64'),
          mimeType: 'image/png',
          durationMs: Math.round(performance.now() - started),
        };
      }
      if (first.url) {
        const imgResp = await fetchFn(first.url, { signal });
        if (!imgResp.ok) {
          throw new ProviderError('NETWORK_ERROR', `下载生成图失败（HTTP ${imgResp.status}）`);
        }
        const arrayBuf = await imgResp.arrayBuffer();
        return {
          imageBuffer: Buffer.from(arrayBuf),
          mimeType: imgResp.headers.get('content-type') || 'image/png',
          durationMs: Math.round(performance.now() - started),
        };
      }
      throw new ProviderError('MALFORMED_RESPONSE', '生图响应缺少 b64_json 与 url');
    },

    async testConnection(signal?: AbortSignal) {
      const started = performance.now();
      const modelsUrl = `${config.baseUrl.replace(/\/+$/u, '')}/models`;
      const response = await fetchFn(modelsUrl, {
        method: 'GET',
        headers: { authorization: `Bearer ${config.apiKey}` },
        signal,
      });
      if (!response.ok) {
        throw classifyHttpError(response.status, await response.text());
      }
      return { ok: true as const, latencyMs: Math.round(performance.now() - started) };
    },
  };
}
