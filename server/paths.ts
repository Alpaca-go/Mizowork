import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface MizoworkPaths {
  dataDir: string;
  dbFile: string;
  credentialsFile: string;
  lanTokenFile: string;
  projectsDir: string;
  atlasDir: string;
}

export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.MIZOWORK_DATA_DIR?.trim()) {
    return path.resolve(env.MIZOWORK_DATA_DIR.trim());
  }
  if (process.platform === 'win32') {
    const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'mizowork');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'mizowork');
  }
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'mizowork');
}

export function ensureMizoworkPaths(dataDir = resolveDataDir()): MizoworkPaths {
  const resolved = path.resolve(dataDir);
  const paths: MizoworkPaths = {
    dataDir: resolved,
    dbFile: path.join(resolved, 'mizowork.db'),
    credentialsFile: path.join(resolved, 'credentials.enc.json'),
    lanTokenFile: path.join(resolved, 'lan-token'),
    projectsDir: path.join(resolved, 'projects'),
    atlasDir: path.join(resolved, 'atlas'),
  };
  fs.mkdirSync(paths.dataDir, { recursive: true });
  fs.mkdirSync(paths.projectsDir, { recursive: true });
  fs.mkdirSync(paths.atlasDir, { recursive: true });
  return paths;
}
