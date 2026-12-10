import React from 'react';
import { useLauncher } from './hooks';
import ManagerRow from './components/ManagerRow';

// Module overview across hosts.
export default function ModuleManager() {
  const [snap, runtime] = useLauncher();
  const { hosts, pending, readyCount, total, connected } = snap;
  const allRunning = total > 0 && readyCount === total;

  return (
    <div className="launcher-app" data-dv-plugin="wheelos.launcher">
      <div className="launcher-app-header">
        <button type="button" className="launcher-back" onClick={() => runtime.closeWorkspace()}>
          ←
        </button>
        <div className="launcher-title">
          <span>Module Manager</span>
          <small>{connected ? `${hosts.length} hosts` : 'backend offline'}</small>
        </div>
        <span className={`launcher-pill ${allRunning ? 'ok' : ''}`}>
          {readyCount} / {total} running
        </span>
        <div className="launcher-app-actions">
          <button type="button" className="launcher-primary" onClick={() => runtime.startAll()}>
            Start all
          </button>
          <button type="button" className="launcher-secondary" onClick={() => runtime.stopAll()}>
            Stop all
          </button>
        </div>
      </div>

      <div className="launcher-app-body">
        {hosts.length === 0 && (
          <div className="launcher-empty">No hosts configured / backend offline.</div>
        )}
        {hosts.map((h) => (
          <div key={h.name} className="launcher-table-wrap">
            <div className="launcher-host-label">
              {h.name}
              {!h.reachable && <span className="launcher-host-down">unreachable</span>}
            </div>
            <div className="launcher-table">
              <div className="launcher-table-head">
                <span>Module</span><span>State</span><span>PID</span>
                <span>Restarts</span><span>Autostart</span><span>Control</span>
              </div>
              {(h.modules || []).map((m) => (
                <ManagerRow
                  key={m.name}
                  module={m}
                  pending={pending.get(m.name)}
                  onToggle={(name, running) => runtime.toggle(name, running)}
                />
              ))}
            </div>
          </div>
        ))}
        <p className="launcher-note">
          States stream from each host's cyber_launch supervisor at 1 Hz;
          autostart follows the host's launch conf.
        </p>
      </div>
    </div>
  );
}
