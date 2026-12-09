import { useEffect, useState } from 'react';
import { FolderPlus, ImagePlus, Pencil, Sparkles, Trash2, Upload } from 'lucide-react';
import type { AssetRecord, AssetRole, ProjectFacts } from '@core/types/index';
import { api, fileUrls, type ProjectBundle, type ProjectSummary } from '../../api/client';

const BRAND_SLOTS: Array<{ role: 'brand_logo' | 'brand_ip'; label: string; hint: string }> = [
  { role: 'brand_logo', label: '品牌原始 Logo', hint: '请传裁切干净的净 Logo 图，勿传整页 PPT' },
  { role: 'brand_ip', label: '品牌 IP / 吉祥物原画', hint: '走参考图 3D 空间化融合' },
];

export function ProjectSidebar({
  projects,
  bundle,
  busy,
  onSelectProject,
  onProjectsChanged,
  onRefreshBundle,
  onError,
}: {
  projects: ProjectSummary[];
  bundle: ProjectBundle | null;
  busy: boolean;
  onSelectProject: (id: string) => void;
  onProjectsChanged: (selectId?: string) => Promise<void>;
  onRefreshBundle: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newBrand, setNewBrand] = useState('');
  const [newIndustry, setNewIndustry] = useState('');

  const [editingProject, setEditingProject] = useState(false);
  const [editName, setEditName] = useState('');
  const [editBrand, setEditBrand] = useState('');
  const [editIndustry, setEditIndustry] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [factsDraft, setFactsDraft] = useState<ProjectFacts | null>(null);
  const [uploading, setUploading] = useState(false);

  const project = bundle?.project ?? null;
  const assets = bundle?.assets ?? [];
  const analysisAssets = assets.filter((a) => a.role === 'analysis_source');
  const spaceRefAssets = assets.filter((a) => a.role === 'space_reference');
  const activeFacts = factsDraft ?? project?.facts ?? {};

  useEffect(() => {
    setFactsDraft(null);
    setEditingProject(false);
    setConfirmDeleteId(null);
  }, [project?.id]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const { project: created } = await api.createProject({
        name: newName.trim(),
        brandName: (newBrand.trim() || newName.trim()),
        industry: newIndustry.trim(),
      });
      setNewName('');
      setNewBrand('');
      setNewIndustry('');
      setCreating(false);
      await onProjectsChanged(created.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  function startEditProject() {
    if (!project) return;
    setEditName(project.name);
    setEditBrand(project.brandName);
    setEditIndustry(project.industry);
    setEditDescription(project.description);
    setEditingProject(true);
  }

  async function saveEditProject(e: React.FormEvent) {
    e.preventDefault();
    if (!project || !editName.trim()) return;
    try {
      await api.updateProject(project.id, {
        name: editName.trim(),
        brandName: editBrand.trim() || editName.trim(),
        industry: editIndustry.trim(),
        description: editDescription.trim(),
      });
      setEditingProject(false);
      await onProjectsChanged(project.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleDeleteProject(id: string) {
    try {
      await api.deleteProject(id);
      setConfirmDeleteId(null);
      await onProjectsChanged('');
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleUpload(role: AssetRole, fileList: FileList | null, replace = false) {
    if (!project || !fileList?.length) return;
    setUploading(true);
    try {
      await api.uploadAssets(project.id, role, Array.from(fileList), { replace });
      await onProjectsChanged(project.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteAsset(asset: AssetRecord) {
    if (!project) return;
    try {
      await api.deleteAsset(project.id, asset.id);
      await onProjectsChanged(project.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  async function saveFacts() {
    if (!project || !factsDraft) return;
    try {
      await api.updateProject(project.id, { facts: factsDraft });
      setFactsDraft(null);
      await onRefreshBundle();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <aside className="mz-sidebar">
      <div className="mz-section">
        <div className="mz-section__head">
          <span className="mz-section__title">视觉项目</span>
          <button
            className="mz-btn mz-btn--sm"
            onClick={() => setCreating((v) => !v)}
            disabled={busy}
          >
            <FolderPlus size={13} /> 新建
          </button>
        </div>

        {creating && (
          <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <input
              className="mz-input"
              placeholder="项目名称（如：冯烫烫首店）"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
            <input
              className="mz-input"
              placeholder="品牌名（选填，默认同项目名）"
              value={newBrand}
              onChange={(e) => setNewBrand(e.target.value)}
            />
            <input
              className="mz-input"
              placeholder="行业（如：社区餐饮 / 高端医美）"
              value={newIndustry}
              onChange={(e) => setNewIndustry(e.target.value)}
            />
            <div className="mz-row">
              <button className="mz-btn mz-btn--primary mz-btn--sm" type="submit">
                创建项目
              </button>
              <button className="mz-btn mz-btn--sm" type="button" onClick={() => setCreating(false)}>
                取消
              </button>
            </div>
          </form>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {projects.map((p) => {
            const selected = project?.id === p.id;
            return (
              <div key={p.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className={`mz-project-item ${selected ? 'is-selected' : ''}`} style={{ padding: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <button
                      style={{
                        flex: 1,
                        textAlign: 'left',
                        border: 'none',
                        background: 'transparent',
                        padding: '8px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                      }}
                      onClick={() => onSelectProject(p.id)}
                    >
                      <strong>{p.name}</strong>
                      <small>
                        {p.industry || '未填行业'} · {p.assetCount} 素材 · {p.generationCount} 出图
                      </small>
                    </button>
                    {selected && (
                      <div className="mz-row" style={{ gap: 2, paddingRight: 6 }}>
                        <button
                          className="mz-btn mz-btn--sm"
                          style={{ padding: '4px 6px' }}
                          title="编辑项目"
                          disabled={busy}
                          onClick={startEditProject}
                        >
                          <Pencil size={11} />
                        </button>
                        <button
                          className="mz-btn mz-btn--sm mz-btn--danger"
                          style={{ padding: '4px 6px' }}
                          title="删除项目"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(p.id)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {confirmDeleteId === p.id && (
                  <div className="mz-row" style={{ justifyContent: 'space-between', padding: '4px 6px' }}>
                    <small style={{ color: 'var(--danger)' }}>确认删除此项目及全部文件？</small>
                    <div className="mz-row" style={{ gap: 4 }}>
                      <button
                        className="mz-btn mz-btn--sm mz-btn--danger"
                        onClick={() => void handleDeleteProject(p.id)}
                      >
                        确认
                      </button>
                      <button className="mz-btn mz-btn--sm" onClick={() => setConfirmDeleteId(null)}>
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {projects.length === 0 && (
            <small style={{ color: 'var(--ink-muted)' }}>点右上角「新建」开始第一个品牌项目。</small>
          )}
        </div>

        {editingProject && project && (
          <form
            onSubmit={saveEditProject}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              paddingTop: 8,
              borderTop: '1px solid var(--border)',
            }}
          >
            <input
              className="mz-input"
              placeholder="项目名称"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
            <input
              className="mz-input"
              placeholder="品牌名称"
              value={editBrand}
              onChange={(e) => setEditBrand(e.target.value)}
            />
            <input
              className="mz-input"
              placeholder="行业"
              value={editIndustry}
              onChange={(e) => setEditIndustry(e.target.value)}
            />
            <textarea
              className="mz-textarea"
              rows={2}
              placeholder="项目背景简述（可选）"
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
            />
            <div className="mz-row">
              <button className="mz-btn mz-btn--primary mz-btn--sm" type="submit">
                保存信息
              </button>
              <button className="mz-btn mz-btn--sm" type="button" onClick={() => setEditingProject(false)}>
                取消
              </button>
            </div>
          </form>
        )}
      </div>

      {project && (
        <>
          <details className="mz-section">
            <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)' }}>
              场地与经营硬事实（可选）
            </summary>
            <div className="mz-grid-2" style={{ marginTop: 8 }}>
              <label className="mz-label">
                面积（㎡）
                <input
                  className="mz-input"
                  value={activeFacts.floorArea ?? ''}
                  onChange={(e) => setFactsDraft({ ...activeFacts, floorArea: e.target.value })}
                />
              </label>
              <label className="mz-label">
                层高（m）
                <input
                  className="mz-input"
                  value={activeFacts.ceilingHeight ?? ''}
                  onChange={(e) => setFactsDraft({ ...activeFacts, ceilingHeight: e.target.value })}
                />
              </label>
              <label className="mz-label">
                位置
                <select
                  className="mz-select"
                  value={activeFacts.locationType ?? ''}
                  onChange={(e) =>
                    setFactsDraft({
                      ...activeFacts,
                      locationType: e.target.value as ProjectFacts['locationType'],
                    })
                  }
                >
                  <option value="">未填</option>
                  <option value="street">街面 / 社区底商</option>
                  <option value="mall">商场内</option>
                  <option value="other">其他</option>
                </select>
              </label>
              <label className="mz-label">
                预算档
                <select
                  className="mz-select"
                  value={activeFacts.budgetBand ?? ''}
                  onChange={(e) =>
                    setFactsDraft({
                      ...activeFacts,
                      budgetBand: e.target.value as ProjectFacts['budgetBand'],
                    })
                  }
                >
                  <option value="">未填</option>
                  <option value="low">经济</option>
                  <option value="mid">中档</option>
                  <option value="high">高档</option>
                </select>
              </label>
              <label className="mz-label">
                堂食 / 外带
                <select
                  className="mz-select"
                  value={activeFacts.dineInShare ?? ''}
                  onChange={(e) =>
                    setFactsDraft({
                      ...activeFacts,
                      dineInShare: e.target.value as ProjectFacts['dineInShare'],
                    })
                  }
                >
                  <option value="">未填</option>
                  <option value="mostly_dine_in">堂食为主</option>
                  <option value="mixed">堂食外带均衡</option>
                  <option value="mostly_takeaway">外带 / 外卖为主</option>
                </select>
              </label>
              <label className="mz-label">
                主要时段
                <select
                  className="mz-select"
                  value={activeFacts.servicePeriod ?? ''}
                  onChange={(e) =>
                    setFactsDraft({
                      ...activeFacts,
                      servicePeriod: e.target.value as ProjectFacts['servicePeriod'],
                    })
                  }
                >
                  <option value="">未填</option>
                  <option value="breakfast">早餐</option>
                  <option value="lunch">午餐</option>
                  <option value="dinner">晚餐</option>
                  <option value="late_night">夜宵</option>
                  <option value="all_day">全时段</option>
                </select>
              </label>
            </div>
            <label className="mz-label">
              厨房 / 排烟条件
              <select
                className="mz-select"
                value={activeFacts.kitchenExhaust ?? ''}
                onChange={(e) =>
                  setFactsDraft({
                    ...activeFacts,
                    kitchenExhaust: e.target.value as ProjectFacts['kitchenExhaust'],
                  })
                }
              >
                <option value="">未填</option>
                <option value="open_flame">可明火 / 重排烟</option>
                <option value="electric_only">仅无烟电厨</option>
                <option value="restricted">排烟受限 / 无厨房</option>
              </select>
            </label>
            <label className="mz-label">
              补充约束
              <input
                className="mz-input"
                placeholder="如：可开放明档、保留原有柱位"
                value={activeFacts.extraNotes ?? ''}
                onChange={(e) => setFactsDraft({ ...activeFacts, extraNotes: e.target.value })}
              />
            </label>
            {factsDraft && (
              <div className="mz-row">
                <button className="mz-btn mz-btn--primary mz-btn--sm" onClick={() => void saveFacts()}>
                  保存硬事实
                </button>
                <button className="mz-btn mz-btn--sm" onClick={() => setFactsDraft(null)}>
                  还原
                </button>
              </div>
            )}
          </details>

          <div className="mz-section">
            <span className="mz-section__title">品牌资产槽（单图替换）</span>
            {BRAND_SLOTS.map((slot) => {
              const item = assets.find((a) => a.role === slot.role);
              return (
                <div key={slot.role} className={`mz-slot-row ${item ? 'has-asset' : ''}`}>
                  {item ? (
                    <img src={fileUrls.asset(item.id, true)} alt={slot.label} />
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'center', color: 'var(--ink-soft)' }}>
                      <Sparkles size={16} />
                    </div>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 500 }}>{slot.label}</div>
                    <div
                      style={{
                        fontSize: 11,
                        color: 'var(--ink-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item ? item.originalName : slot.hint}
                    </div>
                  </div>
                  <div className="mz-row" style={{ gap: 4 }}>
                    <label className="mz-upload-btn" title={item ? '替换图片' : '上传图片'}>
                      <Upload size={12} />
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={uploading || busy}
                        onChange={(e) => {
                          void handleUpload(slot.role, e.target.files, true);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {item && (
                      <button
                        className="mz-btn mz-btn--sm mz-btn--danger"
                        title="移除"
                        disabled={busy}
                        onClick={() => void handleDeleteAsset(item)}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mz-section">
            <div className="mz-section__head">
              <span className="mz-section__title">空间参考图 ({spaceRefAssets.length})</span>
              <label className="mz-upload-btn">
                <ImagePlus size={13} /> 上传
                <input
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp"
                  disabled={uploading || busy}
                  onChange={(e) => {
                    void handleUpload('space_reference', e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {spaceRefAssets.length === 0 ? (
              <small style={{ color: 'var(--ink-muted)' }}>用于入口 B 反推方向，或在生图时作空间氛围参考。</small>
            ) : (
              <div className="mz-thumb-grid">
                {spaceRefAssets.map((asset) => (
                  <div key={asset.id} className="mz-thumb" title={asset.originalName}>
                    <img src={fileUrls.asset(asset.id, true)} alt={asset.originalName} />
                    <button
                      className="mz-thumb__remove"
                      onClick={() => void handleDeleteAsset(asset)}
                      title="删除参考图"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mz-section">
            <div className="mz-section__head">
              <span className="mz-section__title">分析素材 ({analysisAssets.length})</span>
              <label className="mz-upload-btn">
                <ImagePlus size={13} /> 上传
                <input
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  disabled={uploading || busy}
                  onChange={(e) => {
                    void handleUpload('analysis_source', e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {analysisAssets.length === 0 ? (
              <small style={{ color: 'var(--ink-muted)' }}>上传品牌 VI 图、现场照片或旧方案图用于视觉分析。</small>
            ) : (
              <div className="mz-thumb-grid">
                {analysisAssets.map((asset) => (
                  <div key={asset.id} className="mz-thumb" title={asset.originalName}>
                    <img src={fileUrls.asset(asset.id, true)} alt={asset.originalName} />
                    <button
                      className="mz-thumb__remove"
                      onClick={() => void handleDeleteAsset(asset)}
                      title="删除素材"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
