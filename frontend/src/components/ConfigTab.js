import React from 'react';
import { useConf, useLauncher } from '../hooks';
import { targetLabel } from '../conf';
import runtime from '../runtime';
import ConfigEditor from './ConfigEditor';
import Modal from './Modal';

function statusTone(info) {
  if (!info.exists) return 'missing';
  if (info.status === 'error') return 'error';
  return 'ok';
}

function ConfigListItem({ info, active, isActive, onSelect }) {
  const tone = statusTone(info);
  return (
    <button type="button" className={`launcher-config-item ${active ? 'active' : ''} tone-${tone}`}
      onClick={() => onSelect(info.target)}>
      <span className="launcher-dot" aria-hidden="true" />
      <span className="launcher-config-item-body">
        <span className="launcher-config-item-name">
          {targetLabel(info.target)}
          {isActive && <span className="launcher-badge active">Active</span>}
        </span>
        <span className="launcher-config-item-meta">
          {info.exists
            ? `${info.summary.modules} modules · ${info.summary.hosts} hosts`
            : 'not created'}
        </span>
      </span>
      {info.status === 'error' && <span className="launcher-issue-count error">!</span>}
    </button>
  );
}

function NewConfigDialog({ sources, currentHost, otherHosts, busy, onCreate, onCancel }) {
  const [name, setName] = React.useState('');
  const [source, setSource] = React.useState('blank');
  const [text, setText] = React.useState('');
  const [remote, setRemote] = React.useState([]);
  const [err, setErr] = React.useState('');
  const valid = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name);

  // Offer configs from other machines as copy sources (cross-machine copy).
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const rs = [];
      for (const h of otherHosts) {
        try {
          const l = await runtime.confCall('conf.list', { host: h });
          [l.deployment, ...(l.configs || [])].forEach((c) => {
            if (c && c.exists) {
              const active = c.target === l.active ? ' (active)' : '';
              rs.push({ host: h, target: c.target, label: `${h} / ${targetLabel(c.target)}${active}` });
            }
          });
        } catch (e) { /* host unreachable: skip */ }
      }
      if (!cancelled) setRemote(rs);
    })();
    return () => { cancelled = true; };
  }, [otherHosts.join(',')]);

  const create = async () => {
    setErr('');
    if (source.startsWith('remote:')) {
      const rs = remote[Number(source.slice(7))];
      if (!rs) return;
      try {
        const doc = await runtime.confCall('conf.get', { host: rs.host, target: rs.target });
        onCreate(name, 'text', doc.text);
      } catch (e) {
        setErr(`Cannot read ${rs.label}: ${e.message}`);
      }
    } else {
      onCreate(name, source, text);
    }
  };

  return (
    <Modal
      title="New config"
      subtitle={`A named LaunchConf on ${currentHost}`}
      onClose={onCancel}
      footer={(
        <React.Fragment>
          <button type="button" className="launcher-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="launcher-primary" disabled={!valid || busy}
            onClick={create}>
            {busy ? 'Creating…' : 'Create config'}
          </button>
        </React.Fragment>
      )}
    >
      <label className="launcher-field">
        <span className="launcher-label">Name</span>
        <input type="text" className="launcher-input mono" value={name}
          onChange={(e) => setName(e.target.value)} placeholder="night-shift" />
        {!valid && name && <span className="launcher-field-error">Use letters, digits, '_', '-' or '.'.</span>}
      </label>
      <label className="launcher-field">
        <span className="launcher-label">Start from</span>
        <select className="launcher-input" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="blank">Blank template</option>
          {sources.length > 0 && (
            <optgroup label={`This machine (${currentHost})`}>
              {sources.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </optgroup>
          )}
          {remote.length > 0 && (
            <optgroup label="Other machines">
              {remote.map((rs, i) => <option key={`r${i}`} value={`remote:${i}`}>{rs.label}</option>)}
            </optgroup>
          )}
          <option value="text">Paste text proto</option>
        </select>
      </label>
      {source === 'text' && (
        <label className="launcher-field">
          <span className="launcher-label">LaunchConf text</span>
          <textarea className="launcher-source-text mono editing" value={text}
            onChange={(e) => setText(e.target.value)} spellCheck={false}
            placeholder={'hosts { key: "localhost" value { match: "localhost" } }\nmodules { name: "Transform" ... }'} />
        </label>
      )}
      {err && <div className="launcher-field-error">{err}</div>}
    </Modal>
  );
}

// Configuration tab: pick a machine, browse its confs, edit the selected one.
export default function ConfigTab() {
  const [snap, store] = useConf();
  const [runtimeSnap] = useLauncher();
  const [creating, setCreating] = React.useState(false);
  const [filter, setFilter] = React.useState('');
  const matchFilter = (label) => !filter
    || label.toLowerCase().includes(filter.trim().toLowerCase());

  // Host list = auto-discovered hosts (online if publishing) merged with hosts
  // declared in the loaded conf (shown offline until they announce). No manual
  // registry: a machine appears by itself once its supervisor runs.
  const hostStatus = new Map();
  (runtimeSnap.hosts || []).forEach((h) => hostStatus.set(h.name, Boolean(h.reachable)));
  const declared = ((snap.draft && snap.draft.hosts) || []).map((h) => h.key).filter(Boolean);
  declared.forEach((name) => { if (!hostStatus.has(name)) hostStatus.set(name, false); });
  [snap.host, runtimeSnap.confHost, runtimeSnap.localHost].forEach((name) => {
    if (name && !hostStatus.has(name)) hostStatus.set(name, false);
  });
  const hostOptions = Array.from(hostStatus.keys()).sort();

  const list = snap.list;
  const sources = [];
  const activeTarget = (list && list.active) || 'deployment';
  const activeInfo = activeTarget === 'deployment'
    ? (list && list.deployment)
    : (list ? (list.configs || []).find((c) => c.target === activeTarget) : null);
  if (activeInfo && activeInfo.exists) {
    sources.push({ value: activeTarget, label: `${snap.host} / ${targetLabel(activeTarget)} (active)` });
  }
  if (list && list.deployment.exists && activeTarget !== 'deployment') {
    sources.push({ value: 'deployment', label: `${snap.host} / ${targetLabel('deployment')}` });
  }
  (list ? list.configs : []).forEach((c) => {
    if (c.exists && c.target !== activeTarget) {
      sources.push({ value: c.target, label: `${snap.host} / ${targetLabel(c.target)}` });
    }
  });

  return (
    <div className="launcher-config">
      <div className="launcher-config-side">
        <div className="launcher-config-side-head">
          <label className="launcher-field">
            <span className="launcher-label">Machine</span>
            <select className="launcher-input" value={snap.host}
              onChange={(e) => store.setHost(e.target.value)}>
              {hostOptions.map((h) => (
                <option key={h} value={h}>{h} · {hostStatus.get(h) ? 'online' : 'offline'}</option>
              ))}
            </select>
          </label>
          <p className="launcher-hint">Each machine keeps its own launch conf; edits apply to the selected machine only.</p>
          <div className="launcher-config-side-actions">
            <button type="button" className="launcher-secondary small" onClick={() => store.refresh()} disabled={snap.loading}>
              Refresh
            </button>
            <button type="button" className="launcher-primary small" onClick={() => setCreating(true)}>
              + New config
            </button>
          </div>
        </div>
        <div className="launcher-config-list">
          <input type="text" className="launcher-input launcher-config-search"
            placeholder="Search configs…" value={filter}
            onChange={(e) => setFilter(e.target.value)} aria-label="Search configs" />
          {snap.loading && !list && <div className="launcher-empty">Loading…</div>}
          {list && (
            <React.Fragment>
              {matchFilter(targetLabel('deployment')) && (
                <ConfigListItem info={list.deployment} active={snap.target === 'deployment'}
                  isActive={list.active === 'deployment'}
                  onSelect={(t) => store.select(t)} />
              )}
              {(list.configs || []).filter((c) => matchFilter(targetLabel(c.target))).map((c) => (
                <ConfigListItem key={c.target} info={c} active={snap.target === c.target}
                  isActive={list.active === c.target}
                  onSelect={(t) => store.select(t)} />
              ))}
            </React.Fragment>
          )}
          {list && !list.writable && (
            <div className="launcher-banner error">The conf directory is not writable by the supervisor.</div>
          )}
        </div>
      </div>
      <div className="launcher-config-main">
        {snap.loading && !snap.draft && <div className="launcher-empty">Loading conf…</div>}
        {!snap.loading && snap.draft && <ConfigEditor snap={snap} store={store} />}
        {!snap.loading && !snap.draft && snap.target === 'deployment' && (
          <ConfigEditor snap={snap} store={store} />
        )}
        {!snap.loading && !snap.draft && snap.target !== 'deployment' && (
          <div className="launcher-empty">Select a config to edit.</div>
        )}
        {snap.error && !snap.draft && (
          <div className="launcher-banner error" role="alert">{snap.error.message}</div>
        )}
      </div>
      {creating && (
        <NewConfigDialog
          sources={sources}
          currentHost={snap.host}
          otherHosts={hostOptions.filter((h) => h !== snap.host)}
          busy={snap.busy}
          onCreate={async (name, source, text) => {
            const doc = await store.createConfig(name, source, text);
            if (doc) setCreating(false);
          }}
          onCancel={() => setCreating(false)}
        />
      )}
    </div>
  );
}
