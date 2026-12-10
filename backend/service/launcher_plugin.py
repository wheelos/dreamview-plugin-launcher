#!/usr/bin/env python3
"""Launcher plugin backend: aggregate supervisor NodeStatus into plugin events.

Subscribes to every /apollo/launcher/<host>/status topic published by the
cyber_launch supervise processes, merges them into one snapshot, and forwards it
to the frontend on the plugin event channel as `launcher.status`. Control
requests (`module.start` / `module.stop`) are routed to the owning host's
/apollo/launcher/<host>/control service.

This process is started and supervised by the Dreamview plugin runtime.
"""
import argparse
import json
import threading
import time
from pathlib import Path

from cyber.python.cyber_py3 import cyber
from cyber.proto import launch_conf_pb2
from modules.dreamview.proto import plugin_service_pb2 as proto

PLUGIN_ID = "wheelos.launcher"
STATUS_TOPIC = "/apollo/launcher/%s/status"
CONTROL_SERVICE = "/apollo/launcher/%s/control"


class Service:
    def __init__(self, runtime):
        self.runtime = runtime
        cfg_path = runtime["paths"].get("pluginConfig")
        self.config = json.loads(Path(cfg_path).read_text()) if cfg_path else {}
        # Hosts whose supervisors to aggregate. Empty means auto-discovery is
        # not available (v1): configure the deployment's host roles here.
        self.hosts = self.config.get("hosts", [])
        self.node = cyber.Node("wheelos_launcher_plugin")
        self.writer = self.node.create_writer(
            runtime["transport"]["eventChannel"], proto.PluginEvent, 20)
        self.sequence = 0
        self.lock = threading.Lock()
        self.snapshot = {"hosts": []}
        self.clients = {}

        for host in self.hosts:
            name = host["name"]
            self.node.create_reader(
                STATUS_TOPIC % name, launch_conf_pb2.NodeStatus,
                self.make_status_handler(name))
            self.clients[name] = self.node.create_client(
                CONTROL_SERVICE % name,
                launch_conf_pb2.LaunchControlRequest,
                launch_conf_pb2.LaunchControlResponse)
        self.node.create_service(
            runtime["transport"]["rpcService"],
            proto.PluginRpcRequest, proto.PluginRpcResponse, self.rpc)
        threading.Thread(target=self.poll_loop, daemon=True).start()

    def make_status_handler(self, host_name):
        def handler(message):
            with self.lock:
                merged = {
                    h["name"] if isinstance(h, dict) else h.get("name")
                    for h in self.snapshot["hosts"]}
                entry = {
                    "name": host_name,
                    "reachable": True,
                    "timestamp": message.timestamp_sec,
                    "modules": [{
                        "name": r.name,
                        "state": launch_conf_pb2.ModuleState.Name(r.state),
                        "pid": r.pid,
                        "exit_code": r.exit_code,
                        "restarts": r.restarts,
                        "autostart": r.autostart,
                    } for r in message.modules],
                }
                self.snapshot["hosts"] = [
                    entry if (h.get("name") == host_name) else h
                    for h in self.snapshot["hosts"]] + (
                    [] if any(h.get("name") == host_name
                              for h in self.snapshot["hosts"]) else [entry])
            self.emit("launcher.status", self.get_snapshot())
        return handler

    def get_snapshot(self):
        with self.lock:
            snap = json.loads(json.dumps(self.snapshot))
        # Mark hosts silent for >5s as unreachable (data is stale).
        now = time.time()
        for host in snap["hosts"]:
            if host.get("timestamp") and now - host["timestamp"] > 5.0:
                host["reachable"] = False
        return snap

    def emit(self, topic, value):
        self.sequence += 1
        self.writer.write(proto.PluginEvent(
            plugin_id=PLUGIN_ID, topic=topic, sequence=self.sequence,
            timestamp_sec=time.time(), encoding=proto.JSON,
            payload=json.dumps(value, ensure_ascii=False).encode()))

    def poll_loop(self):
        """Re-emit the merged snapshot at 1 Hz even without new messages so
        frontend reachability states stay fresh."""
        while True:
            time.sleep(1.0)
            self.emit("launcher.status", self.get_snapshot())

    def find_host(self, name):
        with self.lock:
            for host in self.snapshot["hosts"]:
                for module in host.get("modules", []):
                    if module["name"] == name:
                        return host["name"]
        return None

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
                value = {"state": "READY", "hosts": len(self.hosts)}
            elif method == "status.get":
                value = self.get_snapshot()
            elif method in ("module.start", "module.stop"):
                name = payload.get("name", "")
                host = self.find_host(name)
                if host is None:
                    raise ValueError("module not found: %s" % name)
                client = self.clients.get(host)
                if client is None:
                    raise ValueError("no control client for host %s" % host)
                action = "start" if method.endswith("start") else "stop"
                req = launch_conf_pb2.LaunchControlRequest(
                    request_id=request.request_id,
                    payload=json.dumps({"action": action, "name": name}).encode())
                resp = client.send_request(req)
                value = {"ok": bool(resp.ok), "message": resp.message}
            else:
                raise ValueError("unknown method: %s" % method)
            response.payload = json.dumps(value, ensure_ascii=False).encode()
        except Exception as e:  # noqa: BLE001
            response.code = 1
            response.message = str(e)
        return response


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runtime-config", required=True)
    args = ap.parse_args()
    runtime = json.loads(Path(args.runtime_config).read_text())
    cyber.init()
    service = Service(runtime)
    print("[launcher-plugin] backend ready, hosts=%d" % len(service.hosts),
          flush=True)
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
