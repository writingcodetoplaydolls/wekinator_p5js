#!/usr/bin/env sh
# Downloads the two MusicVAE checkpoints (Apache-2.0, ~18 MB each) next to the Magenta sketch, for hosts that
# cannot reach storage.googleapis.com from the page (the Claude artifact sandbox) or for offline classes.
# Shards are renamed *.wasm because some static hosts only serve known extensions; weights_manifest.json is
# rewritten to match. The sketch tries Google's bucket first and this folder second.
set -e
cd "$(dirname "$0")/../sketches/outputs/magenta/ckpt"
for ck in drums_2bar_lokl_small mel_2bar_small; do
  mkdir -p "$ck"; B="https://storage.googleapis.com/magentadata/js/checkpoints/music_vae/$ck"
  curl -sSL -o "$ck/config.json" "$B/config.json"
  curl -sSL -o "$ck/weights_manifest.json" "$B/weights_manifest.json"
  for i in 1 2 3 4 5; do curl -sSL -o "$ck/group1-shard${i}of5.wasm" "$B/group1-shard${i}of5"; done
  sed -i.bak 's/"group1-shard\([0-9]\)of5"/"group1-shard\1of5.wasm"/g' "$ck/weights_manifest.json" && rm -f "$ck/weights_manifest.json.bak"
  echo "fetched $ck"
done
