# Third-party software and models

Code in `lib/`, `sketches/`, `demo/`, `bridge/`, `tools/` and `test/` is MIT (see LICENSE). It bundles or
loads the following; their licenses apply to those parts.

| What | Where | License |
|---|---|---|
| Wekinator (design, OSC addresses) by Rebecca Fiebrink | re-implemented, not copied | — (http://www.wekinator.org) |
| p5.js 1.11.3 | CDN (jsdelivr) | LGPL-2.1 |
| three.js 0.160.0 | CDN | MIT |
| RapidLib 1.2.0, Michael Zbyszynski / Goldsmiths EAVI | `lib/vendor/rapidlib.js` (copied into hub pages) | BSD-3-Clause |
| WebChucK (ChucK by Ge Wang et al.) | `sketches/outputs/chuck/webchuck/` | MIT / GPL-2.0 (ChucK core), see files there |
| TensorFlow.js 2.8.6, Tone.js 14.9.17, @magenta/music 1.23.1 | CDN | Apache-2.0 / MIT / Apache-2.0 |
| MusicVAE checkpoints `drums_2bar_lokl_small`, `mel_2bar_small` (Google Magenta) | fetched from storage.googleapis.com; optional local copy via `tools/fetch-checkpoints.sh` | Apache-2.0 |
| onnxruntime-web 1.31.1 | `sketches/outputs/rave/ort/` | MIT |
| RAVE (IRCAM, Antoine Caillon) | not bundled; `tools/rave_decoder_to_onnx.py` exports your own models | MIT (RAVE code); model licenses vary |
| Guppy / Selene (Quantinuum) | not bundled; `sketches/outputs/guppy/` is a Python client | Apache-2.0 |
