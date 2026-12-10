import React from 'react';

const LABELS = {
  STOPPED: 'Stopped',
  STARTING: 'Starting',
  RUNNING: 'Running',
  READY: 'Ready',
  DEGRADED: 'Degraded',
  FAILED: 'Failed',
};

// Shared state machine for dock rows and manager rows. `pending` is the local
// intent ({intent, baseline}) and stays until a status snapshot confirms the
// settled state; backend-reported STARTING is treated the same way.
export function moduleView(module, pending) {
  const intent = pending && pending.intent;
  // DEGRADED means the process is still alive (probe silent / no data), so the
  // switch is ON and clicking it stops the module — same as RUNNING/READY.
  const running = module.state === 'RUNNING' || module.state === 'READY'
    || module.state === 'DEGRADED';
  const starting = intent === 'start' || intent === 'restart' || module.state === 'STARTING';
  const stopping = intent === 'stop';
  const busy = starting || stopping;
  const failed = module.state === 'FAILED';
  const degraded = module.state === 'DEGRADED';
  const label = stopping ? 'Stopping'
    : intent === 'restart' ? 'Restarting'
      : starting ? 'Starting'
        : (LABELS[module.state] || module.state || 'Unknown');
  const tone = busy ? 'pending'
    : failed ? 'failed'
      : degraded ? 'degraded'
        : (running ? 'ready' : 'stopped');
  return { running, busy, label, tone, failed, degraded };
}

export function ModuleBadges({ module }) {
  return (
    <React.Fragment>
      {module.orphan && <span className="launcher-badge orphan" title="Removed from the conf but still running">orphan</span>}
      {module.stale && !module.orphan && <span className="launcher-badge stale" title="Running with old start options; restart to apply the conf">stale</span>}
    </React.Fragment>
  );
}

export default function ModuleRow({ module, pending, onToggle }) {
  const { name } = module;
  const { running, busy, label, tone } = moduleView(module, pending);
  return (
    <div className={`launcher-row tone-${tone}`}>
      <span className="launcher-dot" aria-hidden="true" />
      <span className="launcher-name" title={name}>{name}</span>
      <ModuleBadges module={module} />
      <span className="launcher-state">{label}</span>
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
