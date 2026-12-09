import { z } from 'zod';
import { sha256Buffer } from '../../core/intake/mime.ts';
import { prepareAnalysisImages, prepareImageForModel } from '../../core/intake/prepare.ts';
import {
  expandDirectionToSpec,
  reverseReferenceToSpec,
  runMaterialAnalysis,
} from '../../core/analysis/index.ts';
import type { RouteRegistrar } from './context.ts';

export const registerAnalysisRoutes: RouteRegistrar = (app, deps) => {
  // ── Entry A: Material Analysis -> Diagnosis + 2~3 Direction Cards ────
  app.post('/api/projects/:id/analyze', async (c) => {
    const projectId = c.req.param('id');
    const project = deps.db.getProject(projectId);
    if (!project) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);

    const body = (await c.req.json().catch(() => ({}))) as { profileId?: string };
    const { provider, profile } = deps.getAnalysisProvider(body.profileId);

    const assets = deps.db.listAssets(projectId);
    const sourceImages = assets
      .filter((a) => a.role === 'analysis_source' && a.mimeType.startsWith('image/'))
      .sort((a, b) => a.originalName.localeCompare(b.originalName, 'zh-CN', { numeric: true }));
    if (sourceImages.length === 0) {
      return c.json(
        { error: 'NO_ANALYSIS_IMAGES', message: '请先上传至少 1 张分析素材图片（Logo 和 IP 原画不作为分析素材）' },
        400,
      );
    }

    const fingerprint = sha256Buffer(
      Buffer.from(
        JSON.stringify({
          project: { name: project.name, brandName: project.brandName, industry: project.industry, facts: project.facts },
          assets: sourceImages.map((a) => a.sha256),
        }),
      ),
    );
    const analysis = deps.db.createAnalysis({
      projectId,
      mode: 'material_analysis',
      provider: profile.provider,
      model: profile.modelId,
      inputFingerprint: fingerprint,
    });

    const controller = new AbortController();
    deps.activeAborts.set(analysis.id, controller);
    deps.sse.emit('analysis:progress', {
      projectId,
      analysisId: analysis.id,
      taskId: analysis.id,
      stage: 'preparing',
      message: '正在整理分析素材…',
    });

    try {
      const loaded = await Promise.all(
        sourceImages.map(async (a) => ({
          name: a.originalName,
          buffer: await deps.storage.readProjectFile(projectId, a.relativePath),
        })),
      );
      const prepared = await prepareAnalysisImages(loaded);

      deps.sse.emit('analysis:progress', {
        projectId,
        analysisId: analysis.id,
        taskId: analysis.id,
        stage: 'reasoning',
        message: '正在分析品牌视觉并构思多个空间方向…',
      });
      const { output, durationMs } = await runMaterialAnalysis({
        provider,
        projectName: project.name,
        brandName: project.brandName,
        industry: project.industry,
        description: project.description,
        facts: project.facts,
        hasLogo: assets.some((a) => a.role === 'brand_logo'),
        hasIp: assets.some((a) => a.role === 'brand_ip'),
        images: prepared,
        signal: controller.signal,
      });

      const finished = deps.db.completeAnalysis(analysis.id, {
        status: 'completed',
        diagnosis: output,
        directions: output.directions,
        durationMs,
      });
      deps.sse.emit('analysis:progress', {
        projectId,
        analysisId: analysis.id,
        taskId: analysis.id,
        stage: 'completed',
        message: '分析完成，请选择一个空间方向',
      });
      return c.json({ analysis: finished });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const status = controller.signal.aborted ? 'cancelled' : 'failed';
      deps.db.completeAnalysis(analysis.id, { status, errorMessage: msg });
      deps.sse.emit('analysis:progress', {
        projectId,
        analysisId: analysis.id,
        taskId: analysis.id,
        stage: status,
        message: msg,
      });
      throw error;
    } finally {
      deps.activeAborts.delete(analysis.id);
    }
  });

  // ── Expand Selected Direction Card -> DesignSpec ──────────────────────
  app.post('/api/projects/:id/analyses/:aid/select', async (c) => {
    const projectId = c.req.param('id');
    const analysisId = c.req.param('aid');
    const project = deps.db.getProject(projectId);
    const analysis = deps.db.getAnalysis(analysisId);
    if (!project || !analysis || analysis.projectId !== projectId) {
      return c.json({ error: 'ANALYSIS_NOT_FOUND' }, 404);
    }
    const schema = z.object({ directionId: z.string().min(1), profileId: z.string().optional() });
    const { directionId, profileId } = schema.parse(await c.req.json());
    const direction = analysis.directions.find((d) => d.id === directionId);
    if (!direction) {
      return c.json({ error: 'DIRECTION_NOT_FOUND', message: '找不到对应方向卡' }, 404);
    }

    const { provider } = deps.getAnalysisProvider(profileId);
    const controller = new AbortController();
    const taskId = `expand-${analysisId}`;
    deps.activeAborts.set(taskId, controller);
    deps.sse.emit('analysis:progress', {
      projectId,
      analysisId,
      taskId,
      stage: 'expanding',
      message: `正在将「${direction.title}」展开为设计规格…`,
    });

    try {
      const { spec } = await expandDirectionToSpec({
        provider,
        projectName: project.name,
        brandName: project.brandName,
        industry: project.industry,
        facts: project.facts,
        diagnosis: analysis.diagnosis,
        direction,
        signal: controller.signal,
      });

      deps.db.completeAnalysis(analysisId, { status: 'completed', selectedDirectionId: directionId });
      const specRecord = deps.db.createSpec({
        projectId,
        sourceAnalysisId: analysisId,
        title: direction.title,
        spec,
      });
      deps.sse.emit('analysis:progress', {
        projectId,
        analysisId,
        taskId,
        stage: 'spec_ready',
        message: '设计规格已生成',
      });
      return c.json({ spec: specRecord });
    } finally {
      deps.activeAborts.delete(taskId);
    }
  });

  // ── Entry B: Reverse Reference Images -> DesignSpec ───────────────────
  app.post('/api/projects/:id/reverse-direction', async (c) => {
    const projectId = c.req.param('id');
    const project = deps.db.getProject(projectId);
    if (!project) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);

    const schema = z.object({
      assetIds: z.array(z.string().min(1)).max(3).default([]),
      atlasImageIds: z.array(z.string().min(1)).max(3).default([]),
      userNote: z.string().max(2000).optional(),
      profileId: z.string().optional(),
    });
    const parsed = schema.parse(await c.req.json());
    const { provider, profile } = deps.getAnalysisProvider(parsed.profileId);

    const refAssets = parsed.assetIds
      .map((id) => deps.db.getAsset(id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a && a.projectId === projectId && a.mimeType.startsWith('image/')));
    const refAtlasImages = parsed.atlasImageIds
      .map((id) => deps.db.getAtlasImage(id))
      .filter((img): img is NonNullable<typeof img> => Boolean(img && img.mimeType.startsWith('image/')));

    const combinedRefs: Array<
      | { kind: 'asset'; sha256: string; name: string; read: () => Promise<Buffer> }
      | { kind: 'atlas'; sha256: string; name: string; read: () => Promise<Buffer> }
    > = [
      ...refAssets.map((asset) => ({
        kind: 'asset' as const,
        sha256: asset.sha256,
        name: asset.originalName,
        read: () => deps.storage.readProjectFile(projectId, asset.relativePath),
      })),
      ...refAtlasImages.map((img) => ({
        kind: 'atlas' as const,
        sha256: img.sha256,
        name: img.originalName,
        read: () => deps.storage.readAtlasFile(img.atlasId, img.relativePath),
      })),
    ].slice(0, 3);

    if (combinedRefs.length === 0) {
      return c.json({ error: 'REFERENCE_IMAGES_REQUIRED', message: '请选择 1~3 张有效的意向参考图（项目空间参考或图集图片）' }, 400);
    }

    const analysis = deps.db.createAnalysis({
      projectId,
      mode: 'reference_reverse',
      provider: profile.provider,
      model: profile.modelId,
      inputFingerprint: sha256Buffer(Buffer.from(combinedRefs.map((a) => a.sha256).join(','))),
    });
    const controller = new AbortController();
    deps.activeAborts.set(analysis.id, controller);
    deps.sse.emit('analysis:progress', {
      projectId,
      analysisId: analysis.id,
      taskId: analysis.id,
      stage: 'reversing',
      message: '正在从参考图反推空间设计语言…',
    });

    try {
      const prepared = await Promise.all(
        combinedRefs.map(async (ref) => {
          const buf = await ref.read();
          const ready = await prepareImageForModel(buf, 1440);
          return { ...ready, label: ref.name };
        }),
      );
      const { title, spec, durationMs } = await reverseReferenceToSpec({
        provider,
        projectName: project.name,
        brandName: project.brandName,
        industry: project.industry,
        facts: project.facts,
        userNote: parsed.userNote ?? '',
        images: prepared,
        signal: controller.signal,
      });

      deps.db.completeAnalysis(analysis.id, { status: 'completed', durationMs });
      const specRecord = deps.db.createSpec({
        projectId,
        sourceAnalysisId: analysis.id,
        title,
        spec,
      });
      deps.sse.emit('analysis:progress', {
        projectId,
        analysisId: analysis.id,
        taskId: analysis.id,
        stage: 'spec_ready',
        message: '参考图反推完成',
      });
      return c.json({ analysis: deps.db.getAnalysis(analysis.id), spec: specRecord });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const status = controller.signal.aborted ? 'cancelled' : 'failed';
      deps.db.completeAnalysis(analysis.id, { status, errorMessage: msg });
      deps.sse.emit('analysis:progress', {
        projectId,
        analysisId: analysis.id,
        taskId: analysis.id,
        stage: status,
        message: msg,
      });
      throw error;
    } finally {
      deps.activeAborts.delete(analysis.id);
    }
  });
};
