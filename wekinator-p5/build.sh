#!/usr/bin/env sh
# Copies lib/*.js into every sketch folder (each must be self-contained for the p5 web editor).
set -e
cd "$(dirname "$0")"
for d in sketches/hub sketches/all-in-one demo; do cp lib/wekinator-bus.js lib/wekinator.js lib/vendor/rapidlib.js "$d/"; done
for d in sketches/inputs/* sketches/outputs/* starter/inputs/* starter/outputs/*; do cp lib/wekinator-bus.js "$d/"; done
cp lib/wekinator-bus.js lib/wekinator.js starter/ && cp lib/wekinator-bus.js lib/wekinator.js starter/hub/
echo "libs copied"
rm -rf dist && mkdir -p dist && cp demo/index.html lib/wekinator-bus.js lib/wekinator.js lib/vendor/rapidlib.js dist/ && cp -r sketches dist/sketches && cp -r starter dist/starter
echo "dist assembled"
