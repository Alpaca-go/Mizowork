import { useState } from 'react';
import { ImagePlus, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { AtlasItemRecord } from '@core/types/index';
import { api, fileUrls } from '../../api/client';

export function AtlasView({
  items,
  onChanged,
  onError,
}: {
  items: AtlasItemRecord[];
  onChanged: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [industry, setIndustry] = useState('');
  const [likes, setLikes] = useState('');
  const [preconditions, setPreconditions] = useState('');
  const [avoidBoundaries, setAvoidBoundaries] = useState('');

  const filtered = query.trim()
    ? items.filter((item) =>
        [item.title, item.industry, item.likes, item.preconditions, item.avoidBoundaries, ...item.styleTags]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
    : items;

  function resetForm() {
    setEditingId(null);
    setTitle('');
    setIndustry('');
    setLikes('');
    setPreconditions('');
    setAvoidBoundaries('');
    setFormOpen(false);
  }

  function startCreate() {
    resetForm();
    setFormOpen(true);
  }

  function startEdit(item: AtlasItemRecord) {
    setEditingId(item.id);
    setTitle(item.title);
    setIndustry(item.industry);
    setLikes(item.likes);
    setPreconditions(item.preconditions);
    setAvoidBoundaries(item.avoidBoundaries);
    setFormOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      if (editingId) {
        await api.updateAtlas(editingId, { title, industry, likes, preconditions, avoidBoundaries });
      } else {
        await api.createAtlas({ title, industry, likes, preconditions, avoidBoundaries });
      }
      resetForm();
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleUpload(atlasId: string, files: FileList | null) {
    if (!files?.length) return;
    try {
      await api.uploadAtlasImages(atlasId, Array.from(files));
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleDeleteImage(atlasId: string, imageId: string) {
    try {
      await api.deleteAtlasImage(atlasId, imageId);
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleDelete(atlasId: string) {
    try {
      await api.deleteAtlas(atlasId);
      if (editingId === atlasId) resetForm();
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div style={{ height: '100%', overflowY: 'auto' }}>
      <div className="mz-stage-tabs">
        <div className="mz-row" style={{ flex: 1, maxWidth: 420 }}>
          <Search size={15} color="var(--ink-muted)" />
          <input
            className="mz-input"
            placeholder="按标题、行业、亮点、前提或避坑关键词筛选图集与案例…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button className="mz-btn mz-btn--primary" onClick={() => (formOpen ? resetForm() : startCreate())}>
          <Plus size={14} /> 新建参考图集条目
        </button>
      </div>

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="mz-section"
          style={{ margin: '16px 20px 0', maxWidth: 720 }}
        >
          <div className="mz-section__title">{editingId ? '编辑图集条目' : '新建参考图集条目'}</div>
          <div className="mz-grid-2">
            <label className="mz-label">
              条目名称
              <input
                className="mz-input"
                placeholder="如：社区底商 · 暖暗烟火气"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </label>
            <label className="mz-label">
              适用行业
              <input
                className="mz-input"
                placeholder="如：社区餐饮 / 医美空间"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              />
            </label>
          </div>
          <label className="mz-label">
            喜欢的三点（为什么好）
            <textarea className="mz-textarea" rows={2} value={likes} onChange={(e) => setLikes(e.target.value)} />
          </label>
          <label className="mz-label">
            成立前提（什么场地/业态下适用）
            <input className="mz-input" value={preconditions} onChange={(e) => setPreconditions(e.target.value)} />
          </label>
          <label className="mz-label">
            禁用边界（什么情况下不能照搬）
            <input className="mz-input" value={avoidBoundaries} onChange={(e) => setAvoidBoundaries(e.target.value)} />
          </label>
          <div className="mz-row">
            <button className="mz-btn mz-btn--primary" type="submit">
              {editingId ? '保存修改' : '保存条目'}
            </button>
            <button className="mz-btn" type="button" onClick={resetForm}>
              取消
            </button>
          </div>
        </form>
      )}

      {filtered.length === 0 ? (
        <div className="mz-empty">
          <strong>还没有参考图集或案例</strong>
          <span>你可以手动建卡收集灵感图，或在画布里把「人工验收通过」的作品一键沉淀到这里。</span>
        </div>
      ) : (
        <div className="mz-atlas-grid">
          {filtered.map((item) => (
            <article key={item.id} className="mz-section">
              <div className="mz-section__head">
                <div>
                  <strong>{item.title}</strong>
                  <div className="mz-row" style={{ marginTop: 4 }}>
                    <span className={`mz-tag ${item.kind === 'accepted_case' ? 'mz-tag--ok' : 'mz-tag--accent'}`}>
                      {item.kind === 'accepted_case' ? '★ 已验收案例' : '参考图集'}
                    </span>
                    {item.industry && <span className="mz-tag">{item.industry}</span>}
                  </div>
                </div>
                <div className="mz-row" style={{ gap: 4 }}>
                  <label className="mz-upload-btn" title="添加参考图">
                    <ImagePlus size={12} />
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        void handleUpload(item.id, e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    className="mz-btn mz-btn--sm"
                    title="编辑条目"
                    onClick={() => startEdit(item)}
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    className="mz-btn mz-btn--sm mz-btn--danger"
                    title="删除条目"
                    onClick={() => void handleDelete(item.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>

              {item.images.length > 0 && (
                <div className="mz-thumb-grid">
                  {item.images.slice(0, 9).map((img) => (
                    <div key={img.id} className="mz-thumb" title={img.originalName}>
                      <img src={fileUrls.atlasImage(img.id)} alt={img.originalName} />
                      <button
                        className="mz-thumb__remove"
                        title="移除此图"
                        onClick={() => void handleDeleteImage(item.id, img.id)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ fontSize: 12, color: 'var(--ink-muted)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {item.likes && <div>• 亮点：{item.likes}</div>}
                {item.preconditions && <div>• 前提：{item.preconditions}</div>}
                {item.avoidBoundaries && <div>• 避坑：{item.avoidBoundaries}</div>}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
