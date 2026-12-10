package(default_visibility = ["//visibility:public"])

exports_files(["plugin.json"])

# Manifest + static assets + launcher scripts shipped with the plugin.
filegroup(
    name = "plugin_files",
    srcs = ["plugin.json", "README.md"] + glob(["frontend/assets/**"]) +
           glob(["backend/bin/**"]) + glob(["conf/**"]),
)

# npm-produced frontend bundle (built locally or by CI; never committed).
filegroup(
    name = "frontend_dist",
    srcs = glob(["frontend/dist/**"]),
)

# Frontend sources, for a future rules_js build.
filegroup(
    name = "frontend_srcs",
    srcs = glob(["frontend/src/**"]) + [
        "frontend/build.js",
        "frontend/package.json",
    ],
)

# Backend: aggregates per-host supervisor status; started by the Dreamview
# plugin runtime via backend/bin/launcher_plugin.
filegroup(
    name = "backend_srcs",
    srcs = glob(["backend/service/**"], exclude = ["backend/**/__pycache__/**"]),
)
