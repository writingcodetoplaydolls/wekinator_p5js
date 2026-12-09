/* =============================================================================
 *  Sway and Breathing
 *
 *  The normal modes of a chain of N ions in a harmonic trap. The equilibrium
 *  is found by Newton's method on the trap-plus-Coulomb energy; the modes are
 *  the eigenvectors of its Hessian, and their frequencies, in units of the trap
 *  frequency, the square roots of its eigenvalues (James, Appl. Phys. B 66,
 *  181, 1998). The centre-of-mass mode is always 1 and the breathing mode
 *  always sqrt(3), for any N. The additional transverse family is computed
 *  from the Coulomb Hessian and radial/axial trap-frequency ratio. This is a
 *  classical small-displacement normal-mode illustration, not a quantum
 *  trajectory; audio is frequency-ratio-preserving sonification.
 *
 *  Plain canvas and WebAudio: no p5, no fonts, nothing fetched. Written for the
 *  web, not ported from Processing. The window is a figure in a page of prose,
 *  so it has its own Pause (WCAG 2.2.2), which also suspends the sound, and it
 *  holds still under prefers-reduced-motion until asked to play.
 * ========================================================================== */
(() => {
  "use strict";

  // ---------- physics: equilibrium and normal modes ----------
  function equilibrium(N) {
    let u = Array.from({ length: N }, (_, i) => (i - (N - 1) / 2) * 1.4);
    for (let it = 0; it < 200; it++) {
      const g = u.map((ui, i) => { let f = ui; for (let j = 0; j < N; j++) if (j !== i) { const d = ui - u[j]; f -= Math.sign(d) / (d * d); } return f; });
      const dx = solve(hessian(u), g); let mx = 0;
      for (let i = 0; i < N; i++) { u[i] -= dx[i]; mx = Math.max(mx, Math.abs(dx[i])); }
      if (mx < 1e-13) break;
    }
    return u;
  }
  function solve(A, b) { // Gaussian elimination with partial pivoting
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[n] / r[i]);
  }
  function hessian(u) {
    const N = u.length, A = Array.from({ length: N }, () => new Array(N).fill(0));
    for (let i = 0; i < N; i++) { let s = 1; for (let k = 0; k < N; k++) if (k !== i) { const w = 2 / Math.pow(Math.abs(u[i] - u[k]), 3); s += w; A[i][k] = -w; } A[i][i] = s; }
    return A;
  }
  function jacobi(A) { // symmetric eigen-decomposition by Jacobi rotations
    const n = A.length, a = A.map(r => r.slice()), V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => +(i === j)));
    for (let sweep = 0; sweep < 100; sweep++) {
      let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
      if (off < 1e-22) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-14) continue;
        const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]), c = Math.cos(th), s = Math.sin(th);
        for (let k = 0; k < n; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
        for (let k = 0; k < n; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
        for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
      }
    }
    const modes = a.map((_, i) => ({ w: Math.sqrt(Math.max(a[i][i], 0)), e: V.map(r => r[i]) }));
    modes.sort((x, y) => x.w - y.w);
    for (const m of modes) { const k = m.e.reduce((s, v, i) => s + v * i, 0) >= 0 ? 1 : -1; m.e = m.e.map(v => v * k); if (m.e[m.e.length - 1] < 0) m.e = m.e.map(v => -v); }
    return modes;
  }
  // The axial and transverse Hessians share eigenvectors for identical ions.
  // H_radial = alpha^2 I - (H_axial - I)/2, alpha = omega_r/omega_z.
  const axialName = (k, n) => k === 0 ? 'sway' : k === 1 ? 'breathing' : k === 2 && n === 3 ? 'Egyptian' : `axial ${k+1}`;
  const radialName = (k, n) => k === 0 ? 'sideways sway' : k === 1 ? (n===2?'rocking / zigzag':'rocking / tilt') : k === n-1 ? 'zigzag' : `sideways ${k+1}`;
  const nameOf = m => m.axis === 'axial' ? axialName(m.k,N) : radialName(m.k,N);
  const TRAP_HZ = 110; // the trap frequency, as a tone: the sway plays A2
  const NOTE = f => { const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']; const n = Math.round(12 * Math.log2(f / 440)) + 57; return names[((n % 12) + 12) % 12] + Math.floor(n / 12); };
  const nodesOf = m => m.e.filter(v => Math.abs(v) < 1e-6).length;

  // ---------- state ----------
  let N = 5, u, modes, sel = 0, amp = 0.45, weights = null, leak = 0, ratio = 4, critical = 0, layer = false;
  let t0 = performance.now(), paused = false, pauseAt = 0;
  const envelope = tau => Math.exp(-leak * tau);
  function excite() { t0 = performance.now(); if (paused) pauseAt = t0; ratePhase=0; }

  const $ = id => document.getElementById(id);
  function build(keep = false) {
    const old = modes?.[sel];
    u = equilibrium(N);
    const axial = jacobi(hessian(u));
    critical = Math.sqrt((axial[N-1].w ** 2 - 1)/2);
    // Stay on the stable, straight-chain side of the zigzag transition.
    $('radial').min = (Math.ceil((critical + 0.12)*100)/100).toFixed(2);
    ratio = Math.max(+$('radial').min, ratio);
    $('radial').value = ratio; $('radval').textContent = ratio.toFixed(2);
    modes = [...axial.map((m,k)=>({...m,k,axis:'axial'})),
             ...axial.map((m,k)=>({...m,k,axis:'radial',w:Math.sqrt(ratio**2-(m.w**2-1)/2)}))];
    sel = old ? (old.axis === 'radial' ? N : 0) + Math.min(old.k,N-1) : 0;
    if (!keep || weights?.length !== modes.length) weights = null;
    for (const axis of ['axial','radial']) {
      const box = $(axis+'-modes'); box.querySelectorAll('button').forEach(b=>b.remove());
      modes.forEach((m,i)=>{
        if(m.axis!==axis) return;
        const b=document.createElement('button'); b.dataset.mode=i;
        b.innerHTML=`${nameOf(m)}<span class="w">${m.w.toFixed(3)}</span>`;
        b.title=`${nameOf(m)}: ${m.w.toFixed(3)} times the axial trap frequency`;
        b.onclick=()=>{
          if(layer){
            if(!weights){weights=Array(modes.length).fill(0); weights[sel]=1;}
            weights[i]=weights[i]?0:1;
            if(!weights.some(Boolean)) weights[i]=1;
          } else weights=null;
          sel=i; excite(); refresh(); if(audio) retune();
        }; box.appendChild(b);
      });
    }
    excite(); refresh(); updatePair();
  }
  function refresh() {
    document.querySelectorAll('[data-mode]').forEach(b=>{const i=+b.dataset.mode;b.setAttribute('aria-pressed',String(weights?Math.abs(weights[i])>1e-8:i===sel));});
    const cap=$('caption'),m=modes[sel],f=TRAP_HZ*m.w,tone=`${f.toFixed(0)} Hz, near ${NOTE(f)}`;
    if(weights){
      cap.innerHTML=`<b>Collective motion.</b> ${modes.filter((_,k)=>Math.abs(weights[k])>1e-8).map(nameOf).join(' + ')}. These modes move together; their tones make a chord. Amplitudes are scaled to keep the picture readable.`;
    } else {
      let text;
      if(m.axis==='axial'){
        text=m.k===0?'The whole chain slides as one body. The gaps stay the same.':m.k===1?'The chain stretches and squeezes about its centre.':m.k===2&&N===3?'The two outer ions move together; the middle ion moves the other way, twice as far.':'Different groups of ions move along the chain, in opposite directions.';
      } else {
        text=m.k===0?'The whole chain sways sideways together.':m.k===1?'The ends move in opposite sideways directions, like a small rocking or tilting motion.':m.k===N-1?'Neighbours move in opposite sideways directions. Loosening the sideways trap makes this mode slower.':'Groups of ions move sideways in a shared pattern.';
      }
      if(N===2&&m.axis==='radial'&&m.k===1) text+=' This is also the two-ion zigzag pattern.';
      cap.innerHTML=`<b>${nameOf(m)}.</b> ${text} Frequency ${m.w.toFixed(3)} × axial trap; scaled tone ${tone}.`;
    }
  }


  const clip01 = x => Math.max(0, Math.min(1, Number(x)||0));
  const featureNames=['axial-sway','breathing','other-axial','sideways-sway','rocking','zigzag','other-sideways','mean-frequency'];
  const shortNames=['whole-chain','relative-motion'];
  let wekIn=null, wekOut=null, modeFormat='eight', pulse=false, lastOutput=0, outputTarget=null, rate=1, ratePhase=0, rateLast=null;
  const isOutput=document.body.dataset.role==='output';
  const fullModeName=m=>nameOf(m);
  function modeActivities(tau){
    const group=Array(7).fill(0);let weighted=0,total=0;
    const list=weights || modes.map((_,k)=>+(k===sel));
    const norm=Math.sqrt(list.reduce((s,x)=>s+x*x,0))||1;
    modes.forEach((m,k)=>{
      const a=Math.abs(list[k])/norm * amp * envelope(tau) * (pulse?Math.abs(Math.cos(m.w*tau)):1);
      let g=m.axis==='axial'?(m.k===0?0:m.k===1?1:2):(m.k===0?3:m.k===1?4:m.k===N-1?5:6);
      // For two ions the sideways rocking mode is also the zigzag mode. Use rocking only, avoiding double counting.
      group[g]+=a*a; weighted+=a*a*m.w;total+=a*a;
    });
    return [...group.map(x=>clip01(Math.sqrt(x))), total>1e-12?clip01(weighted/total/6):0];
  }
  // Separate spatial stream: no new Wekinator learning features.
  let lastSpatial=0;
  function sendSpatial(tau,z,now){
    if(!wekIn?.bus || now-lastSpatial<33) return;
    lastSpatial=now;
    const scale=Math.max(...u.map(Math.abs),0.01)+0.6;
    const list=weights || modes.map((_,k)=>+(k===sel));
    const norm=Math.sqrt(list.reduce((s,x)=>s+x*x,0))||1;
    const active=modes.map((m,k)=>({m,a:list[k]/norm})).filter(v=>Math.abs(v.a)>1e-8);
    // v1: N, paused, envelope, positions (x,y), number of modes, then frequency, weight, eigenvector.
    const packet=[1,N,+paused,amp*envelope(tau),...z.flatMap(p=>[p.x/scale,p.y/scale]),active.length];
    active.forEach(({m,a})=>packet.push(TRAP_HZ*m.w,a,...m.e));
    wekIn.bus.send('/wek/ionMotion',packet);
    if(now-lastConfigSend>100){lastConfigSend=now;wekIn.bus.send('/wek/ionConfig',[JSON.stringify(getConfig())]);}
  }
  function transmit(tau){
    if(!wekIn)return;
    const f=modeActivities(tau);
    const v=modeFormat==='two'?[clip01(Math.hypot(f[0],f[3])),clip01(Math.hypot(f[1],f[2],f[4],f[5],f[6]))]:f;
    wekIn.send(v); $('features').textContent=v.map((x,i)=>`${(modeFormat==='two'?shortNames:featureNames)[i]} ${x.toFixed(2)}`).join(' · ');
    const s=wekIn.status; $('hubstatus').textContent=s?`Hub: ${s.state} · ${s.examples} examples`:'Hub: waiting (open the hub in this site)';
  }
  function updatePair(){
    if(!isOutput)return;
    for(const id of ['modeA','modeB']){
      const el=$(id), old=el.value;el.replaceChildren();modes.forEach((m,i)=>el.add(new Option(fullModeName(m),i)));
      el.value=old!=='' && +old<modes.length?old:(id==='modeA'?'0':'1');
    }
  }
  function applyOutput(now){
    if(!isOutput)return;
    if(rateLast===null)rateLast=now;
    if(!paused)ratePhase+=Math.min(.1,Math.max(0,(now-rateLast)/1000))*2.2*rate;
    rateLast=now;
    if(!outputTarget)return;
    const [mix,level,speed]=outputTarget;
    const a=+$('modeA').value,b=+$('modeB').value;
    weights=Array(modes.length).fill(0);weights[a]+=Math.cos(mix*Math.PI/2);weights[b]+=Math.sin(mix*Math.PI/2);
    amp=level;rate=.25+1.75*speed;
    $('amp').value=amp*100;
    $('features').textContent=`blend ${mix.toFixed(2)} · size ${level.toFixed(2)} · speed ${rate.toFixed(2)}×`;
    $('hubstatus').textContent=now-lastOutput>1500?'Hub: no recent outputs; holding last pose':'Hub: receiving /wek/outputs';
  }
  function attachWek(){
    if(!window.WekInput){$('hubstatus').textContent='Message bus missing: copy wekinator-bus.js into this sketch folder or install in the repository.';return;}
    if(isOutput){
      wekOut=new WekOutput({smoothing:0});
      wekOut.onOutputs((v)=>{if(v.length<3||v.some(x=>!Number.isFinite(x)))return;const specs=wekOut.status?.outputs;if(specs?.some((s,i)=>i<3&&s.type==='classification'))return;outputTarget=v.slice(0,3).map((x,i)=>{const s=specs?.[i];return clip01(s?(x-s.min)/((s.max-s.min)||1):x);});lastOutput=performance.now();});
      updatePair(); $('modeA').onchange=$('modeB').onchange=()=>{ratePhase=0;};
    }else{
      wekIn=new WekInput({names:featureNames,rate:30});
      wekIn.bus.on('/wek/ionRestore',(args)=>{if(args[0] && wekIn.bus.id && args[0]!==wekIn.bus.id)return;try{restoreConfig(JSON.parse(args[1]));$('configstatus').textContent='Motion restored';}catch(e){$('configstatus').textContent=e.message;}});
      $('format').onchange=e=>{modeFormat=e.target.value;wekIn.names=modeFormat==='two'?shortNames:featureNames;wekIn.control('setInputNames',wekIn.names);};
      $('pulse').onchange=e=>{pulse=e.target.checked;};
    }
  }

  // ---------- drawing ----------
  const cv = $('c'), ctx = cv.getContext('2d');
  function fit() {
    const r = cv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(r.width * d)), h = Math.max(2, Math.round(r.height * d));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }
  if (window.ResizeObserver) new ResizeObserver(fit).observe(cv.parentElement); else addEventListener('resize', fit);
  fit();

  function positions(tau) {
    const env=envelope(tau), dx=Array(N).fill(0), dy=Array(N).fill(0);
    const list=weights?modes.map((m,k)=>({m,a:weights[k]})):[{m:modes[sel],a:1/Math.max(...modes[sel].e.map(Math.abs))}];
    // Use a conservative display scale for superpositions; no ion crossings.
    const bound=Math.max(1,...u.map((_,i)=>list.reduce((v,{m,a})=>v+Math.abs(a*m.e[i]),0)));
    const spacing=Math.min(...u.slice(1).map((v,i)=>v-u[i]));
    const scale=env*amp*spacing*0.40/bound;
    list.forEach(({m,a})=>{const target=m.axis==='axial'?dx:dy;const q=scale*a*Math.cos(m.w*tau);m.e.forEach((v,i)=>target[i]+=q*v);});
    return u.map((ui,i)=>({x:ui+dx[i],y:dy[i]}));
  }
  const INK = '#b6b2a8', AMBER = '#E1903E', PERI = '#6777B6', ROSE = '#D17089';
  function draw(now) {
    const W = cv.width, H = cv.height, s = W / 1600;
    applyOutput(now);
    const tau = isOutput ? ratePhase : Math.max(0, ((paused ? pauseAt : now) - t0) / 1000 * 2.2);
    transmit(tau);
    ctx.clearRect(0, 0, W, H);
    const m0 = W * 0.04, span = (u[N - 1] - u[0]) + 2.6, sx = x => W / 2 + x / span * (W - 2 * m0), yChain = H * 0.40;
    const fs = Math.max(9, Math.min(24 * s, H * 0.05));
    ctx.font = `500 ${fs}px "Segoe UI", system-ui, sans-serif`; ctx.textBaseline = 'alphabetic';
    // the trap: a parabola
    ctx.beginPath(); ctx.strokeStyle = 'rgba(146,162,166,.35)'; ctx.lineWidth = Math.max(1, 2.5 * s);
    for (let px = m0; px <= W - m0; px += 4) { const x = (px - W / 2) / (W - 2 * m0) * span; const y = yChain + H * 0.09 - 0.5 * x * x * H * 0.066; px === m0 ? ctx.moveTo(px, y) : ctx.lineTo(px, y); }
    ctx.stroke();
    // the resting chain, as ticks
    ctx.strokeStyle = 'rgba(146,162,166,.3)'; ctx.lineWidth = Math.max(1, 1.5 * s);
    u.forEach(ui => { ctx.beginPath(); ctx.moveTo(sx(ui), yChain - H * 0.07); ctx.lineTo(sx(ui), yChain + H * 0.07); ctx.stroke(); });
    // the ions
    const z = positions(tau); sendSpatial(tau,z,now); const R = Math.max(14, W * 0.03), r = Math.max(3, W * 0.0075);
    z.forEach((zi, i) => {
      const x = sx(zi.x), y = yChain - zi.y * Math.min((W-2*m0)/span, H*0.85);
      const g = ctx.createRadialGradient(x, y, r * 0.3, x, y, R);
      g.addColorStop(0, 'rgba(226,228,255,.95)'); g.addColorStop(0.25, 'rgba(103,119,182,.5)'); g.addColorStop(1, 'rgba(103,119,182,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f3f0fa'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(225,144,62,.6)'; ctx.lineWidth = Math.max(1.5, 3.5 * s); ctx.beginPath(); ctx.moveTo(sx(u[i]), yChain); ctx.lineTo(x, y); ctx.stroke();
    });
    // the mode shape, as bars
    const yBase = H * 0.80, bh = H * 0.14, bw = Math.max(6, W * 0.015);
    ctx.strokeStyle = 'rgba(146,162,166,.3)'; ctx.lineWidth = Math.max(1, 1.5 * s); ctx.beginPath(); ctx.moveTo(m0, yBase); ctx.lineTo(W - m0, yBase); ctx.stroke();
    ctx.fillStyle = INK; ctx.textAlign = 'left';
    ctx.fillText(weights ? 'displacement now, per ion' : 'mode shape: how far each ion moves', m0, yBase - bh - fs * 0.8);
    ctx.textAlign = 'right'; ctx.fillText(weights ? 'axial / sideways' : modes[sel].axis === 'axial' ? 'right →' : 'up ↑', W - m0, yBase - bh - fs * 0.8);
    const shape = weights ? z.map((zi,i)=>zi.x-u[i]) : modes[sel].e.slice();
    const second = weights ? z.map(zi=>zi.y) : null;
    const nm = Math.max(...shape.map(Math.abs), ...(second||[]).map(Math.abs)) || 1;
    shape.forEach((v, i) => {
      const x = sx(u[i]), h = v / nm * bh;
      if (!weights && Math.abs(v) < 1e-6) { ctx.fillStyle = ROSE; ctx.beginPath(); ctx.arc(x, yBase, bw * 0.6, 0, Math.PI * 2); ctx.fill(); ctx.textAlign = 'center'; ctx.fillText('node', x, yBase + fs * 1.5); return; }
      ctx.fillStyle = v >= 0 ? AMBER : PERI; ctx.fillRect(x - bw / 2, Math.min(yBase, yBase - h), second?bw/2:bw, Math.abs(h));
      if(second){const hy=second[i]/nm*bh;ctx.fillStyle=ROSE;ctx.fillRect(x,Math.min(yBase,yBase-hy),bw/2,Math.abs(hy));}
    });
    // the leak
    const env = envelope(tau), energy = env * env;
    ctx.textAlign = 'right'; ctx.fillStyle = leak > 0 ? AMBER : INK;
    ctx.fillText(leak > 0 ? `energy left ${(100 * energy).toFixed(energy < 0.01 ? 1 : 0)}%` : 'sealed: no energy leaves', W - m0, fs * 1.6);
    ctx.textAlign = 'left';
    if (audio && !paused) { const t = audio.currentTime; oscs.forEach(o => o.gn.gain.setTargetAtTime(Math.max(0.0001, o.base * env * amp), t, 0.04)); }
    requestAnimationFrame(draw);
  }

  // ---------- sound ----------
  let audio = null, oscs = [], localMaster = null;
  function retune() {
    oscs.forEach(o => o.o.stop()); oscs = []; const t = audio.currentTime;
    const list = (weights ? modes.map((m, k) => ({ f: TRAP_HZ * m.w, g: Math.abs(weights[k]) })) : [{ f: TRAP_HZ * modes[sel].w, g: 1 }]).filter(x=>x.g>1e-8);
    const tot = list.reduce((s, x) => s + x.g, 0);
    list.forEach(({ f, g }) => {
      const o = audio.createOscillator(), gn = audio.createGain(); o.type = 'sine'; o.frequency.value = f;
      gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(0.22 * g / tot, t + 0.05);
      o.connect(gn); gn.connect(localMaster); o.start(t); oscs.push({ o, gn, base: 0.22 * g / tot });
    });
  }
  $('hear').onclick = e => {
    try {
      if (!audio) { audio = new (window.AudioContext || window.webkitAudioContext)(); localMaster=audio.createGain(); localMaster.gain.value=+$('localvolume').value/100; localMaster.connect(audio.destination); retune(); if (paused) audio.suspend(); e.currentTarget.setAttribute('aria-pressed', 'true'); }
      else { audio.close(); audio = null; localMaster=null; oscs = []; e.currentTarget.setAttribute('aria-pressed', 'false'); }
    } catch (err) { $('caption').textContent = 'Sound could not start in this viewer.'; }
  };

  // ---------- controls ----------
  $('n').oninput = e => { N = +e.target.value; $('nval').textContent = N; build(); if (audio) retune(); };
  $('amp').oninput = e => { amp = e.target.value / 100; };
  function pluck(axis){weights=modes.map(m=>m.axis===axis?m.e[N-1]:0);excite();refresh();if(audio)retune();}
  $('pluck').onclick=()=>pluck('axial'); $('pluckside').onclick=()=>pluck('radial');
  $('layer').onclick=()=>{layer=!layer;$('layer').setAttribute('aria-pressed',String(layer));if(!layer){weights=null;excite();refresh();if(audio)retune();}};
  $('radial').oninput=e=>{ratio=+e.target.value;build(true);if(audio)retune();};
  $('strike').onclick = () => { excite(); if (audio) retune(); };
  $('leak').oninput = e => { const v = e.target.value / 100; leak = v * v * 1.6; $('leakval').textContent = leak === 0 ? 'sealed' : leak < 0.2 ? 'slow' : leak < 0.8 ? 'steady' : 'fast'; excite(); };
  function setPaused(p) {
    paused = p;
    if (paused) pauseAt = performance.now(); else t0 += performance.now() - pauseAt;
    const b = $('pause'); b.setAttribute('aria-pressed', String(paused)); b.textContent = paused ? 'Play' : 'Pause';
    if (audio) (paused ? audio.suspend() : audio.resume());
  }
  $('pause').onclick = () => setPaused(!paused);
  // Held still until asked, if the reader's system asks for reduced motion.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) setPaused(true);


  // Portable, versioned configuration. Audio never starts automatically on load.
  let lastConfigSend=0;
  function getConfig(){return {format:'ion-motion-config/1',ions:N,trapRatio:ratio,amplitude:amp,leakSlider:+$('leak').value,selected:{axis:modes[sel].axis,k:modes[sel].k},weights:weights?weights.slice():null,layer,paused,localVolume:+$('localvolume').value,featureFormat:modeFormat,pulse,modeA:isOutput?+$('modeA').value:null,modeB:isOutput?+$('modeB').value:null,outputTarget:outputTarget?outputTarget.slice():null};}
  function restoreConfig(data){
    const c=data?.ion || data;
    if(c?.format!=='ion-motion-config/1')throw Error('Choose a saved ion motion or scene configuration.');
    const finite=(v,l,h)=>typeof v==='number'&&Number.isFinite(v)&&v>=l&&v<=h;
    if(!Number.isInteger(c.ions)||!finite(c.ions,2,7)||!finite(c.trapRatio,1,6)||!finite(c.amplitude,0,1)||!finite(c.leakSlider,0,100)||!finite(c.localVolume,0,100)||!['axial','radial'].includes(c.selected?.axis)||!Number.isInteger(c.selected.k)||!finite(c.selected.k,0,c.ions-1)||typeof c.layer!=='boolean'||typeof c.paused!=='boolean'||typeof c.pulse!=='boolean'||!['eight','two'].includes(c.featureFormat)||!(c.weights===null||Array.isArray(c.weights)&&c.weights.length===2*c.ions&&c.weights.every(x=>finite(x,-1,1))&&c.weights.some(x=>Math.abs(x)>1e-8)))throw Error('Invalid motion settings.');
    N=c.ions;ratio=c.trapRatio;amp=c.amplitude;layer=c.layer; $('n').value=N;$('nval').textContent=N; $('amp').value=amp*100;$('layer').setAttribute('aria-pressed',String(layer));build();
    sel=(c.selected.axis==='radial'?N:0)+c.selected.k;weights=c.weights?c.weights.slice():null;
    $('leak').value=c.leakSlider;$('leak').oninput({target:$('leak')});$('localvolume').value=c.localVolume;setLocalVolume();
    if(!isOutput){$('format').value=c.featureFormat;$('format').onchange({target:$('format')});$('pulse').checked=c.pulse;$('pulse').onchange({target:$('pulse')});}
    else {for(const id of ['modeA','modeB'])if(Number.isInteger(c[id])&&finite(c[id],0,2*N-1))$(id).value=c[id];outputTarget=Array.isArray(c.outputTarget)&&c.outputTarget.length===3&&c.outputTarget.every(x=>finite(x,0,1))?c.outputTarget.slice():null;}
    if(paused!==c.paused)setPaused(c.paused);excite();refresh();if(audio)retune();
  }
  function setLocalVolume(){const v=+$('localvolume').value;$('localval').textContent=v+'%';if(localMaster)localMaster.gain.setTargetAtTime(v/100,audio.currentTime,.04);}
  $('localvolume').oninput=setLocalVolume;
  $('saveconfig').onclick=()=>{const a=document.createElement('a');const url=URL.createObjectURL(new Blob([JSON.stringify(getConfig(),null,2)],{type:'application/json'}));a.href=url;a.download='ion-motion.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('configstatus').textContent='Motion saved';};
  $('loadconfig').onclick=()=>$('configfile').click();
  $('configfile').onchange=async()=>{try{const f=$('configfile').files[0];if(!f)return;if(f.size>1000000)throw Error('File is too large');restoreConfig(JSON.parse(await f.text()));$('configstatus').textContent='Motion restored';}catch(e){$('configstatus').textContent=e.message;}finally{$('configfile').value='';}};

  build(); attachWek(); requestAnimationFrame(draw);
})();

