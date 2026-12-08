import type { Hono } from 'hono';
import type { ModelProfileRecord } from '../../core/types/index.ts';
import type { AnalysisProvider, ImageProvider } from '../../core/providers/index.ts';
import { detectFileSignature } from '../../core/intake/mime.ts';
import type { MizoworkDatabase } from '../db/database.ts';
import type { SseHub } from '../sse.ts';
import type { LocalFileStorage } from '../storage/files.ts';

export const MAX_UPLOAD_BYTES = 24 * 1024 * 1024;

export interface RouteDeps {
  db: MizoworkDatabase;
  storage: LocalFileStorage;
  sse: SseHub;
  activeAborts: Map<string, AbortController>;
  getAnalysisProvider(profileId?: string): {
    provider: AnalysisProvider;
    profile: ModelProfileRecord;
  };
  getImageProvider(profileId?: string): {
    provider: ImageProvider;
    profile: ModelProfileRecord;
  };
}

export function toArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined) return [];
  return Array.isArray(val) ? val : [val];
}

export function isFileLike(value: unknown): value is File {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as File).arrayBuffer === 'function' &&
    typeof (value as File).name === 'string'
  );
}

export function detectGeneratedImageFormat(
  buffer: Buffer,
  fallbackMimeType?: string,
): { mimeType: string; ext: string } {
  const sig = detectFileSignature(buffer);
  if (sig && sig.isImage) {
    return { mimeType: sig.mimeType, ext: sig.ext };
  }
  const clean = (fallbackMimeType || '').split(';')[0]?.trim().toLowerCase();
  if (clean === 'image/jpeg' || clean === 'image/jpg') {
    return { mimeType: 'image/jpeg', ext: '.jpg' };
  }
  if (clean === 'image/webp') {
    return { mimeType: 'image/webp', ext: '.webp' };
  }
  return { mimeType: 'image/png', ext: '.png' };
}

export type RouteRegistrar = (app: Hono, deps: RouteDeps) => void;
