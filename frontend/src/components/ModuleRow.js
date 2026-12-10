import React from 'react';

const LABELS = {
  STOPPED: 'Stopped',
  STARTING: 'Starting',
  RUNNING: 'Running',
  READY: 'Ready',
  DEGRADED: 'Degraded',
  FAILED: 'Failed',
};

// Shared state machine for dock rows and manager rows: `pending` is the
// local intent ('start' | 'stop') and stays until a status snapshot
// confirms the settled state; backend-reported STARTING is treated the
// same way (blue + locked).
export function moduleView(module, pending) {
  const running = module.state === 'RUNNING' || module.state === 'READY';
  const starting = pending === 'start' || module.state === 'STARTING';
  const stopping = pending === 'stop';
  const busy = starting || stopping;
  const failed = module.state === 'FAILED' || module.state === 'DEGRADED';
  const label = stopping ? 'Stopping'
    : starting ? 'Starting'
      : (LABELS[module.state] || module.state || 'Unknown');
  const tone = busy ? 'pending' : failed ? 'failed' : (running ? 'ready' : 'stopped');
  return { running, busy, label, tone };
}

export default function ModuleRow({ module, pending, onToggle }) {
  const { name } = module;
  const { running, busy, label, tone } = moduleView(module, pending);
  return (
    <div className={`launcher-row tone-${tone}`}>
      <span className="launcher-dot" aria-hidden="true" />
      <span className="launcher-name" title={name}>{name}</span>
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
