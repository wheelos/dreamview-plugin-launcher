import React from 'react';
import { useLauncher } from '../hooks';

export default function SummaryChip() {
  const [snap, runtime] = useLauncher();
  const { readyCount, total } = snap;
  const allRunning = total > 0 && readyCount === total;
  return (
    <button
      type="button"
      className={`launcher-chip ${allRunning ? 'ok' : ''}`}
      data-dv-plugin="wheelos.launcher"
      onClick={() => runtime.openManager()}
      title="Open Module Manager"
    >
      <span className="launcher-dot" aria-hidden="true" />
      {readyCount} / {total} running
    </button>
  );
}
