import { useId, useLayoutEffect, useRef, useState } from 'react';

import type { ProjectedChange } from '../../../../domains/trajectory/projection.js';
import { formatRunDiagnostics } from '../../../../domains/trajectory/run-diagnostics.js';

export function RunDiagnostics({ change }: { change: ProjectedChange }) {
  const previewId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [copy, setCopy] = useState<{
    text: string;
    status: 'pending' | 'copied' | 'failed';
  } | null>(null);

  useLayoutEffect(() => {
    if (copy?.status === 'failed') {
      field.current?.focus();
      field.current?.select();
    }
  }, [copy]);

  async function copyReport() {
    if (copy?.status === 'pending') return;
    const text = formatRunDiagnostics(change);
    setCopy({ text, status: 'pending' });
    try {
      await window.repoctopusDesktop.copyRunDiagnostics(text);
      setCopy({ text, status: 'copied' });
    } catch {
      setExpanded(true);
      setCopy({ text, status: 'failed' });
    }
  }

  return (
    <div className="run-diagnostics">
      <div className="run-diagnostics__actions">
        <button
          type="button"
          aria-disabled={copy?.status === 'pending' || undefined}
          onClick={() => void copyReport()}
        >
          复制诊断摘要
        </button>
        <button
          type="button"
          aria-controls={previewId}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          预览诊断摘要
        </button>
        <span role="status">
          {copy?.status === 'copied' && '诊断摘要已复制'}
          {copy?.status === 'failed' && '剪贴板写入失败，请手动复制下方摘要。'}
        </span>
      </div>
      <div id={previewId} hidden={!expanded}>
        {expanded && (
          <textarea
            ref={field}
            aria-label="诊断摘要 Markdown"
            readOnly
            rows={8}
            value={copy?.text ?? formatRunDiagnostics(change)}
          />
        )}
      </div>
    </div>
  );
}
