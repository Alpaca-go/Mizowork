import crypto from 'node:crypto';
import { z } from 'zod';
import {
  detectFileSignature,
  sanitizeOriginalName,
  sha256Buffer,
} from '../../core/intake/mime.ts';
import { isFileLike, MAX_UPLOAD_BYTES, toArray, type RouteRegistrar } from './context.ts';

export const registerAtlasRoutes: RouteRegistrar = (app, deps) => {
  app.get('/api/atlas', (c) => {
    const items = deps.db.listAtlasItems({
      query: c.req.query('q'),
      industry: c.req.query('industry'),
      kind: c.req.query('kind'),
    });
    return c.json({ items });
  });

  app.post('/api/atlas', async (c) => {
    const schema = z.object({
      title: z.string().min(1).max(120),
      kind: z.enum(['reference_atlas', 'accepted_case']).default('reference_atlas'),
      industry: z.string().max(120).optional(),
      styleTags: z.array(z.string()).optional(),
      likes: z.string().max(2000).optional(),
      preconditions: z.string().max(2000).optional(),
      avoidBoundaries: z.string().max(2000).optional(),
    });
    const parsed = schema.parse(await c.req.json());
    const item = deps.db.createAtlasItem(parsed);
    return c.json({ item }, 201);
  });

  app.patch('/api/atlas/:id', async (c) => {
    const schema = z.object({
      title: z.string().min(1).max(120).optional(),
      industry: z.string().max(120).optional(),
      styleTags: z.array(z.string()).optional(),
      likes: z.string().max(2000).optional(),
      preconditions: z.string().max(2000).optional(),
      avoidBoundaries: z.string().max(2000).optional(),
    });
    const parsed = schema.parse(await c.req.json());
    const updated = deps.db.updateAtlasItem(c.req.param('id'), parsed);
    if (!updated) return c.json({ error: 'ATLAS_NOT_FOUND' }, 404);
    return c.json({ item: updated });
  });

  app.delete('/api/atlas/:id', async (c) => {
    const id = c.req.param('id');
    const deleted = deps.db.deleteAtlasItem(id);
    if (!deleted) return c.json({ error: 'ATLAS_NOT_FOUND' }, 404);
    await deps.storage.deleteAtlasDir(id);
    return c.json({ deleted: true });
  });

  app.post('/api/atlas/:id/images', async (c) => {
    const atlasId = c.req.param('id');
    if (!deps.db.getAtlasItem(atlasId)) return c.json({ error: 'ATLAS_NOT_FOUND' }, 404);

    const form = await c.req.parseBody({ all: true });
    const rawFiles = toArray(form.files ?? form.file).filter(isFileLike);
    if (rawFiles.length === 0) {
      return c.json({ error: 'FILES_REQUIRED', message: '请上传至少一张图片' }, 400);
    }

    const validated: Array<{
      file: File;
      buffer: Buffer;
      sig: NonNullable<ReturnType<typeof detectFileSignature>>;
    }> = [];
    for (const file of rawFiles.slice(0, 12)) {
      const buffer = Buffer.from(await file.arrayBuffer());
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        return c.json(
          { error: 'FILE_SIZE_INVALID', message: `「${file.name}」大小超出 24 MiB 限制或为空` },
          400,
        );
      }
      const sig = detectFileSignature(buffer);
      if (!sig || !sig.isImage) {
        return c.json({ error: 'IMAGE_REQUIRED', message: `「${file.name}」不是受支持的图片格式` }, 400);
      }
      validated.push({ file, buffer, sig });
    }

    const added = [];
    for (const { file, buffer, sig } of validated) {
      const imgId = crypto.randomUUID();
      const relPath = `images/${imgId}${sig.ext}`;
      await deps.storage.writeAtlasFile(atlasId, relPath, buffer);
      added.push(
        deps.db.addAtlasImage({
          id: imgId,
          atlasId,
          originalName: sanitizeOriginalName(file.name, sig.ext),
          mimeType: sig.mimeType,
          sizeBytes: buffer.length,
          sha256: sha256Buffer(buffer),
          relativePath: relPath,
        }),
      );
    }

    return c.json({ images: added, item: deps.db.getAtlasItem(atlasId) }, 201);
  });

  app.delete('/api/atlas/:id/images/:imageId', async (c) => {
    const atlasId = c.req.param('id');
    const imageId = c.req.param('imageId');
    const removed = deps.db.deleteAtlasImage(atlasId, imageId);
    if (!removed) return c.json({ error: 'ATLAS_IMAGE_NOT_FOUND' }, 404);
    await deps.storage.deleteAtlasFile(atlasId, removed.relativePath).catch(() => {});
    return c.json({ deleted: true, item: deps.db.getAtlasItem(atlasId) });
  });
};
