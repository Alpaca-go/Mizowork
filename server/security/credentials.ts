import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

type EncryptionMode = 'dpapi' | 'aes-local';

interface StoredSecretEntry {
  mode: EncryptionMode;
  value: string;
}

interface StoredSecrets {
  version: 1 | 2;
  mode?: EncryptionMode;
  entries: Record<string, string | StoredSecretEntry>;
}

function dpapiProtect(plainUtf8: string): string {
  const b64 = Buffer.from(plainUtf8, 'utf8').toString('base64');
  const script =
    'Add-Type -AssemblyName System.Security; ' +
    '$bytes = [Convert]::FromBase64String($env:MIZO_SECRET_IN); ' +
    '$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
    '[Convert]::ToBase64String($enc)';
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      env: { ...process.env, MIZO_SECRET_IN: b64 },
      encoding: 'utf8',
      windowsHide: true,
      timeout: 8000,
    },
  );
  return out.trim();
}

function dpapiUnprotect(cipherBase64: string): string {
  const script =
    'Add-Type -AssemblyName System.Security; ' +
    '$bytes = [Convert]::FromBase64String($env:MIZO_SECRET_IN); ' +
    '$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
    '[Convert]::ToBase64String($dec)';
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      env: { ...process.env, MIZO_SECRET_IN: cipherBase64 },
      encoding: 'utf8',
      windowsHide: true,
      timeout: 8000,
    },
  );
  return Buffer.from(out.trim(), 'base64').toString('utf8');
}

function localAesEncrypt(plainUtf8: string, keyPath: string): string {
  let key: Buffer;
  if (fs.existsSync(keyPath)) {
    key = fs.readFileSync(keyPath);
  } else {
    key = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, key, { mode: 0o600 });
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plainUtf8, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}

function localAesDecrypt(cipherBase64: string, keyPath: string): string {
  if (!fs.existsSync(keyPath)) return '';
  const key = fs.readFileSync(keyPath);
  const raw = Buffer.from(cipherBase64, 'base64');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export interface CredentialStore {
  has(profileId: string, provider?: string): boolean;
  read(profileId: string, provider?: string): string;
  write(profileId: string, apiKey: string): void;
  remove(profileId: string): void;
}

export function createCredentialStore(
  credentialsFile: string,
  env: NodeJS.ProcessEnv = process.env,
  options?: { disableDpapi?: boolean },
): CredentialStore {
  const fallbackKeyPath = path.join(path.dirname(credentialsFile), '.local-cred.key');
  const useDpapi = process.platform === 'win32' && !options?.disableDpapi;
  const memoryCache = new Map<string, string>();

  function envLookup(profileId: string, provider?: string): string {
    const byId = env[`MIZOWORK_API_KEY_${profileId.replace(/[^a-zA-Z0-9]/gu, '_').toUpperCase()}`];
    if (byId?.trim()) return byId.trim();
    if (provider) {
      const byProvider = env[`MIZOWORK_API_KEY_${provider.replace(/[^a-zA-Z0-9]/gu, '_').toUpperCase()}`];
      if (byProvider?.trim()) return byProvider.trim();
    }
    return '';
  }

  function loadStore(): StoredSecrets {
    if (!fs.existsSync(credentialsFile)) {
      return { version: 2, entries: {} };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(credentialsFile, 'utf8')) as StoredSecrets;
      if (parsed && parsed.entries && typeof parsed.entries === 'object') {
        return parsed;
      }
    } catch {
      // Ignore corrupt file and recreate on next write
    }
    return { version: 2, entries: {} };
  }

  function saveStore(store: StoredSecrets): void {
    fs.mkdirSync(path.dirname(credentialsFile), { recursive: true });
    const tmp = `${credentialsFile}.tmp-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    fs.writeFileSync(tmp, JSON.stringify({ ...store, version: 2 }, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, credentialsFile);
  }

  function normalizeEntry(
    raw: string | StoredSecretEntry | undefined,
    fallbackMode: EncryptionMode,
  ): StoredSecretEntry | null {
    if (!raw) return null;
    if (typeof raw === 'string') {
      return { mode: fallbackMode, value: raw };
    }
    if (typeof raw === 'object' && typeof raw.value === 'string' && (raw.mode === 'dpapi' || raw.mode === 'aes-local')) {
      return raw;
    }
    return null;
  }

  return {
    has(profileId: string, provider?: string): boolean {
      if (envLookup(profileId, provider)) return true;
      if (memoryCache.has(profileId)) return true;
      const store = loadStore();
      return Boolean(normalizeEntry(store.entries[profileId], store.mode ?? 'aes-local'));
    },
    read(profileId: string, provider?: string): string {
      const fromEnv = envLookup(profileId, provider);
      if (fromEnv) return fromEnv;
      const cached = memoryCache.get(profileId);
      if (cached !== undefined) return cached;
      const store = loadStore();
      const entry = normalizeEntry(store.entries[profileId], store.mode ?? 'aes-local');
      if (!entry) return '';
      try {
        const plain =
          entry.mode === 'dpapi'
            ? dpapiUnprotect(entry.value)
            : localAesDecrypt(entry.value, fallbackKeyPath);
        if (plain) memoryCache.set(profileId, plain);
        return plain;
      } catch {
        return '';
      }
    },
    write(profileId: string, apiKey: string): void {
      const store = loadStore();
      const trimmed = apiKey.trim();
      if (!trimmed) {
        delete store.entries[profileId];
        memoryCache.delete(profileId);
        saveStore(store);
        return;
      }
      // Preserve legacy entries' mode before upgrading to v2 per-entry metadata
      const legacyMode: EncryptionMode = store.mode ?? 'aes-local';
      for (const [k, v] of Object.entries(store.entries)) {
        if (typeof v === 'string') {
          store.entries[k] = { mode: legacyMode, value: v };
        }
      }
      if (useDpapi) {
        try {
          store.entries[profileId] = { mode: 'dpapi', value: dpapiProtect(trimmed) };
          memoryCache.set(profileId, trimmed);
          saveStore(store);
          return;
        } catch {
          // Fall back to local AES without disturbing existing DPAPI entries
        }
      }
      store.entries[profileId] = { mode: 'aes-local', value: localAesEncrypt(trimmed, fallbackKeyPath) };
      memoryCache.set(profileId, trimmed);
      saveStore(store);
    },
    remove(profileId: string): void {
      memoryCache.delete(profileId);
      const store = loadStore();
      if (profileId in store.entries) {
        delete store.entries[profileId];
        saveStore(store);
      }
    },
  };
}

export function ensureLanToken(lanTokenFile: string): string {
  if (fs.existsSync(lanTokenFile)) {
    const existing = fs.readFileSync(lanTokenFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const token = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(lanTokenFile), { recursive: true });
  fs.writeFileSync(lanTokenFile, token, { mode: 0o600 });
  return token;
}

export function timingSafeTokenEqual(expected: string, candidate: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(candidate, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
