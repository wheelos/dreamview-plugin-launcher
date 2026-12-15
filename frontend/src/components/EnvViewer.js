import React from 'react';
import Modal from './Modal';
import runtime from '../runtime';

// Read-only viewer of a host's cyber_launch supervise environment: what a
// module inherits when "Inherit supervisor environment" is on. Fetched on
// open through the plugin backend (supervise.env -> the host's supervisor).
export default function EnvViewer({ host, onClose }) {
  const [state, setState] = React.useState({
    loading: true, error: '', env: null, host: host || '',
  });
  const [filter, setFilter] = React.useState('');

  React.useEffect(() => {
    let alive = true;
    runtime.superviseEnv(host)
      .then((r) => {
        if (!alive) return;
        setState({
          loading: false, error: '',
          env: (r && r.env) || {},
          host: (r && r.host) || host || '',
        });
      })
      .catch((e) => {
        if (!alive) return;
        setState({
          loading: false,
          error: (e && e.message) || 'Cannot read the supervisor environment',
          env: null, host: host || '',
        });
      });
    return () => { alive = false; };
  }, [host]);

  const entries = Object.entries(state.env || {})
    .sort(([a], [b]) => a.localeCompare(b));
  const query = filter.trim().toLowerCase();
  const visible = query
    ? entries.filter(([k, v]) => k.toLowerCase().includes(query)
      || String(v).toLowerCase().includes(query))
    : entries;

  return (
    <Modal
      title="Supervisor environment"
      subtitle={state.host
        ? `cyber_launch supervise · ${state.host} · ${entries.length} variables`
        : 'cyber_launch supervise'}
      wide
      onClose={onClose}
      footer={(
        <React.Fragment>
          <span className="launcher-hint">
            Modules inherit this environment when inheritance is on; overrides apply on top.
          </span>
          <button type="button" className="launcher-secondary" onClick={onClose}>Close</button>
        </React.Fragment>
      )}
    >
      <div className="launcher-env-viewer">
        <input
          type="text"
          className="launcher-input launcher-fb-search"
          placeholder="Search name or value…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Search environment"
        />
        {state.loading && <div className="launcher-empty">Loading…</div>}
        {state.error && <div className="launcher-banner error">{state.error}</div>}
        {!state.loading && !state.error && (
          <div className="launcher-env-viewer-list mono" role="list" aria-label="Environment variables">
            {visible.length === 0 && (
              <div className="launcher-empty">
                {query ? 'No matching variable.' : '(empty environment)'}
              </div>
            )}
            {visible.map(([key, value]) => (
              <div className="launcher-env-viewer-row" role="listitem" key={key}>
                <span className="launcher-env-viewer-key">{key}</span>
                <span className="launcher-env-viewer-value">{value}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
