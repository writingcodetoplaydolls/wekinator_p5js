MusicVAE checkpoints drums_2bar_lokl_small and mel_2bar_small from the Magenta project (Google), Apache-2.0.
Source: https://storage.googleapis.com/magentadata/js/checkpoints/music_vae/
Kept here so the sketch works where that host is unreachable (e.g. the artifact sandbox).

Shard files are renamed *.wasm only so that static hosts that serve by extension (the artifact sandbox) will deliver them; they are plain TensorFlow.js weight shards, not WebAssembly. weights_manifest.json was edited to match.
