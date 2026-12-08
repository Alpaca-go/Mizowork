import { z } from 'zod';
import type { RouteRegistrar } from './context.ts';

const ProfileSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(120),
  purpose: z.enum(['analysis', 'image_generation']),
  provider: z.enum(['volcengine', 'dashscope', 'openai', 'google', 'openai_compatible']),
  protocol: z.enum(['openai-chat-multimodal', 'seedream-image', 'openai-image', 'gemini-image']),
  modelId: z.string().min(1).max(200),
  baseUrl: z.string().url(),
  maxReferences: z.number().int().min(0).max(10).optional(),
  isDefault: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
  apiKey: z.string().optional(),
});

export const registerSettingsRoutes: RouteRegistrar = (app, deps) => {
  app.get('/api/settings/profiles', (c) => c.json({ profiles: deps.db.listProfiles() }));

  app.post('/api/settings/profiles', async (c) => {
    const parsed = ProfileSchema.parse(await c.req.json());
    const saved = deps.db.saveProfile(parsed);
    return c.json({ profile: saved }, 201);
  });

  app.patch('/api/settings/profiles/:id', async (c) => {
    const id = c.req.param('id');
    const existing = deps.db.getProfile(id);
    if (!existing) return c.json({ error: 'NOT_FOUND' }, 404);
    const parsed = ProfileSchema.partial().parse(await c.req.json());
    const saved = deps.db.saveProfile({
      id,
      name: parsed.name ?? existing.name,
      purpose: parsed.purpose ?? existing.purpose,
      provider: parsed.provider ?? existing.provider,
      protocol: parsed.protocol ?? existing.protocol,
      modelId: parsed.modelId ?? existing.modelId,
      baseUrl: parsed.baseUrl ?? existing.baseUrl,
      maxReferences: parsed.maxReferences ?? existing.maxReferences,
      isDefault: parsed.isDefault ?? existing.isDefault,
      isEnabled: parsed.isEnabled ?? existing.isEnabled,
      apiKey: parsed.apiKey,
    });
    return c.json({ profile: saved });
  });

  app.post('/api/settings/profiles/:id/default', (c) => {
    const updated = deps.db.setDefaultProfile(c.req.param('id'));
    if (!updated) return c.json({ error: 'NOT_FOUND' }, 404);
    return c.json({ profile: updated });
  });

  app.delete('/api/settings/profiles/:id', (c) => {
    const ok = deps.db.deleteProfile(c.req.param('id'));
    if (!ok) return c.json({ error: 'NOT_FOUND' }, 404);
    return c.json({ deleted: true });
  });

  app.post('/api/settings/profiles/:id/test', async (c) => {
    const profile = deps.db.getProfile(c.req.param('id'));
    if (!profile) return c.json({ error: 'NOT_FOUND' }, 404);
    if (profile.purpose === 'analysis') {
      const { provider } = deps.getAnalysisProvider(profile.id);
      const res = await provider.testConnection();
      return c.json(res);
    }
    const { provider } = deps.getImageProvider(profile.id);
    const res = await provider.testConnection();
    return c.json(res);
  });
};
