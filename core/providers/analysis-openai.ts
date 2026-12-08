import {
  classifyFetchError,
  classifyHttpError,
  extractJsonFromText,
  parseJsonResponse,
  ProviderError,
  withSingleTransientRetry,
  type AnalysisProvider,
} from './types.ts';

export interface OpenAiAnalysisConfig {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export function createOpenAiCompatibleAnalysisProvider(
  config: OpenAiAnalysisConfig,
): AnalysisProvider {
  const fetchFn = config.fetchImpl ?? fetch;
  const endpoint = `${config.baseUrl.replace(/\/+$/u, '')}/chat/completions`;
  const timeoutMs = config.timeoutMs ?? 180_000;

  return {
    id: config.providerId,
    model: config.model,
    async completeJson<T>({
      systemPrompt,
      userPrompt,
      images = [],
      temperature = 0.4,
      signal,
      parse,
    }: Parameters<AnalysisProvider['completeJson']>[0]) {
      const started = performance.now();
      const userContent: Array<Record<string, unknown>> = [{ type: 'text', text: userPrompt }];
      for (const img of images) {
        if (img.label) {
          userContent.push({ type: 'text', text: `[图片: ${img.label}]` });
        }
        userContent.push({
          type: 'image_url',
          image_url: {
            url: `data:${img.mimeType};base64,${img.data.toString('base64')}`,
          },
        });
      }

      const body = {
        model: config.model,
        temperature,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
      };

      const rawJson = await withSingleTransientRetry(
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
            throw new ProviderError('CANCELLED', '分析模型请求已取消');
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
              choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
              usage?: {
                prompt_tokens?: number;
                completion_tokens?: number;
                total_tokens?: number;
              };
            }>(text, '分析模型');
          } catch (error) {
            throw classifyFetchError(error, { signal, timedOut, label: '分析模型请求' });
          } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
          }
        },
        1500,
        signal,
      );

      const content = rawJson.choices?.[0]?.message?.content;
      const rawText = Array.isArray(content)
        ? content.map((part) => part.text ?? '').join('\n')
        : String(content ?? '');
      if (!rawText.trim()) {
        throw new ProviderError('MALFORMED_RESPONSE', '分析模型返回内容为空');
      }

      const parsedRaw = extractJsonFromText(rawText);
      const data = parse ? (parse(parsedRaw) as T) : (parsedRaw as T);
      return {
        data,
        rawText,
        usage: rawJson.usage
          ? {
              promptTokens: rawJson.usage.prompt_tokens,
              completionTokens: rawJson.usage.completion_tokens,
              totalTokens: rawJson.usage.total_tokens,
            }
          : undefined,
        durationMs: Math.round(performance.now() - started),
      };
    },

    async testConnection(signal?: AbortSignal) {
      const started = performance.now();
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 16,
          messages: [{ role: 'user', content: 'ping' }],
        }),
        signal,
      });
      if (!response.ok) throw classifyHttpError(response.status, await response.text());
      return { ok: true as const, latencyMs: Math.round(performance.now() - started) };
    },
  };
}
