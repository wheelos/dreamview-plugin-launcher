import React from 'react';
import { useLauncher, useConf } from './hooks';
import runtime from './runtime';
import confStore from './conf';
import ManagerRow from './components/ManagerRow';
import ConfigTab from './components/ConfigTab';
import LogViewer from './components/LogViewer';

function ModulesTab({ snap, onLog }) {
  const { hosts, pending } = snap;
  return (
    <div className="launcher-app-body">
      {hosts.length === 0 && (
        <div className="launcher-empty">No hosts configured / backend offline.</div>
      )}
      {hosts.map((h) => (
        <div key={h.name} className="launcher-table-wrap">
          <div className="launcher-host-label">
            {h.name}
            <span className={`launcher-host-state ${h.reachable ? 'online' : 'offline'}`}>{h.reachable ? 'online' : 'offline'}</span>
            {h.conf_revision && <code className="launcher-rev mono">conf {h.conf_revision}</code>}
            {h.conf_error && <span className="launcher-host-down" title={h.conf_error}>conf error</span>}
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
                onRestart={(module) => runtime.restart(module.name, module)}
                onLog={onLog}
              />
            ))}
          </div>
        </div>
      ))}
      <p className="launcher-note">
        States stream from each host's cyber_launch supervisor at 1 Hz.
        Editing the launch conf lives in the Configuration tab.
      </p>
    </div>
  );
}

function ModuleManagerApp() {
  const [snap] = useLauncher();
  const [confSnap] = useConf();
  const [logModule, setLogModule] = React.useState(null);
  const { hosts, readyCount, total, connected, uiTab } = snap;
  const allRunning = total > 0 && readyCount === total;
  const tab = uiTab || 'modules';

  return (
    <div className="launcher-app" data-dv-plugin="wheelos.launcher">
      <div className="launcher-app-header">
        <button type="button" className="launcher-back" onClick={() => runtime.closeWorkspace()}>←</button>
        <div className="launcher-title">
          <span>Module Manager</span>
          <small>{connected ? `${hosts.length} hosts` : 'backend offline'}</small>
        </div>
        <span className={`launcher-pill ${allRunning ? 'ok' : ''}`}>
          {readyCount} / {total} running
        </span>
        <div className="launcher-app-actions">
          {tab === 'modules' && (
            <React.Fragment>
              <button type="button" className="launcher-primary" onClick={() => runtime.startAll()}>Start all</button>
              <button type="button" className="launcher-secondary" onClick={() => runtime.stopAll()}>Stop all</button>
            </React.Fragment>
          )}
        </div>
      </div>

      <div className="launcher-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'modules'}
          className={`launcher-tab ${tab === 'modules' ? 'active' : ''}`}
          onClick={() => runtime.setTab('modules')}>
          Modules
        </button>
        <button type="button" role="tab" aria-selected={tab === 'config'}
          className={`launcher-tab ${tab === 'config' ? 'active' : ''}`}
          onClick={() => runtime.setTab('config')}>
          Configuration
          {confSnap.dirty && <span className="launcher-tab-dot" title="Unsaved changes" />}
        </button>
      </div>

      {tab === 'modules'
        ? <ModulesTab snap={snap} onLog={setLogModule} />
        : <div className="launcher-app-body config"><ConfigTab /></div>}

      {logModule && <LogViewer module={logModule} onClose={() => setLogModule(null)} />}
    </div>
  );
}

// App extension: owns the conf editing session and guards unsaved changes.
const extension = {
  onEnter() {
    confStore.enter();
  },
  onLeave() {},
  canLeave() {
    if (confStore.snapshot().dirty) {
      return { allow: false, message: 'Discard unsaved launch conf changes?' };
    }
    return true;
  },
  render() {
    return <ModuleManagerApp />;
  },
};

export default extension;
