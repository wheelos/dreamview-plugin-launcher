# dreamview-plugin-launcher

Dreamview plugin that starts, stops and monitors modules and (in a later phase)
configures boot autostart. Part of the launcher subsystem; see the design doc
《Dreamview 模块启动与监控重构方案》.

This first build is frontend-only: it manages the current mode's modules through
the Dreamview Host SDK (`host.hmi`). Launcher-managed (systemd) modules arrive
with the host agent.

## Layout

- `plugin.json` — manifest (workspace `launcher`, app `module-manager`).
- `frontend/` — Module Federation remote (React 16.14 shared with the host).
- `backend/` — added with the host-agent phase.

## Build

`frontend/dist` is produced by npm and never committed.

```bash
cd frontend
npm install        # optional; build.js falls back to the host frontend node_modules
npm run build      # node build.js -> dist/remoteEntry.js
```

## Install into Dreamview (local dev)

From the Apollo root, materialize the plugin into the Dreamview plugins dir and
restart:

```bash
bash scripts/plugin_assets.sh launcher
bash scripts/bootstrap.sh stop && bash scripts/bootstrap.sh start
```
