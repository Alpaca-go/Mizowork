import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';

process.env.MIZOWORK_HOST = process.env.MIZOWORK_HOST || '0.0.0.0';
process.env.MIZOWORK_LAN_MODE = '1';

const child = spawn(process.execPath, [path.join(root, 'scripts/dev.mjs')], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
  shell: isWin,
});

child.on('exit', (code) => {
  process.exitCode = code ?? 0;
});
