import fs from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import type { ModelProfileRecord } from '../core/types/index.ts';
import {
  ProviderError,
  resolveAnalysisProvider,
  resolveImageProvider,
  type AnalysisProvider,
  type ImageProvider,
} from '../core/providers/index.ts';
import { MizoworkDatabase } from './db/database.ts';
import { ensureMizoworkPaths, type MizoworkPaths } from './paths.ts';
import {
  createCredentialStore,
  timingSafeTokenEqual,
  type CredentialStore,
} from './security/credentials.ts';
import { SseHub } from './sse.ts';
import { LocalFileStorage } from './storage/files.ts';
import type { RouteDeps } from './routes/context.ts';
import { registerSettingsRoutes } from './routes/settings.ts';
import { registerProjectRoutes } from './routes/projects.ts';
import { registerAssetRoutes } from './routes/assets.ts';
import { registerAnalysisRoutes } from './routes/analysis.ts';
import { registerGenerationRoutes } from './routes/generations.ts';
import { registerAtlasRoutes } from './routes/atlas.ts';
import { registerFileRoutes } from './routes/files.ts';

export interface CreateAppOptions {
  dataDir?: string;
  lanToken?: string;
  allowedOrigins?: string[];
  staticWebDir?: string;
  disableDpapi?: boolean;
  providerOverrides?: {
    analysis?: AnalysisProvider;
    image?: ImageProvider;
  };
}

export interface MizoworkAppContext {
  app: Hono;
  db: MizoworkDatabase;
  paths: MizoworkPaths;
  storage: LocalFileStorage;
  sse: SseHub;
  close(): void;
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const TOKEN_COOKIE = 'mizowork_token';

function hostnameFromHeader(host: string | undefined): string {
  if (!host) return '';
  const lower = host.trim().toLowerCase();
  const idx = lower.lastIndexOf(':');
  return idx > lower.indexOf(']') ? lower.slice(0, idx) : lower;
}

function isLocalOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      LOCAL_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

function readCookie(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return '';
  const prefix = `${name}=`;
  const part = cookieHeader
    .split(';')
    .map((p) => p.trim())
    .find((p) => p.startsWith(prefix));
  if (!part) return '';
  try {
    return decodeURIComponent(part.slice(prefix.length));
  } catch {
    return '';
  }
}

function staticMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.js':
    case '.mjs':
      return 'application/javascript; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.ico':
      return 'image/x-icon';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.woff2':
      return 'font/woff2';
    default:
      return 'application/octet-stream';
  }
}

export function createMizoworkApp(options: CreateAppOptions = {}): MizoworkAppContext {
  const paths = ensureMizoworkPaths(options.dataDir);
  const credentials: CredentialStore = createCredentialStore(paths.credentialsFile, process.env, {
    disableDpapi: options.disableDpapi,
  });
  const db = new MizoworkDatabase(paths.dbFile, credentials);
  const storage = new LocalFileStorage(paths);
  const sse = new SseHub();
  const activeAborts = new Map<string, AbortController>();

  const app = new Hono();

  // ── Security middleware (Host / Origin / LAN Bearer & Cookie) ─────────
  app.use('/api/*', async (c, next) => {
    const pathname = new URL(c.req.url).pathname;
    const origin = c.req.header('origin');

    if (!options.lanToken) {
      const host = hostnameFromHeader(c.req.header('host'));
      if (host && !LOCAL_HOSTS.has(host)) {
        return c.json({ error: 'HOST_REJECTED' }, 403);
      }
      if (origin) {
        const explicitlyAllowed = Boolean(options.allowedOrigins?.includes(origin));
        if (!explicitlyAllowed && !isLocalOrigin(origin)) {
          return c.json({ error: 'ORIGIN_REJECTED' }, 403);
        }
      }
    } else if (origin && options.allowedOrigins && options.allowedOrigins.length > 0) {
      if (!options.allowedOrigins.includes(origin)) {
        return c.json({ error: 'ORIGIN_REJECTED' }, 403);
      }
    }

    if (pathname === '/api/health' || pathname === '/api/auth/exchange') {
      return next();
    }

    if (options.lanToken) {
      const auth = c.req.header('authorization') || '';
      const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
      const cookieToken = readCookie(c.req.header('cookie'), TOKEN_COOKIE);
      const provided = bearer || cookieToken;
      if (!provided || !timingSafeTokenEqual(options.lanToken, provided)) {
        return c.json({ error: 'TOKEN_REQUIRED' }, 401);
      }
    }

    return next();
  });

  // ── Error handler ─────────────────────────────────────────────────────
  app.onError((error, c) => {
    if (error instanceof z.ZodError) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message: error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('；'),
        },
        400,
      );
    }
    if (error instanceof ProviderError) {
      const status =
        error.code === 'AUTH_ERROR'
          ? 401
          : error.code === 'RATE_LIMITED'
            ? 429
            : error.code === 'CANCELLED'
              ? 409
              : error.code === 'TIMEOUT'
                ? 504
                : error.code === 'INVALID_REQUEST' || error.code === 'CONTENT_BLOCKED'
                  ? 400
                  : 502;
      return c.json({ error: error.code, message: error.message }, status);
    }
    const message = error instanceof Error ? error.message : String(error);
    return c.json({ error: 'INTERNAL_ERROR', message }, 500);
  });

  function getAnalysisProvider(profileId?: string): {
    provider: AnalysisProvider;
    profile: ModelProfileRecord;
  } {
    const profile =
      (profileId ? db.getProfile(profileId) : null) ?? db.getDefaultProfile('analysis');
    if (options.providerOverrides?.analysis) {
      const fallbackProfile: ModelProfileRecord = profile ?? {
        id: 'mock-analysis',
        name: 'Mock Analysis',
        purpose: 'analysis',
        provider: 'volcengine',
        protocol: 'openai-chat-multimodal',
        modelId: options.providerOverrides.analysis.model,
        baseUrl: 'http://mock.local',
        maxReferences: 0,
        isDefault: true,
        isEnabled: true,
        hasApiKey: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      return { provider: options.providerOverrides.analysis, profile: fallbackProfile };
    }
    if (!profile) {
      throw new ProviderError('AUTH_ERROR', '请先在「模型设置」中配置并启用一个视觉分析模型');
    }
    const apiKey = credentials.read(profile.id, profile.provider);
    return { provider: resolveAnalysisProvider(profile, apiKey), profile };
  }

  function getImageProvider(profileId?: string): {
    provider: ImageProvider;
    profile: ModelProfileRecord;
  } {
    const profile =
      (profileId ? db.getProfile(profileId) : null) ?? db.getDefaultProfile('image_generation');
    if (options.providerOverrides?.image) {
      const fallbackProfile: ModelProfileRecord = profile ?? {
        id: 'mock-image',
        name: 'Mock Image',
        purpose: 'image_generation',
        provider: 'volcengine',
        protocol: 'seedream-image',
        modelId: options.providerOverrides.image.model,
        baseUrl: 'http://mock.local',
        maxReferences: options.providerOverrides.image.maxReferences,
        isDefault: true,
        isEnabled: true,
        hasApiKey: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      return { provider: options.providerOverrides.image, profile: fallbackProfile };
    }
    if (!profile) {
      throw new ProviderError('AUTH_ERROR', '请先在「模型设置」中配置并启用一个图像生成模型');
    }
    const apiKey = credentials.read(profile.id, profile.provider);
    return { provider: resolveImageProvider(profile, apiKey), profile };
  }

  // ── Health, Auth Exchange & SSE ───────────────────────────────────────
  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      app: 'Mizowork',
      version: '0.1.0',
      lanProtected: Boolean(options.lanToken),
      timestamp: new Date().toISOString(),
    }),
  );

  app.post('/api/auth/exchange', async (c) => {
    if (!options.lanToken) return c.json({ ok: true });
    const body = (await c.req.json().catch(() => ({}))) as { token?: string };
    const token = String(body.token || '').trim();
    if (!token || !timingSafeTokenEqual(options.lanToken, token)) {
      return c.json({ error: 'TOKEN_INVALID', message: '访问令牌无效' }, 401);
    }
    c.header(
      'set-cookie',
      `${TOKEN_COOKIE}=${encodeURIComponent(options.lanToken)}; HttpOnly; SameSite=Strict; Path=/`,
    );
    return c.json({ ok: true });
  });

  app.get('/api/events', (c) =>
    streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: 'connected', data: JSON.stringify({ ok: true }) });
      let closed = false;
      const remove = sse.add({
        send(event, data) {
          if (!closed) {
            void stream.writeSSE({ event, data: JSON.stringify(data) });
          }
        },
        close() {
          closed = true;
        },
      });
      const timer = setInterval(() => {
        if (!closed) void stream.writeSSE({ event: 'ping', data: '{}' });
      }, 15_000);
      stream.onAbort(() => {
        closed = true;
        clearInterval(timer);
        remove();
      });
      await new Promise<void>((resolve) => {
        stream.onAbort(() => resolve());
      });
    }),
  );

  // ── Modular Domain Routes ─────────────────────────────────────────────
  const deps: RouteDeps = {
    db,
    storage,
    sse,
    activeAborts,
    getAnalysisProvider,
    getImageProvider,
  };

  registerSettingsRoutes(app, deps);
  registerProjectRoutes(app, deps);
  registerAssetRoutes(app, deps);
  registerAnalysisRoutes(app, deps);
  registerGenerationRoutes(app, deps);
  registerAtlasRoutes(app, deps);
  registerFileRoutes(app, deps);

  // ── Optional static SPA serving in production ─────────────────────────
  if (options.staticWebDir) {
    const staticRoot = path.resolve(options.staticWebDir);
    app.get('*', async (c) => {
      const reqPath = new URL(c.req.url).pathname;
      if (reqPath.startsWith('/api/')) {
        return c.json({ error: 'NOT_FOUND' }, 404);
      }
      const safeRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/u, '');
      const filePath = path.resolve(staticRoot, safeRel);
      if (filePath.startsWith(staticRoot + path.sep)) {
        try {
          const data = await fs.readFile(filePath);
          return new Response(new Uint8Array(data), {
            headers: { 'content-type': staticMimeType(filePath) },
          });
        } catch {
          // fall through to SPA index
        }
      }
      const html = await fs.readFile(path.join(staticRoot, 'index.html'));
      return new Response(new Uint8Array(html), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    });
  }

  return {
    app,
    db,
    paths,
    storage,
    sse,
    close() {
      for (const controller of activeAborts.values()) {
        controller.abort(new Error('SERVER_SHUTDOWN'));
      }
      activeAborts.clear();
      sse.closeAll();
      db.close();
    },
  };
}
