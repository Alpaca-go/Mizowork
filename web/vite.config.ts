import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(webDir, '..');
const apiPort = Number(process.env.MIZOWORK_API_PORT || 4320);

export default defineConfig({
  root: webDir,
  plugins: [react()],
  resolve: {
    alias: {
      '@core': path.resolve(rootDir, 'core'),
    },
  },
  server: {
    host: process.env.MIZOWORK_HOST || '127.0.0.1',
    port: Number(process.env.MIZOWORK_WEB_PORT || 5175),
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: path.resolve(rootDir, 'dist/web'),
    emptyOutDir: true,
  },
});
