#!/usr/bin/env python3
"""
Output program for Wekinator on Quantinuum's Guppy / Selene stack.

Receives /wek/outputs over OSC (UDP 12000, where bridge/osc-bridge.js sends the browser hub's outputs),
runs a CHSH Bell experiment on the Selene emulator with Wekinator choosing the settings, and sends the
shot-estimated result back as /wek/guppy [S, E00, E01, E10, E11] (UDP 6448, which the bridge forwards
to the browser; the quantum output sketch shows it next to its exact value).

    output-1 -> Alice's angle a0 (0..1 => 0..180 degrees), a1 = a0 + 45 degrees
    output-2 -> Bob's angle   b0 (22.5 degrees + 0..180),  b1 = b0 + 45 degrees
    output-3 -> entangling strength s (0 product state .. 1 Bell state)

    pip install guppylang        (Python >= 3.12)
    node bridge/osc-bridge.js    (in another terminal)
    python wek_chsh_guppy.py [--shots 100] [--rate 5] [--listen 12000] [--send 127.0.0.1:6448]

The Guppy program is compiled once; each Wekinator update then costs four emulator runs of `shots`
shots, tens of milliseconds on a laptop. Swap `.emulator(...)` for a Quantinuum hardware backend and
the same program runs on an ion-trap machine, with the browser hub still choosing the angles.
"""
import argparse, math, socket, struct, sys, time, threading

PI = 3.141592653589793

# ---------------------------------------------------------------- OSC (no dependencies)
def osc_encode(addr, args):
    def pad(b): return b + b"\0" * ((4 - len(b) % 4) % 4)
    tags, body = ",", b""
    for a in args:
        if isinstance(a, bool): tags += "T" if a else "F"
        elif isinstance(a, int): tags += "i"; body += struct.pack(">i", a)
        elif isinstance(a, float): tags += "f"; body += struct.pack(">f", a)
        else: tags += "s"; body += pad(str(a).encode() + b"\0")
    return pad(addr.encode() + b"\0") + pad(tags.encode() + b"\0") + body

def osc_decode(data):
    def read_str(buf, off):
        end = buf.index(b"\0", off); s = buf[off:end].decode(); return s, (end + 4) & ~3
    addr, off = read_str(data, 0)
    if addr == "#bundle":
        msgs, off = [], 16
        while off < len(data):
            n = struct.unpack(">i", data[off:off + 4])[0]; off += 4; msgs += osc_decode(data[off:off + n]); off += n
        return msgs
    tags, off = read_str(data, off); args = []
    for t in tags[1:]:
        if t == "f": args.append(struct.unpack(">f", data[off:off + 4])[0]); off += 4
        elif t == "i": args.append(struct.unpack(">i", data[off:off + 4])[0]); off += 4
        elif t == "d": args.append(struct.unpack(">d", data[off:off + 8])[0]); off += 8
        elif t in "sS": s, off = read_str(data, off); args.append(s)
        elif t == "T": args.append(True)
        elif t == "F": args.append(False)
        elif t == "N": args.append(None)
    return [(addr, args)]

# ---------------------------------------------------------------- the Guppy program
def build(shots):
    from guppylang import guppy
    from guppylang.std.platform import output
    from guppylang.std.angles import angle, pi
    from guppylang.std.quantum import qubit, cx, ry, measure

    @guppy
    def chsh(a: float, b: float, s: float) -> None:
        """Prepare cos-sin entangled pair with strength s, measure at angles a (Alice) and b (Bob)."""
        q0 = qubit(); q1 = qubit()
        ry(q0, pi * 0.5)                                            # (|0> + |1>) / sqrt 2
        ry(q1, pi * (s * 0.5)); cx(q0, q1); ry(q1, pi * (-s * 0.5)); cx(q0, q1)   # controlled-Ry(s*pi)
        ry(q0, pi * (-2.0 * a / 3.141592653589793))                 # rotate into measurement bases
        ry(q1, pi * (-2.0 * b / 3.141592653589793))
        output("A", measure(q0).read())
        output("B", measure(q1).read())

    inst = chsh.emulator(n_qubits=2).with_shots(shots)

    def E(a, b, s):
        r = inst.run(a=a, b=b, s=s)
        return sum(1 if sh["A"][0] == sh["B"][0] else -1 for sh in r.collated_shots()) / shots
    return E

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--shots", type=int, default=100); ap.add_argument("--rate", type=float, default=5, help="max experiments per second")
    ap.add_argument("--listen", type=int, default=12000); ap.add_argument("--send", default="127.0.0.1:6448")
    ap.add_argument("--selftest", action="store_true", help="run once at the optimal settings and exit")
    o = ap.parse_args()
    t0 = time.time(); E = build(o.shots); print(f"[guppy] compiled CHSH program for Selene in {time.time() - t0:.2f}s, {o.shots} shots per setting")

    def experiment(a0, b0, s):
        a1, b1 = a0 + PI / 4, b0 + PI / 4
        parts = [E(a0, b0, s), E(a0, b1, s), E(a1, b0, s), E(a1, b1, s)]
        return parts[0] - parts[1] + parts[2] + parts[3], parts

    if o.selftest:
        t0 = time.time(); S, parts = experiment(0.0, PI / 8, 1.0)
        print(f"[guppy] self-test S = {S:.3f} (local bound 2, Tsirelson 2.828), E = {[round(p, 2) for p in parts]}, {time.time() - t0:.3f}s"); return

    host, port = o.send.split(":"); send_to = (host, int(port))
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); sock.bind(("0.0.0.0", o.listen))
    latest, lock = {"v": None}, threading.Lock()
    def listener():
        while True:
            data, _ = sock.recvfrom(4096)
            try:
                for addr, args in osc_decode(data):
                    if addr == "/wek/outputs" and len(args) >= 1:
                        with lock: latest["v"] = [float(x) for x in args]
            except Exception as e: print("[guppy] bad packet:", e)
    threading.Thread(target=listener, daemon=True).start()
    print(f"[guppy] listening for /wek/outputs on UDP {o.listen}, replying /wek/guppy to {o.send}")
    last = None
    while True:
        time.sleep(1.0 / o.rate)
        with lock: v = latest["v"]
        if v is None or v == last: continue
        last = v
        a0 = v[0] * PI; b0 = PI / 8 + (v[1] if len(v) > 1 else 0.0) * PI; s = v[2] if len(v) > 2 else 1.0
        t0 = time.time(); S, parts = experiment(a0, b0, s)
        sock.sendto(osc_encode("/wek/guppy", [float(S)] + [float(p) for p in parts]), send_to)
        print(f"a0 {math.degrees(a0):5.1f}°  b0 {math.degrees(b0):5.1f}°  s {s:.2f}   S = {S:+.3f}  {'VIOLATES local bound' if abs(S) > 2 else ''}  ({(time.time() - t0) * 1000:.0f} ms)")

if __name__ == "__main__":
    main()
