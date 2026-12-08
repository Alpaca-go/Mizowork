import type { RouteRegistrar } from './context.ts';

export const registerFileRoutes: RouteRegistrar = (app, deps) => {
  app.get('/api/files/assets/:assetId', async (c) => {
    const asset = deps.db.getAsset(c.req.param('assetId'));
    if (!asset) return c.json({ error: 'NOT_FOUND' }, 404);
    const wantThumb = c.req.query('thumb') === '1';
    if (wantThumb && asset.mimeType.startsWith('image/')) {
      try {
        const thumb = await deps.storage.readProjectFile(asset.projectId, `prepared/${asset.id}-thumb.webp`);
        return new Response(new Uint8Array(thumb), {
          headers: {
            'content-type': 'image/webp',
            'cache-control': 'private, max-age=31536000, immutable',
            'x-content-type-options': 'nosniff',
          },
        });
      } catch {
        // fallback to original
      }
    }
    const buf = await deps.storage.readProjectFile(asset.projectId, asset.relativePath);
    return new Response(new Uint8Array(buf), {
      headers: {
        'content-type': asset.mimeType,
        'cache-control': 'private, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      },
    });
  });

  app.get('/api/files/generations/:genId', async (c) => {
    const gen = deps.db.getGeneration(c.req.param('genId'));
    if (!gen || !gen.outputPath) return c.json({ error: 'NOT_FOUND' }, 404);
    const wantThumb = c.req.query('thumb') === '1' && gen.thumbPath;
    if (wantThumb) {
      try {
        const thumb = await deps.storage.readProjectFile(gen.projectId, gen.thumbPath!);
        return new Response(new Uint8Array(thumb), {
          headers: {
            'content-type': 'image/webp',
            'cache-control': 'private, max-age=31536000, immutable',
            'x-content-type-options': 'nosniff',
          },
        });
      } catch {
        // fallback
      }
    }
    const buf = await deps.storage.readProjectFile(gen.projectId, gen.outputPath);
    return new Response(new Uint8Array(buf), {
      headers: {
        'content-type': gen.outputMimeType || 'image/png',
        'cache-control': 'private, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      },
    });
  });

  app.get('/api/files/atlas/:imgId', async (c) => {
    const img = deps.db.getAtlasImage(c.req.param('imgId'));
    if (!img) return c.json({ error: 'NOT_FOUND' }, 404);
    const buf = await deps.storage.readAtlasFile(img.atlasId, img.relativePath);
    return new Response(new Uint8Array(buf), {
      headers: {
        'content-type': img.mimeType,
        'cache-control': 'private, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      },
    });
  });
};
