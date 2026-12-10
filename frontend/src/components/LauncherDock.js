import React from 'react';
import { useLauncher } from '../hooks';
import ModuleRow from './ModuleRow';

// Bottom-dock control panel, grouped by host. The bottomDock slot is always
// mounted (unlike rightSidebar/statusBar which need the scene initialized).
export default function LauncherDock() {
  const [snap, runtime] = useLauncher();
  const { hosts, pending, readyCount, total, connected } = snap;
  const allRunning = total > 0 && readyCount === total;

  return (
    <div className="launcher-dock" data-dv-plugin="wheelos.launcher">
      <div className="launcher-dock-bar">
        <div className="launcher-title">
          <span>Launcher</span>
          <small>{connected ? `${hosts.length} hosts` : 'backend offline'}</small>
        </div>
        <span className={`launcher-pill ${allRunning ? 'ok' : ''}`}>
          {readyCount} / {total} running
        </span>
        <div className="launcher-dock-actions">
          <button type="button" className="launcher-primary" onClick={() => runtime.startAll()}>
            Start all
          </button>
          <button type="button" className="launcher-secondary" onClick={() => runtime.stopAll()}>
            Stop all
          </button>
          <button type="button" className="launcher-link" onClick={() => runtime.openManager('modules')}>
            Module Manager →
          </button>
          <button type="button" className="launcher-link" onClick={() => runtime.openManager('config')}>
            Configure →
          </button>
          <button type="button" className="launcher-close" aria-label="Close Launcher"
            onClick={() => runtime.closeWorkspace()}>
            ×
          </button>
        </div>
      </div>

      <div className="launcher-dock-body">
        {hosts.length === 0 && (
          <div className="launcher-empty">No hosts configured / backend offline.</div>
        )}
        {hosts.map((h) => (
          <div key={h.name} className="launcher-host">
            <div className="launcher-host-label">
              {h.name}
              <span className={`launcher-host-state ${h.reachable ? 'online' : 'offline'}`}>{h.reachable ? 'online' : 'offline'}</span>
            </div>
            <div className="launcher-grid">
              {(h.modules || []).map((m) => (
                <ModuleRow
                  key={m.name}
                  module={m}
                  pending={pending.get(m.name)}
                  onToggle={(name, running) => runtime.toggle(name, running)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
