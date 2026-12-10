# dreamview-plugin-launcher

Dreamview plugin that is the front end of `cyber_launch supervise`: start / stop /
restart modules, monitor them across hosts, and edit the launch conf (hosts,
modules, every field) with validation. Module lifecycle and conf storage belong
to `cyber_launch supervise`; this plugin's backend is a thin Cyber ↔ plugin
protocol forwarder, and no launcher logic lives in Dreamview C++.

## How it fits

- Each machine runs `cyber_launch supervise`, which follows its local
  `conf/launch.pb.txt`, runs the modules bound to its `host_id`, and publishes
  status to a shared bus `/apollo/launcher/status` (host_id inside).
- The plugin backend subscribes to that bus and **auto-discovers hosts** — no
  manual host registry. A machine appears online once its supervisor publishes;
  declared-but-silent hosts show offline.
- `conf.*` requests are forwarded to the selected machine's supervisor, which
  owns the conf files there. Each machine keeps its own conf; the Configuration
  tab has a machine selector.
- `host_id` comes from `data/launcher/host_id`; if absent it is derived from the
  hostname (and persisted by supervise).

## Layout

- `plugin.json` — manifest (workspace `launcher`, app `module-manager`).
- `frontend/` — Module Federation remote (React 16.14 shared with the host).
- `backend/` — Cyber forwarder (`service/launcher_plugin.py`) + launcher script.
- `scripts/make_release.sh` — build dist + package the release tarball.
- `.github/workflows/release.yml` — publish the tarball on version tags.

## Install (deployment)

The plugin is consumed by apollo-base as a **release tarball via Bazel
http_archive** — no clone, no npm on the target. `MODULE.bazel`:

```python
http_archive(
    name = "dreamview_plugin_launcher",
    urls = ["https://github.com/wheelos/dreamview-plugin-launcher/releases/download/vX.Y.Z/dreamview-plugin-launcher-X.Y.Z.tar.gz"],
    sha256 = "<release asset sha256>",
    strip_prefix = "dreamview-plugin-launcher",
)
```

The apollo-base wiring (`modules/dreamview/plugins/launcher/BUILD`) builds the
backend `py_binary` and a `dreamview_plugin_dir` target that assembles a
self-contained plugin directory (plugin.json + dist + backend + runtime) under
`bazel-bin`. Build and point Dreamview at it:

```bash
bash apollo.sh build_opt_gpu dreamview dreamview/plugins/launcher
# dreamview.conf (or a flagfile):
#   --plugin_extra_dirs=/apollo/bazel-bin/modules/dreamview/plugins/launcher
bash scripts/bootstrap.sh stop && bash scripts/bootstrap.sh start
```

Dreamview discovers the plugin in place via `--plugin_extra_dirs`; no copying
into `modules/dreamview/plugins` is required.

## Develop

Override the repository to a local checkout (no MODULE.bazel edit):

```bash
bazel build --override_repository=dreamview_plugin_launcher=$PWD \
  //modules/dreamview/plugins/launcher:launcher_plugin_dir
```

Frontend only:

```bash
cd frontend
npm ci
npm run build      # node build.js -> dist/remoteEntry.js
```

## Release

Push a version tag matching `plugin.json`'s version; CI builds the tarball
(source + prebuilt dist) and attaches it to the GitHub Release. Then bump the
`http_archive` URL + sha256 in apollo-base.

```bash
git tag vX.Y.Z && git push origin vX.Y.Z
```

`frontend/dist` is never committed; it is built once in CI and shipped in the
tarball.
