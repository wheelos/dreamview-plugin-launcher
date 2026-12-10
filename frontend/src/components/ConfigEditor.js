import React from 'react';
import { useConf } from '../hooks';
import { emptyHost, emptyModule, locateIssue, targetLabel } from '../conf';
import runtime from '../runtime';
import ModuleForm from './ModuleForm';
import ConfirmDialog from './ConfirmDialog';
import Issues from './Issues';

// Host id picker: dropdown of discovered hosts + localhost + a Custom option
// that switches to free text (machine names vary, so custom entry is needed).
function HostKeyField({ value, knownHosts, onChange, ariaLabel }) {
  const known = ['localhost', ...knownHosts];
  const [custom, setCustom] = React.useState(
    Boolean(value) && !known.includes(value));
  if (custom) {
    return (
      <div className="launcher-list-row">
        <input type="text" className="launcher-input mono" value={value}
          aria-label={ariaLabel} placeholder="host id" autoFocus
          onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="launcher-icon-btn" title="Back to host list"
          onClick={() => { setCustom(false); onChange(''); }}>↩</button>
      </div>
    );
  }
  return (
    <select className="launcher-input" value={value} aria-label={ariaLabel}
      onChange={(e) => {
        if (e.target.value === '__custom__') { setCustom(true); onChange(''); }
        else onChange(e.target.value);
      }}>
      <option value="">select host…</option>
      <option value="localhost">localhost (any machine)</option>
      {knownHosts.map((h) => <option key={h} value={h}>{h}</option>)}
      <option value="__custom__">Custom…</option>
    </select>
  );
}

function HostsSection({ draft, onChange, liveHosts, localHost }) {
  const hosts = draft.hosts || [];
  const setHost = (i, patch) => onChange((d) => {
    d.hosts[i] = { ...d.hosts[i], ...patch };
  });
  return (
    <section className="launcher-config-section">
      <div className="launcher-config-section-head">
        <h3>Hosts</h3>
        <span className="launcher-hint">
          Machine roles; a module runs where its host matches that machine's host_id
          {localHost ? <> (this machine: <code>{localHost}</code>)</> : null}.
        </span>
        <button type="button" className="launcher-secondary small"
          onClick={() => onChange((d) => { d.hosts.push(emptyHost()); })}>
          + Add host
        </button>
      </div>
      {hosts.length === 0 && <div className="launcher-empty">No hosts declared.</div>}
      {hosts.map((host, i) => (
        <div className="launcher-host-row" key={i}>
          <HostKeyField value={host.key} knownHosts={liveHosts} ariaLabel={`Host ${i + 1} id`}
            onChange={(v) => setHost(i, { key: v, match: v })} />
          <input type="text" className="launcher-input mono" value={host.match} placeholder="match"
            aria-label={`Host ${i + 1} match`}
            title="Reserved matcher field; keep it equal to the host id for now"
            onChange={(e) => setHost(i, { match: e.target.value })} />
          <input type="text" className="launcher-input" value={host.description} placeholder="description"
            aria-label={`Host ${i + 1} description`} onChange={(e) => setHost(i, { description: e.target.value })} />
          <button type="button" className="launcher-icon-btn" aria-label={`Remove host ${host.key || i + 1}`}
            onClick={() => onChange((d) => { d.hosts.splice(i, 1); })}>×</button>
        </div>
      ))}
    </section>
  );
}

function moduleSummary(m) {
  if (m.process_type === 'binary') return m.process_group || '—';
  const dags = m.dag_files || [];
  if (!dags.length) return '—';
  const first = dags[0].split('/').pop();
  return dags.length > 1 ? `${first} +${dags.length - 1}` : first;
}

// A conf that fails to parse: show the raw source for repair or deletion,
// so a broken config is still selectable and recoverable from the UI.
function ConfRepair({ doc, snap, store }) {
  const [text, setText] = React.useState(doc.text || '');
  const [err, setErr] = React.useState('');
  const isNamed = snap.target !== 'deployment';
  const name = snap.target.replace(/^config:/, '');
  const loadIntoEditor = async () => {
    setErr('');
    try {
      const r = await store.parseText(text);
      store.applyParsed(r.conf, r.issues);
    } catch (e) {
      setErr(e.message);
    }
  };
  return (
    <div className="launcher-config-editor">
      <div className="launcher-config-bar">
        <div className="launcher-title">
          <span>{name || 'launch.pb.txt'}</span>
          <small className="mono">{doc.path}</small>
        </div>
      </div>
      <div className="launcher-banner error" role="alert">
        {doc.parse_error || 'This conf could not be parsed.'}
      </div>
      <textarea
        className="launcher-source-text mono editing"
        value={text}
        onChange={(e) => setText(e.target.value)}
        spellCheck={false}
        aria-label="Conf source"
      />
      {err && <div className="launcher-field-error">{err}</div>}
      <div className="launcher-config-foot">
        <button type="button" className="launcher-primary small" onClick={loadIntoEditor}>
          Load into editor
        </button>
        <button type="button" className="launcher-secondary small" onClick={() => store.load(snap.target)}>
          Reload from disk
        </button>
        {isNamed && (
          <button type="button" className="launcher-danger small" onClick={() => store.deleteConfig(name)}>
            Delete config
          </button>
        )}
      </div>
    </div>
  );
}

// Structured LaunchConf editor: hosts + modules + validation + source view.
export default function ConfigEditor({ snap, store }) {
  const { doc, draft, dirty, issues, saving, busy, error, notice, showSource } = snap;
  const [editing, setEditing] = React.useState(null);
  const [confirm, setConfirm] = React.useState(null);
  const [renaming, setRenaming] = React.useState(null);
  const [sourceText, setSourceText] = React.useState('');
  const [sourceEditing, setSourceEditing] = React.useState(false);
  const [sourceError, setSourceError] = React.useState('');
  const moduleRefs = React.useRef({});

  React.useEffect(() => {
    setEditing(null);
    setConfirm(null);
    setSourceEditing(false);
    setSourceText(doc ? doc.text : '');
  }, [doc && doc.revision, snap.target]);

  if (!draft) {
    if (doc) {
      return <ConfRepair doc={doc} snap={snap} store={store} />;
    }
    const exists = snap.list && snap.list.deployment && snap.list.deployment.exists;
    if (exists) {
      return (
        <div className="launcher-config-empty">
          <p>The active conf (launch.pb.txt) could not be parsed. Fix the file on disk, then reload.</p>
          <button type="button" className="launcher-secondary" onClick={() => store.refresh()}>Reload</button>
        </div>
      );
    }
    return (
      <div className="launcher-config-empty">
        <p>No active conf (launch.pb.txt) on this machine yet.</p>
        <button type="button" className="launcher-primary"
          onClick={() => store.createDeployment('blank')}>
          Create launch.pb.txt
        </button>
      </div>
    );
  }

  const hostKeys = (draft.hosts || []).map((h) => h.key).filter(Boolean);
  const isDeployment = snap.target === 'deployment';
  const configName = isDeployment ? null : snap.target.replace(/^config:/, '');
  const isActive = Boolean(snap.list && snap.list.active === snap.target);
  const liveHosts = (runtime.snapshot().hosts || []).map((h) => h.name);
  const localHost = runtime.snapshot().localHost || '';
  const moduleIssues = (index) => (issues || []).filter((i) =>
    (i.path || '').startsWith(`modules[${index}]`));

  const saveModule = (index, value) => {
    store.update((d) => {
      if (index == null) d.modules.push(value);
      else d.modules[index] = value;
    });
    setEditing(null);
  };

  const locate = (issue) => {
    const target = locateIssue(issue);
    if (target.kind === 'module') {
      const module = draft.modules[target.index];
      if (module) setEditing({ index: target.index, module });
    } else if (target.kind === 'host') {
      const el = document.querySelector(`[aria-label="Host ${target.index + 1} id"]`);
      if (el) el.focus();
    } else if (target.kind === 'modules') {
      // e.g. "no modules" warning: take the user straight to adding one.
      setEditing({ index: null, module: null });
    } else if (target.kind === 'hosts') {
      const el = document.querySelector('[aria-label="Host 1 id"]');
      if (el) el.focus();
    }
  };

  const applySource = async () => {
    setSourceError('');
    try {
      const result = await store.parseText(sourceText);
      store.applyParsed(result.conf, result.issues);
      setSourceEditing(false);
    } catch (e) {
      setSourceError(e.message);
    }
  };

  const errorIssues = (issues || []).filter((i) => i.severity === 'error');

  return (
    <div className="launcher-config-editor">
      <div className="launcher-config-bar">
        <div className="launcher-title">
          <span>{targetLabel(snap.target)}{isActive && <span className="launcher-badge active">Active</span>}</span>
          <small className="mono">{doc ? doc.path : ''}</small>
        </div>
        <span className={`launcher-save-state ${dirty ? 'dirty' : 'saved'}`} aria-live="polite">
          {saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}
        </span>
        {doc && <code className="launcher-rev mono">rev {doc.revision}</code>}
        <div className="launcher-config-actions">
          <button type="button" className="launcher-secondary small" onClick={() => store.revert()} disabled={!dirty || saving}
            title="Discard unsaved edits and restore the last saved content">
            Revert
          </button>
          <button type="button" className="launcher-secondary small" onClick={() => store.toggleSource()}>
            {showSource ? 'Hide source' : 'View source'}
          </button>
          <button type="button" className="launcher-primary small" onClick={() => store.save()}
            disabled={!dirty || saving || errorIssues.length > 0}
            title={errorIssues.length > 0 ? 'Fix the validation errors first'
              : dirty ? 'Write the draft to the conf file on this machine'
                : 'No unsaved changes'}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      {error && (
        <div className="launcher-banner error" role="alert">
          <span>{error.message}</span>
          {error.code === 'ABORTED' && (
            <button type="button" className="launcher-link" onClick={() => store.load(snap.target)}>
              Reload from disk
            </button>
          )}
        </div>
      )}
      {notice && <div className="launcher-banner ok" aria-live="polite">{notice}</div>}
      {doc && doc.conf_error && (
        <div className="launcher-banner error">Supervisor could not load the last edit: {doc.conf_error}</div>
      )}

      {showSource && (
        <div className="launcher-source">
          <div className="launcher-source-head">
            <span className="launcher-label">Text proto (LaunchConf)</span>
            {!sourceEditing ? (
              <button type="button" className="launcher-link"
                onClick={() => { setSourceText(doc ? doc.text : ''); setSourceEditing(true); }}>
                Edit as text
              </button>
            ) : (
              <span className="launcher-source-actions">
                <button type="button" className="launcher-link" onClick={() => setSourceEditing(false)}>Cancel</button>
                <button type="button" className="launcher-primary small" onClick={applySource}>Load into editor</button>
              </span>
            )}
          </div>
          <textarea
            className={`launcher-source-text mono ${sourceEditing ? 'editing' : ''}`}
            readOnly={!sourceEditing}
            value={sourceEditing ? sourceText : (doc ? doc.text : '')}
            onChange={(e) => setSourceText(e.target.value)}
            spellCheck={false}
          />
          {sourceError && <div className="launcher-field-error">{sourceError}</div>}
        </div>
      )}

      <Issues issues={issues} onLocate={locate} />

      <HostsSection draft={draft} onChange={store.update.bind(store)}
        liveHosts={liveHosts} localHost={localHost} />

      <section className="launcher-config-section">
        <div className="launcher-config-section-head">
          <h3>Modules</h3>
          <span className="launcher-hint">{draft.modules.length} module{draft.modules.length === 1 ? '' : 's'}</span>
          <button type="button" className="launcher-secondary small"
            onClick={() => setEditing({ index: null, module: null })}>
            + Add module
          </button>
        </div>
        <div className="launcher-config-table">
          <div className="launcher-config-table-head">
            <span>Module</span><span>Host</span><span>Type</span>
            <span>DAG / command</span>
            <span title="Master switch: disabled modules are defined but never run">Enabled</span>
            <span title="Start automatically when the supervisor boots">Autostart</span>
            <span title="Readiness probe: on = a health channel is configured (READY when it publishes, DEGRADED when it goes silent); — = no probe">Probe</span><span />
          </div>
          {draft.modules.map((m, i) => {
            const errs = moduleIssues(i).filter((x) => x.severity === 'error').length;
            const enabled = m.enabled !== false;
            return (
              <div className={`launcher-config-row ${errs ? 'has-error' : ''}`} key={`${m.name}-${i}`}
                ref={(el) => { moduleRefs.current[i] = el; }}>
                <span className="launcher-config-name">
                  {m.name || <em>unnamed</em>}
                  {errs > 0 && <span className="launcher-issue-count error">{errs}</span>}
                </span>
                <span className="mono">{m.host || 'local'}</span>
                <span>{m.process_type}</span>
                <span className="mono launcher-ellipsis" title={moduleSummary(m)}>{moduleSummary(m)}</span>
                <span className="launcher-config-toggle">
                  <button type="button" className={`launcher-switch ${enabled ? 'on' : 'off'}`}
                    aria-pressed={enabled} aria-label={`Toggle enabled for ${m.name}`}
                    onClick={() => store.update((d) => { d.modules[i].enabled = !enabled; })}>
                    <span className="launcher-switch-thumb" aria-hidden="true" />
                  </button>
                </span>
                <span className="launcher-config-toggle">
                  <button type="button" className={`launcher-switch ${m.autostart ? 'on' : 'off'}`}
                    aria-pressed={Boolean(m.autostart)} aria-label={`Toggle autostart for ${m.name}`}
                    onClick={() => store.update((d) => { d.modules[i].autostart = !m.autostart; })}>
                    <span className="launcher-switch-thumb" aria-hidden="true" />
                  </button>
                </span>
                <span>{m.health && m.health.enabled ? 'on' : '—'}</span>
                <span className="launcher-config-row-actions">
                  <button type="button" className="launcher-link" onClick={() => setEditing({ index: i, module: m })}>
                    Edit
                  </button>
                  <button type="button" className="launcher-link danger"
                    onClick={() => setConfirm({ kind: 'delete-module', index: i, name: m.name })}>
                    Delete
                  </button>
                </span>
              </div>
            );
          })}
          {draft.modules.length === 0 && <div className="launcher-empty">No modules yet.</div>}
        </div>
      </section>

      <div className="launcher-config-foot">
        {!isActive && (
          <button type="button" className="launcher-primary small"
            onClick={() => setConfirm({ kind: 'activate', target: snap.target })}>
            Activate
          </button>
        )}
        {!isDeployment && (
          <React.Fragment>
            <button type="button" className="launcher-secondary small" onClick={() => setRenaming(configName)}>
              Rename
            </button>
            <button type="button" className="launcher-danger small"
              onClick={() => setConfirm({ kind: 'delete-config', name: configName })}>
              Delete config
            </button>
          </React.Fragment>
        )}
        <span className="launcher-hint">
          {isActive
            ? 'The active conf on this machine; the supervisor follows it. Saving reloads it.'
            : 'Inactive until you activate it.'}
        </span>
      </div>

      {editing && (
        <ModuleForm
          module={editing.module}
          hostKeys={hostKeys}
          existingNames={draft.modules.filter((_, k) => k !== editing.index).map((m) => m.name)}
          serverIssues={editing.index != null ? moduleIssues(editing.index) : []}
          onSave={(value) => saveModule(editing.index, value)}
          onCancel={() => setEditing(null)}
        />
      )}

      {confirm && confirm.kind === 'delete-module' && (
        <ConfirmDialog
          title={`Delete module "${confirm.name || 'unnamed'}"?`}
          message="This removes the module from the conf draft. A running process is not stopped immediately; the supervisor keeps it as an orphan until you stop it."
          confirmLabel="Delete module"
          danger
          onConfirm={() => {
            store.update((d) => { d.modules.splice(confirm.index, 1); });
            setConfirm(null);
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm && confirm.kind === 'delete-config' && (
        <ConfirmDialog
          title={`Delete config "${confirm.name}"?`}
          message="The named config file is removed (a backup is kept). The active conf (launch.pb.txt) is not affected."
          confirmLabel="Delete config"
          danger
          busy={busy}
          onConfirm={async () => { await store.deleteConfig(confirm.name); setConfirm(null); }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm && confirm.kind === 'activate' && (
        <ConfirmDialog
          title={`Activate ${targetLabel(confirm.target)}?`}
          message={`The supervisor on ${snap.host} will follow this config. Added/removed modules take effect; running modules keep running until restarted.`}
          confirmLabel="Activate"
          busy={busy}
          onConfirm={async () => { await store.activate(confirm.target); setConfirm(null); }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {renaming && (
        <RenameDialog
          name={renaming}
          busy={busy}
          onRename={async (newName) => { await store.renameConfig(renaming, newName); setRenaming(null); }}
          onCancel={() => setRenaming(null)}
        />
      )}
    </div>
  );
}

function RenameDialog({ name, busy, onRename, onCancel }) {
  const [value, setValue] = React.useState(name);
  const valid = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value) && value !== name;
  return (
    <ConfirmDialog
      title={`Rename config "${name}"`}
      message="Choose a new file name (letters, digits, '_', '-', '.')."
      confirmLabel="Rename"
      busy={busy}
      onConfirm={() => valid && onRename(value)}
      onCancel={onCancel}
    >
      <input type="text" className="launcher-input mono" value={value}
        onChange={(e) => setValue(e.target.value)} aria-label="New config name" />
    </ConfirmDialog>
  );
}
