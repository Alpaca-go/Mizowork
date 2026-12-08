import { useState } from 'react';
import { RefreshCw, Sparkles, Wand2 } from 'lucide-react';
import {
  ASPECT_RATIOS,
  SCENE_OPTIONS,
  SHOT_OPTIONS,
  type AssetRecord,
  type AtlasItemRecord,
  type LogoMode,
  type PricePolicy,
} from '@core/types/index';

export interface DirectorControlsState {
  sceneType: string;
  shotType: string;
  aspectRatio: string;
  logoMode: LogoMode;
  pricePolicy: PricePolicy;
  useSpaceRef: boolean;
  selectedSpaceRefId: string;
  useIpRef: boolean;
  useLogoRef: boolean;
  selectedAtlasIds: string[];
  extraInstruction: string;
  finalPrompt: string;
  negativePrompt: string;
  warnings: string[];
}

export function DirectorPanel({
  state,
  hasActiveSpec,
  logoAsset,
  ipAsset,
  spaceRefAssets,
  atlasItems,
  busy,
  onChange,
  onDistill,
  onRefine,
  onGenerate,
}: {
  state: DirectorControlsState;
  hasActiveSpec: boolean;
  logoAsset: AssetRecord | null;
  ipAsset: AssetRecord | null;
  spaceRefAssets: AssetRecord[];
  atlasItems: AtlasItemRecord[];
  busy: boolean;
  onChange: (patch: Partial<DirectorControlsState>) => void;
  onDistill: (useLlm: boolean) => Promise<void>;
  onRefine: (refinement: string) => Promise<void>;
  onGenerate: () => Promise<void>;
}) {
  const [refinementText, setRefinementText] = useState('');
  const [atlasQuery, setAtlasQuery] = useState('');

  const filteredAtlas = atlasQuery.trim()
    ? atlasItems.filter((item) =>
        [item.title, item.industry, item.likes, ...item.styleTags]
          .join(' ')
          .toLowerCase()
          .includes(atlasQuery.trim().toLowerCase()),
      )
    : atlasItems;

  function toggleAtlas(id: string) {
    const next = state.selectedAtlasIds.includes(id)
      ? state.selectedAtlasIds.filter((x) => x !== id)
      : [...state.selectedAtlasIds, id];
    onChange({ selectedAtlasIds: next });
  }

  async function submitRefine() {
    if (!refinementText.trim()) return;
    await onRefine(refinementText.trim());
    setRefinementText('');
  }

  return (
    <aside className="mz-director-pane">
      <div className="mz-grid-2">
        <label className="mz-label">
          空间场景
          <select
            className="mz-select"
            value={state.sceneType}
            onChange={(e) => onChange({ sceneType: e.target.value })}
          >
            {SCENE_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="mz-label">
          镜头视角
          <select
            className="mz-select"
            value={state.shotType}
            onChange={(e) => onChange({ shotType: e.target.value })}
          >
            {SHOT_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="mz-label">
          画幅比例
          <select
            className="mz-select"
            value={state.aspectRatio}
            onChange={(e) => onChange({ aspectRatio: e.target.value })}
          >
            {ASPECT_RATIOS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className="mz-label">
          品牌文字策略
          <select
            className="mz-select"
            value={state.logoMode}
            onChange={(e) => onChange({ logoMode: e.target.value as LogoMode })}
          >
            <option value="in_image">图内直接呈现品牌字标</option>
            <option value="reserved">预留干净位（后期合成）</option>
            <option value="none">不强制呈现</option>
          </select>
        </label>
      </div>

      <label className="mz-label">
        价格显示纪律
        <select
          className="mz-select"
          value={state.pricePolicy}
          onChange={(e) => onChange({ pricePolicy: e.target.value as PricePolicy })}
        >
          <option value="none">不出现数字价格（默认，防模型编造）</option>
          <option value="placeholder">菜单板留白 / 示意无数字</option>
          <option value="real_menu">仅在提供了真实菜单时显示</option>
        </select>
      </label>

      <div className="mz-section">
        <span className="mz-section__title">生图参考槽位（本次实际发送给模型）</span>
        <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            disabled={!ipAsset}
            checked={Boolean(state.useIpRef && ipAsset)}
            onChange={(e) => onChange({ useIpRef: e.target.checked })}
          />
          <span>品牌 IP 原画 {ipAsset ? `（${ipAsset.originalName}）` : '（左侧未上传）'}</span>
        </label>
        <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            disabled={!logoAsset || state.logoMode !== 'in_image'}
            checked={Boolean(state.useLogoRef && logoAsset && state.logoMode === 'in_image')}
            onChange={(e) => onChange({ useLogoRef: e.target.checked })}
          />
          <span>
            品牌 Logo 原画{' '}
            {logoAsset
              ? state.logoMode === 'in_image'
                ? `（${logoAsset.originalName}）`
                : '（仅“图内呈现”模式启用）'
              : '（左侧未上传）'}
          </span>
        </label>
        <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            disabled={spaceRefAssets.length === 0}
            checked={Boolean(state.useSpaceRef && spaceRefAssets.length > 0)}
            onChange={(e) => onChange({ useSpaceRef: e.target.checked })}
          />
          <span>空间氛围参考 {spaceRefAssets.length === 0 ? '（左侧未上传）' : ''}</span>
        </label>
        {state.useSpaceRef && spaceRefAssets.length > 1 && (
          <select
            className="mz-select"
            value={state.selectedSpaceRefId}
            onChange={(e) => onChange({ selectedSpaceRefId: e.target.value })}
          >
            {spaceRefAssets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.originalName}
              </option>
            ))}
          </select>
        )}
      </div>

      {atlasItems.length > 0 && (
        <details className="mz-section">
          <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)' }}>
            借用参考图集 / 案例语言 ({state.selectedAtlasIds.length} / {atlasItems.length})
          </summary>
          {atlasItems.length > 6 && (
            <input
              className="mz-input"
              style={{ marginTop: 8 }}
              placeholder="筛选图集…"
              value={atlasQuery}
              onChange={(e) => setAtlasQuery(e.target.value)}
            />
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8, maxHeight: 160, overflowY: 'auto' }}>
            {filteredAtlas.map((item) => (
              <label key={item.id} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={state.selectedAtlasIds.includes(item.id)}
                  onChange={() => toggleAtlas(item.id)}
                />
                <span>
                  {item.title} {item.kind === 'accepted_case' ? '★' : ''}
                </span>
              </label>
            ))}
          </div>
        </details>
      )}

      <label className="mz-label">
        本轮补充想法（可选）
        <input
          className="mz-input"
          placeholder="例如：加大明档蒸汽感、前景放一张圆桌"
          value={state.extraInstruction}
          onChange={(e) => onChange({ extraInstruction: e.target.value })}
        />
      </label>

      <div className="mz-row">
        <button
          className="mz-btn mz-btn--primary"
          style={{ flex: 1 }}
          disabled={busy || !hasActiveSpec}
          onClick={() => void onDistill(true)}
        >
          <Wand2 size={14} /> 一键蒸馏导演提示词
        </button>
        <button
          className="mz-btn"
          title="不调用 LLM，快速拼出可读初稿"
          disabled={busy || !hasActiveSpec}
          onClick={() => void onDistill(false)}
        >
          快速初稿
        </button>
      </div>

      <label className="mz-label">
        视觉导演提示词（完全透明，可直接手改）
        <textarea
          className="mz-textarea"
          rows={9}
          value={state.finalPrompt}
          onChange={(e) => onChange({ finalPrompt: e.target.value })}
          placeholder="点击上方「一键蒸馏导演提示词」，或直接在此粘贴你满意的空间画面描述…"
        />
      </label>

      <label className="mz-label">
        避免项
        <textarea
          className="mz-textarea"
          rows={2}
          value={state.negativePrompt}
          onChange={(e) => onChange({ negativePrompt: e.target.value })}
          placeholder="不希望出现在画面里的风格、元素或错误"
        />
      </label>

      {state.warnings.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {state.warnings.map((w, i) => (
            <div key={i} className="mz-tag mz-tag--danger">
              {w}
            </div>
          ))}
        </div>
      )}

      {state.finalPrompt.trim() && (
        <div className="mz-row">
          <input
            className="mz-input"
            style={{ flex: 1 }}
            placeholder="一句话微调（如：光线再暖暗一点、减少文字）"
            value={refinementText}
            onChange={(e) => setRefinementText(e.target.value)}
          />
          <button
            className="mz-btn mz-btn--sm"
            disabled={busy || !refinementText.trim()}
            onClick={() => void submitRefine()}
          >
            <RefreshCw size={13} /> 微调
          </button>
        </div>
      )}

      <button
        className="mz-btn mz-btn--primary"
        style={{ padding: '10px 14px', fontSize: 14 }}
        disabled={busy || !state.finalPrompt.trim()}
        onClick={() => void onGenerate()}
      >
        <Sparkles size={16} /> 生成空间效果图
      </button>
    </aside>
  );
}
