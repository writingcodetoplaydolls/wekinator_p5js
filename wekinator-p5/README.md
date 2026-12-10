# Wekinator for p5.js

A browser reimplementation of [Rebecca Fiebrink's Wekinator](http://www.wekinator.org/) for the p5.js
editor. It keeps the part that made the original useful: **input sketches**, the **Wekinator hub**, and
**output sketches** are separate programs that only share a message bus, so any input can drive any
output and you can swap either side without touching the other.

```
 input sketch  ──/wek/inputs──▶  Wekinator hub  ──/wek/outputs──▶  output sketch
 (mouse, knobs,                  record → train → run                (three.js, p5,
  sensors, …)                    kNN · NN · linear · poly · DTW       Web Audio, …)
```

The addresses are the ones Wekinator 2.x used over OSC, so the mental model and the control API carry
over, and a small bridge turns the bus into real UDP OSC for Processing / Max / SuperCollider sketches.

## Try it

For a first class there is a stripped-down version in `starter/`: the mouse as the only input, a
two-output hub, three ChucK programs of about ten lines each, all on one page, with a worksheet in
`starter/README.md`. `starter-2/` is the next step: a hub with three continuous outputs and a
class, the torus or shapes sketch running beside a ChucK chord pad, arpeggio or bell chord.

* `demo/` is a page that hosts the hub with an input and an output sketch beside it, each swappable.
* `sketches/` are stand-alone p5 editor sketches. Open the hub in one tab and any input + output in
  other tabs; they find each other over a `BroadcastChannel` (same browser, same origin, which the
  p5 editor's preview frames share).
* `sketches/all-in-one/` runs an input sketch, the hub and an output sketch in one page with p5
  instance mode, if you'd rather have a single tab.

### In the p5.js web editor

Each sketch folder is self-contained (run `./build.sh` after editing `lib/` to re-copy the library files).
Create a new sketch, upload the folder's `index.html`, `sketch.js` and `wekinator-bus.js`
(plus `wekinator.js` for the hub). That's it: no server, no install.

## Writing your own sketches

**Input sketch** — send a feature vector whenever you have one (throttled to 60/s by default):

```js
let wekIn;
function setup() { createCanvas(400, 400); wekIn = new WekInput({ names: ['x', 'y'] }); }
function draw()  { wekIn.send([mouseX / width, mouseY / height]); }
```

**Output sketch** — read the latest outputs, or subscribe:

```js
const wekOut = new WekOutput({ names: ['hue', 'size'], smoothing: 0.5 });
function draw() {
  fill(wekOut.get(0, 0.5) * 360, 80, 100);
  circle(200, 200, 50 + wekOut.get(1) * 200);
}
wekOut.onGesture((cls, distance) => { /* DTW hub matched gesture cls */ });
```

Names are announced to the hub, which labels its meters and sliders with them. If an input sketch
sends a different number of features than the hub expects, the hub re-shapes itself (and clears its
examples, since they no longer apply).

**Hub** — your own Wekinator window, as a p5 sketch or any page:

```js
const wek = new Wekinator({
  inputs: 2,
  outputs: [
    { name: 'hue',   type: 'regression', min: 0, max: 1, model: 'nn' },     // nn | linear | poly | knnreg
    { name: 'shape', type: 'classification', classes: 4, model: 'knn' },     // knn | nnc | nb
  ],
  smoothing: 0,                 // 0..1, optional output smoothing (not in the original)
  // bus: { websocket: 'ws://localhost:8025' }   // also talk real OSC through bridge/osc-bridge.js
});
new WekinatorGUI(wek);          // record / train / run panel with per-output learner menus
```

A DTW gesture project: `new Wekinator({ inputs: 2, dtw: true, gestures: 4 })`. Hold a gesture button
(or keys 1–9) while performing, or let the input sketch segment gestures with the `startGesture [class]`
/ `endGesture` control messages, as `sketches/inputs/gestures` does.

### Programmatic / remote control

Everything the GUI does is a method and a control message (`/wekinator/control/<cmd>`), so an input
sketch can drive the hub, as in Wekinator's OSC control API:

| command | effect |
|---|---|
| `startRecording` / `stopRecording` | each incoming input vector becomes an example with the current target outputs |
| `outputs f…` | set the target output values for recording |
| `train` | train every enabled output's model |
| `startRunning` / `stopRunning` | compute and broadcast `/wek/outputs` on every input |
| `setInputNames s…` / `setOutputNames s…` | label (and re-shape) the hub |
| `deleteLastRecording` / `deleteAllExamples` | manage examples |
| `enableModelRunning i…` / `disableModelRunning i…` | per-output on/off |
| `selectInputsForOutput i j…` | train output *i* on inputs *j…* only |
| `startDtwRecording i` / `stopDtwRecording` / `startGesture [i]` / `endGesture` / `setDtwThreshold f` | DTW projects |
| `randomize` | random target outputs |

The hub also broadcasts `/wekinator/status` twice a second (state, example count, trained, input and
output specs) so sketches can show what the hub is doing.

### Learners

Classification: k-nearest neighbour (Wekinator's default, k=1), Gaussian naive Bayes, neural-network
classifier (softmax). Regression: neural network (one hidden layer sized to the inputs, Adam), linear,
polynomial (degree 2), k-NN regression. Gestures: dynamic time warping with resampled templates and a
Sakoe–Chiba band, continuous sliding-window matching or explicit segmentation.
Inputs are z-scored before training; regression targets are standardized. Models are plain JS,
train synchronously in milliseconds for the few hundred examples a Wekinator session typically has,
and serialize to JSON (`JSON.stringify(wek)` / `wek.fromJSON(...)`, or Save / Load in the GUI).

Not carried over from the original: AdaBoost, decision trees, SVM, decision stumps, and the
Wekinator Input Helper for feature extraction.

#### RapidLib (optional)

[RapidLib](https://github.com/mzed/RapidLib) is Michael Zbyszynski's C++ library "inspired by
Wekinator" (BSD-3) and the engine inside [InteractML](https://github.com/Interactml/iml-ue4) for
Unreal. Its Emscripten build is vendored as `lib/vendor/rapidlib.js` (2 MB) and loaded by the hub,
demo and all-in-one pages; in your own p5 editor sketch add

```html
<script>var RapidLib = {};</script>
<script src="https://cdn.jsdelivr.net/npm/rapidlib@1.2.0/RapidLib.js"></script>
```

before `wekinator.js`. The hub then offers **RapidLib neural net** (`rlnn`, an MLP) for continuous
outputs, **RapidLib k-NN** (`rlknn`) for classes, and a **DTW engine** switch in the gesture section
(`new Wekinator({ dtw: true, dtwEngine: 'rapidlib' })`, or `wek.setDtwEngine('rapidlib')` keeping
your templates). Useful when a class wants numbers that match InteractML or wants to compare two
implementations of the same algorithm side by side. The JS build cannot export weights, so a saved
project stores the examples and retrains on load (milliseconds). Without the script tag nothing
changes: the options simply don't appear.

## MIDI

* `sketches/inputs/midi` turns MIDI into features: note, velocity, pitch bend and a configurable list
  of CCs (edit `CCS` at the top). Real devices come in through Web MIDI (Chrome / Edge; the page asks
  for permission); the on-screen keyboard, CC sliders and computer keys work everywhere, so it is
  playable with no hardware.
* `sketches/outputs/midi` sends Wekinator's outputs out: continuous outputs become control changes
  (`CCS` maps output *i* to a CC number), a classification output or a DTW gesture becomes a note from
  `SCALE`. Pick an output port (a virtual port such as macOS IAC or loopMIDI reaches a DAW); with no
  port it still shows a monitor of what would be sent.

Web MIDI is not available inside sandboxed frames such as the hosted demo, so there the two sketches
run in virtual / monitor mode. In the p5 editor, open the sketch in its own tab if the preview frame
refuses the permission.

## ChucK composer

`sketches/outputs/chuck` is a ChucK editor whose program is driven by Wekinator. It runs ChucK in the
browser through [WebChucK](https://chuck.stanford.edu/webchuck/) and writes the outputs into globals
your code declares:

```chuck
global float wek0; global float wek1; global float wek2;   // continuous outputs, scaled 0..1
global float wek[8];                                        // or all of them as an array
global int   wekClass;                                      // a class output, or the last DTW gesture
global Event wekGesture;                                    // broadcast when a DTW gesture is recognised
```

Presets: a filtered drone, an arpeggiator whose scale is chosen by a class output, a grain texture,
gesture-triggered drums, a theremin (for a distance sensor), a blown clarinet model whose breath is a
pressure sensor, a struck modal bar that fires on contact-mic onsets, a chord pad for a gamepad, a
16-step drum machine and FM bells. Click **Start audio** (browsers need a click), edit, **Run code**.
The WebChucK engine (`webchuck.js`, `webchuck.wasm`, about 5 MB) is bundled in `webchuck/` so the
sketch works where chuck.stanford.edu is not reachable; delete that folder to load it from there.
`native/wek_osc_player.ck` is the same drone for native ChucK, reading `/wek/outputs` over OSC via
the bridge, in the style of the original Wekinator's ChucK examples.

## Controllers and sensors

Three input sketches cover hardware beyond the mouse and MIDI. All three work with nothing plugged
in (an on-screen pad, simulated sensors, synthetic taps), so a class can build the mapping first and
add the hardware later.

* `sketches/inputs/gamepad`: any controller the browser's Gamepad API sees (Xbox, PlayStation, Switch
  Pro, generic USB), 10 features: two sticks, two analogue triggers, four face buttons. Press a button
  on the pad once so the page may read it. Keys WASD / IJKL / Q E / 1–4 drive the on-screen pad.
* `sketches/inputs/serial`: sensors on a microcontroller over USB with Web Serial (Chrome, Edge,
  Opera; HTTPS or localhost; the sketch in its own tab, not an iframe). The board prints one line per
  reading, numbers separated by commas; an optional `# names: distance,pressure` line names the
  channels. Each channel is auto-scaled to 0–1 from the smallest and largest values seen, so an
  ultrasonic or time-of-flight distance sensor (cm), an FSR or load cell (0–1023), a bend sensor, a
  light sensor, a potentiometer or a micro:bit's accelerometer all work unchanged. The page shows an
  Arduino sketch for an HC-SR04 distance sensor plus an FSR on A0 and a spare analogue pin.
  Firefox and Safari have no Web Serial: use Chrome, or run `node bridge/osc-bridge.js` and send
  `/wek/inputs` from a tiny serial-to-OSC script instead.
* `sketches/inputs/contact-mic`: a piezo disc into the mic or line input, 4 features: level, onset,
  brightness (zero-crossing rate: fingernail vs palm, metal vs wood), ring (how long the surface keeps
  vibrating). The browser's echo cancellation, noise suppression and automatic gain are off, there is a
  gain control (piezos are quiet without a preamp) and a 40 Hz high-pass. "Hold peak" freezes the
  features for 120 ms after each hit, so a classifier in the hub learns the hit rather than its decay:
  record a few taps on each object with its class selected, train, and the "struck surface" ChucK
  preset or the shapes output answers each tap.

Pen pressure from a stylus or a Force Touch trackpad is also available in the browser as
`PointerEvent.pressure`; the mouse input sketch is the place to add it as a third feature.

## Quantum: literal, not metaphorical

Three pieces where the quantum mechanics is the actual mathematics, not a figure of speech.

* `sketches/outputs/quantum` simulates two qubits (a 4-amplitude state vector in plain JS). Outputs set
  Alice's and Bob's measurement angles and the entangling strength; the sketch computes the CHSH
  value exactly from the amplitudes and shows it against the local-realist bound 2 and Tsirelson's
  2√2, next to Bell's classic local model (the triangle wave) for the same settings. "Sonify shots"
  samples a measurement six times a second, Alice left, Bob right, so you hear the correlations.
  Every learner in this repo is a local hidden-variable model by construction (its outputs are
  functions of a shared input), so nothing the hub produces can cross 2; the simulated pair does.
* `sketches/outputs/guppy/wek_chsh_guppy.py` runs the same experiment on Quantinuum's
  [Guppy](https://github.com/CQCL/guppylang) stack: a Guppy program compiled once for the Selene
  emulator, with Wekinator's outputs arriving over OSC through the bridge as the run-time angles,
  and the shot-estimated S sent back to the browser (shown on the quantum sketch). Four runs of 100
  shots take tens of milliseconds after a sub-second compile, so it follows your gestures live. The
  same program targets Quantinuum hardware by swapping the backend.
* `sketches/inputs/spectrum` is an audio input (loudness, centroid, flux, pitch) whose window-size
  selector is the uncertainty relation: Δt = N/sr, Δf = sr/N, Δt·Δf = 1. It is the same inequality
  as position–momentum because both are Fourier pairs.

The hub preset "Bell test" names three outputs for the quantum sketch.

## Magenta MusicVAE output

`sketches/outputs/magenta` turns four regression outputs into a 2-bar drum or melody loop with
Google's MusicVAE (Magenta.js, Apache-2.0). The first two outputs move a point on a pad whose four
corners are random vectors in the model's 256-dimensional latent space; the decoder renders the
bilinear blend (rescaled to unit variance so it stays in-distribution). Output 3 is sampling
temperature, output 4 tempo (60–180 bpm). The loop re-decodes whenever the latent moves, and the new
loop takes over at the next bar boundary, so a gesture steers the music the way FaderNets or
Music2Latent demos do, but with *your* mapping from the hub. **New anchors** reseeds the corners;
**MIDI out** sends the notes to the first Web MIDI output (drums on channel 10) where the browser
allows it. Audio needs one click on **Start audio**.

What it costs: TensorFlow.js (1.2 MB), Tone.js (0.35 MB) and Magenta (0.4 MB) from jsdelivr, plus an
18 MB checkpoint per model, fetched once and cached by the browser. The sketch tries Google's bucket
first and then `ckpt/` next to the sketch (both checkpoints are included there, 35 MB, for hosts
that block outside fetches such as the artifact sandbox). Decoding a loop takes about 0.5 s with WebGL
and the first decode a few seconds while shaders compile. If neither source loads, a procedural
decoder reads the same latent as a pattern so the mapping can still be rehearsed; the HUD says which
decoder is running. Use the `MusicVAE pad · 4 outputs` hub preset in the demo.

A p5 note: in global mode p5 owns names such as `loop`, `dist`, `loadModel`, `key`; a sketch that
declares its own function with one of those names gets p5's instead. Pick other names.

## RAVE output (neural audio decoder)

`sketches/outputs/rave` decodes a latent trajectory to sound in real time with
[RAVE](https://github.com/acids-ircam/RAVE) (IRCAM, Antoine Caillon). Each hub output steers one latent
dimension, so a regression hub with 4–16 outputs becomes a gesture-to-timbre instrument: record a pose
for each sound you like and move between them. The model runs as ONNX in a Web Worker
(onnxruntime-web, WebAssembly, vendored under `ort/`, 15 MB) and an AudioWorklet plays the decoded blocks
from a ring buffer. The HUD reports decode time against real time, queue length and underruns.

Out of the box it loads `models/harmonic.onnx`, a tiny hand-built additive synth that has the same
input/output contract as a RAVE decoder (latent `[1, L, T]` → audio `[1, 1, T·ratio]`), so the mapping
can be built and rehearsed with no download. It is not a trained model. To use a real RAVE:

```
pip install acids-rave onnx onnxruntime        # on a machine with your training run
python tools/rave_decoder_to_onnx.py --run /path/to/run --fidelity 0.95
```

This writes `run_decoder.onnx` + `run_decoder.json` (latent size, samples per frame, sample rate, latent
range). Pick both files in the sketch's file input, or copy them into `models/` and add an `<option>`.
The export keeps the PCA-truncated latent the `.ts` export uses, filling the remaining components with
noise inside the graph, and swaps cached convolutions for plain ones, so block edges can show small
discontinuities on non-causal models (`--causal` models export cleanest). The script is written against
RAVE 2.3's export code and has only been run here on an untrained model; see the notes in the file.
Speed: a `v2_small` decoder exported this way (3.8 M parameters, 14 MB) ran at 6–11× real time on one
WebAssembly thread on a 2.1 GHz server core in headless Chromium, so laptops are comfortable; a full `v2`
decoder is several times larger and was not measured. The HUD shows the live figure.
Pretrained IRCAM models are distributed as `.ts` (TorchScript), which this script cannot read: you need
the training run, or ask the model's author for an ONNX export.

## Hosting it yourself

Everything is static files. `sh build.sh` copies the library into each sketch folder and assembles `dist/`;
put the contents of `dist/` on any web server and open `index.html`. Needs HTTPS (or localhost) for Web MIDI,
AudioWorklet and the microphone; `.wasm` must be served as `application/wasm` (every common host does).
The Magenta sketch fetches its checkpoints from Google's bucket, so nothing large is needed on your server
unless you run `sh tools/fetch-checkpoints.sh` first for local copies. For GitHub Pages, push to `main`
with Pages set to "GitHub Actions": `.github/workflows/pages.yml` runs the tests, builds and deploys.
To work locally: `npm run serve` (or any static server on `dist/`).

## Talking to Processing, Max, SuperCollider, openFrameworks…

```
cd bridge && npm install && node osc-bridge.js
```

listens for OSC on UDP 6448, sends OSC to 127.0.0.1:12000 (Wekinator's defaults), and bridges both to
`ws://localhost:8025`. Give the browser side `websocket: 'ws://localhost:8025'` in its bus options.
Existing Wekinator example sketches then work unchanged against a hub running in your browser, or a
browser input sketch can feed the original Java Wekinator.

## Layout

```
lib/wekinator-bus.js      transport: BroadcastChannel + iframe postMessage + optional WebSocket, WekInput / WekOutput helpers
lib/wekinator.js          learners (+ optional RapidLib wrappers), hub state machine, JSON format, WekinatorGUI
lib/vendor/rapidlib.js    RapidLib 1.2.0 (BSD-3), loaded by the hub pages
sketches/hub              the hub as a p5 editor sketch
sketches/inputs/*         mouse · knobs · gesture pad · MIDI in · audio spectrum · gamepad · serial sensors · contact mic
sketches/outputs/*        three.js torus knot · p5 particles · Web Audio synth · classifier shapes · MIDI out · ChucK composer · quantum Bell test · Magenta MusicVAE · RAVE decoder
sketches/outputs/guppy    Python: the Bell test on Quantinuum's Guppy / Selene, driven over OSC
tools/                    rave_decoder_to_onnx.py (RAVE → ONNX), make_standin_decoder.py (the built-in harmonic model), make-landing.py (GitHub Pages landing page)
sketches/all-in-one       one page, instance mode
demo/                     hosted demo page (hub + swappable input/output frames)
starter/                  the smallest version for a first class: mouse input, 2-output hub, three short ChucK outputs (see starter/README.md)
starter-2/                second practice version: mouse, hub with 3 continuous + 1 class output, torus/shapes beside ChucK chords, arpeggio, bells
bridge/osc-bridge.js      WebSocket <-> UDP OSC
test/                     node test/test.js (learners + hub) · node test/bridge.test.js (OSC) · node test/e2e.js (browser, see file header)
.github/workflows/        GitHub Pages deploy (build.sh → dist/)
build.sh                  copies lib into each sketch folder and assembles dist/
```

Libraries load from `cdn.jsdelivr.net/npm` (p5 1.11.3, three 0.160.0, tfjs 2.8.6, tone 14.9.17, @magenta/music 1.23.1); swap in any other host in the
`index.html` files if you prefer.
