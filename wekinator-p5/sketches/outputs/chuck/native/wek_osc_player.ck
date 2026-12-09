// Native ChucK output program, in the style of the original Wekinator examples.
// Receives Wekinator's outputs over OSC (through bridge/osc-bridge.js, which sends to UDP 12000)
// and plays the same drone as the browser preset. Run with:  chuck wek_osc_player.ck
OscIn oin; OscMsg msg; 12000 => oin.port;
oin.addAddress("/wek/outputs, f f f");

SawOsc a => LPF f => NRev r => dac; SawOsc b => f; SawOsc c => f;
0.18 => a.gain => b.gain => c.gain; 0.08 => r.mix; 4 => f.Q;
0.5 => float wek0; 0.5 => float wek1; 0.0 => float wek2;

fun void listen() {
    while (true) {
        oin => now;
        while (oin.recv(msg)) { msg.getFloat(0) => wek0; msg.getFloat(1) => wek1; msg.getFloat(2) => wek2; }
    }
}
spork ~ listen();

while (true) {
    55.0 * Math.pow(2.0, wek0 * 3.0) => float base;
    base => a.freq; base * (1.0 + 0.012 * wek2) => b.freq; base * 0.5 * (1.0 - 0.009 * wek2) => c.freq;
    200.0 * Math.pow(2.0, wek1 * 5.0) => f.freq;
    10::ms => now;
}
