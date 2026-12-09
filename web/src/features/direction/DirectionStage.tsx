import { useEffect, useState } from 'react';
import { ArrowRight, Compass, Image as ImageIcon, Plus, Sparkles } from 'lucide-react';
import type { AtlasItemRecord, DesignSpec } from '@core/types/index';
import { api, fileUrls, type ProjectBundle } from '../../api/client';

const SOURCE_LABELS = {
  user_fact: '场地硬事实',
  source_material: '素材可见',
  ai_inference: '设计推论',
} as const;

interface ReverseCandidate {
  key: string;
  kind: 'asset' | 'atlas';
  id: string;
  label: string;
  thumbUrl: string;
}

export function DirectionStage({
  bundle,
  atlasItems,
  busy,
  onRunTask,
  onEnterStudio,
}: {
  bundle: ProjectBundle;
  atlasItems: AtlasItemRecord[];
  busy: boolean;
  onRunTask: (label: string, fn: () => Promise<void>) => Promise<void>;
  onEnterStudio: () => void;
}) {
  const { project, assets, analyses, specs } = bundle;
  const latestAnalysis = analyses.find((a) => a.mode === 'material_analysis' && a.status === 'completed') ?? null;
  const activeSpec = specs.find((s) => s.id === project.activeSpecId) ?? specs[0] ?? null;
  const spaceRefs = assets.filter((a) => a.role === 'space_reference' && a.mimeType.startsWith('image/'));
  const analysisImgs = assets.filter((a) => a.role === 'analysis_source' && a.mimeType.startsWith('image/'));

  const reverseCandidates: ReverseCandidate[] = [
    ...spaceRefs.map((a) => ({
      key: `asset:${a.id}`,
      kind: 'asset' as const,
      id: a.id,
      label: a.originalName,
      thumbUrl: fileUrls.asset(a.id, true),
    })),
    ...atlasItems.flatMap((item) =>
      item.images.map((img) => ({
        key: `atlas:${img.id}`,
        kind: 'atlas' as const,
        id: img.id,
        label: `[图集] ${item.title}`,
        thumbUrl: fileUrls.atlasImage(img.id),
      })),
    ),
  ];

  const [reverseNote, setReverseNote] = useState('');
  const [selectedRefKeys, setSelectedRefKeys] = useState<string[]>(() =>
    spaceRefs.slice(0, 3).map((a) => `asset:${a.id}`),
  );
  const [specDraft, setSpecDraft] = useState<DesignSpec | null>(null);
  const [newAvoidText, setNewAvoidText] = useState('');

  useEffect(() => {
    setSpecDraft(null);
    setNewAvoidText('');
  }, [activeSpec?.id]);

  useEffect(() => {
    const validKeys = new Set(reverseCandidates.map((c) => c.key));
    setSelectedRefKeys((prev) => {
      const kept = prev.filter((k) => validKeys.has(k));
      if (kept.length > 0) return kept;
      return spaceRefs.slice(0, 3).map((a) => `asset:${a.id}`);
    });
  }, [reverseCandidates.map((c) => c.key).join(',')]);

  function toggleRefKey(key: string) {
    setSelectedRefKeys((cur) => {
      if (cur.includes(key)) return cur.filter((x) => x !== key);
      if (cur.length >= 3) return [...cur.slice(1), key];
      return [...cur, key];
    });
  }

  const currentSpec = specDraft ?? activeSpec?.spec ?? null;

  function patchSpec(patch: Partial<DesignSpec>) {
    if (!currentSpec) return;
    setSpecDraft({ ...currentSpec, ...patch });
  }

  function removeAvoid(index: number) {
    if (!currentSpec) return;
    patchSpec({ mustAvoid: currentSpec.mustAvoid.filter((_, idx) => idx !== index) });
  }

  function addAvoid() {
    if (!currentSpec || !newAvoidText.trim()) return;
    patchSpec({ mustAvoid: [...currentSpec.mustAvoid, newAvoidText.trim()] });
    setNewAvoidText('');
  }

  async function saveSpecDraft() {
    if (!activeSpec || !specDraft) return;
    await onRunTask('正在保存设计规格修改', async () => {
      await api.updateSpec(project.id, activeSpec.id, { spec: specDraft });
      setSpecDraft(null);
    });
  }

  async function switchActiveSpec(specId: string) {
    await onRunTask('正在切换当前设计规格版本', async () => {
      await api.updateProject(project.id, { activeSpecId: specId });
    });
  }

  async function runReverse() {
    const assetIds = selectedRefKeys
      .filter((k) => k.startsWith('asset:'))
      .map((k) => k.slice('asset:'.length));
    const atlasImageIds = selectedRefKeys
      .filter((k) => k.startsWith('atlas:'))
      .map((k) => k.slice('atlas:'.length));
    await onRunTask('正在从意向参考图反推设计规格', async () => {
      await api.reverseDirection(project.id, { assetIds, atlasImageIds, userNote: reverseNote });
    });
  }

  return (
    <div style={{ padding: 20, maxWidth: 1120, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Dual First-Class Entry Bar */}
      <div className="mz-grid-2" style={{ gap: 14 }}>
        <div className="mz-section">
          <div className="mz-section__head">
            <span className="mz-section__title">起点 A · 从项目素材分析多方向</span>
            <span className="mz-tag">{analysisImgs.length} 张素材</span>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-muted)' }}>
            按页码顺序读取左侧分析素材与场地硬事实，提取品牌中英文文案与视觉图腾，产出诊断 + 2~3 张建筑级空间方向卡。
          </p>
          <button
            className="mz-btn mz-btn--primary"
            disabled={busy || analysisImgs.length === 0}
            onClick={() =>
              void onRunTask('正在分析项目素材并构思多个空间方向', async () => {
                await api.analyzeProject(project.id);
              })
            }
          >
            <Compass size={15} /> 开始素材视觉分析
          </button>
        </div>

        <div className="mz-section">
          <div className="mz-section__head">
            <span className="mz-section__title">起点 B · 从意向参考图 / 图集反推</span>
            <span className="mz-tag">
              已选 {selectedRefKeys.length} / {reverseCandidates.length} 张（最多 3 张）
            </span>
          </div>
          {reverseCandidates.length > 0 ? (
            <div className="mz-row" style={{ gap: 6, maxHeight: 100, overflowY: 'auto' }}>
              {reverseCandidates.map((cand) => {
                const picked = selectedRefKeys.includes(cand.key);
                return (
                  <button
                    key={cand.key}
                    type="button"
                    onClick={() => toggleRefKey(cand.key)}
                    title={cand.label}
                    style={{
                      padding: 2,
                      borderRadius: 6,
                      border: picked ? '2px solid var(--accent)' : '1px solid var(--border)',
                      background: picked ? 'var(--accent-soft)' : '#fff',
                      opacity: picked ? 1 : 0.55,
                    }}
                  >
                    <img
                      src={cand.thumbUrl}
                      alt={cand.label}
                      style={{ width: 42, height: 42, objectFit: 'cover', borderRadius: 4, display: 'block' }}
                    />
                  </button>
                );
              })}
            </div>
          ) : (
            <small style={{ color: 'var(--ink-muted)' }}>
              在左侧上传「空间参考图」或在「参考图集」添加案例图后，可直接点选反推。
            </small>
          )}
          <input
            className="mz-input"
            placeholder="补充说明：借鉴哪些材质/光影/造型？要避开什么？（可选）"
            value={reverseNote}
            onChange={(e) => setReverseNote(e.target.value)}
          />
          <button
            className="mz-btn"
            disabled={busy || selectedRefKeys.length === 0}
            onClick={() => void runReverse()}
          >
            <ImageIcon size={15} /> 反推空间方向并直接生图
          </button>
        </div>
      </div>

      {/* Diagnosis & 2-3 Direction Cards */}
      {latestAnalysis?.diagnosis && (
        <div className="mz-section" style={{ gap: 14 }}>
          <div className="mz-section__head">
            <span className="mz-section__title">前期视觉诊断</span>
            <span className="mz-tag">
              {latestAnalysis.provider} · {latestAnalysis.model}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 14 }}>{latestAnalysis.diagnosis.brandSummary}</p>
          {latestAnalysis.diagnosis.brandCopy &&
            (latestAnalysis.diagnosis.brandCopy.englishName ||
              latestAnalysis.diagnosis.brandCopy.slogan ||
              latestAnalysis.diagnosis.brandCopy.motif) && (
              <div className="mz-row" style={{ gap: 6 }}>
                {latestAnalysis.diagnosis.brandCopy.englishName && (
                  <span className="mz-tag mz-tag--accent">
                    英文名：{latestAnalysis.diagnosis.brandCopy.englishName}
                  </span>
                )}
                {latestAnalysis.diagnosis.brandCopy.slogan && (
                  <span className="mz-tag mz-tag--accent">
                    标语：{latestAnalysis.diagnosis.brandCopy.slogan}
                  </span>
                )}
                {latestAnalysis.diagnosis.brandCopy.motif && (
                  <span className="mz-tag">图腾：{latestAnalysis.diagnosis.brandCopy.motif}</span>
                )}
              </div>
            )}
          <div className="mz-row" style={{ gap: 6 }}>
            {latestAnalysis.diagnosis.diagnosis.map((item, idx) => (
              <span key={idx} className="mz-tag">
                [{SOURCE_LABELS[item.source]}] {item.point}
              </span>
            ))}
          </div>

          <div className="mz-section__title" style={{ marginTop: 6 }}>
            请选择一个空间方向（选定后展开为建筑摄影级设计规格）
          </div>
          <div className="mz-direction-grid">
            {latestAnalysis.directions.map((dir) => {
              const picked = latestAnalysis.selectedDirectionId === dir.id;
              return (
                <div key={dir.id} className={`mz-direction-card ${picked ? 'is-picked' : ''}`}>
                  <div className="mz-section__head">
                    <h3>{dir.title}</h3>
                    {picked && <span className="mz-tag mz-tag--accent">已选定</span>}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 500 }}>{dir.tagline}</div>
                  <p style={{ margin: 0, fontSize: 13 }}>{dir.spatialVision}</p>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {dir.materialsSummary && <div>• 材质：{dir.materialsSummary}</div>}
                    {dir.lightingSummary && <div>• 光影：{dir.lightingSummary}</div>}
                    {dir.colorSummary && <div>• 色彩：{dir.colorSummary}</div>}
                    {dir.risks && <div>• 避坑：{dir.risks}</div>}
                  </div>
                  <button
                    className={`mz-btn ${picked ? '' : 'mz-btn--primary'}`}
                    style={{ marginTop: 'auto' }}
                    disabled={busy}
                    onClick={() =>
                      void onRunTask(`正在展开方向「${dir.title}」`, async () => {
                        await api.selectDirection(project.id, latestAnalysis.id, dir.id);
                      })
                    }
                  >
                    <Sparkles size={14} /> {picked ? '重新展开此方向' : '选定这个方向'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Compact DesignSpec (Editable) */}
      {activeSpec && currentSpec && (
        <div className="mz-section" style={{ gap: 12 }}>
          <div className="mz-section__head">
            <div>
              <span className="mz-section__title">当前设计规格 · v{activeSpec.version}</span>
              <h3 style={{ margin: '4px 0 0', fontFamily: 'var(--font-serif)' }}>{activeSpec.title}</h3>
            </div>
            <div className="mz-row">
              {specs.length > 1 && (
                <select
                  className="mz-select"
                  style={{ width: 'auto' }}
                  value={activeSpec.id}
                  disabled={busy}
                  onChange={(e) => void switchActiveSpec(e.target.value)}
                >
                  {specs.map((s) => (
                    <option key={s.id} value={s.id}>
                      v{s.version} · {s.title}
                    </option>
                  ))}
                </select>
              )}
              <button className="mz-btn mz-btn--primary" onClick={onEnterStudio}>
                进入生图画布 <ArrowRight size={14} />
              </button>
            </div>
          </div>

          <label className="mz-label">
            空间核心概念（可直接修改）
            <textarea
              className="mz-textarea"
              rows={2}
              value={currentSpec.spatialConcept}
              onChange={(e) => patchSpec({ spatialConcept: e.target.value })}
            />
          </label>

          <div className="mz-grid-2" style={{ gap: 10 }}>
            <label className="mz-label">
              照明氛围基调
              <select
                className="mz-select"
                value={currentSpec.lighting.mood}
                onChange={(e) =>
                  patchSpec({
                    lighting: {
                      ...currentSpec.lighting,
                      mood: e.target.value as DesignSpec['lighting']['mood'],
                    },
                  })
                }
              >
                <option value="balanced">温润均衡（推荐，3000K–3500K 五星空间光）</option>
                <option value="bright">明亮通透（柔和漫射光）</option>
                <option value="warm_dim">暖暗沉浸（低照度重点聚光）</option>
                <option value="natural">自然日光漫射</option>
              </select>
            </label>
            <label className="mz-label">
              照明策略
              <input
                className="mz-input"
                value={currentSpec.lighting.strategy}
                onChange={(e) =>
                  patchSpec({ lighting: { ...currentSpec.lighting, strategy: e.target.value } })
                }
              />
            </label>
            <label className="mz-label">
              品牌英文名（图内出字时可用，选填）
              <input
                className="mz-input"
                placeholder="如：Jointown Aesthetics"
                value={currentSpec.brandCopy?.englishName ?? ''}
                onChange={(e) =>
                  patchSpec({
                    brandCopy: {
                      englishName: e.target.value,
                      slogan: currentSpec.brandCopy?.slogan ?? '',
                      motif: currentSpec.brandCopy?.motif ?? '',
                      wayfindingTerms: currentSpec.brandCopy?.wayfindingTerms ?? [],
                    },
                  })
                }
              />
            </label>
            <label className="mz-label">
              品牌标语 / 副标题（选填）
              <input
                className="mz-input"
                placeholder="如：科学与美学相遇"
                value={currentSpec.brandCopy?.slogan ?? ''}
                onChange={(e) =>
                  patchSpec({
                    brandCopy: {
                      englishName: currentSpec.brandCopy?.englishName ?? '',
                      slogan: e.target.value,
                      motif: currentSpec.brandCopy?.motif ?? '',
                      wayfindingTerms: currentSpec.brandCopy?.wayfindingTerms ?? [],
                    },
                  })
                }
              />
            </label>
          </div>

          <div className="mz-grid-2" style={{ gap: 12, fontSize: 12 }}>
            <div>
              <strong>建筑形体与空间布局</strong>
              <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
                {(currentSpec.architecturalForm ?? []).map((line, i) => (
                  <li key={`af-${i}`}>{line}</li>
                ))}
                {currentSpec.architectureAndLayout.map((line, i) => (
                  <li key={`al-${i}`}>{line}</li>
                ))}
              </ul>
              {(currentSpec.furnitureAndStaging ?? []).length > 0 && (
                <>
                  <strong>前中后景家具陈设与艺术装置</strong>
                  <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
                    {(currentSpec.furnitureAndStaging ?? []).map((line, i) => (
                      <li key={`fs-${i}`}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <div>
              <strong>材质触感与色彩分工</strong>
              <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
                {currentSpec.materials.map((m, i) => (
                  <li key={i}>
                    {m.name}（{m.usage || '通用'}）— {m.finishAndLight}
                  </li>
                ))}
                {currentSpec.colors.map((c, i) => (
                  <li key={`c-${i}`}>
                    [{c.role === 'base' ? '基底' : c.role === 'secondary' ? '辅色' : '点缀'}] {c.name} → {c.surfaces}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="mz-row">
              <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>项目禁区（点击 × 可删去过度限制）：</span>
              {currentSpec.mustAvoid.map((item, i) => (
                <span key={i} className="mz-tag mz-tag--danger" style={{ gap: 4 }}>
                  {item}
                  <button
                    type="button"
                    onClick={() => removeAvoid(i)}
                    style={{ border: 'none', background: 'transparent', color: 'inherit', padding: 0, lineHeight: 1 }}
                    title="移除此禁区"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="mz-row" style={{ maxWidth: 360 }}>
              <input
                className="mz-input"
                placeholder="新增一条需要规避的跑偏项…"
                value={newAvoidText}
                onChange={(e) => setNewAvoidText(e.target.value)}
              />
              <button
                type="button"
                className="mz-btn mz-btn--sm"
                disabled={!newAvoidText.trim()}
                onClick={addAvoid}
              >
                <Plus size={12} /> 添加
              </button>
            </div>
          </div>

          {specDraft && (
            <div className="mz-row">
              <button className="mz-btn mz-btn--primary mz-btn--sm" disabled={busy} onClick={() => void saveSpecDraft()}>
                保存规格修改
              </button>
              <button className="mz-btn mz-btn--sm" onClick={() => setSpecDraft(null)}>
                放弃修改
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
