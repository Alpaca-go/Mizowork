import type { ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Sparkles } from 'lucide-react';
import type { GenerationRecord } from '@core/types/index';
import { fileUrls } from '../../api/client';

export function CanvasViewer({
  generations,
  currentGen,
  compareGen,
  onSelectGen,
  onReusePrompt,
  acceptanceSlot,
}: {
  generations: GenerationRecord[];
  currentGen: GenerationRecord | null;
  compareGen: GenerationRecord | null;
  onSelectGen: (id: string) => void;
  onReusePrompt: (gen: GenerationRecord) => void;
  acceptanceSlot?: ReactNode;
}) {
  return (
    <>
      <div className="mz-canvas-viewer">
        {currentGen ? (
          currentGen.status === 'succeeded' && currentGen.outputPath ? (
            compareGen && compareGen.outputPath ? (
              <div className="mz-compare-pair">
                <div className="mz-compare-card">
                  <span>当前版本 · {new Date(currentGen.createdAt).toLocaleTimeString()}</span>
                  <img src={fileUrls.generation(currentGen.id)} alt="当前版本" />
                </div>
                <div className="mz-compare-card">
                  <span>对比版本 · {new Date(compareGen.createdAt).toLocaleTimeString()}</span>
                  <img src={fileUrls.generation(compareGen.id)} alt="对比版本" />
                </div>
              </div>
            ) : (
              <img src={fileUrls.generation(currentGen.id)} alt="当前生成效果图" />
            )
          ) : (
            <div className="mz-empty">
              <AlertTriangle size={28} color="var(--danger)" />
              <strong>
                {currentGen.status === 'cancelled'
                  ? '本次生图已取消'
                  : currentGen.status === 'generating'
                    ? '正在渲染中…'
                    : '本次生图失败'}
              </strong>
              <span style={{ maxWidth: 460 }}>
                {currentGen.errorMessage || '模型未返回有效图像，可载入提示词后微调重试。'}
              </span>
              <button className="mz-btn mz-btn--sm" onClick={() => onReusePrompt(currentGen)}>
                <RotateCcw size={13} /> 载入本次提示词到右侧
              </button>
            </div>
          )
        ) : (
          <div className="mz-empty">
            <Sparkles size={28} />
            <strong>尚未生成效果图</strong>
            <span>在右侧点击「一键蒸馏导演提示词」，确认无误后点击「生成效果图」。</span>
          </div>
        )}
      </div>

      {acceptanceSlot}

      {generations.length > 0 && (
        <div className="mz-filmstrip">
          {generations.map((gen) => {
            const ok = gen.status === 'succeeded' && gen.outputPath;
            return (
              <button
                key={gen.id}
                className={`mz-film-item ${currentGen?.id === gen.id ? 'is-selected' : ''}`}
                title={gen.errorMessage || gen.sceneType}
                onClick={() => onSelectGen(gen.id)}
              >
                {ok ? (
                  <img src={fileUrls.generation(gen.id, true)} alt={gen.sceneType} />
                ) : (
                  <div
                    style={{
                      width: '100%',
                      height: 54,
                      borderRadius: 4,
                      background: 'var(--danger-soft)',
                      color: 'var(--danger)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 11,
                    }}
                  >
                    {gen.status === 'cancelled' ? '已取消' : '失败'}
                  </div>
                )}
                <small>
                  {!ok
                    ? gen.status === 'cancelled'
                      ? '已取消'
                      : '✕ 失败'
                    : gen.acceptance?.decision === 'accepted'
                      ? '✓ 通过'
                      : gen.acceptance?.decision === 'rejected'
                        ? '✕ 否决'
                        : new Date(gen.createdAt).toLocaleTimeString().slice(0, 5)}
                </small>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
