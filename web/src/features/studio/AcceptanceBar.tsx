import { useEffect, useState } from 'react';
import { BookmarkPlus, Check, Columns2, Download, Pencil, RotateCcw, X } from 'lucide-react';
import {
  REJECT_REASONS,
  type GenerationRecord,
  type RejectReasonCode,
} from '@core/types/index';
import { fileUrls } from '../../api/client';

export function AcceptanceBar({
  projectName,
  currentGen,
  succeededCount,
  isComparing,
  busy,
  onToggleCompare,
  onReusePrompt,
  onAccept,
  onPromote,
}: {
  projectName: string;
  currentGen: GenerationRecord;
  succeededCount: number;
  isComparing: boolean;
  busy: boolean;
  onToggleCompare: () => void;
  onReusePrompt: () => void;
  onAccept: (decision: 'accepted' | 'rejected', reasons: RejectReasonCode[], note: string) => Promise<void>;
  onPromote: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(!currentGen.acceptance);
  const [rejectReasons, setRejectReasons] = useState<RejectReasonCode[]>(
    currentGen.acceptance?.reasons ?? [],
  );
  const [note, setNote] = useState(currentGen.acceptance?.note ?? '');

  useEffect(() => {
    setEditing(!currentGen.acceptance);
    setRejectReasons(currentGen.acceptance?.reasons ?? []);
    setNote(currentGen.acceptance?.note ?? '');
  }, [currentGen.id, currentGen.acceptance?.decidedAt]);

  function toggleReason(code: RejectReasonCode) {
    setRejectReasons((cur) => (cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code]));
  }

  async function submit(decision: 'accepted' | 'rejected') {
    await onAccept(decision, decision === 'rejected' ? rejectReasons : [], note);
    setEditing(false);
  }

  const ext =
    currentGen.outputMimeType === 'image/jpeg'
      ? 'jpg'
      : currentGen.outputMimeType === 'image/webp'
        ? 'webp'
        : 'png';

  return (
    <div className="mz-accept-bar">
      <div className="mz-row" style={{ justifyContent: 'space-between' }}>
        <div className="mz-row">
          <strong style={{ fontSize: 12 }}>人工验收</strong>
          {currentGen.acceptance ? (
            <span
              className={`mz-tag ${
                currentGen.acceptance.decision === 'accepted' ? 'mz-tag--ok' : 'mz-tag--danger'
              }`}
            >
              {currentGen.acceptance.decision === 'accepted' ? '已通过' : '未通过'}
              {currentGen.acceptance.note ? ` · ${currentGen.acceptance.note}` : ''}
            </span>
          ) : (
            <span className="mz-tag">待看图判定</span>
          )}
          <span className="mz-tag">{currentGen.model}</span>
          {currentGen.references.length > 0 && (
            <span className="mz-tag mz-tag--accent">参考图 {currentGen.references.length} 张</span>
          )}
          {currentGen.acceptance && !editing && (
            <button className="mz-btn mz-btn--sm" disabled={busy} onClick={() => setEditing(true)}>
              <Pencil size={11} /> 修改结论
            </button>
          )}
        </div>

        <div className="mz-row">
          <button className="mz-btn mz-btn--sm" onClick={onReusePrompt}>
            <RotateCcw size={13} /> 载入提示词
          </button>
          {succeededCount > 1 && (
            <button className="mz-btn mz-btn--sm" onClick={onToggleCompare}>
              <Columns2 size={13} /> {isComparing ? '退出对比' : '并排对比'}
            </button>
          )}
          <a
            className="mz-btn mz-btn--sm"
            href={fileUrls.generation(currentGen.id)}
            download={`${projectName}-${currentGen.id.slice(0, 6)}.${ext}`}
            style={{ textDecoration: 'none' }}
          >
            <Download size={13} /> 下载原图
          </a>
          {currentGen.acceptance?.decision === 'accepted' && !currentGen.acceptance.promotedAtlasId && (
            <button className="mz-btn mz-btn--sm" disabled={busy} onClick={() => void onPromote()}>
              <BookmarkPlus size={13} /> 沉淀入案例库
            </button>
          )}
          {currentGen.acceptance?.promotedAtlasId && (
            <span className="mz-tag mz-tag--ok">已沉淀入案例库</span>
          )}
        </div>
      </div>

      {editing && (
        <div className="mz-row">
          {REJECT_REASONS.map((r) => (
            <label key={r.code} style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={rejectReasons.includes(r.code)}
                onChange={() => toggleReason(r.code)}
              />
              {r.label}
            </label>
          ))}
          <input
            className="mz-input"
            style={{ width: 200 }}
            placeholder="一句话备注（可选）"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button
            className="mz-btn mz-btn--ok mz-btn--sm"
            disabled={busy}
            onClick={() => void submit('accepted')}
          >
            <Check size={13} /> 通过
          </button>
          <button
            className="mz-btn mz-btn--danger mz-btn--sm"
            disabled={busy}
            onClick={() => void submit('rejected')}
          >
            <X size={13} /> 不通过
          </button>
          {currentGen.acceptance && (
            <button className="mz-btn mz-btn--sm" onClick={() => setEditing(false)}>
              取消
            </button>
          )}
        </div>
      )}
    </div>
  );
}
