export type ProviderErrorCode =
  | 'AUTH_ERROR'
  | 'INVALID_REQUEST'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'UPSTREAM_5XX'
  | 'CONTENT_BLOCKED'
  | 'NETWORK_ERROR'
  | 'MALFORMED_RESPONSE';

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly status?: number;
  readonly retryable: boolean;

  constructor(
    code: ProviderErrorCode,
    message: string,
    options?: { status?: number; cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'ProviderError';
    this.code = code;
    this.status = options?.status;
    this.retryable =
      code === 'RATE_LIMITED' ||
      code === 'TIMEOUT' ||
      code === 'UPSTREAM_5XX' ||
      code === 'NETWORK_ERROR';
  }
}

export interface TokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface AnalysisImageInput {
  mimeType: string;
  data: Buffer;
  label?: string;
}

export interface AnalysisProvider {
  readonly id: string;
  readonly model: string;
  completeJson<T>(request: {
    systemPrompt: string;
    userPrompt: string;
    images?: AnalysisImageInput[];
    temperature?: number;
    signal?: AbortSignal;
    parse?: (raw: unknown) => T;
  }): Promise<{
    data: T;
    rawText: string;
    usage?: TokenUsage;
    durationMs: number;
  }>;
  testConnection(signal?: AbortSignal): Promise<{ ok: true; latencyMs: number }>;
}

export interface ImageReferenceInput {
  role: 'space' | 'brand_ip' | 'brand_logo';
  mimeType: string;
  data: Buffer;
}

export interface ImageProvider {
  readonly id: string;
  readonly model: string;
  readonly maxReferences: number;
  generate(request: {
    prompt: string;
    negativePrompt?: string;
    aspectRatio: string;
    resolution?: '2K' | '1K';
    references?: ImageReferenceInput[];
    signal?: AbortSignal;
  }): Promise<{
    imageBuffer: Buffer;
    mimeType: string;
    width?: number;
    height?: number;
    durationMs: number;
  }>;
  testConnection(signal?: AbortSignal): Promise<{ ok: true; latencyMs: number }>;
}

export function classifyHttpError(status: number, bodyText: string): ProviderError {
  const snippet = bodyText.slice(0, 400);
  if (status === 401 || status === 403) {
    return new ProviderError('AUTH_ERROR', `模型服务鉴权失败（HTTP ${status}）：${snippet}`, { status });
  }
  if (status === 429) {
    return new ProviderError('RATE_LIMITED', `模型服务限流（HTTP 429）：${snippet}`, { status });
  }
  if (status >= 500) {
    return new ProviderError('UPSTREAM_5XX', `模型服务暂时不可用（HTTP ${status}）：${snippet}`, { status });
  }
  if (/safety|policy|blocked|sensitive|content.?filter/iu.test(bodyText)) {
    return new ProviderError('CONTENT_BLOCKED', `内容安全策略拦截（HTTP ${status}）：${snippet}`, { status });
  }
  return new ProviderError('INVALID_REQUEST', `请求参数或模型名无效（HTTP ${status}）：${snippet}`, { status });
}

export function classifyFetchError(
  error: unknown,
  options: { signal?: AbortSignal; timedOut: boolean; label: string },
): ProviderError {
  if (error instanceof ProviderError) return error;
  if (options.signal?.aborted) {
    return new ProviderError('CANCELLED', `${options.label}已取消`, { cause: error });
  }
  if (options.timedOut || (error as Error)?.name === 'AbortError') {
    return new ProviderError('TIMEOUT', `${options.label}超时`, { cause: error });
  }
  return new ProviderError('NETWORK_ERROR', `${options.label}网络异常：${String(error)}`, { cause: error });
}

export function parseJsonResponse<T>(text: string, label: string): T {
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new ProviderError('MALFORMED_RESPONSE', `${label}返回内容不是合法 JSON`, { cause: error });
  }
}

export async function withSingleTransientRetry<T>(
  task: () => Promise<T>,
  delayMs = 1500,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    throw new ProviderError('CANCELLED', '请求已取消');
  }
  try {
    return await task();
  } catch (error) {
    if (signal?.aborted) {
      throw error instanceof ProviderError && error.code === 'CANCELLED'
        ? error
        : new ProviderError('CANCELLED', '请求已取消', { cause: error });
    }
    if (error instanceof ProviderError && error.retryable) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, delayMs);
        const onAbort = () => {
          clearTimeout(timer);
          reject(new ProviderError('CANCELLED', '请求已取消'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
      });
      if (signal?.aborted) {
        throw new ProviderError('CANCELLED', '请求已取消');
      }
      return task();
    }
    throw error;
  }
}

export function extractJsonFromText(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/iu);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
      } catch {
        // fall through to MALFORMED_RESPONSE
      }
    }
    throw new ProviderError('MALFORMED_RESPONSE', '模型返回内容不是有效 JSON');
  }
}
