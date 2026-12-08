import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createMizoworkApp } from './app.ts';
import { ensureMizoworkPaths } from './paths.ts';
import { ensureLanToken } from './security/credentials.ts';

const isLan = process.env.MIZOWORK_LAN_MODE === '1' || process.env.MIZOWORK_HOST === '0.0.0.0';
const host = process.env.MIZOWORK_HOST || (isLan ? '0.0.0.0' : '127.0.0.1');
const port = Number(process.env.MIZOWORK_API_PORT || 4320);
const webPort = Number(process.env.MIZOWORK_WEB_PORT || 5175);

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const builtWebDir = path.join(rootDir, 'dist', 'web');
const hasBuiltWeb = fs.existsSync(path.join(builtWebDir, 'index.html'));
const serveStatic = process.env.MIZOWORK_SERVE_STATIC === '1' || (process.env.NODE_ENV === 'production' && hasBuiltWeb);

const paths = ensureMizoworkPaths();
const lanToken = isLan ? ensureLanToken(paths.lanTokenFile) : undefined;

function detectLanIp(): string {
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    for (const net of entries || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return '127.0.0.1';
}

const allowedOrigins = process.env.MIZOWORK_ALLOWED_ORIGINS
  ? process.env.MIZOWORK_ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
  : undefined;

const ctx = createMizoworkApp({
  dataDir: paths.dataDir,
  lanToken,
  allowedOrigins,
  staticWebDir: serveStatic && hasBuiltWeb ? builtWebDir : undefined,
});

const server = serve(
  {
    fetch: ctx.app.fetch,
    hostname: host,
    port,
  },
  () => {
    console.log(`[Mizowork] API 服务已启动：http://${host}:${port}`);
    if (serveStatic && hasBuiltWeb) {
      console.log(`[Mizowork] 已启用内置静态前端托管：http://${host === '0.0.0.0' ? detectLanIp() : host}:${port}`);
    }
    console.log(`[Mizowork] 数据目录：${paths.dataDir}`);
    if (isLan && lanToken) {
      const ip = detectLanIp();
      const targetPort = serveStatic && hasBuiltWeb ? port : webPort;
      console.log(`[Mizowork] 局域网模式（仅限可信内网，切勿暴露公网）`);
      console.log(`[Mizowork] 团队访问地址：http://${ip}:${targetPort}`);
      console.log(`[Mizowork] 访问令牌（首次打开输入）：${lanToken}`);
    }
  },
);

function shutdown() {
  server.close();
  ctx.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
