import React from 'react';
import { moduleView } from './ModuleRow';

// Full-width manager row: same state machine as the dock row, plus the
// operational columns (pid / restarts / autostart) the manager page needs.
export default function ManagerRow({ module, pending, onToggle }) {
  const { name } = module;
  const { running, busy, label, tone } = moduleView(module, pending);
  return (
    <div className={`launcher-row launcher-mrow tone-${tone}`}>
      <span className="launcher-mcell launcher-mname">
        <span className="launcher-dot" aria-hidden="true" />
        <span className="launcher-name" title={name}>{name}</span>
      </span>
      <span className="launcher-state">{label}</span>
      <span className="launcher-mcell">{module.pid || '—'}</span>
      <span className="launcher-mcell">{module.restarts ?? 0}</span>
      <span className="launcher-mcell">{module.autostart ? 'auto' : 'manual'}</span>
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
    </div>
  );
}
