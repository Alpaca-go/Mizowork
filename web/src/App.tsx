import { useEffect, useState } from 'react';
import { BookOpen, Compass, Layers, Lock, Settings, Sparkles, Square } from 'lucide-react';
import { api } from './api/client';
import { AtlasView } from './features/atlas/AtlasView';
import { DirectionStage } from './features/direction/DirectionStage';
import { ProjectSidebar } from './features/projects/ProjectSidebar';
import { SettingsModal } from './features/settings/SettingsModal';
import { StudioStage } from './features/studio/StudioStage';
import { useWorkspaceStore } from './store/useWorkspaceStore';

export function App() {
  const {
    view,
    stageTab,
    showSettings,
    needsToken,
    profiles,
    projects,
    bundle,
    atlasItems,
    busyLabel,
    liveProgress,
    activeTaskId,
    error,
    setView,
    setStageTab,
    setShowSettings,
    setError,
    setLiveEvent,
    bootstrap,
    refreshProfiles,
    refreshAtlas,
    refreshBundle,
    refreshProjects,
    selectProject,
    runTask,
    cancelActiveTask,
  } = useWorkspaceStore();

  const [tokenInput, setTokenInput] = useState('');

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (needsToken) return;
    const source = new EventSource('/api/events');
    const onMsg = (ev: Event) => {
      try {
        const data = JSON.parse((ev as MessageEvent<string>).data) as {
          message?: string;
          taskId?: string;
          analysisId?: string;
          generationId?: string;
          stage?: string;
          status?: string;
        };
        const isTerminal =
          data.stage === 'completed' ||
          data.stage === 'failed' ||
          data.stage === 'cancelled' ||
          data.stage === 'spec_ready' ||
          data.status === 'succeeded' ||
          data.status === 'failed' ||
          data.status === 'cancelled';
        const taskId = isTerminal ? null : data.taskId ?? data.generationId ?? data.analysisId;
        setLiveEvent(data.message ?? '', taskId);
      } catch {
        // ignore malformed SSE payloads
      }
    };
    source.addEventListener('analysis:progress', onMsg);
    source.addEventListener('generation:progress', onMsg);
    return () => source.close();
  }, [needsToken, setLiveEvent]);

  async function unlockLan(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.exchangeToken(tokenInput);
      setTokenInput('');
      await bootstrap();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const hasReadyModels =
    profiles.some((p) => p.purpose === 'analysis' && p.isEnabled && p.hasApiKey) &&
    profiles.some((p) => p.purpose === 'image_generation' && p.isEnabled && p.hasApiKey);

  if (needsToken) {
    return (
      <div className="mz-modal-backdrop">
        <form className="mz-modal" style={{ maxWidth: 420 }} onSubmit={unlockLan}>
          <div className="mz-row">
            <Lock size={18} color="var(--accent)" />
            <strong style={{ fontSize: 16 }}>Mizowork · 局域网访问验证</strong>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-muted)' }}>
            请输入主机启动终端上打印的局域网访问令牌（仅首次验证，验证后保存为同站 Cookie）。
          </p>
          {error && <div className="mz-tag mz-tag--danger">{error}</div>}
          <input
            className="mz-input"
            type="password"
            placeholder="粘贴访问令牌…"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            required
          />
          <button className="mz-btn mz-btn--primary" type="submit">
            验证并进入工作台
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="mz-shell">
      <header className="mz-topbar">
        <div className="mz-brand">
          <span className="mz-brand__title">Mizowork</span>
          <span className="mz-brand__sub">妙作 · 视觉分析与受控生图工作台</span>
        </div>

        <nav className="mz-nav">
          <button
            className={`mz-pill ${view === 'workspace' ? 'is-active' : ''}`}
            onClick={() => setView('workspace')}
          >
            <Layers size={14} /> 视觉工作台
          </button>
          <button
            className={`mz-pill ${view === 'atlas' ? 'is-active' : ''}`}
            onClick={() => setView('atlas')}
          >
            <BookOpen size={14} /> 参考图集与案例 ({atlasItems.length})
          </button>
        </nav>

        <div className="mz-row">
          <button className="mz-btn mz-btn--sm" onClick={() => setShowSettings(true)}>
            <Settings size={14} /> 模型配置
            {!hasReadyModels && <span className="mz-tag mz-tag--danger">待配置</span>}
          </button>
        </div>
      </header>

      {busyLabel && (
        <div className="mz-banner mz-banner--info">
          <span>
            {busyLabel}
            {liveProgress ? ` · ${liveProgress}` : ''}
          </span>
          {activeTaskId && (
            <button className="mz-btn mz-btn--sm mz-btn--danger" onClick={() => void cancelActiveTask()}>
              <Square size={11} /> 取消任务
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="mz-banner mz-banner--error">
          <span>{error}</span>
          <button className="mz-btn mz-btn--sm" onClick={() => setError('')}>
            知道了
          </button>
        </div>
      )}

      {view === 'atlas' ? (
        <AtlasView items={atlasItems} onChanged={refreshAtlas} onError={setError} />
      ) : (
        <div className="mz-workspace">
          <ProjectSidebar
            projects={projects}
            bundle={bundle}
            busy={Boolean(busyLabel)}
            onSelectProject={(id) => void selectProject(id)}
            onProjectsChanged={refreshProjects}
            onRefreshBundle={() => refreshBundle()}
            onError={setError}
          />

          <main className="mz-main">
            {bundle ? (
              <>
                <div className="mz-stage-tabs">
                  <div className="mz-row">
                    <strong style={{ fontFamily: 'var(--font-serif)', fontSize: 16 }}>
                      {bundle.project.name}
                    </strong>
                    {bundle.project.brandName && bundle.project.brandName !== bundle.project.name && (
                      <span className="mz-tag">品牌：{bundle.project.brandName}</span>
                    )}
                    {bundle.project.industry && <span className="mz-tag">{bundle.project.industry}</span>}
                  </div>
                  <div className="mz-row">
                    <button
                      className={`mz-pill ${stageTab === 'direction' ? 'is-active' : ''}`}
                      onClick={() => setStageTab('direction')}
                    >
                      <Compass size={14} /> 1. 分析与方向定调
                    </button>
                    <button
                      className={`mz-pill ${stageTab === 'studio' ? 'is-active' : ''}`}
                      onClick={() => setStageTab('studio')}
                    >
                      <Sparkles size={14} /> 2. 导演生图与验收 ({bundle.generations.length})
                    </button>
                  </div>
                </div>

                <div className="mz-stage-body">
                  {stageTab === 'direction' ? (
                    <DirectionStage
                      key={bundle.project.id}
                      bundle={bundle}
                      atlasItems={atlasItems}
                      busy={Boolean(busyLabel)}
                      onRunTask={runTask}
                      onEnterStudio={() => setStageTab('studio')}
                    />
                  ) : (
                    <StudioStage
                      key={bundle.project.id}
                      bundle={bundle}
                      atlasItems={atlasItems}
                      imageProfiles={profiles.filter((p) => p.purpose === 'image_generation' && p.isEnabled)}
                      busy={Boolean(busyLabel)}
                      onRunTask={runTask}
                      onAtlasChanged={refreshAtlas}
                    />
                  )}
                </div>
              </>
            ) : (
              <div className="mz-empty" style={{ marginTop: 80 }}>
                <Sparkles size={32} color="var(--accent)" />
                <strong style={{ fontFamily: 'var(--font-serif)', fontSize: 20 }}>欢迎使用 Mizowork · 妙作</strong>
                <span>在左侧新建一个视觉项目，上传品牌素材或意向参考图，即可开始分析与受控生图。</span>
              </div>
            )}
          </main>
        </div>
      )}

      {showSettings && (
        <SettingsModal
          profiles={profiles}
          onChanged={refreshProfiles}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
