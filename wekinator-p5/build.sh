#!/usr/bin/env sh
# Copies lib/*.js into every sketch folder (each must be self-contained for the p5 web editor).
set -e
cd "$(dirname "$0")"
for d in sketches/hub sketches/all-in-one demo; do cp lib/wekinator-bus.js lib/wekinator.js lib/vendor/rapidlib.js "$d/"; done
for d in sketches/inputs/* sketches/outputs/* starter/inputs/* starter/outputs/* starter-2/inputs/* starter-2/outputs/*; do cp lib/wekinator-bus.js "$d/"; done
for d in starter starter/hub starter-2 starter-2/hub; do cp lib/wekinator-bus.js lib/wekinator.js "$d/"; done
echo "libs copied"
rm -rf dist && mkdir -p dist && cp demo/index.html lib/wekinator-bus.js lib/wekinator.js lib/vendor/rapidlib.js dist/ && cp -r sketches dist/sketches && cp -r starter dist/starter && cp -r starter-2 dist/starter-2
echo "dist assembled"
