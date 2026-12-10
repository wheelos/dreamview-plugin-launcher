import React from 'react';
import Modal from './Modal';
import runtime from '../runtime';

// Module stdout/stderr tail (data/log/launcher/<Module>.log on the host).
export default function LogViewer({ module, onClose }) {
  const [state, setState] = React.useState({ loading: true, data: null, error: '' });
  const bodyRef = React.useRef(null);

  const load = React.useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const data = await runtime.moduleLog(module.name, 400);
      setState({ loading: false, data, error: '' });
    } catch (e) {
      setState({ loading: false, data: null, error: e.message });
    }
  }, [module.name]);

  React.useEffect(() => { load(); }, [load]);
  React.useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [state.data]);

  const data = state.data;
  return (
    <Modal
      title={`${module.name} log`}
      subtitle={data ? data.path : `host ${module.host || ''}`}
      wide
      onClose={onClose}
      footer={(
        <React.Fragment>
          <span className="launcher-hint">
            {data ? `${data.size || 0} bytes${data.truncated ? ' · tail shown' : ''}` : ''}
          </span>
          <button type="button" className="launcher-secondary" onClick={load} disabled={state.loading}>
            {state.loading ? 'Loading…' : 'Refresh'}
          </button>
          <button type="button" className="launcher-primary" onClick={onClose}>Close</button>
        </React.Fragment>
      )}
    >
      {state.error && <div className="launcher-banner error">{state.error}</div>}
      {data && !data.exists && <div className="launcher-empty">No log file yet for this module.</div>}
      <pre className="launcher-log mono" ref={bodyRef}>{data ? data.text : ''}</pre>
    </Modal>
  );
}
