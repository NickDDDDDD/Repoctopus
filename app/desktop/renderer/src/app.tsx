import { useEffect, useState } from 'react';
import type { ChangeProjectionSnapshot } from '../../../../domains/trajectory/projection.js';
import { Dashboard } from './dashboard.js';

const token = location.hash.slice(1) || sessionStorage.getItem('dashboard');
if (location.hash) {
  sessionStorage.setItem('dashboard', location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
}

export function App() {
  const [projection, setProjection] = useState<ChangeProjectionSnapshot>();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: number;
    const controller = new AbortController();
    async function refresh() {
      window.clearTimeout(timer);
      try {
        const response = await fetch('/snapshot', {
          headers: { Authorization: 'Bearer ' + token },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Dashboard unavailable');
        const view = (await response.json()) as ChangeProjectionSnapshot;
        if (active) {
          setProjection((current) =>
            current?.version === view.version &&
            current.freshness.status === view.freshness.status &&
            JSON.stringify(current) === JSON.stringify(view)
              ? current
              : view,
          );
          setOffline(false);
        }
      } catch {
        if (active) setOffline(true);
      }
      if (active) timer = window.setTimeout(() => void refresh(), document.hidden ? 10000 : 2000);
    }
    void refresh();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div className="app-shell">
      <header className="titlebar">
        <div className="brand-group">
          <div className="brand">Repoctopus</div>
        </div>
        <div className="receiver-state" aria-live="polite">
          <span aria-hidden="true" />
          {offline ? '连接中断 · 正在重试' : projection ? '本地工作区 · 只读' : '正在读取工作区'}
        </div>
      </header>
      {offline && (
        <p role="alert" className="pending-run">
          看板暂时无法刷新，当前内容可能已过时。请在工作区运行 <code>repoctopus dashboard</code>{' '}
          重新连接。
        </p>
      )}
      {projection ? (
        <Dashboard projection={projection} application={{ activeContext: null }} />
      ) : (
        !offline && <main className="startup-surface">正在读取本地运行记录…</main>
      )}
    </div>
  );
}
