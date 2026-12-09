import crypto from 'node:crypto';
import { z } from 'zod';
import {
  LOGO_MODES,
  PRICE_POLICIES,
  REJECT_REASONS,
  type GenerationReferenceRecord,
  type GenerationRoute,
  type RejectReasonCode,
} from '../../core/types/index.ts';
import { sha256Buffer } from '../../core/intake/mime.ts';
import {
  createThumbnail,
  inspectImage,
  prepareReferenceImageForModel,
} from '../../core/intake/prepare.ts';
import {
  applyDirectorGuardrails,
  distillDirectorPrompt,
  refineDirectorPrompt,
} from '../../core/director/index.ts';
import type { AnalysisProvider } from '../../core/providers/index.ts';
import { detectGeneratedImageFormat, type RouteRegistrar } from './context.ts';

export const registerGenerationRoutes: RouteRegistrar = (app, deps) => {
  // ── Prompt Director: Distill or One-Sentence Refine ───────────────────
  app.post('/api/projects/:id/director-prompt', async (c) => {
    const projectId = c.req.param('id');
    const project = deps.db.getProject(projectId);
    if (!project) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);

    const schema = z.object({
      mode: z.enum(['distill', 'refine']).default('distill'),
      specId: z.string().optional(),
      sceneType: z.string().default('reception'),
      shotType: z.string().default('three_quarter_wide'),
      aspectRatio: z.string().default('16:9'),
      logoMode: z.enum(LOGO_MODES).default('reserved'),
      pricePolicy: z.enum(PRICE_POLICIES).default('none'),
      hasSpaceRef: z.boolean().default(false),
      hasIpRef: z.boolean().default(false),
      hasLogoRef: z.boolean().default(false),
      extraInstruction: z.string().max(1500).optional(),
      atlasIds: z.array(z.string()).default([]),
      useLlm: z.boolean().default(true),
      profileId: z.string().optional(),
      imageProfileId: z.string().optional(),
      targetLanguage: z.enum(['zh', 'en']).optional(),
      // refine fields
      currentPrompt: z.string().optional(),
      currentNegativePrompt: z.string().optional(),
      refinement: z.string().max(1000).optional(),
    });
    const parsed = schema.parse(await c.req.json());

    if (parsed.mode === 'refine') {
      if (!parsed.currentPrompt?.trim() || !parsed.refinement?.trim()) {
        return c.json({ error: 'REFINE_INPUT_REQUIRED', message: '请提供当前提示词与微调意见' }, 400);
      }
      const { provider } = deps.getAnalysisProvider(parsed.profileId);
      const result = await refineDirectorPrompt({
        provider,
        currentPrompt: parsed.currentPrompt,
        currentNegativePrompt: parsed.currentNegativePrompt ?? '',
        refinement: parsed.refinement,
        brandName: project.brandName || project.name,
        logoMode: parsed.logoMode,
        pricePolicy: parsed.pricePolicy,
        hasIpRef: parsed.hasIpRef,
        hasLogoRef: parsed.hasLogoRef,
      });
      return c.json(result);
    }

    let requestedSpec = null;
    if (parsed.specId) {
      const found = deps.db.getSpec(parsed.specId);
      if (!found || found.projectId !== projectId) {
        return c.json({ error: 'SPEC_NOT_FOUND', message: '指定的设计规格不存在或不属于当前项目' }, 404);
      }
      requestedSpec = found;
    }
    const specRecord =
      requestedSpec ??
      (project.activeSpecId ? deps.db.getSpec(project.activeSpecId) : null) ??
      deps.db.listSpecs(projectId)[0] ??
      null;
    if (!specRecord || specRecord.projectId !== projectId) {
      return c.json({ error: 'SPEC_REQUIRED', message: '请先选定一个空间方向或反推设计规格' }, 400);
    }

    const atlasEntries = parsed.atlasIds
      .map((id) => deps.db.getAtlasItem(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    let analysisProvider: AnalysisProvider | null = null;
    if (parsed.useLlm) {
      try {
        analysisProvider = deps.getAnalysisProvider(parsed.profileId).provider;
      } catch {
        analysisProvider = null;
      }
    }

    // Automatically align prompt language & engine style to target image model
    const imgProfile =
      (parsed.imageProfileId ? deps.db.getProfile(parsed.imageProfileId) : null) ??
      deps.db.getDefaultProfile('image_generation');
    const targetLanguage = parsed.targetLanguage ?? (imgProfile?.protocol === 'openai-image' ? 'en' : 'zh');
    const targetProtocol = imgProfile?.protocol;

    const result = await distillDirectorPrompt(
      {
        brandName: project.brandName || project.name,
        industry: project.industry,
        spec: specRecord.spec,
        sceneType: parsed.sceneType,
        shotType: parsed.shotType,
        aspectRatio: parsed.aspectRatio,
        logoMode: parsed.logoMode,
        pricePolicy: parsed.pricePolicy,
        hasSpaceRef: parsed.hasSpaceRef,
        hasIpRef: parsed.hasIpRef,
        hasLogoRef: parsed.hasLogoRef,
        extraInstruction: parsed.extraInstruction,
        atlasEntries,
        targetLanguage,
        targetProtocol,
      },
      analysisProvider,
    );
    return c.json({ ...result, specId: specRecord.id });
  });

  // ── Controlled Image Generation ───────────────────────────────────────
  app.post('/api/projects/:id/generate', async (c) => {
    const projectId = c.req.param('id');
    const project = deps.db.getProject(projectId);
    if (!project) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);

    const schema = z.object({
      specId: z.string().nullable().optional(),
      parentGenerationId: z.string().nullable().optional(),
      sceneType: z.string().default('reception'),
      shotType: z.string().default('three_quarter_wide'),
      aspectRatio: z.string().default('16:9'),
      logoMode: z.enum(LOGO_MODES).default('reserved'),
      pricePolicy: z.enum(PRICE_POLICIES).default('none'),
      directorPrompt: z.string().min(10),
      finalPrompt: z.string().min(10),
      negativePrompt: z.string().default(''),
      spaceReferenceAssetId: z.string().nullable().optional(),
      spaceReferenceAtlasImageId: z.string().nullable().optional(),
      ipAssetId: z.string().nullable().optional(),
      logoAssetId: z.string().nullable().optional(),
      atlasIds: z.array(z.string()).default([]),
      profileId: z.string().optional(),
    });
    const parsed = schema.parse(await c.req.json());

    let resolvedSpecId = parsed.specId ?? project.activeSpecId;
    if (resolvedSpecId) {
      const spec = deps.db.getSpec(resolvedSpecId);
      if (!spec || spec.projectId !== projectId) {
        resolvedSpecId = null;
      }
    }

    const { provider, profile } = deps.getImageProvider(parsed.profileId);

    // Build explicit, ordered reference payload
    const refSpecs: Array<{
      id: string;
      source: 'project_asset' | 'atlas_image';
      role: 'space' | 'brand_ip' | 'brand_logo';
    }> = [];
    if (parsed.ipAssetId) refSpecs.push({ id: parsed.ipAssetId, source: 'project_asset', role: 'brand_ip' });
    if (parsed.logoAssetId && parsed.logoMode === 'in_image') {
      refSpecs.push({ id: parsed.logoAssetId, source: 'project_asset', role: 'brand_logo' });
    }
    if (parsed.spaceReferenceAssetId) {
      refSpecs.push({ id: parsed.spaceReferenceAssetId, source: 'project_asset', role: 'space' });
    } else if (parsed.spaceReferenceAtlasImageId) {
      refSpecs.push({ id: parsed.spaceReferenceAtlasImageId, source: 'atlas_image', role: 'space' });
    }

    const loadedRefs: Array<{
      meta: GenerationReferenceRecord;
      mimeType: string;
      data: Buffer;
    }> = [];
    for (const [idx, item] of refSpecs.entries()) {
      if (item.source === 'atlas_image') {
        const img = deps.db.getAtlasImage(item.id);
        if (!img) {
          return c.json({ error: 'REFERENCE_ASSET_NOT_FOUND', message: `图集参考图不存在：${item.id}` }, 400);
        }
        const rawData = await deps.storage.readAtlasFile(img.atlasId, img.relativePath);
        const preparedRef = await prepareReferenceImageForModel(rawData, img.mimeType, item.role).catch(() => ({
          data: rawData,
          mimeType: img.mimeType,
        }));
        loadedRefs.push({
          meta: {
            assetId: img.id,
            source: 'atlas_image',
            role: item.role,
            originalName: img.originalName,
            sha256: img.sha256,
            order: idx,
          },
          mimeType: preparedRef.mimeType,
          data: preparedRef.data,
        });
        continue;
      }
      const asset = deps.db.getAsset(item.id);
      if (!asset || asset.projectId !== projectId) {
        return c.json({ error: 'REFERENCE_ASSET_NOT_FOUND', message: `参考资产不存在：${item.id}` }, 400);
      }
      const rawData = await deps.storage.readProjectFile(projectId, asset.relativePath);
      const preparedRef = await prepareReferenceImageForModel(rawData, asset.mimeType, item.role).catch(() => ({
        data: rawData,
        mimeType: asset.mimeType,
      }));
      loadedRefs.push({
        meta: {
          assetId: asset.id,
          source: 'project_asset',
          role: item.role,
          originalName: asset.originalName,
          sha256: asset.sha256,
          order: idx,
        },
        mimeType: preparedRef.mimeType,
        data: preparedRef.data,
      });
    }

    const route: GenerationRoute =
      loadedRefs.some((r) => r.meta.role === 'brand_ip' || r.meta.role === 'brand_logo')
        ? 'brand_reference'
        : loadedRefs.some((r) => r.meta.role === 'space')
          ? 'space_reference'
          : 'text_only';

    const guarded = applyDirectorGuardrails(
      { prompt: parsed.finalPrompt, negativePrompt: parsed.negativePrompt },
      {
        brandName: project.brandName || project.name,
        logoMode: parsed.logoMode,
        pricePolicy: parsed.pricePolicy,
        hasIpRef: loadedRefs.some((r) => r.meta.role === 'brand_ip'),
        hasLogoRef: loadedRefs.some((r) => r.meta.role === 'brand_logo'),
      },
    );

    const gen = deps.db.createGeneration({
      projectId,
      specId: resolvedSpecId,
      parentGenerationId: parsed.parentGenerationId ?? null,
      route,
      sceneType: parsed.sceneType,
      shotType: parsed.shotType,
      aspectRatio: parsed.aspectRatio,
      logoMode: parsed.logoMode,
      pricePolicy: parsed.pricePolicy,
      directorPrompt: parsed.directorPrompt,
      finalPrompt: guarded.prompt,
      negativePrompt: guarded.negativePrompt,
      references: loadedRefs.map((r) => r.meta),
      atlasIds: parsed.atlasIds,
      provider: profile.provider,
      model: profile.modelId,
    });

    const controller = new AbortController();
    deps.activeAborts.set(gen.id, controller);
    deps.sse.emit('generation:progress', {
      projectId,
      generationId: gen.id,
      taskId: gen.id,
      status: 'generating',
      message: '正在渲染空间效果图…',
    });

    try {
      const output = await provider.generate({
        prompt: guarded.prompt,
        negativePrompt: guarded.negativePrompt,
        aspectRatio: parsed.aspectRatio,
        resolution: '2K',
        references: loadedRefs.map((r) => ({
          role: r.meta.role,
          mimeType: r.mimeType,
          data: r.data,
        })),
        signal: controller.signal,
      });

      const format = detectGeneratedImageFormat(output.imageBuffer, output.mimeType);
      const outputPath = `generations/${gen.id}/output${format.ext}`;
      const thumbPath = `generations/${gen.id}/thumb.webp`;
      await deps.storage.writeProjectFile(projectId, outputPath, output.imageBuffer);

      let width: number | null = output.width ?? null;
      let height: number | null = output.height ?? null;
      try {
        const meta = await inspectImage(output.imageBuffer);
        width = meta.width || width;
        height = meta.height || height;
        const thumb = await createThumbnail(output.imageBuffer, 640);
        await deps.storage.writeProjectFile(projectId, thumbPath, thumb);
      } catch {
        // Non-fatal
      }

      const outputSha256 = sha256Buffer(output.imageBuffer);
      const finished = deps.db.finishGeneration(gen.id, {
        status: 'succeeded',
        outputPath,
        outputMimeType: format.mimeType,
        thumbPath,
        outputSha256,
        width,
        height,
        durationMs: output.durationMs,
      });

      // Immutable evidence snapshot alongside output image
      await deps.storage.writeProjectFile(
        projectId,
        `generations/${gen.id}/snapshot.json`,
        JSON.stringify(
          {
            schemaVersion: '1.0',
            generation: finished,
            guardrailWarnings: guarded.warnings,
            recordedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
      );

      deps.sse.emit('generation:progress', {
        projectId,
        generationId: gen.id,
        taskId: gen.id,
        status: 'succeeded',
        message: '效果图生成完成',
      });
      return c.json({ generation: finished, warnings: guarded.warnings }, 201);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const status = controller.signal.aborted ? 'cancelled' : 'failed';
      deps.db.finishGeneration(gen.id, { status, errorMessage: msg });
      deps.sse.emit('generation:progress', {
        projectId,
        generationId: gen.id,
        taskId: gen.id,
        status,
        message: msg,
      });
      throw error;
    } finally {
      deps.activeAborts.delete(gen.id);
    }
  });

  app.get('/api/projects/:id/generations', (c) => {
    const projectId = c.req.param('id');
    if (!deps.db.getProject(projectId)) return c.json({ error: 'PROJECT_NOT_FOUND' }, 404);
    return c.json({ generations: deps.db.listGenerations(projectId) });
  });

  const cancelTaskHandler = (id: string) => {
    const controller = deps.activeAborts.get(id);
    if (controller) {
      controller.abort(new Error('USER_CANCELLED'));
      return true;
    }
    return false;
  };

  app.post('/api/generations/:id/cancel', (c) => {
    return c.json({ cancelled: cancelTaskHandler(c.req.param('id')) });
  });

  app.post('/api/tasks/:id/cancel', (c) => {
    return c.json({ cancelled: cancelTaskHandler(c.req.param('id')) });
  });

  // ── Human Acceptance & One-Click Promotion to Atlas ───────────────────
  app.post('/api/generations/:id/accept', async (c) => {
    const gen = deps.db.getGeneration(c.req.param('id'));
    if (!gen) return c.json({ error: 'GENERATION_NOT_FOUND' }, 404);
    const validCodes = REJECT_REASONS.map((r) => r.code) as [RejectReasonCode, ...RejectReasonCode[]];
    const schema = z.object({
      decision: z.enum(['accepted', 'rejected']),
      reasons: z.array(z.enum(validCodes)).default([]),
      note: z.string().max(1000).default(''),
    });
    const parsed = schema.parse(await c.req.json());
    const acceptance = deps.db.saveAcceptance({
      generationId: gen.id,
      projectId: gen.projectId,
      decision: parsed.decision,
      reasons: parsed.decision === 'rejected' ? parsed.reasons : [],
      note: parsed.note,
    });
    return c.json({ acceptance });
  });

  app.post('/api/generations/:id/promote-to-atlas', async (c) => {
    const gen = deps.db.getGeneration(c.req.param('id'));
    if (!gen || !gen.outputPath) {
      return c.json({ error: 'GENERATION_NOT_FOUND' }, 404);
    }
    if (gen.acceptance?.decision !== 'accepted') {
      return c.json(
        { error: 'ACCEPTANCE_REQUIRED', message: '请先将效果图人工验收标记为「通过」后再沉淀入案例库' },
        400,
      );
    }
    // Idempotent: return existing promoted case if already promoted
    if (gen.acceptance.promotedAtlasId) {
      const existing = deps.db.getAtlasItem(gen.acceptance.promotedAtlasId);
      if (existing) {
        return c.json({ atlasItem: existing, alreadyPromoted: true }, 200);
      }
    }

    const project = deps.db.getProject(gen.projectId);
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      likes?: string;
      preconditions?: string;
      avoidBoundaries?: string;
      styleTags?: string[];
    };

    const atlasItem = deps.db.createAtlasItem({
      kind: 'accepted_case',
      title: body.title?.trim() || `${project?.name || '已验收作品'} · ${gen.sceneType}`,
      industry: project?.industry || '',
      styleTags: body.styleTags ?? [gen.sceneType, gen.route],
      likes: body.likes?.trim() || gen.acceptance.note || gen.finalPrompt.slice(0, 240),
      preconditions: body.preconditions?.trim() || '',
      avoidBoundaries: body.avoidBoundaries?.trim() || gen.negativePrompt.slice(0, 240),
      sourceGenerationId: gen.id,
    });

    const imgBuf = await deps.storage.readProjectFile(gen.projectId, gen.outputPath);
    const format = detectGeneratedImageFormat(imgBuf, gen.outputMimeType ?? undefined);
    const imgId = crypto.randomUUID();
    const relPath = `images/${imgId}${format.ext}`;
    await deps.storage.writeAtlasFile(atlasItem.id, relPath, imgBuf);
    deps.db.addAtlasImage({
      id: imgId,
      atlasId: atlasItem.id,
      originalName: `${gen.id.slice(0, 8)}${format.ext}`,
      mimeType: format.mimeType,
      sizeBytes: imgBuf.length,
      sha256: sha256Buffer(imgBuf),
      relativePath: relPath,
    });
    deps.db.markAcceptancePromoted(gen.id, atlasItem.id);

    return c.json({ atlasItem: deps.db.getAtlasItem(atlasItem.id) }, 201);
  });
};
