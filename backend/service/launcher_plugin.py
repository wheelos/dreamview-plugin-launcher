#!/usr/bin/env python3
"""Launcher plugin backend: a Cyber <-> plugin protocol forwarder.

Runtime: subscribes to every /apollo/launcher/<host>/status topic published by
the cyber_launch supervise processes, merges them into one snapshot and emits
it to the frontend as `launcher.status`. Module control (`module.start/stop/
restart`, `module.log`) is routed to the owning host's control service.

Configuration: `conf.*` requests are forwarded to a host's supervisor, which
owns the LaunchConf files on that machine (the deployment it follows plus the
named configs beside it). The default target is the host this Dreamview runs
on; the UI can pick another host explicitly. No launcher logic lives here or
in Dreamview C++ -- parsing, validation and writing belong to cyber_launch.

This process is started and supervised by the Dreamview plugin runtime.
"""
import argparse
import json
import os
import signal
import socket
import sys
import threading
import time
from pathlib import Path

from cyber.python.cyber_py3 import cyber
from cyber.proto import launch_conf_pb2
from modules.dreamview.proto import plugin_service_pb2 as proto

PLUGIN_ID = "wheelos.launcher"
STATUS_TOPIC = "/apollo/launcher/%s/status"
STATUS_TOPIC_SHARED = "/apollo/launcher/status"
CONTROL_SERVICE = "/apollo/launcher/%s/control"
CONF_METHODS = {
    "conf.list": "conf.list",
    "conf.get": "conf.get",
    "conf.save": "conf.save",
    "conf.create": "conf.create",
    "conf.delete": "conf.delete",
    "conf.rename": "conf.rename",
    "conf.validate": "conf.validate",
    "conf.parse": "conf.parse",
    "conf.activate": "conf.activate",
}
MODULE_ACTIONS = {
    "module.start": "start",
    "module.stop": "stop",
    "module.restart": "restart",
}
# Host status silent for longer than this is shown as unreachable.
STALE_SEC = 5.0
# cyber_launch reports string statuses; the plugin protocol uses the numeric
# standard codes (Dreamview maps them back to names for the browser).
CODE_NUMBERS = {
    "INVALID_ARGUMENT": 3, "DEADLINE_EXCEEDED": 4, "NOT_FOUND": 5,
    "ALREADY_EXISTS": 6, "FAILED_PRECONDITION": 9, "ABORTED": 10,
    "UNIMPLEMENTED": 12, "INTERNAL": 13, "UNAVAILABLE": 14,
}


def _local_host_id():
    host_file = os.path.join(os.environ.get("DATA_PATH", "/apollo/data"),
                             "launcher", "host_id")
    try:
        value = Path(host_file).read_text().strip()
        if value:
            return value
    except OSError:
        pass
    # No host_id file yet (fresh machine): fall back to the hostname.
    return socket.gethostname()


class Service:
    def __init__(self, runtime):
        self.runtime = runtime
        cfg_path = runtime["paths"].get("pluginConfig")
        self.config = json.loads(Path(cfg_path).read_text()) if cfg_path else {}
        # Optional legacy supplement only: hosts are auto-discovered from the
        # shared status bus. A configured list just adds per-host readers for
        # older supervisors that publish only their own topic.
        self.hosts = [h["name"] if isinstance(h, dict) else h
                      for h in self.config.get("hosts", [])]
        self.local_host = _local_host_id()
        self.conf_host = self.local_host or (self.hosts[0] if self.hosts else "")
        self.node = cyber.Node(
            runtime.get("plugin", {}).get("id", PLUGIN_ID).replace(".", "_")
            + "_plugin")
        self.writer = self.node.create_writer(
            runtime["transport"]["eventChannel"], proto.PluginEvent, 20)
        self.sequence = 0
        self.lock = threading.Lock()
        self.snapshot = {"hosts": [], "local_host": self.local_host,
                         "conf_host": self.conf_host}
        self.clients = {}

        # Auto-discovery: every supervisor publishes its NodeStatus (host_id
        # inside) to the shared bus; hosts appear online as they announce.
        self.node.create_reader(
            STATUS_TOPIC_SHARED, launch_conf_pb2.NodeStatus,
            self.make_status_handler(None))
        # Optional per-host readers for explicitly configured (legacy) hosts.
        for name in dict.fromkeys(self.hosts):
            if name:
                self.node.create_reader(
                    STATUS_TOPIC % name, launch_conf_pb2.NodeStatus,
                    self.make_status_handler(name))
        self.node.create_service(
            runtime["transport"]["rpcService"],
            proto.PluginRpcRequest, proto.PluginRpcResponse, self.rpc)
        threading.Thread(target=self.poll_loop, daemon=True).start()

    # ---- status aggregation -------------------------------------------------
    def make_status_handler(self, fallback_host):
        def handler(message):
            host_name = message.host_id or fallback_host
            if not host_name:
                return
            entry = {
                "name": host_name,
                "reachable": True,
                "timestamp": message.timestamp_sec,
                "conf_path": message.conf_path,
                "conf_revision": message.conf_revision,
                "conf_error": message.conf_error,
                "modules": [{
                    "name": r.name,
                    "state": launch_conf_pb2.ModuleState.Name(r.state),
                    "pid": r.pid,
                    "exit_code": r.exit_code,
                    "restarts": r.restarts,
                    "autostart": r.autostart,
                    "orphan": r.orphan,
                    "stale": r.stale,
                    "message": r.message,
                    "log_file": r.log_file,
                    "started_at_sec": r.started_at_sec,
                    "last_exit_at_sec": r.last_exit_at_sec,
                    "start_count": r.start_count,
                } for r in message.modules],
            }
            with self.lock:
                hosts = [h for h in self.snapshot["hosts"]
                         if h.get("name") != host_name]
                hosts.append(entry)
                hosts.sort(key=lambda h: h["name"])
                self.snapshot["hosts"] = hosts
            self.emit("launcher.status", self.get_snapshot())
        return handler

    def get_snapshot(self):
        with self.lock:
            snap = json.loads(json.dumps(self.snapshot))
        now = time.time()
        for host in snap["hosts"]:
            if host.get("timestamp") and now - host["timestamp"] > STALE_SEC:
                host["reachable"] = False
        return snap

    def emit(self, topic, value):
        self.sequence += 1
        self.writer.write(proto.PluginEvent(
            plugin_id=PLUGIN_ID, topic=topic, sequence=self.sequence,
            timestamp_sec=time.time(), encoding=proto.JSON,
            payload=json.dumps(value, ensure_ascii=False).encode()))

    def poll_loop(self):
        """Re-emit the merged snapshot at 1 Hz so reachability stays fresh."""
        while True:
            time.sleep(1.0)
            self.emit("launcher.status", self.get_snapshot())

    # ---- routing --------------------------------------------------------------
    def find_host(self, name):
        with self.lock:
            for host in self.snapshot["hosts"]:
                for module in host.get("modules", []):
                    if module["name"] == name:
                        return host["name"]
        return None

    def control(self, host, action, **fields):
        client = self.clients.get(host)
        if client is None:
            # Hosts are discovered dynamically; create the control client on
            # first use rather than from a fixed registry.
            client = self.node.create_client(
                CONTROL_SERVICE % host,
                launch_conf_pb2.LaunchControlRequest,
                launch_conf_pb2.LaunchControlResponse)
            self.clients[host] = client
        payload = dict(action=action)
        payload.update(fields)
        request = launch_conf_pb2.LaunchControlRequest(
            request_id="plugin-%d" % time.time_ns(),
            payload=json.dumps(payload, ensure_ascii=False).encode())
        response = client.send_request(request)
        if response is None:
            raise TimeoutError("host %s did not answer (%s)" % (host, action))
        result = json.loads(response.result) if response.result else None
        return {"ok": bool(response.ok), "code": response.code,
                "message": response.message, "result": result}

    def conf_target_host(self, payload):
        host = payload.get("host") or self.conf_host
        if not host:
            raise ValueError("no host configured for conf management")
        return host

    # ---- container filesystem browsing (for the DAG / command pickers) ------
    # Mirrors whl-mission-editor /api/browse: resolve realpath and confine to
    # the apollo root so the picker can never escape the container's repo.
    FS_ROOT = os.environ.get("APOLLO_ROOT_DIR", "/apollo")

    def browse(self, payload):
        raw = (payload.get("path") or "").strip() or "/apollo/modules"
        root = os.path.realpath(self.FS_ROOT)
        try:
            target = os.path.realpath(raw)
        except (OSError, ValueError) as e:
            err = RuntimeError("Invalid path: %s" % e)
            err.code = "INVALID_ARGUMENT"
            raise err
        if not (target == root or target.startswith(root + os.sep)):
            err = RuntimeError("Path outside allowed root (%s)" % root)
            err.code = "INVALID_ARGUMENT"
            raise err
        if not os.path.exists(target):
            err = RuntimeError("Path not found: %s" % target)
            err.code = "NOT_FOUND"
            raise err
        if os.path.isfile(target):
            return {"current": target, "is_file": True,
                    "parent": os.path.dirname(target), "root": root}
        entries = []
        try:
            with os.scandir(target) as it:
                for entry in it:
                    try:
                        is_dir = entry.is_dir(follow_symlinks=False)
                        is_file = entry.is_file(follow_symlinks=False)
                    except OSError:
                        continue
                    if not is_dir and not is_file:
                        continue
                    size = mtime = 0
                    try:
                        st = entry.stat(follow_symlinks=False)
                        size, mtime = st.st_size, int(st.st_mtime)
                    except OSError:
                        pass
                    entries.append({
                        "name": entry.name,
                        "path": os.path.join(target, entry.name),
                        "type": "dir" if is_dir else "file",
                        "size": size, "mtime": mtime,
                    })
        except OSError as e:
            err = RuntimeError("Cannot read directory: %s" % e)
            err.code = "INTERNAL"
            raise err
        entries.sort(key=lambda x: (x["type"] != "dir", x["name"].lower()))
        parent = os.path.dirname(target)
        show_parent = parent.startswith(root) and parent != target
        return {"current": target,
                "parent": parent if show_parent else None,
                "root": root, "entries": entries}

    # ---- RPC ------------------------------------------------------------------
    def rpc(self, request):
        response = proto.PluginRpcResponse(
            plugin_id=PLUGIN_ID, request_id=request.request_id,
            encoding=proto.JSON)
        try:
            if request.plugin_id != PLUGIN_ID:
                raise ValueError("invalid plugin id")
            payload = json.loads(request.payload or b"{}")
            method = request.method
            if method == "system.health":
                value = {"state": "READY",
                         "hosts": len(self.get_snapshot()["hosts"]),
                         "local_host": self.local_host}
            elif method == "status.get":
                value = self.get_snapshot()
            elif method == "fs.browse":
                value = self.browse(payload)
            elif method == "supervise.env":
                # 'localhost' is a conf placement tag (any machine), not a
                # supervisor identity; the env view targets the conf host.
                host = payload.get("host") or ""
                if not host or host == "localhost":
                    host = self.conf_host
                if not host:
                    raise ValueError("no host configured for conf management")
                outcome = self.control(host, "supervise.env")
                if not outcome["ok"]:
                    error = RuntimeError(outcome["message"] or
                                         "supervise.env failed on %s" % host)
                    error.code = outcome["code"] or "INTERNAL"
                    raise error
                value = outcome["result"]
                if isinstance(value, dict):
                    value.setdefault("host", host)
            elif method in MODULE_ACTIONS:
                name = payload.get("name", "")
                host = payload.get("host") or self.find_host(name)
                if host is None:
                    raise ValueError("module not found: %s" % name)
                outcome = self.control(host, MODULE_ACTIONS[method], name=name)
                if not outcome["ok"]:
                    error = RuntimeError(outcome["message"] or
                                         "%s failed on %s" % (method, host))
                    error.code = outcome["code"] or "FAILED_PRECONDITION"
                    raise error
                value = {"ok": True, "host": host}
            elif method == "module.log":
                name = payload.get("name", "")
                host = payload.get("host") or self.find_host(name)
                if host is None:
                    raise ValueError("module not found: %s" % name)
                outcome = self.control(host, "module.log", name=name,
                                       lines=payload.get("lines", 400))
                if not outcome["ok"]:
                    raise RuntimeError(outcome["message"] or "log unavailable")
                value = outcome["result"]
            elif method in CONF_METHODS:
                host = self.conf_target_host(payload)
                fields = {k: v for k, v in payload.items() if k != "host"}
                outcome = self.control(host, CONF_METHODS[method], **fields)
                if not outcome["ok"]:
                    error = RuntimeError(outcome["message"] or
                                         "%s failed on %s" % (method, host))
                    error.code = outcome["code"] or "INTERNAL"
                    error.details = outcome["result"]
                    raise error
                value = outcome["result"]
                if isinstance(value, dict):
                    value.setdefault("host", host)
            else:
                raise ValueError("unknown method: %s" % method)
            response.payload = json.dumps(value, ensure_ascii=False).encode()
        except Exception as e:  # noqa: BLE001
            code = getattr(e, "code", None)
            if isinstance(e, TimeoutError):
                code = "DEADLINE_EXCEEDED"
            if isinstance(code, str):
                code = CODE_NUMBERS.get(code, 13)
            response.code = code or 13
            response.message = str(e)
            details = getattr(e, "details", None)
            if details is not None:
                # Dreamview forwards this payload as error.details.
                response.payload = json.dumps(
                    details, ensure_ascii=False).encode()
        return response


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runtime-config", required=True)
    args = ap.parse_args()
    runtime = json.loads(Path(args.runtime_config).read_text())
    cyber.init()
    service = Service(runtime)
    print("[launcher-plugin] backend ready, hosts=%d conf_host=%s"
          % (len(service.hosts), service.conf_host), flush=True)
    # Exit cleanly on SIGTERM/SIGINT so a restart does not leave a duplicate
    # cyber node behind (which would make the next instance fail discovery).
    stopping = {"flag": False}

    def _stop(signum, frame):
        stopping["flag"] = True

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    try:
        while not stopping["flag"]:
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
