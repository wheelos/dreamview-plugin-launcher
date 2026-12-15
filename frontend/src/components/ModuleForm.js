import React from 'react';
import Modal from './Modal';
import FilePicker from './FilePicker';
import EnvViewer from './EnvViewer';
import runtime from '../runtime';
import { emptyModule } from '../conf';

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function ListEditor({ label, hint, values, onChange, placeholder, onBrowse }) {
  const list = values && values.length ? values : [''];
  const set = (i, value) => {
    const next = list.slice();
    next[i] = value;
    onChange(next);
  };
  const remove = (i) => onChange(list.filter((_, k) => k !== i));
  const add = () => onChange(list.concat(['']));
  return (
    <div className="launcher-field">
      <span className="launcher-label">{label}</span>
      {list.map((value, i) => (
        <div className="launcher-list-row" key={i}>
          <input
            type="text"
            className="launcher-input mono"
            value={value}
            placeholder={placeholder}
            onChange={(e) => set(i, e.target.value)}
          />
          {onBrowse && (
            <button
              type="button"
              className="launcher-icon-btn"
              aria-label={`Browse ${label} entry ${i + 1}`}
              title="Browse the container filesystem"
              onClick={() => onBrowse(i)}
            >
              📂
            </button>
          )}
          <button
            type="button"
            className="launcher-icon-btn"
            aria-label={`Remove ${label} entry ${i + 1}`}
            onClick={() => remove(i)}
            disabled={list.length === 1 && !value}
          >
            ×
          </button>
        </div>
      ))}
      <button type="button" className="launcher-link" onClick={add}>+ Add entry</button>
      {hint && <span className="launcher-hint">{hint}</span>}
    </div>
  );
}

function NumberField({ label, value, onChange, step, min, hint, error }) {
  return (
    <label className="launcher-field">
      <span className="launcher-label">{label}</span>
      <input
        type="number"
        className={`launcher-input ${error ? 'invalid' : ''}`}
        value={value}
        step={step || 1}
        min={min}
        onChange={(e) => onChange(e.target.value)}
      />
      {error ? <span className="launcher-field-error">{error}</span>
        : hint ? <span className="launcher-hint">{hint}</span> : null}
    </label>
  );
}

// Full LaunchModule editor: every field of the standard is editable here.
export default function ModuleForm({ module, hostKeys, existingNames, onSave, onCancel, serverIssues }) {
  const isNew = !module;
  const [form, setForm] = React.useState(() => {
    const base = module ? JSON.parse(JSON.stringify(module)) : emptyModule(hostKeys);
    return {
      ...base,
      dag_files: base.dag_files && base.dag_files.length ? base.dag_files : [''],
      channel_remap: base.channel_remap || [],
      inherit_env: base.inherit_env !== false,
      envRows: Object.entries(base.env || {}).map(([key, value]) => ({ key, value: String(value) })),
      working_dir: base.working_dir || '/apollo',
      health: { enabled: false, channel: '', min_frequency: 0, timeout_sec: 30, ...(base.health || {}) },
      restart: { enabled: false, delay_sec: 2, max_restarts: 3, window_sec: 60, ...(base.restart || {}) },
      min_frequency: String((base.health && base.health.min_frequency) || 0),
      timeout_sec: String((base.health && base.health.timeout_sec) != null ? base.health.timeout_sec : 30),
      delay_sec: String((base.restart && base.restart.delay_sec) != null ? base.restart.delay_sec : 2),
      max_restarts: String((base.restart && base.restart.max_restarts) != null ? base.restart.max_restarts : 3),
      window_sec: String((base.restart && base.restart.window_sec) != null ? base.restart.window_sec : 60),
    };
  });
  const [errors, setErrors] = React.useState({});
  const [picker, setPicker] = React.useState(null);
  const [envViewer, setEnvViewer] = React.useState(false);
  const [customHost, setCustomHost] = React.useState(() => {
    const live = (runtime.snapshot().hosts || []).map((h) => h.name);
    const known = new Set([...(hostKeys || []), ...live, 'localhost']);
    return Boolean(form.host) && !known.has(form.host);
  });

  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));

  const pickDag = (index, path) => {
    setForm((prev) => {
      const next = (prev.dag_files && prev.dag_files.length ? prev.dag_files : ['']).slice();
      next[index] = path;
      return { ...prev, dag_files: next };
    });
    setPicker(null);
  };
  const pickCommand = (path) => {
    setForm((prev) => {
      const parts = (prev.process_group || '').trim().split(/\s+/).filter(Boolean);
      const args = parts.slice(1).join(' ');
      return { ...prev, process_group: args ? `${path} ${args}` : path };
    });
    setPicker(null);
  };
  const setHealth = (patch) => setForm((prev) => ({ ...prev, health: { ...prev.health, ...patch } }));
  const setRestart = (patch) => setForm((prev) => ({ ...prev, restart: { ...prev.restart, ...patch } }));
  const setEnvRow = (i, patch) => setForm((prev) => {
    const rows = prev.envRows.slice();
    rows[i] = { ...rows[i], ...patch };
    return { ...prev, envRows: rows };
  });
  const addEnvRow = () => setForm((prev) => ({
    ...prev, envRows: prev.envRows.concat([{ key: '', value: '' }]),
  }));
  const removeEnvRow = (i) => setForm((prev) => ({
    ...prev, envRows: prev.envRows.filter((_, k) => k !== i),
  }));

  const serverError = (field) => {
    const hit = (serverIssues || []).find((i) =>
      i.severity === 'error' && (i.path || '').split('.').pop() === field);
    return hit ? hit.message : '';
  };

  const validate = () => {
    const next = {};
    const name = form.name.trim();
    if (!name) next.name = 'Enter a module name.';
    else if (!NAME_RE.test(name)) next.name = "Use letters, digits, '_', '-' or '.' (max 64).";
    else if ((existingNames || []).includes(name)) next.name = ` "${name}" is already used.`;
    if (form.process_type === 'binary') {
      if (!form.process_group.trim()) next.process_group = 'Enter the command line to run.';
    } else {
      const dags = form.dag_files.map((d) => d.trim()).filter(Boolean);
      if (!dags.length) next.dag_files = 'Add at least one DAG file.';
    }
    if (form.health.enabled) {
      if (!form.health.channel.trim()) next.channel = 'Enter the channel to watch.';
      if (!(Number(form.timeout_sec) > 0)) next.timeout_sec = 'Must be greater than 0.';
      if (!(Number(form.min_frequency) >= 0)) next.min_frequency = 'Cannot be negative.';
    }
    if (form.restart.enabled) {
      if (!(Number(form.max_restarts) >= -1)) next.max_restarts = 'Use -1 (unlimited), 0 (never) or a positive limit.';
      if (!(Number(form.window_sec) > 0)) next.window_sec = 'Must be greater than 0.';
      if (!(Number(form.delay_sec) >= 0)) next.delay_sec = 'Cannot be negative.';
    }
    const seenEnv = new Set();
    form.envRows.forEach(({ key, value }) => {
      const k = key.trim();
      if (!k) {
        if (value.trim()) next.env = 'Enter a name for every environment variable.';
        return;
      }
      if (!ENV_NAME_RE.test(k)) next.env = "Variable names use letters, digits and '_', starting with a letter or underscore.";
      else if (seenEnv.has(k)) next.env = `Variable "${k}" is defined more than once.`;
      seenEnv.add(k);
    });
    const wd = form.working_dir.trim();
    if (wd && !wd.startsWith('/')) next.working_dir = 'Use an absolute container path (/apollo/...).';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = () => {
    if (!validate()) return;
    const result = {
      name: form.name.trim(),
      dag_files: form.process_type === 'binary' ? [] : form.dag_files.map((d) => d.trim()).filter(Boolean),
      process_type: form.process_type,
      process_group: form.process_group.trim(),
      sched_name: form.sched_name.trim(),
      channel_remap: form.channel_remap.map((r) => r.trim()).filter(Boolean),
      host: form.host,
      autostart: !!form.autostart,
      enabled: form.enabled !== false,
      inherit_env: !!form.inherit_env,
      env: form.envRows.reduce((acc, row) => {
        const k = row.key.trim();
        if (k) acc[k] = row.value;
        return acc;
      }, {}),
      working_dir: form.working_dir.trim(),
      health: {
        enabled: !!form.health.enabled,
        channel: form.health.channel.trim(),
        min_frequency: Number(form.min_frequency) || 0,
        timeout_sec: Number(form.timeout_sec) || 30,
      },
      restart: {
        enabled: !!form.restart.enabled,
        delay_sec: Math.round(Number(form.delay_sec) || 0),
        max_restarts: Math.round(Number(form.max_restarts) || 0),
        window_sec: Math.round(Number(form.window_sec) || 60),
      },
    };
    onSave(result);
  };

  const liveHosts = (runtime.snapshot().hosts || []).map((h) => h.name);
  const hostSuggestions = Array.from(new Set(
    [...(hostKeys || []), ...liveHosts, form.host].filter(Boolean)));
  const binary = form.process_type === 'binary';

  return (
    <React.Fragment>
    <Modal
      title={isNew ? 'Add module' : `Edit ${module.name}`}
      subtitle="LaunchModule · cyber/proto/launch_conf.proto"
      wide
      onClose={onCancel}
      footer={(
        <React.Fragment>
          <button type="button" className="launcher-secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="launcher-primary" onClick={submit}>
            {isNew ? 'Add module' : 'Apply changes'}
          </button>
        </React.Fragment>
      )}
    >
      <div className="launcher-form">
        <div className="launcher-form-grid">
          <label className="launcher-field">
            <span className="launcher-label">Name</span>
            <input
              type="text"
              className={`launcher-input ${errors.name || serverError('name') ? 'invalid' : ''}`}
              value={form.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="Planning"
            />
            {(errors.name || serverError('name')) && (
              <span className="launcher-field-error">{errors.name || serverError('name')}</span>
            )}
          </label>
          <label className="launcher-field">
            <span className="launcher-label">Host</span>
            {!customHost ? (
              <select
                className="launcher-input"
                value={form.host}
                onChange={(e) => {
                  if (e.target.value === '__custom__') {
                    setCustomHost(true);
                    set({ host: '' });
                  } else {
                    set({ host: e.target.value });
                  }
                }}
              >
                <option value="">(not set — empty host)</option>
                <option value="localhost">localhost (any machine)</option>
                {hostSuggestions.map((key) => <option key={key} value={key}>{key}</option>)}
                <option value="__custom__">Custom…</option>
              </select>
            ) : (
              <div className="launcher-list-row">
                <input
                  type="text"
                  className="launcher-input mono"
                  value={form.host}
                  onChange={(e) => set({ host: e.target.value })}
                  placeholder="new host id"
                  autoFocus
                />
                <button type="button" className="launcher-icon-btn" title="Back to host list"
                  onClick={() => { setCustomHost(false); set({ host: '' }); }}>↩</button>
              </div>
            )}
            <span className="launcher-hint">
              Discovered hosts + hosts declared in this conf; Custom to type a new id.
              Not set / localhost = runs on every machine that loads this conf; a concrete
              name pins the module to that machine.
            </span>
          </label>
          <label className="launcher-field">
            <span className="launcher-label">Process type</span>
            <select className="launcher-input" value={form.process_type} onChange={(e) => set({ process_type: e.target.value })}>
              <option value="library">library (mainboard loads DAG)</option>
              <option value="binary">binary (run a command)</option>
            </select>
          </label>
          <label className="launcher-field launcher-field-check">
            <span className="launcher-label">Boot autostart</span>
            <button
              type="button"
              className={`launcher-switch ${form.autostart ? 'on' : 'off'}`}
              aria-pressed={form.autostart}
              onClick={() => set({ autostart: !form.autostart })}
            >
              <span className="launcher-switch-thumb" aria-hidden="true" />
            </button>
            <span className="launcher-hint">Start automatically when the supervisor boots.</span>
          </label>
          <label className="launcher-field launcher-field-check">
            <span className="launcher-label">Enabled</span>
            <button
              type="button"
              className={`launcher-switch ${form.enabled !== false ? 'on' : 'off'}`}
              aria-pressed={form.enabled !== false}
              onClick={() => set({ enabled: !(form.enabled !== false) })}
            >
              <span className="launcher-switch-thumb" aria-hidden="true" />
            </button>
            <span className="launcher-hint">Disabled modules are defined but never run.</span>
          </label>
        </div>

        {!binary && (
          <React.Fragment>
            <ListEditor
              label="DAG files"
              values={form.dag_files}
              onChange={(v) => set({ dag_files: v })}
              placeholder="/apollo/modules/planning/dag/planning.dag"
              hint="Absolute /apollo paths, one per mainboard -d. Use 📂 to browse."
              onBrowse={(i) => setPicker({ kind: 'dag', index: i })}
            />
            {errors.dag_files && <span className="launcher-field-error">{errors.dag_files}</span>}
            <div className="launcher-form-grid">
              <label className="launcher-field">
                <span className="launcher-label">Process name (-p)</span>
                <input type="text" className="launcher-input mono" value={form.process_group}
                  onChange={(e) => set({ process_group: e.target.value })} placeholder="optional" />
              </label>
              <label className="launcher-field">
                <span className="launcher-label">Scheduler (-s)</span>
                <input type="text" className="launcher-input mono" value={form.sched_name}
                  onChange={(e) => set({ sched_name: e.target.value })} placeholder="CYBER_DEFAULT" />
              </label>
            </div>
          </React.Fragment>
        )}
        {binary && (
          <div className="launcher-field">
            <span className="launcher-label">Command line</span>
            <div className="launcher-list-row">
              <input type="text" className={`launcher-input mono ${errors.process_group ? 'invalid' : ''}`}
                value={form.process_group} onChange={(e) => set({ process_group: e.target.value })}
                placeholder="/apollo/bazel-bin/modules/.../my_binary --flagfile=..." />
              <button type="button" className="launcher-icon-btn" title="Browse the executable"
                aria-label="Browse executable" onClick={() => setPicker({ kind: 'command' })}>📂</button>
            </div>
            {errors.process_group && <span className="launcher-field-error">{errors.process_group}</span>}
            <span className="launcher-hint">Browse picks the executable; append flags afterwards.</span>
          </div>
        )}

        <ListEditor
          label="Channel remap (-r)"
          values={form.channel_remap}
          onChange={(v) => set({ channel_remap: v })}
          placeholder="/original:/mapped  or  /apollo/conf/remap.pb.txt"
          hint="Each entry is forwarded to mainboard -r."
        />

        <div className="launcher-form-section">
          <div className="launcher-form-section-head">
            <span>Environment variables</span>
            <span className="launcher-env-head-actions">
              <label className="launcher-check">
                <input
                  type="checkbox"
                  checked={form.inherit_env}
                  onChange={(e) => set({ inherit_env: e.target.checked })}
                />
                Inherit supervisor environment
              </label>
              <button
                type="button"
                className="launcher-secondary small"
                title="View the supervisor's current environment"
                onClick={() => setEnvViewer(true)}
              >
                View
              </button>
            </span>
          </div>
          <p className="launcher-hint">
            Overrides apply on top of the inherited environment; with inheritance off they
            become the module's entire environment. Values are literal (no shell expansion).
          </p>
          {form.envRows.map((row, i) => (
            <div className="launcher-list-row" key={i}>
              <input
                type="text"
                className="launcher-input mono launcher-env-key"
                value={row.key}
                placeholder="VARIABLE_NAME"
                aria-label={`Environment variable ${i + 1} name`}
                onChange={(e) => setEnvRow(i, { key: e.target.value })}
              />
              <input
                type="text"
                className="launcher-input mono"
                value={row.value}
                placeholder="value"
                aria-label={`Environment variable ${i + 1} value`}
                onChange={(e) => setEnvRow(i, { value: e.target.value })}
              />
              <button
                type="button"
                className="launcher-icon-btn"
                aria-label={`Remove environment variable ${i + 1}`}
                onClick={() => removeEnvRow(i)}
              >
                ×
              </button>
            </div>
          ))}
          <button type="button" className="launcher-link" onClick={addEnvRow}>+ Add variable</button>
          {(errors.env || serverError('env')) && (
            <span className="launcher-field-error">{errors.env || serverError('env')}</span>
          )}
        </div>

        <div className="launcher-field">
          <span className="launcher-label">Working directory</span>
          <div className="launcher-list-row">
            <input
              type="text"
              className={`launcher-input mono ${errors.working_dir || serverError('working_dir') ? 'invalid' : ''}`}
              value={form.working_dir}
              placeholder="/apollo"
              onChange={(e) => set({ working_dir: e.target.value })}
            />
            <button
              type="button"
              className="launcher-icon-btn"
              title="Browse directories"
              aria-label="Browse working directory"
              onClick={() => setPicker({ kind: 'workdir' })}
            >
              📂
            </button>
          </div>
          {(errors.working_dir || serverError('working_dir')) ? (
            <span className="launcher-field-error">{errors.working_dir || serverError('working_dir')}</span>
          ) : (
            <span className="launcher-hint">The module process starts in this directory; default /apollo.</span>
          )}
        </div>

        <div className="launcher-form-section">
          <div className="launcher-form-section-head">
            <span>Readiness probe</span>
            <button
              type="button"
              className={`launcher-switch ${form.health.enabled ? 'on' : 'off'}`}
              aria-pressed={form.health.enabled}
              onClick={() => setHealth({ enabled: !form.health.enabled })}
            >
              <span className="launcher-switch-thumb" aria-hidden="true" />
            </button>
          </div>
          <p className="launcher-hint">
            A monitoring signal, not a start gate: READY when the channel publishes,
            DEGRADED when it goes silent.
          </p>
          {form.health.enabled && (
            <div className="launcher-form-grid">
              <label className="launcher-field launcher-field-wide">
                <span className="launcher-label">Channel</span>
                <input type="text" className={`launcher-input mono ${errors.channel ? 'invalid' : ''}`}
                  value={form.health.channel} onChange={(e) => setHealth({ channel: e.target.value })}
                  placeholder="/apollo/planning" />
                {errors.channel && <span className="launcher-field-error">{errors.channel}</span>}
              </label>
              <NumberField label="Min frequency (Hz)" value={form.min_frequency} step={0.1} min={0}
                onChange={(v) => set({ min_frequency: v })} error={errors.min_frequency}
                hint="Reserved for a future rate check." />
              <NumberField label="Silence timeout (s)" value={form.timeout_sec} step={1} min={1}
                onChange={(v) => set({ timeout_sec: v })} error={errors.timeout_sec} />
            </div>
          )}
        </div>

        <div className="launcher-form-section">
          <div className="launcher-form-section-head">
            <span>Crash restart policy</span>
            <button
              type="button"
              className={`launcher-switch ${form.restart.enabled ? 'on' : 'off'}`}
              aria-pressed={form.restart.enabled}
              onClick={() => setRestart({ enabled: !form.restart.enabled })}
            >
              <span className="launcher-switch-thumb" aria-hidden="true" />
            </button>
          </div>
          {form.restart.enabled ? (
            <div className="launcher-form-grid">
              <NumberField label="Delay (s)" value={form.delay_sec} min={0}
                onChange={(v) => set({ delay_sec: v })} error={errors.delay_sec} />
              <NumberField label="Max restarts" value={form.max_restarts} min={-1}
                onChange={(v) => set({ max_restarts: v })} error={errors.max_restarts}
                hint="-1 = unlimited · 0 = never restart." />
              <NumberField label="Window (s)" value={form.window_sec} min={1}
                onChange={(v) => set({ window_sec: v })} error={errors.window_sec} />
            </div>
          ) : (
            <p className="launcher-hint">Defaults: 3 restarts within 60 s, 2 s delay.</p>
          )}
        </div>
      </div>
    </Modal>
    {picker && picker.kind === 'dag' && (
      <FilePicker
        title="Select DAG file"
        fileExt=".dag"
        startPath="/apollo/modules"
        initialPath={form.dag_files[picker.index] || ''}
        onConfirm={(path) => pickDag(picker.index, path)}
        onCancel={() => setPicker(null)}
      />
    )}
    {picker && picker.kind === 'command' && (
      <FilePicker
        title="Select executable"
        startPath="/apollo/bazel-bin"
        initialPath={(form.process_group || '').trim().split(/\s+/)[0] || ''}
        onConfirm={pickCommand}
        onCancel={() => setPicker(null)}
      />
    )}
    {picker && picker.kind === 'workdir' && (
      <FilePicker
        title="Select working directory"
        selectDir
        startPath="/apollo"
        initialPath={form.working_dir || '/apollo'}
        onConfirm={(path) => { set({ working_dir: path }); setPicker(null); }}
        onCancel={() => setPicker(null)}
      />
    )}
    {envViewer && (
      <EnvViewer host={form.host || ''} onClose={() => setEnvViewer(false)} />
    )}
    </React.Fragment>
  );
}
