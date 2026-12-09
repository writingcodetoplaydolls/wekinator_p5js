# Guppy output program

Wekinator in the browser choosing the settings of a Bell test that runs on Quantinuum's Selene
emulator through [Guppy](https://github.com/CQCL/guppylang). Python 3.12+.

```
pip install -r requirements.txt
node ../../../bridge/osc-bridge.js         # browser bus <-> UDP OSC
python wek_chsh_guppy.py                   # listens on 12000, replies on 6448
```

In the browser, give the hub `bus: { websocket: 'ws://localhost:8025' }` (or the demo page's
hub preset), open the quantum output sketch, and its "Selene emulator" line shows the shot-estimated
S from Guppy next to the exact state-vector value.

`python wek_chsh_guppy.py --selftest` runs the optimal settings once and prints S.
