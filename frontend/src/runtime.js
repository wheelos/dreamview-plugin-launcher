// Launcher plugin runtime: the "front door" of cyber_launch.
// Runtime data comes from the plugin backend (a cyber Node that aggregates
// every host's /apollo/launcher/<host>/status into `launcher.status` events);
// control goes back through module.* RPC routed to the owning host. Conf
// management (conf.*) is forwarded to the selected host's supervisor, which
// owns the LaunchConf files on that machine.

import { isAlive } from './components/ModuleRow';

const SETTLED_START = ['RUNNING', 'READY', 'FAILED'];
const SETTLED_STOP = ['STOPPED', 'FAILED'];

class LauncherRuntime {
  constructor() {
    this.host = null;
    this.listeners = new Set();
    this.cleanups = [];
    this.pending = new Map();
    this.state = { hosts: [], connected: false, localHost: '', confHost: '' };
    this.uiTab = 'modules';
  }

  activate(host) {
    this.host = host;
    this.cleanups.push(
      host.events.subscribe('launcher.status', (snap) => this.apply(snap)),
    );
    this.refresh();
  }

  deactivate() {
    this.cleanups.forEach((fn) => { try { fn(); } catch (e) { /* noop */ } });
    this.cleanups = [];
    this.host = null;
    this.pending.clear();
    this.state = { hosts: [], connected: false, localHost: '', confHost: '' };
    this.emit();
  }

  async refresh() {
    if (!this.host) return;
    try {
      const snap = await this.host.rpc.call('status.get', {});
      this.apply(snap);
    } catch (e) {
      this.state = { ...this.state, connected: false };
      this.emit();
    }
  }

  apply(snap) {
    const hosts = (snap && snap.hosts) || [];
    // Clear a pending intent only when a snapshot confirms the settled state.
    // Clearing on the first snapshot after the RPC would flash intermediate
    // states and unlock the switch too early.
    hosts.forEach((h) => (h.modules || []).forEach((m) => {
      const entry = this.pending.get(m.name);
      if (!entry) return;
      let settled = false;
      if (entry.intent === 'stop') settled = SETTLED_STOP.includes(m.state);
      else if (entry.intent === 'restart') {
        settled = SETTLED_START.includes(m.state)
          && m.start_count !== entry.baseline;
      } else settled = SETTLED_START.includes(m.state);
      if (settled) this.pending.delete(m.name);
    }));
    this.state = {
      hosts,
      connected: true,
      localHost: (snap && snap.local_host) || '',
      confHost: (snap && snap.conf_host) || '',
    };
    this.emit();
  }

  snapshot() {
    const hosts = this.state.hosts;
    const all = [];
    hosts.forEach((h) => (h.modules || []).forEach((m) => {
      all.push({ ...m, host: h.name, reachable: h.reachable });
    }));
    return {
      hosts,
      modules: all,
      connected: this.state.connected,
      localHost: this.state.localHost,
      confHost: this.state.confHost,
      pending: new Map(this.pending),
      readyCount: all.filter((m) => m.state === 'RUNNING' || m.state === 'READY').length,
      total: all.length,
      uiTab: this.uiTab,
    };
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    const snap = this.snapshot();
    this.listeners.forEach((fn) => { try { fn(snap); } catch (e) { /* noop */ } });
  }

  setTab(tab) {
    this.uiTab = tab;
    this.emit();
  }

  _begin(name, intent, module) {
    this.pending.set(name, {
      intent,
      baseline: module ? module.start_count : undefined,
    });
    this.emit();
  }

  _fail(name, message) {
    this.pending.delete(name);
    this.emit();
    if (this.host) this.host.notification.error(message);
  }

  async toggle(name, running) {
    if (!this.host) return;
    const intent = running ? 'stop' : 'start';
    this._begin(name, intent);
    try {
      await this.host.rpc.call(running ? 'module.stop' : 'module.start',
        { name }, { timeoutMs: 20000 });
    } catch (e) {
      this._fail(name, `Failed to ${running ? 'stop' : 'start'} ${name}: ${e.message}`);
    }
  }

  async restart(name, module) {
    if (!this.host) return;
    this._begin(name, 'restart', module);
    try {
      await this.host.rpc.call('module.restart', { name }, { timeoutMs: 25000 });
    } catch (e) {
      this._fail(name, `Failed to restart ${name}: ${e.message}`);
    }
  }

  async startAll() {
    if (!this.host) return;
    const targets = [];
    this.state.hosts.forEach((h) => (h.modules || []).forEach((m) => {
      if (!isAlive(m.state)) targets.push(m);
    }));
    targets.forEach((m) => this._begin(m.name, 'start'));
    await Promise.all(targets.map((m) =>
      this.host.rpc.call('module.start', { name: m.name }, { timeoutMs: 20000 })
        .catch((e) => this._fail(m.name, `Failed to start ${m.name}: ${e.message}`))));
  }

  async stopAll() {
    if (!this.host) return;
    const names = [];
    this.state.hosts.forEach((h) => (h.modules || []).forEach((m) => {
      if (isAlive(m.state) || m.orphan) names.push(m.name);
    }));
    names.forEach((name) => this._begin(name, 'stop'));
    await Promise.all(names.map((name) =>
      this.host.rpc.call('module.stop', { name }, { timeoutMs: 20000 })
        .catch((e) => this._fail(name, `Failed to stop ${name}: ${e.message}`))));
  }

  async moduleLog(name, lines) {
    if (!this.host) throw new Error('backend offline');
    return this.host.rpc.call('module.log', { name, lines: lines || 400 },
      { timeoutMs: 15000 });
  }

  // Browse the container filesystem (confined to the apollo root server-side).
  async fsBrowse(path) {
    if (!this.host) throw new Error('backend offline');
    return this.host.rpc.call('fs.browse', { path: path || '' },
      { timeoutMs: 15000 });
  }

  // Current environment of a host's cyber_launch supervise process (what a
  // module inherits). Empty host selects the conf-management host.
  async superviseEnv(host) {
    if (!this.host) throw new Error('backend offline');
    return this.host.rpc.call('supervise.env', { host: host || '' },
      { timeoutMs: 15000 });
  }

  // Conf management is forwarded to a host's supervisor; `host` selects the
  // machine whose files are edited (each machine keeps its own launch conf).
  async confCall(method, payload, options) {
    if (!this.host) throw new Error('backend offline');
    return this.host.rpc.call(method, payload || {},
      Object.assign({ timeoutMs: 20000 }, options || {}));
  }

  notify(kind, message) {
    if (this.host) this.host.notification[kind](message);
  }

  openManager(tab) {
    if (tab) this.setTab(tab);
    if (this.host) this.host.navigation.openApp('wheelos.launcher', 'module-manager');
  }

  closeWorkspace() {
    if (this.host) this.host.workspace.close();
  }
}

const runtime = new LauncherRuntime();
export default runtime;
