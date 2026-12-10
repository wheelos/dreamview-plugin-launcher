import React from 'react';
import { moduleView, ModuleBadges } from './ModuleRow';

function exitLabel(code) {
  if (code == null) return '';
  if (code < 0) return `signal ${-code}`;
  return `exit ${code}`;
}

// Full-width manager row: state machine + operational columns + actions.
export default function ManagerRow({ module, pending, onToggle, onRestart, onLog }) {
  const { name } = module;
  const { running, busy, label, tone, failed, degraded } = moduleView(module, pending);
  const showDetail = failed || degraded || module.orphan || module.stale;
  return (
    <React.Fragment>
      <div className={`launcher-row launcher-mrow tone-${tone}`}>
        <span className="launcher-mcell launcher-mname">
          <span className="launcher-dot" aria-hidden="true" />
          <span className="launcher-name" title={name}>{name}</span>
          <ModuleBadges module={module} />
        </span>
        <span className="launcher-state">{label}</span>
        <span className="launcher-mcell mono">{module.pid || '—'}</span>
        <span className="launcher-mcell mono">{module.restarts ?? 0}</span>
        <span className="launcher-mcell">{module.autostart ? 'auto' : 'manual'}</span>
        <span className="launcher-mcell launcher-mcontrol">
          <button
            type="button"
            className={`launcher-switch ${running ? 'on' : 'off'}`}
            aria-pressed={running}
            aria-label={`${running ? 'Stop' : 'Start'} ${name}`}
            disabled={busy}
            onClick={() => onToggle(name, running)}
          >
            <span className="launcher-switch-thumb" aria-hidden="true" />
          </button>
          <button type="button" className="launcher-icon-btn" title={`Restart ${name}`}
            aria-label={`Restart ${name}`} disabled={busy} onClick={() => onRestart(module)}>
            ⟳
          </button>
          <button type="button" className="launcher-icon-btn" title={`View ${name} log`}
            aria-label={`View ${name} log`} onClick={() => onLog(module)}>
            ☰
          </button>
        </span>
      </div>
      {showDetail && (
        <div className={`launcher-mdetail ${failed ? 'failed' : degraded ? 'degraded' : 'info'}`}>
          <span className="launcher-mdetail-text">
            {failed && module.exit_code != null && <code className="mono">{exitLabel(module.exit_code)}</code>}
            {module.message && <span>{module.message}</span>}
            {module.orphan && <span>Removed from the conf; stop it or add it back.</span>}
            {module.stale && !module.orphan && <span>Running with old start options; restart to apply the conf.</span>}
          </span>
          <button type="button" className="launcher-link" onClick={() => onLog(module)}>View log</button>
        </div>
      )}
    </React.Fragment>
  );
}
