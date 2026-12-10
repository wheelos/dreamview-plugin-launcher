// Launcher plugin runtime: the "front door" of cyber_launch.
// Data comes from the plugin backend (a cyber Node that aggregates every
// host's /apollo/launcher/<host>/status into `launcher.status` events);
// control goes back through `module.start` / `module.stop` RPC routed to the
// owning host.

class LauncherRuntime {
  constructor() {
    this.host = null;
    this.listeners = new Set();
    this.cleanups = [];
    this.pending = new Map();
    this.state = { hosts: [], connected: false };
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
    this.state = { hosts: [], connected: false };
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
    // Clear a pending intent only when a status snapshot confirms the
    // settled state. Clearing on the first snapshot after the RPC would
    // flash intermediate states (STARTING grey / RUNNING green while
    // stopping) and unlock the switch too early.
    hosts.forEach((h) => (h.modules || []).forEach((m) => {
      const intent = this.pending.get(m.name);
      if (!intent) return;
      const settled = intent === 'start'
        ? ['RUNNING', 'READY', 'FAILED'].includes(m.state)
        : ['STOPPED', 'FAILED'].includes(m.state);
      if (settled) this.pending.delete(m.name);
    }));
    this.state = { hosts, connected: true };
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
      pending: new Map(this.pending),
      readyCount: all.filter((m) => m.state === 'RUNNING' || m.state === 'READY').length,
      total: all.length,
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

  async toggle(name, running) {
    if (!this.host) return;
    const intent = running ? 'stop' : 'start';
    this.pending.set(name, intent);
    this.emit();
    try {
      await this.host.rpc.call(running ? 'module.stop' : 'module.start', { name });
    } catch (e) {
      this.pending.delete(name);
      this.emit();
      this.host.notification.error(`Failed to ${running ? 'stop' : 'start'} ${name}`);
    }
  }

  async startAll() {
    if (!this.host) return;
    const names = this.state.hosts.flatMap((h) => (h.modules || [])
      .filter((m) => m.state !== 'RUNNING' && m.state !== 'READY')
      .map((m) => m.name));
    for (const name of names) {
      this.pending.set(name, 'start');
    }
    this.emit();
    await Promise.all(names.map((name) =>
      this.host.rpc.call('module.start', { name }).catch(() => {})));
  }

  async stopAll() {
    if (!this.host) return;
    const names = this.state.hosts.flatMap((h) => (h.modules || [])
      .filter((m) => m.state === 'RUNNING' || m.state === 'READY')
      .map((m) => m.name));
    for (const name of names) {
      this.pending.set(name, 'stop');
    }
    this.emit();
    await Promise.all(names.map((name) =>
      this.host.rpc.call('module.stop', { name }).catch(() => {})));
  }

  openManager() {
    if (this.host) this.host.navigation.openApp('wheelos.launcher', 'module-manager');
  }

  closeWorkspace() {
    if (this.host) this.host.workspace.close();
  }
}

const runtime = new LauncherRuntime();
export default runtime;
