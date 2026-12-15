// LaunchConf editing store. The text proto on the selected machine is the
// source of truth; this store keeps a structured draft, tracks dirty/saved
// state and talks to the supervisor through the plugin backend (conf.* RPC).
import runtime from './runtime';

export function cloneConf(conf) {
  return JSON.parse(JSON.stringify(conf || { hosts: [], modules: [] }));
}

// Key-order-insensitive comparison: proto maps (e.g. a module's env) come
// back from the supervisor in text-format order, which may differ from the
// UI's row order while the content is identical.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out = {};
    Object.keys(value).sort().forEach((k) => { out[k] = canonical(value[k]); });
    return out;
  }
  return value;
}

export function confEquals(a, b) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export function emptyModule(hostKeys) {
  return {
    name: '',
    dag_files: [''],
    process_type: 'library',
    process_group: '',
    sched_name: '',
    channel_remap: [],
    host: (hostKeys && hostKeys[0]) || '',
    autostart: true,
    enabled: true,
    inherit_env: true,
    env: {},
    working_dir: '/apollo',
    health: { enabled: false, channel: '', min_frequency: 0, timeout_sec: 30 },
    restart: { enabled: false, delay_sec: 2, max_restarts: 3, window_sec: 60 },
  };
}

export function emptyHost() {
  return { key: '', match: '', description: '' };
}

export function issueCounts(issues) {
  const list = issues || [];
  return {
    errors: list.filter((i) => i.severity === 'error').length,
    warnings: list.filter((i) => i.severity === 'warning').length,
  };
}

// Map an issue path like "modules[2].health.channel" to a locatable target.
export function locateIssue(issue) {
  const path = (issue && issue.path) || '';
  let m = path.match(/^modules\[(\d+)\](?:\.([A-Za-z_]+))?/);
  if (m) return { kind: 'module', index: Number(m[1]), field: m[2] || 'name' };
  m = path.match(/^hosts\[(\d+)\]/);
  if (m) return { kind: 'host', index: Number(m[1]) };
  if (path === 'modules' || path.startsWith('modules.')) return { kind: 'modules' };
  if (path === 'hosts' || path.startsWith('hosts.')) return { kind: 'hosts' };
  return { kind: 'conf' };
}

function targetLabel(target) {
  if (target === 'deployment') return 'single';
  return target.replace(/^config:/, '');
}

class ConfStore {
  constructor() {
    this.listeners = new Set();
    this.state = this._initial();
  }

  _initial() {
    return {
      host: '',
      loading: false,
      list: null,
      target: '',
      doc: null,
      draft: null,
      dirty: false,
      issues: [],
      saving: false,
      busy: false,
      error: null,
      notice: null,
      showSource: false,
    };
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    const snap = { ...this.state };
    this.listeners.forEach((fn) => { try { fn(snap); } catch (e) { /* noop */ } });
  }

  set(patch) {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  snapshot() {
    return { ...this.state };
  }

  _error(e) {
    const error = {
      message: e.message || String(e),
      code: e.code || 'INTERNAL',
      details: e.details || null,
    };
    this.set({ error, busy: false, saving: false });
    return error;
  }

  // ---- loading -----------------------------------------------------------
  async enter(host) {
    const chosen = host || runtime.snapshot().confHost
      || runtime.snapshot().localHost || '';
    this.set({ host: chosen, error: null, notice: null });
    await this.refresh();
  }

  async setHost(host) {
    if (host === this.state.host) return;
    this.set({ host, target: 'deployment', doc: null, draft: null, dirty: false });
    await this.refresh();
  }

  async refresh() {
    this.set({ loading: true, error: null });
    try {
      const list = await runtime.confCall('conf.list', { host: this.state.host });
      this.set({ list, loading: false, host: this.state.host || list.host || '' });
      const target = this.state.target;
      const exists = (list.configs || []).some((c) => c.target === target);
      await this.load(exists ? target : (list.active || 'config:single'));
    } catch (e) {
      this._error(e);
      this.set({ loading: false });
    }
  }

  async load(target) {
    this.set({ busy: true, error: null, notice: null });
    try {
      const doc = await runtime.confCall('conf.get',
        { host: this.state.host, target });
      this.set({
        target,
        doc,
        draft: doc.conf ? cloneConf(doc.conf) : null,
        dirty: false,
        issues: doc.issues || [],
        busy: false,
        showSource: !doc.conf,
      });
    } catch (e) {
      // A missing deployment is a normal first-run state, not a failure.
      if (e.code === 'NOT_FOUND' && target === 'deployment') {
        this.set({ target, doc: null, draft: null, dirty: false, issues: [], busy: false });
      } else {
        this.set({ target, busy: false });
        this._error(e);
      }
    }
  }

  async select(target) {
    if (target === this.state.target) return;
    await this.load(target);
  }

  // ---- editing -----------------------------------------------------------
  update(mutator) {
    const draft = cloneConf(this.state.draft);
    mutator(draft);
    const dirty = !confEquals(draft, this.state.doc && this.state.doc.conf);
    this.set({ draft, dirty, error: null, notice: null });
    this._scheduleValidate();
  }

  _scheduleValidate() {
    clearTimeout(this._valTimer);
    this._valTimer = setTimeout(() => { this.validate(true); }, 800);
  }

  revert() {
    if (!this.state.doc) return;
    this.set({
      draft: cloneConf(this.state.doc.conf),
      dirty: false,
      issues: this.state.doc.issues || [],
      error: null,
      notice: null,
    });
  }

  toggleSource() {
    this.set({ showSource: !this.state.showSource });
  }

  async validate(silent) {
    this.set({ busy: true, error: null, ...(silent ? {} : { notice: null }) });
    try {
      const result = await runtime.confCall('conf.validate',
        { host: this.state.host, conf: this.state.draft });
      const issues = result.issues || [];
      const counts = issueCounts(issues);
      this.set({
        issues,
        busy: false,
        ...(silent ? {} : {
          notice: counts.errors || counts.warnings
            ? `Check done: ${counts.errors} error(s), ${counts.warnings} warning(s).`
            : 'Check done: no issues.',
        }),
      });
      return result;
    } catch (e) {
      this._error(e);
      return null;
    }
  }

  async save() {
    if (!this.state.dirty || this.state.saving) return null;
    this.set({ saving: true, error: null, notice: null });
    try {
      const doc = await runtime.confCall('conf.save', {
        host: this.state.host,
        target: this.state.target,
        conf: this.state.draft,
        base_revision: this.state.doc ? this.state.doc.revision : '',
      });
      this.set({
        doc,
        draft: cloneConf(doc.conf),
        dirty: false,
        issues: doc.issues || [],
        saving: false,
        notice: this.state.target === 'deployment'
          ? 'Saved. The supervisor on this machine reloads the active conf automatically.'
          : `Saved config "${targetLabel(this.state.target)}".`,
      });
      await this.refreshList();
      if (this.state.target === 'deployment') runtime.refresh();
      return doc;
    } catch (e) {
      const error = this._error(e);
      if (e.details && e.details.issues) this.set({ issues: e.details.issues });
      return error;
    }
  }

  async refreshList() {
    try {
      const list = await runtime.confCall('conf.list', { host: this.state.host });
      this.set({ list });
    } catch (e) { /* keep the previous list */ }
  }

  // ---- config lifecycle ----------------------------------------------------
  async createConfig(name, source, text) {
    this.set({ busy: true, error: null, notice: null });
    try {
      const doc = await runtime.confCall('conf.create', {
        host: this.state.host,
        target: `config:${name}`,
        source: source || 'blank',
        text: text || undefined,
      });
      this.set({ busy: false, notice: `Created config "${name}".` });
      await this.refreshList();
      await this.load(doc.target);
      return doc;
    } catch (e) {
      this._error(e);
      return null;
    }
  }

  async deleteConfig(name) {
    this.set({ busy: true, error: null });
    try {
      await runtime.confCall('conf.delete',
        { host: this.state.host, target: `config:${name}` });
      this.set({ busy: false, notice: `Deleted config "${name}".` });
      await this.refreshList();
      if (this.state.target === `config:${name}`) await this.load('deployment');
      return true;
    } catch (e) {
      this._error(e);
      return false;
    }
  }

  async renameConfig(name, newName) {
    this.set({ busy: true, error: null });
    try {
      await runtime.confCall('conf.rename', {
        host: this.state.host, target: `config:${name}`, new_name: newName,
      });
      this.set({ busy: false, notice: `Renamed to "${newName}".` });
      await this.refreshList();
      if (this.state.target === `config:${name}`) await this.load(`config:${newName}`);
      return true;
    } catch (e) {
      this._error(e);
      return false;
    }
  }

  // Make a named config the active one (overwrite launch.pb.txt on this host).
  async activate(target) {
    this.set({ busy: true, error: null, notice: null });
    try {
      const result = await runtime.confCall('conf.activate',
        { host: this.state.host, target });
      this.set({ busy: false, notice: `Activated ${targetLabel(target)} on ${this.state.host}. The supervisor now follows it.` });
      await this.refreshList();
      await this.load(target);
      runtime.refresh();
      return result;
    } catch (e) {
      this._error(e);
      return null;
    }
  }

  async activateConfig(name) {
    return this.activate(`config:${name}`);
  }

  // Create the deployment file when it does not exist yet.
  async createDefaultConfig(source, text) {
    this.set({ busy: true, error: null });
    try {
      await runtime.confCall('conf.create', {
        host: this.state.host, target: 'config:single',
        source: source || 'blank', text: text || undefined,
      });
      this.set({ busy: false, notice: 'Default config (single) created.' });
      await this.refreshList();
      await this.load('config:single');
      runtime.refresh();
      return true;
    } catch (e) {
      this._error(e);
      return false;
    }
  }

  async parseText(text) {
    const result = await runtime.confCall('conf.parse',
      { host: this.state.host, text });
    return result;
  }

  applyParsed(conf, issues) {
    const dirty = !confEquals(conf, this.state.doc && this.state.doc.conf);
    this.set({ draft: cloneConf(conf), dirty, issues: issues || [], showSource: false });
  }
}

const confStore = new ConfStore();
export default confStore;
export { targetLabel };
