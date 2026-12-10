#!/usr/bin/env python3
"""Builds the GitHub Pages landing page (repo-root index.html) from demo/index.html.
Usage: python3 tools/make-landing.py [prefix] [out]   default prefix 'wekinator-p5/', out 'landing/index.html'.
The prefix is the folder, relative to the landing page, that holds lib/ and sketches/ (empty string if they sit beside it)."""
import re, sys, os
P = sys.argv[1] if len(sys.argv) > 1 else 'wekinator-p5/'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'landing/index.html'
root = os.path.join(os.path.dirname(__file__), '..')
s = open(os.path.join(root, 'demo/index.html')).read()
s = s.replace('<script>var RapidLib = {};</script><script src="rapidlib.js"></script><script src="wekinator-bus.js"></script>\n<script src="wekinator.js"></script>',
              f'<script>var RapidLib = {{}};</script><script src="{P}lib/vendor/rapidlib.js"></script><script src="{P}lib/wekinator-bus.js"></script>\n<script src="{P}lib/wekinator.js"></script>')
s = s.replace("src: 'sketches/", f"src: '{P}sketches/")
s = re.sub(r'<meta name="claude:search"[^>]*>\n', '', s)
s = s.replace('<title>', '<meta name="description" content="Wekinator for p5.js: interactive machine learning in the browser. Input sketches, a trainable hub, output sketches (three.js, Web Audio, MIDI, ChucK, Magenta MusicVAE, RAVE, a quantum Bell test).">\n<title>', 1)
s = s.replace('</style>', """
  .hero{padding:40px 20px 18px;max-width:1100px}
  .hero h1{font-size:34px;margin:0 0 8px;letter-spacing:-.02em}
  .hero p.lead{font-size:16px;color:var(--dim);margin:0 0 16px;max-width:760px}
  .hero .btns{display:flex;gap:10px;flex-wrap:wrap}
  .btn{display:inline-block;padding:9px 16px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:var(--fg);text-decoration:none;font-weight:600}
  .btn.primary{background:var(--acc);color:#0b1016;border-color:var(--acc)}
  .btn:hover{filter:brightness(1.12)}
  .gallery{padding:8px 20px 28px;max-width:1100px}
  .gallery h2{font-size:18px;margin:18px 0 8px}
  .cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
  .card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:6px}
  .card b{font-size:14px}.card span{color:var(--dim);font-size:12px;flex:1}
  .card a{color:var(--acc);text-decoration:none;font-size:13px}.card a:hover{text-decoration:underline}
  header{padding-top:24px;border-top:1px solid var(--line);margin-top:8px}
</style>""", 1)
hero = f"""<section class="hero">
  <h1>Wekinator for p5.js</h1>
  <p class="lead">Interactive machine learning in the browser, after Rebecca Fiebrink's Wekinator: an <b>input sketch</b> sends features, the <b>hub</b> learns a mapping from a few recorded examples, an <b>output sketch</b> turns the result into graphics, sound, MIDI, a ChucK program, a Magenta drum loop, a RAVE voice or a Bell test. Any input works with any output. Nothing to install: it runs here, and each sketch also runs in the p5.js web editor.</p>
  <div class="btns">
    <a class="btn primary" href="#demo">Try it below</a>
    <a class="btn" href="{P}starter/index.html">Starter 1: mouse + 3 ChucK sounds</a>
    <a class="btn" href="{P}starter-2/index.html">Starter 2: + torus, shapes, chords</a>
    <a class="btn" href="{P}sketches/hub/index.html" target="_blank" rel="noopener">Open the hub in a tab</a>
    <a class="btn" href="https://github.com/writingcodetoplaydolls/wekinator_p5js#readme" target="_blank" rel="noopener">Read the guide</a>
    <a class="btn" href="https://github.com/writingcodetoplaydolls/wekinator_p5js" target="_blank" rel="noopener">Source on GitHub</a>
  </div>
</section>
"""
s = s.replace('<body>\n<header>', '<body>\n' + hero + '<header id="demo">', 1)
inputs = [('mouse','Mouse','x and y of the pointer, 2 features'),('knobs','Knobs','4 virtual knobs, stands in for a sensor box'),('gestures','Gesture pad','draw gestures for the DTW hub'),('spectrum','Audio spectrum','loudness, centroid, flux, pitch from the microphone'),('midi','MIDI in','note, velocity, bend and 4 CCs from a controller'),
          ('gamepad','Game controller','sticks, triggers and buttons via the Gamepad API; on-screen pad without one'),('serial','Serial sensors','Arduino / micro:bit over USB: distance, pressure, bend, light… auto-scaled'),('contact-mic','Contact mic','level, onset, brightness, ring from a piezo; peak hold for hit classifiers')]
outputs = [('three-torus','three.js torus','hue, spin and twist of a torus knot'),('particles','Particles','a p5 swarm: hue, speed, spread'),('synth','Synth','Web Audio: pitch, filter, vibrato'),('shapes','Shapes','a classifier or gesture picks a shape'),('midi','MIDI out','continuous outputs become CCs, classes become notes'),('chuck','ChucK composer','ten presets: drone, theremin, blown pipe, struck surface, chord pad, sequencer, FM bells…'),('quantum','Quantum Bell test','two simulated qubits, a live CHSH meter'),('magenta','Magenta MusicVAE','outputs steer a latent pad, a 2-bar loop is decoded'),('rave','RAVE decoder','each output steers a latent of a neural audio model')]
def cards(kind, items):
    return '\n'.join(f'    <div class="card"><b>{t}</b><span>{d}</span><a href="{P}sketches/{kind}/{k}/index.html" target="_blank" rel="noopener">open in a tab ↗</a></div>' for k,t,d in items)
gallery = f"""<section class="gallery">
  <h2>Input sketches</h2>
  <div class="cards">
{cards('inputs', inputs)}
  </div>
  <h2>Output sketches</h2>
  <div class="cards">
{cards('outputs', outputs)}
    <div class="card"><b>Hub</b><span>the learner: record, train, run; open it in one tab and any input and output in others</span><a href="{P}sketches/hub/index.html" target="_blank" rel="noopener">open in a tab ↗</a></div>
    <div class="card"><b>Starter</b><span>for a first session: the mouse, a two-output hub and three short ChucK programs on one page</span><a href="{P}starter/index.html">open ↗</a></div>
    <div class="card"><b>Starter 2</b><span>the mouse, a hub with three continuous outputs and a class, and two outputs at once: torus or shapes beside ChucK chords, arpeggio or bells</span><a href="{P}starter-2/index.html">open ↗</a></div>
    <div class="card"><b>All in one</b><span>input, hub and output in a single page</span><a href="{P}sketches/all-in-one/index.html" target="_blank" rel="noopener">open in a tab ↗</a></div>
  </div>
  <p class="note" style="padding:12px 0 0">To use a sketch in the p5.js web editor, create a sketch and upload that folder's <code>index.html</code>, <code>sketch.js</code> and <code>wekinator-bus.js</code> (plus <code>wekinator.js</code> and <code>rapidlib.js</code> for the hub). Open the hub in one tab and an input and an output in others; they find each other automatically. Web Serial, Web MIDI and the Gamepad API need the sketch in its own tab, not the editor's preview frame.</p>
</section>
"""
s = s.replace('<p class="note">', gallery + '<p class="note">', 1)
os.makedirs(os.path.dirname(os.path.join(root, OUT)), exist_ok=True)
open(os.path.join(root, OUT), 'w').write(s)
print('wrote', OUT, len(s), 'bytes')
