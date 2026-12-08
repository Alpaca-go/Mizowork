import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import type {
  AcceptanceRecord,
  AnalysisRecord,
  AssetRecord,
  AssetRole,
  AtlasImageRecord,
  AtlasItemRecord,
  DesignSpec,
  DesignSpecRecord,
  DirectionCard,
  GenerationRecord,
  GenerationReferenceRecord,
  GenerationRoute,
  LogoMode,
  MaterialAnalysisOutput,
  ModelProfileRecord,
  ModelProtocol,
  ModelPurpose,
  PricePolicy,
  ProjectFacts,
  ProjectRecord,
  ProviderKind,
  RejectReasonCode,
} from '../../core/types/index.ts';
import type { CredentialStore } from '../security/credentials.ts';

function nowIso(): string {
  return new Date().toISOString();
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class MizoworkDatabase {
  readonly db: DatabaseSync;
  private readonly credentials: CredentialStore;

  constructor(dbFile: string, credentials: CredentialStore) {
    this.db = new DatabaseSync(dbFile);
    this.credentials = credentials;
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.migrate();
    this.recoverInterruptedJobs();
  }

  close(): void {
    this.db.close();
  }

  private recoverInterruptedJobs(): void {
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE analyses SET status = 'failed', error_message = COALESCE(error_message, '服务重启导致任务中断'), updated_at = ?
         WHERE status = 'running'`,
      )
      .run(now);
    this.db
      .prepare(
        `UPDATE generations SET status = 'failed', error_message = COALESCE(error_message, '服务重启导致任务中断')
         WHERE status IN ('compiling', 'generating')`,
      )
      .run();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        brand_name TEXT NOT NULL DEFAULT '',
        industry TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        facts_json TEXT NOT NULL DEFAULT '{}',
        active_spec_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        original_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        width INTEGER,
        height INTEGER,
        sha256 TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS analyses (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        input_fingerprint TEXT NOT NULL,
        diagnosis_json TEXT,
        directions_json TEXT,
        selected_direction_id TEXT,
        duration_ms INTEGER,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS design_specs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        source_analysis_id TEXT REFERENCES analyses(id) ON DELETE SET NULL,
        version INTEGER NOT NULL,
        title TEXT NOT NULL,
        spec_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS generations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        spec_id TEXT REFERENCES design_specs(id) ON DELETE SET NULL,
        parent_generation_id TEXT REFERENCES generations(id) ON DELETE SET NULL,
        status TEXT NOT NULL,
        route TEXT NOT NULL,
        scene_type TEXT NOT NULL,
        shot_type TEXT NOT NULL,
        aspect_ratio TEXT NOT NULL,
        logo_mode TEXT NOT NULL,
        price_policy TEXT NOT NULL DEFAULT 'none',
        director_prompt TEXT NOT NULL,
        final_prompt TEXT NOT NULL,
        negative_prompt TEXT NOT NULL DEFAULT '',
        references_json TEXT NOT NULL DEFAULT '[]',
        atlas_ids_json TEXT NOT NULL DEFAULT '[]',
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        output_path TEXT,
        output_mime_type TEXT,
        thumb_path TEXT,
        output_sha256 TEXT,
        width INTEGER,
        height INTEGER,
        duration_ms INTEGER,
        error_message TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS acceptances (
        id TEXT PRIMARY KEY,
        generation_id TEXT NOT NULL UNIQUE REFERENCES generations(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        decision TEXT NOT NULL,
        reasons_json TEXT NOT NULL DEFAULT '[]',
        note TEXT NOT NULL DEFAULT '',
        promoted_atlas_id TEXT REFERENCES atlas_items(id) ON DELETE SET NULL,
        decided_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS atlas_items (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        industry TEXT NOT NULL DEFAULT '',
        style_tags_json TEXT NOT NULL DEFAULT '[]',
        likes TEXT NOT NULL DEFAULT '',
        preconditions TEXT NOT NULL DEFAULT '',
        avoid_boundaries TEXT NOT NULL DEFAULT '',
        source_generation_id TEXT REFERENCES generations(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS atlas_images (
        id TEXT PRIMARY KEY,
        atlas_id TEXT NOT NULL REFERENCES atlas_items(id) ON DELETE CASCADE,
        original_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS model_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        purpose TEXT NOT NULL,
        provider TEXT NOT NULL,
        protocol TEXT NOT NULL,
        model_id TEXT NOT NULL,
        base_url TEXT NOT NULL,
        max_references INTEGER NOT NULL DEFAULT 0,
        is_default INTEGER NOT NULL DEFAULT 0,
        is_enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_assets_project_role ON assets(project_id, role);
      CREATE INDEX IF NOT EXISTS idx_generations_project_created ON generations(project_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_atlas_images_atlas ON atlas_images(atlas_id, sort_order);
    `);

    const genCols = this.db.prepare('PRAGMA table_info(generations)').all() as Array<{ name?: string }>;
    if (!genCols.some((col) => col.name === 'output_mime_type')) {
      this.db.exec('ALTER TABLE generations ADD COLUMN output_mime_type TEXT');
    }
  }

  // ── Projects ──────────────────────────────────────────────────────────
  listProjects(): ProjectRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM projects ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapProject(r));
  }

  listProjectsWithCounts(): Array<ProjectRecord & { assetCount: number; generationCount: number }> {
    const rows = this.db
      .prepare(
        `SELECT p.*,
          (SELECT COUNT(*) FROM assets a WHERE a.project_id = p.id) AS asset_count,
          (SELECT COUNT(*) FROM generations g WHERE g.project_id = p.id) AS generation_count
         FROM projects p
         ORDER BY p.updated_at DESC`,
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      ...this.mapProject(r),
      assetCount: Number(r.asset_count ?? 0),
      generationCount: Number(r.generation_count ?? 0),
    }));
  }

  getProject(id: string): ProjectRecord | null {
    const row = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapProject(row) : null;
  }

  createProject(input: {
    name: string;
    brandName?: string;
    industry?: string;
    description?: string;
    facts?: ProjectFacts;
  }): ProjectRecord {
    const id = crypto.randomUUID();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO projects (id, name, brand_name, industry, description, facts_json, active_spec_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        (input.brandName ?? input.name).trim(),
        (input.industry ?? '').trim(),
        (input.description ?? '').trim(),
        JSON.stringify(input.facts ?? {}),
        now,
        now,
      );
    return this.getProject(id)!;
  }

  updateProject(
    id: string,
    patch: {
      name?: string;
      brandName?: string;
      industry?: string;
      description?: string;
      facts?: ProjectFacts;
      activeSpecId?: string | null;
    },
  ): ProjectRecord | null {
    const current = this.getProject(id);
    if (!current) return null;
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE projects
         SET name = ?, brand_name = ?, industry = ?, description = ?, facts_json = ?, active_spec_id = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() : current.name,
        patch.brandName !== undefined ? patch.brandName.trim() : current.brandName,
        patch.industry !== undefined ? patch.industry.trim() : current.industry,
        patch.description !== undefined ? patch.description.trim() : current.description,
        patch.facts !== undefined ? JSON.stringify(patch.facts) : JSON.stringify(current.facts),
        patch.activeSpecId !== undefined ? patch.activeSpecId : current.activeSpecId,
        now,
        id,
      );
    return this.getProject(id);
  }

  deleteProject(id: string): boolean {
    const res = this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  private mapProject(row: Record<string, unknown>): ProjectRecord {
    return {
      id: String(row.id),
      name: String(row.name),
      brandName: String(row.brand_name ?? ''),
      industry: String(row.industry ?? ''),
      description: String(row.description ?? ''),
      facts: parseJson<ProjectFacts>(row.facts_json, {}),
      activeSpecId: row.active_spec_id ? String(row.active_spec_id) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  // ── Assets ────────────────────────────────────────────────────────────
  listAssets(projectId: string): AssetRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM assets WHERE project_id = ? ORDER BY created_at DESC')
      .all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.mapAsset(r));
  }

  getAsset(id: string): AssetRecord | null {
    const row = this.db.prepare('SELECT * FROM assets WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapAsset(row) : null;
  }

  createAsset(input: Omit<AssetRecord, 'createdAt'>): AssetRecord {
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO assets (id, project_id, role, original_name, mime_type, size_bytes, width, height, sha256, relative_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.projectId,
        input.role,
        input.originalName,
        input.mimeType,
        input.sizeBytes,
        input.width,
        input.height,
        input.sha256,
        input.relativePath,
        now,
      );
    this.db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, input.projectId);
    return this.getAsset(input.id)!;
  }

  updateAssetRole(id: string, role: AssetRole, projectId?: string): AssetRecord | null {
    const asset = this.getAsset(id);
    if (!asset) return null;
    if (projectId && asset.projectId !== projectId) return null;
    this.db.prepare('UPDATE assets SET role = ? WHERE id = ?').run(role, id);
    return this.getAsset(id);
  }

  deleteAsset(id: string, projectId?: string): AssetRecord | null {
    const asset = this.getAsset(id);
    if (!asset) return null;
    if (projectId && asset.projectId !== projectId) return null;
    this.db.prepare('DELETE FROM assets WHERE id = ?').run(id);
    return asset;
  }

  private mapAsset(row: Record<string, unknown>): AssetRecord {
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      role: String(row.role) as AssetRole,
      originalName: String(row.original_name),
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes),
      width: row.width !== null && row.width !== undefined ? Number(row.width) : null,
      height: row.height !== null && row.height !== undefined ? Number(row.height) : null,
      sha256: String(row.sha256),
      relativePath: String(row.relative_path),
      createdAt: String(row.created_at),
    };
  }

  // ── Analyses ──────────────────────────────────────────────────────────
  listAnalyses(projectId: string): AnalysisRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM analyses WHERE project_id = ? ORDER BY created_at DESC')
      .all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.mapAnalysis(r));
  }

  getAnalysis(id: string): AnalysisRecord | null {
    const row = this.db.prepare('SELECT * FROM analyses WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapAnalysis(row) : null;
  }

  createAnalysis(input: {
    projectId: string;
    mode: 'material_analysis' | 'reference_reverse';
    provider: string;
    model: string;
    inputFingerprint: string;
  }): AnalysisRecord {
    const id = crypto.randomUUID();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO analyses (id, project_id, mode, status, provider, model, input_fingerprint, diagnosis_json, directions_json, selected_direction_id, duration_ms, error_message, created_at, updated_at)
         VALUES (?, ?, ?, 'running', ?, ?, ?, NULL, '[]', NULL, NULL, NULL, ?, ?)`,
      )
      .run(id, input.projectId, input.mode, input.provider, input.model, input.inputFingerprint, now, now);
    return this.getAnalysis(id)!;
  }

  completeAnalysis(
    id: string,
    patch: {
      status: 'completed' | 'failed' | 'cancelled';
      diagnosis?: MaterialAnalysisOutput | null;
      directions?: DirectionCard[];
      selectedDirectionId?: string | null;
      durationMs?: number;
      errorMessage?: string | null;
    },
  ): AnalysisRecord | null {
    const current = this.getAnalysis(id);
    if (!current) return null;
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE analyses
         SET status = ?, diagnosis_json = ?, directions_json = ?, selected_direction_id = ?, duration_ms = ?, error_message = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.status,
        patch.diagnosis !== undefined ? JSON.stringify(patch.diagnosis) : JSON.stringify(current.diagnosis),
        patch.directions !== undefined ? JSON.stringify(patch.directions) : JSON.stringify(current.directions),
        patch.selectedDirectionId !== undefined ? patch.selectedDirectionId : current.selectedDirectionId,
        patch.durationMs !== undefined ? patch.durationMs : current.durationMs,
        patch.errorMessage !== undefined ? patch.errorMessage : current.errorMessage,
        now,
        id,
      );
    return this.getAnalysis(id);
  }

  private mapAnalysis(row: Record<string, unknown>): AnalysisRecord {
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      mode: String(row.mode) as AnalysisRecord['mode'],
      status: String(row.status) as AnalysisRecord['status'],
      provider: String(row.provider),
      model: String(row.model),
      inputFingerprint: String(row.input_fingerprint),
      diagnosis: parseJson<MaterialAnalysisOutput | null>(row.diagnosis_json, null),
      directions: parseJson<DirectionCard[]>(row.directions_json, []),
      selectedDirectionId: row.selected_direction_id ? String(row.selected_direction_id) : null,
      durationMs: row.duration_ms !== null && row.duration_ms !== undefined ? Number(row.duration_ms) : null,
      errorMessage: row.error_message ? String(row.error_message) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  // ── Design Specs ──────────────────────────────────────────────────────
  listSpecs(projectId: string): DesignSpecRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM design_specs WHERE project_id = ? ORDER BY version DESC')
      .all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.mapSpec(r));
  }

  getSpec(id: string): DesignSpecRecord | null {
    const row = this.db.prepare('SELECT * FROM design_specs WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapSpec(row) : null;
  }

  createSpec(input: {
    projectId: string;
    sourceAnalysisId?: string | null;
    title: string;
    spec: DesignSpec;
  }): DesignSpecRecord {
    const id = crypto.randomUUID();
    const now = nowIso();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const prev = this.db
        .prepare('SELECT MAX(version) AS v FROM design_specs WHERE project_id = ?')
        .get(input.projectId) as { v?: number | null } | undefined;
      const version = (Number(prev?.v) || 0) + 1;
      this.db
        .prepare(
          `INSERT INTO design_specs (id, project_id, source_analysis_id, version, title, spec_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.projectId,
          input.sourceAnalysisId ?? null,
          version,
          input.title,
          JSON.stringify(input.spec),
          now,
          now,
        );
      this.db
        .prepare('UPDATE projects SET active_spec_id = ?, updated_at = ? WHERE id = ?')
        .run(id, now, input.projectId);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return this.getSpec(id)!;
  }

  updateSpec(
    id: string,
    patch: { title?: string; spec?: DesignSpec },
    projectId?: string,
  ): DesignSpecRecord | null {
    const current = this.getSpec(id);
    if (!current) return null;
    if (projectId && current.projectId !== projectId) return null;
    const now = nowIso();
    this.db
      .prepare('UPDATE design_specs SET title = ?, spec_json = ?, updated_at = ? WHERE id = ?')
      .run(
        patch.title ?? current.title,
        JSON.stringify(patch.spec ?? current.spec),
        now,
        id,
      );
    return this.getSpec(id);
  }

  private mapSpec(row: Record<string, unknown>): DesignSpecRecord {
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      sourceAnalysisId: row.source_analysis_id ? String(row.source_analysis_id) : null,
      version: Number(row.version),
      title: String(row.title),
      spec: parseJson<DesignSpec>(row.spec_json, {} as DesignSpec),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  // ── Generations & Acceptances ─────────────────────────────────────────
  listGenerations(projectId: string): GenerationRecord[] {
    const rows = this.db
      .prepare(
        `SELECT g.*,
          a.id AS acc_id,
          a.decision AS acc_decision,
          a.reasons_json AS acc_reasons_json,
          a.note AS acc_note,
          a.promoted_atlas_id AS acc_promoted_atlas_id,
          a.decided_at AS acc_decided_at
         FROM generations g
         LEFT JOIN acceptances a ON a.generation_id = g.id
         WHERE g.project_id = ?
         ORDER BY g.created_at DESC`,
      )
      .all(projectId) as Record<string, unknown>[];
    return rows.map((r) => {
      const gen = this.mapGeneration(r);
      const acceptance: AcceptanceRecord | null = r.acc_id
        ? {
            id: String(r.acc_id),
            generationId: gen.id,
            projectId: gen.projectId,
            decision: String(r.acc_decision) as AcceptanceRecord['decision'],
            reasons: parseJson<RejectReasonCode[]>(r.acc_reasons_json, []),
            note: String(r.acc_note ?? ''),
            promotedAtlasId: r.acc_promoted_atlas_id ? String(r.acc_promoted_atlas_id) : null,
            decidedAt: String(r.acc_decided_at),
          }
        : null;
      return { ...gen, acceptance };
    });
  }

  getGeneration(id: string): GenerationRecord | null {
    const row = this.db.prepare('SELECT * FROM generations WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.attachAcceptance(this.mapGeneration(row)) : null;
  }

  createGeneration(input: {
    id?: string;
    projectId: string;
    specId?: string | null;
    parentGenerationId?: string | null;
    route: GenerationRoute;
    sceneType: string;
    shotType: string;
    aspectRatio: string;
    logoMode: LogoMode;
    pricePolicy: PricePolicy;
    directorPrompt: string;
    finalPrompt: string;
    negativePrompt: string;
    references: GenerationReferenceRecord[];
    atlasIds: string[];
    provider: string;
    model: string;
  }): GenerationRecord {
    const id = input.id ?? crypto.randomUUID();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO generations (
          id, project_id, spec_id, parent_generation_id, status, route, scene_type, shot_type,
          aspect_ratio, logo_mode, price_policy, director_prompt, final_prompt, negative_prompt,
          references_json, atlas_ids_json, provider, model, created_at
        ) VALUES (?, ?, ?, ?, 'generating', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.specId ?? null,
        input.parentGenerationId ?? null,
        input.route,
        input.sceneType,
        input.shotType,
        input.aspectRatio,
        input.logoMode,
        input.pricePolicy,
        input.directorPrompt,
        input.finalPrompt,
        input.negativePrompt,
        JSON.stringify(input.references),
        JSON.stringify(input.atlasIds),
        input.provider,
        input.model,
        now,
      );
    return this.getGeneration(id)!;
  }

  finishGeneration(
    id: string,
    patch: {
      status: 'succeeded' | 'failed' | 'cancelled';
      outputPath?: string | null;
      outputMimeType?: string | null;
      thumbPath?: string | null;
      outputSha256?: string | null;
      width?: number | null;
      height?: number | null;
      durationMs?: number | null;
      errorMessage?: string | null;
    },
  ): GenerationRecord | null {
    this.db
      .prepare(
        `UPDATE generations
         SET status = ?, output_path = ?, output_mime_type = ?, thumb_path = ?, output_sha256 = ?, width = ?, height = ?, duration_ms = ?, error_message = ?
         WHERE id = ?`,
      )
      .run(
        patch.status,
        patch.outputPath ?? null,
        patch.outputMimeType ?? null,
        patch.thumbPath ?? null,
        patch.outputSha256 ?? null,
        patch.width ?? null,
        patch.height ?? null,
        patch.durationMs ?? null,
        patch.errorMessage ?? null,
        id,
      );
    return this.getGeneration(id);
  }

  saveAcceptance(input: {
    generationId: string;
    projectId: string;
    decision: 'accepted' | 'rejected';
    reasons: RejectReasonCode[];
    note: string;
  }): AcceptanceRecord {
    const existing = this.getAcceptanceByGeneration(input.generationId);
    const id = existing?.id ?? crypto.randomUUID();
    const now = nowIso();
    if (existing) {
      this.db
        .prepare(
          `UPDATE acceptances SET decision = ?, reasons_json = ?, note = ?, decided_at = ? WHERE id = ?`,
        )
        .run(input.decision, JSON.stringify(input.reasons), input.note.trim(), now, id);
    } else {
      this.db
        .prepare(
          `INSERT INTO acceptances (id, generation_id, project_id, decision, reasons_json, note, promoted_atlas_id, decided_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
        )
        .run(id, input.generationId, input.projectId, input.decision, JSON.stringify(input.reasons), input.note.trim(), now);
    }
    return this.getAcceptanceByGeneration(input.generationId)!;
  }

  markAcceptancePromoted(generationId: string, atlasId: string): void {
    this.db
      .prepare('UPDATE acceptances SET promoted_atlas_id = ? WHERE generation_id = ?')
      .run(atlasId, generationId);
  }

  getAcceptanceByGeneration(generationId: string): AcceptanceRecord | null {
    const row = this.db
      .prepare('SELECT * FROM acceptances WHERE generation_id = ?')
      .get(generationId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      generationId: String(row.generation_id),
      projectId: String(row.project_id),
      decision: String(row.decision) as AcceptanceRecord['decision'],
      reasons: parseJson<RejectReasonCode[]>(row.reasons_json, []),
      note: String(row.note ?? ''),
      promotedAtlasId: row.promoted_atlas_id ? String(row.promoted_atlas_id) : null,
      decidedAt: String(row.decided_at),
    };
  }

  private attachAcceptance(gen: GenerationRecord): GenerationRecord {
    return { ...gen, acceptance: this.getAcceptanceByGeneration(gen.id) };
  }

  private mapGeneration(row: Record<string, unknown>): GenerationRecord {
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      specId: row.spec_id ? String(row.spec_id) : null,
      parentGenerationId: row.parent_generation_id ? String(row.parent_generation_id) : null,
      status: String(row.status) as GenerationRecord['status'],
      route: String(row.route) as GenerationRoute,
      sceneType: String(row.scene_type),
      shotType: String(row.shot_type),
      aspectRatio: String(row.aspect_ratio),
      logoMode: String(row.logo_mode) as LogoMode,
      pricePolicy: String(row.price_policy) as PricePolicy,
      directorPrompt: String(row.director_prompt),
      finalPrompt: String(row.final_prompt),
      negativePrompt: String(row.negative_prompt ?? ''),
      references: parseJson<GenerationReferenceRecord[]>(row.references_json, []),
      atlasIds: parseJson<string[]>(row.atlas_ids_json, []),
      provider: String(row.provider),
      model: String(row.model),
      outputPath: row.output_path ? String(row.output_path) : null,
      outputMimeType: row.output_mime_type ? String(row.output_mime_type) : null,
      thumbPath: row.thumb_path ? String(row.thumb_path) : null,
      outputSha256: row.output_sha256 ? String(row.output_sha256) : null,
      width: row.width !== null && row.width !== undefined ? Number(row.width) : null,
      height: row.height !== null && row.height !== undefined ? Number(row.height) : null,
      durationMs: row.duration_ms !== null && row.duration_ms !== undefined ? Number(row.duration_ms) : null,
      errorMessage: row.error_message ? String(row.error_message) : null,
      createdAt: String(row.created_at),
    };
  }

  // ── Atlas (Reference Atlas & Accepted Cases) ──────────────────────────
  listAtlasItems(filter?: { query?: string; industry?: string; kind?: string }): AtlasItemRecord[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (filter?.kind) {
      clauses.push('kind = ?');
      params.push(filter.kind);
    }
    if (filter?.industry?.trim()) {
      clauses.push('LOWER(industry) LIKE ?');
      params.push(`%${filter.industry.trim().toLowerCase()}%`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT * FROM atlas_items ${where} ORDER BY updated_at DESC`)
      .all(...params) as Record<string, unknown>[];

    const allImageRows = this.db
      .prepare('SELECT * FROM atlas_images ORDER BY sort_order ASC, created_at ASC')
      .all() as Record<string, unknown>[];
    const imageMap = new Map<string, AtlasImageRecord[]>();
    for (const imgRow of allImageRows) {
      const img = this.mapAtlasImage(imgRow);
      const list = imageMap.get(img.atlasId) ?? [];
      list.push(img);
      imageMap.set(img.atlasId, list);
    }

    let items = rows.map((r) => this.mapAtlasItem(r, imageMap.get(String(r.id)) ?? []));
    if (filter?.query?.trim()) {
      const q = filter.query.trim().toLowerCase();
      items = items.filter((item) =>
        [item.title, item.industry, item.likes, item.preconditions, item.avoidBoundaries, ...item.styleTags]
          .join(' ')
          .toLowerCase()
          .includes(q),
      );
    }
    return items;
  }

  getAtlasItem(id: string): AtlasItemRecord | null {
    const row = this.db.prepare('SELECT * FROM atlas_items WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapAtlasItem(row) : null;
  }

  createAtlasItem(input: {
    slug?: string;
    kind: 'reference_atlas' | 'accepted_case';
    title: string;
    industry?: string;
    styleTags?: string[];
    likes?: string;
    preconditions?: string;
    avoidBoundaries?: string;
    sourceGenerationId?: string | null;
  }): AtlasItemRecord {
    const id = crypto.randomUUID();
    const now = nowIso();
    const baseSlug = (input.slug || input.title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-|-$/gu, '');
    const slug = `${baseSlug || 'entry'}-${id.slice(0, 6)}`;
    this.db
      .prepare(
        `INSERT INTO atlas_items (id, slug, kind, title, industry, style_tags_json, likes, preconditions, avoid_boundaries, source_generation_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        slug,
        input.kind,
        input.title.trim(),
        (input.industry ?? '').trim(),
        JSON.stringify(input.styleTags ?? []),
        (input.likes ?? '').trim(),
        (input.preconditions ?? '').trim(),
        (input.avoidBoundaries ?? '').trim(),
        input.sourceGenerationId ?? null,
        now,
        now,
      );
    return this.getAtlasItem(id)!;
  }

  updateAtlasItem(
    id: string,
    patch: {
      title?: string;
      industry?: string;
      styleTags?: string[];
      likes?: string;
      preconditions?: string;
      avoidBoundaries?: string;
    },
  ): AtlasItemRecord | null {
    const current = this.getAtlasItem(id);
    if (!current) return null;
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE atlas_items
         SET title = ?, industry = ?, style_tags_json = ?, likes = ?, preconditions = ?, avoid_boundaries = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.title !== undefined ? patch.title.trim() : current.title,
        patch.industry !== undefined ? patch.industry.trim() : current.industry,
        patch.styleTags !== undefined ? JSON.stringify(patch.styleTags) : JSON.stringify(current.styleTags),
        patch.likes !== undefined ? patch.likes.trim() : current.likes,
        patch.preconditions !== undefined ? patch.preconditions.trim() : current.preconditions,
        patch.avoidBoundaries !== undefined ? patch.avoidBoundaries.trim() : current.avoidBoundaries,
        now,
        id,
      );
    return this.getAtlasItem(id);
  }

  deleteAtlasItem(id: string): AtlasItemRecord | null {
    const item = this.getAtlasItem(id);
    if (!item) return null;
    this.db.prepare('DELETE FROM atlas_items WHERE id = ?').run(id);
    return item;
  }

  addAtlasImage(input: Omit<AtlasImageRecord, 'createdAt' | 'sortOrder'>): AtlasImageRecord {
    const now = nowIso();
    const countRow = this.db
      .prepare('SELECT COUNT(*) AS c FROM atlas_images WHERE atlas_id = ?')
      .get(input.atlasId) as { c: number };
    const sortOrder = Number(countRow?.c ?? 0);
    this.db
      .prepare(
        `INSERT INTO atlas_images (id, atlas_id, original_name, mime_type, size_bytes, sha256, relative_path, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.atlasId,
        input.originalName,
        input.mimeType,
        input.sizeBytes,
        input.sha256,
        input.relativePath,
        sortOrder,
        now,
      );
    this.db.prepare('UPDATE atlas_items SET updated_at = ? WHERE id = ?').run(now, input.atlasId);
    return this.getAtlasImage(input.id)!;
  }

  getAtlasImage(id: string): AtlasImageRecord | null {
    const row = this.db.prepare('SELECT * FROM atlas_images WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapAtlasImage(row) : null;
  }

  deleteAtlasImage(atlasId: string, imageId: string): AtlasImageRecord | null {
    const img = this.getAtlasImage(imageId);
    if (!img || img.atlasId !== atlasId) return null;
    this.db.prepare('DELETE FROM atlas_images WHERE id = ?').run(imageId);
    this.db.prepare('UPDATE atlas_items SET updated_at = ? WHERE id = ?').run(nowIso(), atlasId);
    return img;
  }

  private mapAtlasItem(row: Record<string, unknown>, preloadedImages?: AtlasImageRecord[]): AtlasItemRecord {
    const id = String(row.id);
    const images =
      preloadedImages ??
      (
        this.db
          .prepare('SELECT * FROM atlas_images WHERE atlas_id = ? ORDER BY sort_order ASC, created_at ASC')
          .all(id) as Record<string, unknown>[]
      ).map((r) => this.mapAtlasImage(r));

    return {
      id,
      slug: String(row.slug),
      kind: String(row.kind) as AtlasItemRecord['kind'],
      title: String(row.title),
      industry: String(row.industry ?? ''),
      styleTags: parseJson<string[]>(row.style_tags_json, []),
      likes: String(row.likes ?? ''),
      preconditions: String(row.preconditions ?? ''),
      avoidBoundaries: String(row.avoid_boundaries ?? ''),
      sourceGenerationId: row.source_generation_id ? String(row.source_generation_id) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      images,
    };
  }

  private mapAtlasImage(row: Record<string, unknown>): AtlasImageRecord {
    return {
      id: String(row.id),
      atlasId: String(row.atlas_id),
      originalName: String(row.original_name),
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes),
      sha256: String(row.sha256),
      relativePath: String(row.relative_path),
      sortOrder: Number(row.sort_order),
      createdAt: String(row.created_at),
    };
  }

  // ── Model Profiles ────────────────────────────────────────────────────
  listProfiles(): ModelProfileRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM model_profiles ORDER BY purpose ASC, is_default DESC, created_at ASC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapProfile(r));
  }

  getProfile(id: string): ModelProfileRecord | null {
    const row = this.db.prepare('SELECT * FROM model_profiles WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapProfile(row) : null;
  }

  getDefaultProfile(purpose: ModelPurpose): ModelProfileRecord | null {
    const profiles = this.listProfiles().filter((p) => p.purpose === purpose && p.isEnabled);
    return profiles.find((p) => p.isDefault && p.hasApiKey) ?? profiles.find((p) => p.hasApiKey) ?? profiles[0] ?? null;
  }

  saveProfile(input: {
    id?: string;
    name: string;
    purpose: ModelPurpose;
    provider: ProviderKind;
    protocol: ModelProtocol;
    modelId: string;
    baseUrl: string;
    maxReferences?: number;
    isDefault?: boolean;
    isEnabled?: boolean;
    apiKey?: string;
  }): ModelProfileRecord {
    const now = nowIso();
    const id = input.id?.trim() || crypto.randomUUID();
    const existing = this.getProfile(id);

    if (input.isDefault) {
      this.db
        .prepare('UPDATE model_profiles SET is_default = 0 WHERE purpose = ?')
        .run(input.purpose);
    }

    if (existing) {
      this.db
        .prepare(
          `UPDATE model_profiles
           SET name = ?, purpose = ?, provider = ?, protocol = ?, model_id = ?, base_url = ?, max_references = ?, is_default = ?, is_enabled = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.name.trim(),
          input.purpose,
          input.provider,
          input.protocol,
          input.modelId.trim(),
          input.baseUrl.trim(),
          input.maxReferences ?? existing.maxReferences,
          input.isDefault !== undefined ? (input.isDefault ? 1 : 0) : existing.isDefault ? 1 : 0,
          input.isEnabled !== undefined ? (input.isEnabled ? 1 : 0) : existing.isEnabled ? 1 : 0,
          now,
          id,
        );
    } else {
      const hasAnyDefault = this.listProfiles().some((p) => p.purpose === input.purpose && p.isDefault);
      this.db
        .prepare(
          `INSERT INTO model_profiles (id, name, purpose, provider, protocol, model_id, base_url, max_references, is_default, is_enabled, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.name.trim(),
          input.purpose,
          input.provider,
          input.protocol,
          input.modelId.trim(),
          input.baseUrl.trim(),
          input.maxReferences ?? (input.purpose === 'image_generation' ? 4 : 0),
          input.isDefault || !hasAnyDefault ? 1 : 0,
          input.isEnabled === false ? 0 : 1,
          now,
          now,
        );
    }

    if (input.apiKey !== undefined && input.apiKey.trim() !== '') {
      this.credentials.write(id, input.apiKey);
    }

    return this.getProfile(id)!;
  }

  setDefaultProfile(id: string): ModelProfileRecord | null {
    const profile = this.getProfile(id);
    if (!profile) return null;
    const now = nowIso();
    this.db.prepare('UPDATE model_profiles SET is_default = 0 WHERE purpose = ?').run(profile.purpose);
    this.db
      .prepare('UPDATE model_profiles SET is_default = 1, is_enabled = 1, updated_at = ? WHERE id = ?')
      .run(now, id);
    return this.getProfile(id);
  }

  deleteProfile(id: string): boolean {
    const target = this.getProfile(id);
    if (!target) return false;
    this.credentials.remove(id);
    const res = this.db.prepare('DELETE FROM model_profiles WHERE id = ?').run(id);
    if (target.isDefault) {
      const next = this.listProfiles().find((p) => p.purpose === target.purpose && p.isEnabled);
      if (next) {
        this.db.prepare('UPDATE model_profiles SET is_default = 1 WHERE id = ?').run(next.id);
      }
    }
    return Number(res.changes) > 0;
  }

  private mapProfile(row: Record<string, unknown>): ModelProfileRecord {
    const id = String(row.id);
    const provider = String(row.provider) as ProviderKind;
    return {
      id,
      name: String(row.name),
      purpose: String(row.purpose) as ModelPurpose,
      provider,
      protocol: String(row.protocol) as ModelProtocol,
      modelId: String(row.model_id),
      baseUrl: String(row.base_url),
      maxReferences: Number(row.max_references ?? 0),
      isDefault: Boolean(row.is_default),
      isEnabled: Boolean(row.is_enabled),
      hasApiKey: this.credentials.has(id, provider),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }
}
