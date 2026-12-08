import crypto from 'node:crypto';
import { z } from 'zod';
import { ASSET_ROLES, type AssetRole } from '../../core/types/index.ts';
import {
  detectFileSignature,
  sanitizeOriginalName,
  sha256Buffer,
} from '../../core/intake/mime.ts';
import { createThumbnail, inspectImage } from '../../core/intake/prepare.ts';
import { isFileLike, MAX_UPLOAD_BYTES, toArray, type RouteRegistrar } from './context.ts';

export const registerAssetRoutes: RouteRegistrar = (app, deps) => {
  app.post('/api/projects/:id/assets', async (c) => {
    const projectId = c.req.param('id');
    const project = deps.db.getProject(projectId);
    if (!project) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);

    const form = await c.req.parseBody({ all: true });
    const rawRole = String(form.role || 'analysis_source');
    if (!ASSET_ROLES.includes(rawRole as AssetRole)) {
      return c.json({ error: 'INVALID_ASSET_ROLE', message: '无效的资产角色' }, 400);
    }
    const role = rawRole as AssetRole;
    const replaceSlot = String(form.replace || '') === '1' || String(form.replace || '') === 'true';
    const rawFiles = toArray(form.files ?? form.file).filter(isFileLike);
    if (rawFiles.length === 0) {
      return c.json({ error: 'FILES_REQUIRED', message: '请至少上传一个文件' }, 400);
    }

    // Validate all files up-front before writing to disk/DB so partial batches never leak
    const validated: Array<{
      file: File;
      buffer: Buffer;
      sig: NonNullable<ReturnType<typeof detectFileSignature>>;
    }> = [];
    for (const file of rawFiles.slice(0, 20)) {
      const buffer = Buffer.from(await file.arrayBuffer());
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        return c.json(
          { error: 'FILE_SIZE_INVALID', message: `文件「${file.name}」大小超出 24 MiB 限制或为空` },
          400,
        );
      }
      const sig = detectFileSignature(buffer);
      if (!sig) {
        return c.json(
          { error: 'UNSUPPORTED_FILE_TYPE', message: `文件「${file.name}」格式不受支持（仅支持 PNG/JPG/WEBP/GIF 图片）` },
          400,
        );
      }
      if (!sig.isImage) {
        return c.json(
          {
            error: 'PDF_NOT_YET_SUPPORTED',
            message: `文件「${file.name}」为 PDF。当前版本分析模型直接读取页面图像，请先将 PDF 导出为 PNG/JPG 页面图后上传。`,
          },
          400,
        );
      }
      validated.push({ file, buffer, sig });
    }

    // For single-slot brand assets (brand_logo / brand_ip), cleanly replace prior assets when requested
    if (replaceSlot && (role === 'brand_logo' || role === 'brand_ip')) {
      const prior = deps.db.listAssets(projectId).filter((a) => a.role === role);
      for (const old of prior) {
        deps.db.deleteAsset(old.id, projectId);
        await deps.storage.deleteProjectFile(projectId, old.relativePath).catch(() => {});
        await deps.storage.deleteProjectFile(projectId, `prepared/${old.id}-thumb.webp`).catch(() => {});
      }
    }

    const created = [];
    for (const { file, buffer, sig } of validated) {
      const id = crypto.randomUUID();
      const relativePath = `assets/${id}${sig.ext}`;
      await deps.storage.writeProjectFile(projectId, relativePath, buffer);

      let width: number | null = null;
      let height: number | null = null;
      try {
        const meta = await inspectImage(buffer);
        width = meta.width || null;
        height = meta.height || null;
        const thumb = await createThumbnail(buffer, 480);
        await deps.storage.writeProjectFile(projectId, `prepared/${id}-thumb.webp`, thumb);
      } catch {
        // Non-fatal if sharp cannot thumbnail an exotic image
      }

      created.push(
        deps.db.createAsset({
          id,
          projectId,
          role,
          originalName: sanitizeOriginalName(file.name, sig.ext),
          mimeType: sig.mimeType,
          sizeBytes: buffer.length,
          width,
          height,
          sha256: sha256Buffer(buffer),
          relativePath,
        }),
      );
    }

    return c.json({ assets: created }, 201);
  });

  app.patch('/api/projects/:id/assets/:assetId', async (c) => {
    const projectId = c.req.param('id');
    const schema = z.object({ role: z.enum(ASSET_ROLES) });
    const parsed = schema.parse(await c.req.json());
    const updated = deps.db.updateAssetRole(c.req.param('assetId'), parsed.role, projectId);
    if (!updated) return c.json({ error: 'ASSET_NOT_FOUND' }, 404);
    return c.json({ asset: updated });
  });

  app.delete('/api/projects/:id/assets/:assetId', async (c) => {
    const projectId = c.req.param('id');
    const removed = deps.db.deleteAsset(c.req.param('assetId'), projectId);
    if (!removed) return c.json({ error: 'ASSET_NOT_FOUND' }, 404);
    await deps.storage.deleteProjectFile(projectId, removed.relativePath).catch(() => {});
    await deps.storage.deleteProjectFile(projectId, `prepared/${removed.id}-thumb.webp`).catch(() => {});
    return c.json({ deleted: true });
  });
};
