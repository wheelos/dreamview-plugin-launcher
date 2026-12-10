#!/usr/bin/env bash
# ****************************************************************************
# Copyright 2026 The WheelOS Team. All Rights Reserved.
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#     http://www.apache.org/licenses/LICENSE-2.0
# ****************************************************************************
#
# Build the plugin frontend and assemble a RELEASE source tarball for Bazel
# http_archive. The frontend is compiled HERE (CI) once, so consumers never run
# npm: the tarball carries the prebuilt frontend/dist plus the backend source
# and Bazel wiring. dist is never committed to git; it only exists in this
# release artifact.
#
# Usage: bash scripts/make_release.sh
# Output: dreamview-plugin-launcher-<version>.tar.gz (+ its sha256) in the repo
# root. The tarball has a fixed top-level dir "dreamview-plugin-launcher" so
# http_archive can use a stable strip_prefix across versions.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
VERSION="$(python3 -c "import json; print(json.load(open('plugin.json'))['version'])")"
INNER="dreamview-plugin-launcher"
OUT="$ROOT/${INNER}-${VERSION}.tar.gz"

echo "==> building frontend (standalone, no Dreamview host needed)"
( cd frontend && npm ci --no-audit --no-fund && npm run build )

echo "==> staging release contents"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/$INNER"
cp plugin.json BUILD REPO.bazel README.md "$STAGE/$INNER/"
cp -a backend "$STAGE/$INNER/"
find "$STAGE/$INNER/backend" -type d -name __pycache__ -prune -exec rm -rf {} +
find "$STAGE/$INNER/backend" -type f -name '*.pyc' -delete
mkdir -p "$STAGE/$INNER/frontend"
cp -a frontend/dist frontend/assets "$STAGE/$INNER/frontend/"
cp -a frontend/src frontend/build.js frontend/package.json "$STAGE/$INNER/frontend/"
[[ -f frontend/package-lock.json ]] && cp frontend/package-lock.json "$STAGE/$INNER/frontend/"
mkdir -p "$STAGE/$INNER/conf"
cp conf/plugin_config.example.json "$STAGE/$INNER/conf/"
# Never ship the deployment-local plugin config.
rm -f "$STAGE/$INNER/conf/plugin_config.json"

echo "==> packaging $OUT"
tar -czf "$OUT" -C "$STAGE" "$INNER"
echo "release: $OUT"
sha256sum "$OUT"
