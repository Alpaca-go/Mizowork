import { useEffect, useState } from 'react';
import { ArrowRight, Compass, Image as ImageIcon, Sparkles } from 'lucide-react';
import type { DesignSpec } from '@core/types/index';
import { api, fileUrls, type ProjectBundle } from '../../api/client';

const SOURCE_LABELS = {
  user_fact: '场地硬事实',
  source_material: '素材可见',
  ai_inference: '设计推论',
} as const;

export function DirectionStage({
  bundle,
  busy,
  onRunTask,
  onEnterStudio,
}: {
  bundle: ProjectBundle;
  busy: boolean;
  onRunTask: (label: string, fn: () => Promise<void>) => Promise<void>;
  onEnterStudio: () => void;
}) {
  const { project, assets, analyses, specs } = bundle;
  const latestAnalysis = analyses.find((a) => a.mode === 'material_analysis' && a.status === 'completed') ?? null;
  const activeSpec = specs.find((s) => s.id === project.activeSpecId) ?? specs[0] ?? null;
  const spaceRefs = assets.filter((a) => a.role === 'space_reference' && a.mimeType.startsWith('image/'));
  const analysisImgs = assets.filter((a) => a.role === 'analysis_source' && a.mimeType.startsWith('image/'));

  const [reverseNote, setReverseNote] = useState('');
  const [selectedRefIds, setSelectedRefIds] = useState<string[]>(() => spaceRefs.slice(0, 3).map((a) => a.id));
  const [editingConcept, setEditingConcept] = useState<string | null>(null);

  useEffect(() => {
    setEditingConcept(null);
  }, [activeSpec?.id]);

  // Keep selectedRefIds in sync when space references are uploaded or removed
  useEffect(() => {
    const validIds = new Set(spaceRefs.map((a) => a.id));
    setSelectedRefIds((prev) => {
      const kept = prev.filter((id) => validIds.has(id));
      if (kept.length > 0) return kept;
      return spaceRefs.slice(0, 3).map((a) => a.id);
    });
  }, [spaceRefs.map((a) => a.id).join(',')]);

  function toggleRefId(id: string) {
    setSelectedRefIds((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= 3) return [...cur.slice(1), id];
      return [...cur, id];
    });
  }

  async function saveConcept() {
    if (!activeSpec || editingConcept === null) return;
    await onRunTask('正在保存空间方向修改', async () => {
      const next: DesignSpec = { ...activeSpec.spec, spatialConcept: editingConcept.trim() };
      await api.updateSpec(project.id, activeSpec.id, { spec: next });
      setEditingConcept(null);
    });
  }

  async function switchActiveSpec(specId: string) {
    await onRunTask('正在切换当前设计规格版本', async () => {
      await api.updateProject(project.id, { activeSpecId: specId });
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
            读取左侧分析素材与场地硬事实，产出 1 份诚实诊断 + 2~3 张差异化空间方向卡，由你拍板定调。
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
            <span className="mz-section__title">起点 B · 从意向参考图直接反推</span>
            <span className="mz-tag">
              已选 {selectedRefIds.length} / {spaceRefs.length} 张（最多 3 张）
            </span>
          </div>
          {spaceRefs.length > 0 && (
            <div className="mz-row" style={{ gap: 6 }}>
              {spaceRefs.map((ref) => {
                const picked = selectedRefIds.includes(ref.id);
                return (
                  <button
                    key={ref.id}
                    type="button"
                    onClick={() => toggleRefId(ref.id)}
                    title={ref.originalName}
                    style={{
                      padding: 2,
                      borderRadius: 6,
                      border: picked ? '2px solid var(--accent)' : '1px solid var(--border)',
                      background: picked ? 'var(--accent-soft)' : '#fff',
                      opacity: picked ? 1 : 0.55,
                    }}
                  >
                    <img
                      src={fileUrls.asset(ref.id, true)}
                      alt={ref.originalName}
                      style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 4, display: 'block' }}
                    />
                  </button>
                );
              })}
            </div>
          )}
          <input
            className="mz-input"
            placeholder="补充说明：借鉴哪些质感？要避开什么？（可选）"
            value={reverseNote}
            onChange={(e) => setReverseNote(e.target.value)}
          />
          <button
            className="mz-btn"
            disabled={busy || selectedRefIds.length === 0}
            onClick={() =>
              void onRunTask('正在从意向参考图反推设计规格', async () => {
                await api.reverseDirection(project.id, selectedRefIds, reverseNote);
              })
            }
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
          <div className="mz-row" style={{ gap: 6 }}>
            {latestAnalysis.diagnosis.diagnosis.map((item, idx) => (
              <span key={idx} className="mz-tag">
                [{SOURCE_LABELS[item.source]}] {item.point}
              </span>
            ))}
          </div>

          <div className="mz-section__title" style={{ marginTop: 6 }}>
            请选择一个空间方向（选定后展开为精简设计规格）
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

      {/* Active Compact DesignSpec */}
      {activeSpec && (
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
              rows={3}
              value={editingConcept ?? activeSpec.spec.spatialConcept}
              onChange={(e) => setEditingConcept(e.target.value)}
            />
          </label>
          {editingConcept !== null && (
            <div className="mz-row">
              <button className="mz-btn mz-btn--primary mz-btn--sm" onClick={() => void saveConcept()}>
                保存修改
              </button>
              <button className="mz-btn mz-btn--sm" onClick={() => setEditingConcept(null)}>
                取消
              </button>
            </div>
          )}

          <div className="mz-grid-2" style={{ gap: 12, fontSize: 12 }}>
            <div>
              <strong>建筑与布局</strong>
              <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
                {activeSpec.spec.architectureAndLayout.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
            <div>
              <strong>材质与色彩分工</strong>
              <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
                {activeSpec.spec.materials.map((m, i) => (
                  <li key={i}>
                    {m.name}（{m.usage || '通用'}）— {m.finishAndLight}
                  </li>
                ))}
                {activeSpec.spec.colors.map((c, i) => (
                  <li key={`c-${i}`}>
                    [{c.role === 'base' ? '基底' : c.role === 'secondary' ? '辅色' : '点缀'}] {c.name} → {c.surfaces}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {activeSpec.spec.mustAvoid.length > 0 && (
            <div className="mz-row">
              <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>项目禁区：</span>
              {activeSpec.spec.mustAvoid.map((item, i) => (
                <span key={i} className="mz-tag mz-tag--danger">
                  {item}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
