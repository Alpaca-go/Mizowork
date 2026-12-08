import { z } from 'zod';
import { DesignSpecSchema, ProjectFactsSchema } from '../../core/types/index.ts';
import type { RouteRegistrar } from './context.ts';

export const registerProjectRoutes: RouteRegistrar = (app, deps) => {
  app.get('/api/projects', (c) => {
    return c.json({ projects: deps.db.listProjectsWithCounts() });
  });

  app.post('/api/projects', async (c) => {
    const schema = z.object({
      name: z.string().min(1).max(120),
      brandName: z.string().max(120).optional(),
      industry: z.string().max(120).optional(),
      description: z.string().max(2000).optional(),
      facts: ProjectFactsSchema.optional(),
    });
    const parsed = schema.parse(await c.req.json());
    const project = deps.db.createProject(parsed);
    return c.json({ project }, 201);
  });

  app.get('/api/projects/:id', (c) => {
    const id = c.req.param('id');
    const project = deps.db.getProject(id);
    if (!project) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);
    return c.json({
      project,
      assets: deps.db.listAssets(id),
      analyses: deps.db.listAnalyses(id),
      specs: deps.db.listSpecs(id),
      generations: deps.db.listGenerations(id),
    });
  });

  app.patch('/api/projects/:id', async (c) => {
    const projectId = c.req.param('id');
    const schema = z.object({
      name: z.string().min(1).max(120).optional(),
      brandName: z.string().max(120).optional(),
      industry: z.string().max(120).optional(),
      description: z.string().max(2000).optional(),
      facts: ProjectFactsSchema.optional(),
      activeSpecId: z.string().nullable().optional(),
    });
    const parsed = schema.parse(await c.req.json());
    if (parsed.activeSpecId) {
      const spec = deps.db.getSpec(parsed.activeSpecId);
      if (!spec || spec.projectId !== projectId) {
        return c.json({ error: 'SPEC_NOT_FOUND', message: '目标设计规格不属于该项目' }, 404);
      }
    }
    const updated = deps.db.updateProject(projectId, parsed);
    if (!updated) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);
    return c.json({ project: updated });
  });

  app.delete('/api/projects/:id', async (c) => {
    const id = c.req.param('id');
    const deleted = deps.db.deleteProject(id);
    if (!deleted) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);
    await deps.storage.deleteProjectDir(id);
    return c.json({ deleted: true });
  });

  // ── Design Specs CRUD ─────────────────────────────────────────────────
  app.get('/api/projects/:id/specs', (c) => {
    const projectId = c.req.param('id');
    if (!deps.db.getProject(projectId)) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);
    return c.json({ specs: deps.db.listSpecs(projectId) });
  });

  app.post('/api/projects/:id/specs', async (c) => {
    const projectId = c.req.param('id');
    if (!deps.db.getProject(projectId)) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);
    const schema = z.object({ title: z.string().min(1).max(120), spec: DesignSpecSchema });
    const parsed = schema.parse(await c.req.json());
    const created = deps.db.createSpec({ projectId, title: parsed.title, spec: parsed.spec });
    return c.json({ spec: created }, 201);
  });

  app.patch('/api/projects/:id/specs/:specId', async (c) => {
    const projectId = c.req.param('id');
    const schema = z.object({ title: z.string().min(1).max(120).optional(), spec: DesignSpecSchema.optional() });
    const parsed = schema.parse(await c.req.json());
    const updated = deps.db.updateSpec(c.req.param('specId'), parsed, projectId);
    if (!updated) return c.json({ error: 'SPEC_NOT_FOUND' }, 404);
    return c.json({ spec: updated });
  });
};
