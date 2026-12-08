import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { assertInside } from '../../core/intake/mime.ts';
import type { MizoworkPaths } from '../paths.ts';

function tempSuffix(): string {
  return `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
}

export class LocalFileStorage {
  private readonly paths: MizoworkPaths;

  constructor(paths: MizoworkPaths) {
    this.paths = paths;
  }

  resolveProjectPath(projectId: string, ...segments: string[]): string {
    const projectRoot = assertInside(this.paths.projectsDir, path.join(this.paths.projectsDir, projectId));
    return assertInside(projectRoot, path.join(projectRoot, ...segments));
  }

  resolveAtlasPath(atlasId: string, ...segments: string[]): string {
    const atlasRoot = assertInside(this.paths.atlasDir, path.join(this.paths.atlasDir, atlasId));
    return assertInside(atlasRoot, path.join(atlasRoot, ...segments));
  }

  async writeProjectFile(projectId: string, relativePath: string, data: Buffer | string): Promise<string> {
    const target = this.resolveProjectPath(projectId, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp-${tempSuffix()}`;
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, target);
    return target;
  }

  async readProjectFile(projectId: string, relativePath: string): Promise<Buffer> {
    const target = this.resolveProjectPath(projectId, relativePath);
    return fs.readFile(target);
  }

  async deleteProjectFile(projectId: string, relativePath: string): Promise<void> {
    const target = this.resolveProjectPath(projectId, relativePath);
    await fs.rm(target, { force: true });
  }

  async deleteProjectDir(projectId: string): Promise<void> {
    const target = this.resolveProjectPath(projectId);
    await fs.rm(target, { recursive: true, force: true });
  }

  async writeAtlasFile(atlasId: string, relativePath: string, data: Buffer | string): Promise<string> {
    const target = this.resolveAtlasPath(atlasId, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp-${tempSuffix()}`;
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, target);
    return target;
  }

  async readAtlasFile(atlasId: string, relativePath: string): Promise<Buffer> {
    const target = this.resolveAtlasPath(atlasId, relativePath);
    return fs.readFile(target);
  }

  async deleteAtlasFile(atlasId: string, relativePath: string): Promise<void> {
    const target = this.resolveAtlasPath(atlasId, relativePath);
    await fs.rm(target, { force: true });
  }

  async deleteAtlasDir(atlasId: string): Promise<void> {
    const target = this.resolveAtlasPath(atlasId);
    await fs.rm(target, { recursive: true, force: true });
  }
}
