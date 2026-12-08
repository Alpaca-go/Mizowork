import { useState } from 'react';
import { Check, Pencil, PlugZap, Star, Trash2, X } from 'lucide-react';
import type {
  ModelProfileRecord,
  ModelProtocol,
  ModelPurpose,
  ProviderKind,
} from '@core/types/index';
import { api } from '../../api/client';

const QUICK_PRESETS: Array<{
  label: string;
  purpose: ModelPurpose;
  provider: ProviderKind;
  protocol: ModelProtocol;
  modelId: string;
  baseUrl: string;
  maxReferences: number;
}> = [
  {
    label: '火山引擎 · 豆包多模态分析',
    purpose: 'analysis',
    provider: 'volcengine',
    protocol: 'openai-chat-multimodal',
    modelId: 'doubao-seed-2-1-turbo-260628',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    maxReferences: 0,
  },
  {
    label: '阿里百炼 · Qwen3.6 Plus 分析',
    purpose: 'analysis',
    provider: 'dashscope',
    protocol: 'openai-chat-multimodal',
    modelId: 'qwen3.6-plus',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    maxReferences: 0,
  },
  {
    label: '火山引擎 · Seedream 5.0 Pro 生图',
    purpose: 'image_generation',
    provider: 'volcengine',
    protocol: 'seedream-image',
    modelId: 'doubao-seedream-5-0-pro-260628',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    maxReferences: 4,
  },
  {
    label: 'OpenAI · GPT Image 生图',
    purpose: 'image_generation',
    provider: 'openai',
    protocol: 'openai-image',
    modelId: 'gpt-image-1',
    baseUrl: 'https://api.openai.com/v1',
    maxReferences: 4,
  },
  {
    label: 'Google · Gemini Image 生图',
    purpose: 'image_generation',
    provider: 'google',
    protocol: 'gemini-image',
    modelId: 'gemini-2.5-flash-image-preview',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    maxReferences: 4,
  },
];

export function SettingsModal({
  profiles,
  onChanged,
  onClose,
}: {
  profiles: ModelProfileRecord[];
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('火山引擎 · 豆包分析');
  const [purpose, setPurpose] = useState<ModelPurpose>('analysis');
  const [provider, setProvider] = useState<ProviderKind>('volcengine');
  const [protocol, setProtocol] = useState<ModelProtocol>('openai-chat-multimodal');
  const [modelId, setModelId] = useState('doubao-seed-2-1-turbo-260628');
  const [baseUrl, setBaseUrl] = useState('https://ark.cn-beijing.volces.com/api/v3');
  const [maxReferences, setMaxReferences] = useState<number>(0);
  const [isDefault, setIsDefault] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  function applyPreset(preset: (typeof QUICK_PRESETS)[number]) {
    setEditingId(null);
    setName(preset.label);
    setPurpose(preset.purpose);
    setProvider(preset.provider);
    setProtocol(preset.protocol);
    setModelId(preset.modelId);
    setBaseUrl(preset.baseUrl);
    setMaxReferences(preset.maxReferences);
    setIsDefault(true);
    setApiKey('');
  }

  function startEdit(profile: ModelProfileRecord) {
    setEditingId(profile.id);
    setName(profile.name);
    setPurpose(profile.purpose);
    setProvider(profile.provider);
    setProtocol(profile.protocol);
    setModelId(profile.modelId);
    setBaseUrl(profile.baseUrl);
    setMaxReferences(profile.maxReferences);
    setIsDefault(profile.isDefault);
    setApiKey('');
    setStatus(`正在编辑「${profile.name}」（API Key 留空则保持原有密钥不变）`);
  }

  function cancelEdit() {
    setEditingId(null);
    setApiKey('');
    setStatus('');
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus('');
    try {
      if (editingId) {
        await api.updateProfile(editingId, {
          name,
          purpose,
          provider,
          protocol,
          modelId,
          baseUrl,
          maxReferences: purpose === 'image_generation' ? maxReferences : 0,
          isDefault,
          ...(apiKey.trim() ? { apiKey } : {}),
        });
        setEditingId(null);
        setStatus('模型配置已更新。');
      } else {
        await api.saveProfile({
          name,
          purpose,
          provider,
          protocol,
          modelId,
          baseUrl,
          maxReferences: purpose === 'image_generation' ? maxReferences || 4 : 0,
          isDefault,
          apiKey,
        });
        setStatus('配置已加密保存。');
      }
      setApiKey('');
      await onChanged();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function setAsDefault(id: string) {
    setBusy(true);
    setStatus('');
    try {
      await api.setDefaultProfile(id);
      await onChanged();
      setStatus('已切换默认模型。');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function test(id: string) {
    setBusy(true);
    setStatus('');
    try {
      const res = await api.testProfile(id);
      setStatus(`连接测试通过（耗时 ${res.latencyMs} ms）。`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await api.deleteProfile(id);
      if (editingId === id) setEditingId(null);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mz-modal-backdrop" onClick={onClose}>
      <div className="mz-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mz-section__head">
          <strong style={{ fontSize: 16 }}>模型与服务配置</strong>
          <button className="mz-btn mz-btn--sm" onClick={onClose}>
            <X size={14} /> 关闭
          </button>
        </div>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-muted)' }}>
          单一配置中心：分别配置至少 1 个视觉分析模型和 1 个生图模型。API Key 在本机通过系统保护加密存储，绝不发往前端。
        </p>

        {status && <div className="mz-tag mz-tag--accent">{status}</div>}

        <div className="mz-section">
          <div className="mz-section__title">已保存的模型</div>
          {profiles.length === 0 ? (
            <small style={{ color: 'var(--ink-muted)' }}>尚未添加模型，请在下方一键填充模板并保存。</small>
          ) : (
            profiles.map((p) => (
              <div key={p.id} className="mz-row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong>{p.name}</strong>{' '}
                  <span className="mz-tag">{p.purpose === 'analysis' ? '分析' : '生图'}</span>{' '}
                  {p.isDefault && <span className="mz-tag mz-tag--ok">默认</span>}
                  {!p.hasApiKey && <span className="mz-tag mz-tag--danger">缺少 Key</span>}
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    {p.provider} · {p.modelId}
                  </div>
                </div>
                <div className="mz-row">
                  {!p.isDefault && (
                    <button
                      className="mz-btn mz-btn--sm"
                      title="设为默认"
                      disabled={busy}
                      onClick={() => void setAsDefault(p.id)}
                    >
                      <Star size={12} /> 设默认
                    </button>
                  )}
                  <button
                    className="mz-btn mz-btn--sm"
                    title="编辑"
                    disabled={busy}
                    onClick={() => startEdit(p)}
                  >
                    <Pencil size={12} />
                  </button>
                  <button className="mz-btn mz-btn--sm" disabled={busy} onClick={() => void test(p.id)}>
                    <PlugZap size={13} /> 测通
                  </button>
                  <button className="mz-btn mz-btn--sm mz-btn--danger" disabled={busy} onClick={() => void remove(p.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <form className="mz-section" onSubmit={save}>
          <div className="mz-section__head">
            <span className="mz-section__title">{editingId ? '编辑模型配置' : '新增模型配置'}</span>
            {editingId && (
              <button type="button" className="mz-btn mz-btn--sm" onClick={cancelEdit}>
                取消编辑
              </button>
            )}
          </div>
          {!editingId && (
            <div className="mz-row">
              {QUICK_PRESETS.map((preset) => (
                <button
                  type="button"
                  key={preset.label}
                  className="mz-btn mz-btn--sm"
                  onClick={() => applyPreset(preset)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          <div className="mz-grid-2">
            <label className="mz-label">
              显示名称
              <input className="mz-input" value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
            <label className="mz-label">
              用途
              <select
                className="mz-select"
                value={purpose}
                onChange={(e) => {
                  const next = e.target.value as ModelPurpose;
                  setPurpose(next);
                  setProtocol(next === 'analysis' ? 'openai-chat-multimodal' : 'seedream-image');
                  setMaxReferences(next === 'image_generation' ? 4 : 0);
                }}
              >
                <option value="analysis">视觉分析与导演蒸馏</option>
                <option value="image_generation">空间效果图生成</option>
              </select>
            </label>
            <label className="mz-label">
              服务商
              <select
                className="mz-select"
                value={provider}
                onChange={(e) => setProvider(e.target.value as ProviderKind)}
              >
                <option value="volcengine">火山引擎 (Volcengine)</option>
                <option value="dashscope">阿里百炼 (DashScope)</option>
                <option value="openai">OpenAI</option>
                <option value="google">Google Gemini</option>
                <option value="openai_compatible">OpenAI 兼容接口</option>
              </select>
            </label>
            <label className="mz-label">
              协议
              <select
                className="mz-select"
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as ModelProtocol)}
              >
                {purpose === 'analysis' ? (
                  <option value="openai-chat-multimodal">openai-chat-multimodal</option>
                ) : (
                  <>
                    <option value="seedream-image">seedream-image</option>
                    <option value="openai-image">openai-image</option>
                    <option value="gemini-image">gemini-image</option>
                  </>
                )}
              </select>
            </label>
            <label className="mz-label">
              Model ID / Endpoint ID
              <input className="mz-input" value={modelId} onChange={(e) => setModelId(e.target.value)} required />
            </label>
            <label className="mz-label">
              Base URL
              <input className="mz-input" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} required />
            </label>
            {purpose === 'image_generation' && (
              <label className="mz-label">
                最大参考图数
                <input
                  className="mz-input"
                  type="number"
                  min={0}
                  max={10}
                  value={maxReferences}
                  onChange={(e) => setMaxReferences(Number(e.target.value) || 0)}
                />
              </label>
            )}
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 8, paddingTop: 18 }}>
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              设为该用途默认模型
            </label>
          </div>

          <label className="mz-label">
            API Key（{editingId ? '留空保持原密钥不变' : '也可通过环境变量配置'}）
            <input
              className="mz-input"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={editingId ? '留空则不修改现有密钥' : 'sk-... 或火山方舟 Key'}
            />
          </label>

          <div className="mz-row" style={{ justifyContent: 'flex-end' }}>
            <button className="mz-btn mz-btn--primary" type="submit" disabled={busy}>
              <Check size={14} /> {editingId ? '保存修改' : '保存配置'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
