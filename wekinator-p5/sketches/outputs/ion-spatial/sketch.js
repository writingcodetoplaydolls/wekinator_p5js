// /wek/ionMotion is a separate, numeric side-channel. It never trains the hub.
const $=id=>document.getElementById(id), clamp=(v,l=0,h=1)=>Math.min(h,Math.max(l,v)), radians=x=>x*Math.PI/180;
const bus=window.WekBus?new WekBus():null;
const out=bus?new WekOutput({bus,smoothing:0}):null;
const cv=$('sphere'), g=cv.getContext('2d');
let packet=null, lastMotion=0,lastLearn=-Infinity, learned=[0,0,0], ctx=null, master=null, analyser=null, physics=[], panners=[], chuck=null, shred=null, chuckSplit=null, running=false, busy=false, activeEngine=null, orbitAngle=0, lastFrame=performance.now(), soundKey='';
let sourcePeer=null, ionConfig=null, configPeer=null, ionVolumes=Array(7).fill(100), localGains=[];
const CHUCK_DIR=new URL('../chuck/webchuck/',import.meta.url);
const preset=`// Two mono voices. The browser positions each voice in 3D.
global float wek0; global float wek1; global float wek2;
SinOsc a => Gain ga => dac.chan(0);
TriOsc b => Gain gb => dac.chan(1);
0.0 => ga.gain => gb.gain;
0.0 => float level;
110.0 => float pitch;
while (true) {
    pitch + 0.06 * (110.0 * Math.pow(2.0, 3.0 * wek0) - pitch) => pitch;
    pitch => a.freq;
    pitch * (1.0 + 0.75 * wek1) => b.freq;
    level + 0.04 * (0.25 * wek2 - level) => level;
    level * (1.0 - 0.45 * wek1) => ga.gain;
    level * (0.15 + 0.85 * wek1) => gb.gain;
    10::ms => now;
}`;
$('code').value=preset;
function parse(v){
 if(!Array.isArray(v)||v.length<10||v.some(x=>typeof x!=='number'||!Number.isFinite(x))||v[0]!==1)return null;
 const n=v[1];if(!Number.isInteger(n)||n<2||n>7)return null;
 const k=4+2*n,m=v[k];if(!Number.isInteger(m)||m<1||m>2*n||v.length!==k+1+m*(n+2))return null;
 const modes=[];for(let i=0;i<m;i++){let j=k+1+i*(n+2);if(v[j]<=0||v[j]>2000)return null;modes.push({hz:v[j],weight:clamp(v[j+1],-1,1),shape:v.slice(j+2,j+2+n).map(x=>clamp(x,-1,1))});}
 return {n,paused:!!v[2],level:clamp(v[3]),xy:Array.from({length:n},(_,i)=>[clamp(v[4+2*i],-1.2,1.2),clamp(v[5+2*i],-1.2,1.2)]),modes};
}
function makeVolumes(n){$('ionvolumes').replaceChildren();for(let i=0;i<n;i++){const lab=document.createElement('label'), el=document.createElement('input'),val=document.createElement('span');lab.textContent='Ion '+(i+1)+' ';el.type='range';el.min=0;el.max=100;el.value=ionVolumes[i];el.id='ionvol'+i;el.setAttribute('aria-label','Ion '+(i+1)+' volume');val.textContent=el.value+'%';el.oninput=()=>{ionVolumes[i]=+el.value;val.textContent=el.value+'%';};lab.append(el,val);$('ionvolumes').append(lab);}}
function selectors(n){makeVolumes(n);for(const id of ['a','b']){const el=$(id),old=el.value;el.replaceChildren();for(let i=0;i<n;i++)el.add(new Option('Ion '+(i+1),i));el.value=id==='b'?(+old<n&&old!==''?old:String(n-1)):(old!==''&&+old<n?old:'0');}}
if(bus)bus.on('/wek/ionMotion',(v,m)=>{const p=parse(v);if(!p)return;const now=performance.now();if(sourcePeer&&m?.from&&sourcePeer!==m.from&&now-lastMotion<2000)return;sourcePeer=m?.from||null;if(!packet||p.n!==packet.n)selectors(p.n);packet=p;lastMotion=now;});
if(bus)bus.on('/wek/ionConfig',(v,m)=>{try{const c=JSON.parse(v[0]);if(c.format!=='ion-motion-config/1'||(sourcePeer&&m?.from&&sourcePeer!==m.from))return;ionConfig=c;configPeer=m?.from||null;$('snapshot').disabled=false;}catch{}});
if(out)out.onOutputs((v)=>{if(v.length<3||v.slice(0,3).some(x=>!Number.isFinite(x)))return;const specs=out.status?.outputs;if(specs?.slice(0,3).some(s=>s.type==='classification'))return;learned=v.slice(0,3).map((x,i)=>{const s=specs?.[i];return clamp(s?(x-s.min)/((s.max-s.min)||1):x);});lastLearn=performance.now();});
function sources(){if(!packet)return [];const spread=radians(+$('spread').value),turn=radians(+$('turn').value)+orbitAngle,tilt=radians(+$('height').value);return packet.xy.map(([x,y])=>{const a=turn+x*spread,e=clamp(tilt+y*1.6,-Math.PI/2+.03,Math.PI/2-.03),r=2;return [r*Math.cos(e)*Math.sin(a),r*Math.sin(e),-r*Math.cos(e)*Math.cos(a)];});}
function panner(){const p=ctx.createPanner();p.panningModel='HRTF';p.distanceModel='inverse';p.rolloffFactor=0;return p;}
function place(p,xyz){const t=ctx.currentTime;['positionX','positionY','positionZ'].forEach((key,i)=>p[key].setTargetAtTime(xyz[i],t,.045));}
function disposePhysics(){for(const v of physics){try{v.osc.stop();v.osc.disconnect();v.gains.forEach(q=>q.disconnect());}catch{}}physics=[];soundKey='';}
function resetPanners(n){panners.forEach(p=>p.disconnect());localGains.forEach(q=>q.disconnect());localGains=[];panners=Array.from({length:n},()=>{const p=panner(),q=ctx.createGain();q.gain.value=0;p.connect(q);q.connect(master);localGains.push(q);return p;});}
function syncPhysics(){if(!packet)return;const key=JSON.stringify([packet.n,packet.modes.map(m=>[m.hz,m.shape])]);if(key===soundKey)return;disposePhysics();resetPanners(packet.n);soundKey=key;
 for(const m of packet.modes){const osc=ctx.createOscillator();osc.frequency.value=m.hz;const gains=panners.map(p=>{const q=ctx.createGain();q.gain.value=0;osc.connect(q);q.connect(p);return q;});osc.start();physics.push({osc,gains});}}
function fresh(now){return !!packet && now-lastMotion<1200&&!packet.paused;}
function updateSound(now,xyz){if(!running||!ctx||!master)return;const live=fresh(now);const t=ctx.currentTime;master.gain.setTargetAtTime((live?1:0)*+$('volume').value/100*.65,t,.05);
 if(activeEngine==='physics'&&packet){syncPhysics();panners.forEach((p,i)=>{place(p,xyz[i]);localGains[i].gain.setTargetAtTime(ionVolumes[i]/100,t,.04);});const norm=packet.modes.reduce((s,m)=>s+Math.abs(m.weight)*m.shape.reduce((a,x)=>a+Math.abs(x),0),0)||1;physics.forEach((v,k)=>v.gains.forEach((q,i)=>q.gain.setTargetAtTime(live?packet.level*packet.modes[k].weight*packet.modes[k].shape[i]/norm:0,t,.045)));}
 if(activeEngine==='chuck'&&chuck&&shred!=null){localGains.forEach((q,i)=>q.gain.setTargetAtTime(+$(i?'volB':'volA').value/100,t,.04));if(xyz.length){place(panners[0],xyz[+$('a').value]||xyz[0]);place(panners[1],xyz[+$('b').value]||xyz.at(-1));} if(now-lastPush>40){const v=now-lastLearn<1500?learned:[learned[0],learned[1],0];for(let i=0;i<3;i++)if(declared.has('wek'+i))chuck.setFloat('wek'+i,v[i]);lastPush=now;}}
 if(analyser){const a=new Uint8Array(analyser.fftSize);analyser.getByteTimeDomainData(a);$('meter').firstElementChild.style.width=Math.min(100,Math.max(...a.map(v=>Math.abs(v-128)))*100/128)+'%';}}
let lastPush=0,declared=new Set();
function log(s){$('console').textContent=($('console').textContent+s+'\n').split('\n').slice(-14).join('\n');}
async function runCode(){if(!chuck)return;$('run').disabled=true;try{if(shred!=null){await chuck.removeShred(shred);shred=null;}const code=$('code').value;declared=new Set([...code.matchAll(/global\s+float\s+(wek[012])\s*;/g)].map(m=>m[1]));shred=await chuck.runCode(code);log('ChucK composition running. Train and run the hub to hear it.');}catch(e){log('ChucK: '+e);}finally{$('run').disabled=false;}}
async function start(){if(busy||running)return;busy=true;$('start').disabled=true;try{ctx=new AudioContext();await ctx.resume();master=ctx.createGain();master.gain.value=0;const limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-12;limiter.ratio.value=12;analyser=ctx.createAnalyser();analyser.fftSize=256;master.connect(limiter);limiter.connect(analyser);analyser.connect(ctx.destination);activeEngine=$('engine').value;
 if(activeEngine==='chuck'){$('codebox').open=true;log('Loading existing WebChucK engine…');const {Chuck}=await import(new URL('webchuck-client.js',CHUCK_DIR).href);chuck=await Chuck.init([],ctx,2,CHUCK_DIR.href);chuck.chuckPrint=log;chuckSplit=ctx.createChannelSplitter(2);chuck.connect(chuckSplit);resetPanners(2);chuckSplit.connect(panners[0],0);chuckSplit.connect(panners[1],1);await runCode();}
 running=true;$('stop').disabled=false;$('engine').disabled=true;}
 catch(e){log(String(e));$('codebox').open=true;await stop();$('status').textContent='Audio failed: '+e;}
 finally{busy=false;$('start').disabled=running;}}
async function stop(){running=false;if(ctx&&master)master.gain.value=0;disposePhysics();panners.forEach(p=>p.disconnect());panners=[];localGains.forEach(q=>q.disconnect());localGains=[];if(chuck){try{chuck.disconnect();chuck.clearChuckInstance();}catch{}chuck=null;shred=null;}if(ctx){await ctx.close().catch(()=>{});ctx=null;}master=null;analyser=null;activeEngine=null;$('start').disabled=false;$('stop').disabled=true;$('engine').disabled=false;$('run').disabled=true;$('meter').firstElementChild.style.width='0';}
$('start').onclick=start;$('stop').onclick=stop;$('run').onclick=runCode;
$('engine').onchange=()=>{$('codebox').open=$('engine').value==='chuck';};
function draw(now){const dt=Math.min(.1,(now-lastFrame)/1000);lastFrame=now;if($('orbit').checked)orbitAngle=(orbitAngle+dt*.24)%(2*Math.PI);const rect=cv.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2),W=Math.round(rect.width*d),H=Math.round(rect.height*d);if(cv.width!==W||cv.height!==H){cv.width=W;cv.height=H;}g.clearRect(0,0,W,H);const R=Math.min(W,H)*.39,cx=W/2,cy=H/2;g.strokeStyle='#41414d';g.lineWidth=d;g.beginPath();g.arc(cx,cy,R,0,Math.PI*2);g.stroke();for(const f of [.28,.65]){g.beginPath();g.ellipse(cx,cy,R,R*f,0,0,2*Math.PI);g.stroke();g.beginPath();g.ellipse(cx,cy,R*f,R,0,0,2*Math.PI);g.stroke();}const xyz=sources();const view=xyz.map(([x,y,z],i)=>({x:cx+x/2*R,y:cy-(y*.85+z*.35)/2*R,z,i}));view.sort((a,b)=>a.z-b.z);g.fillStyle='#b6b2a8';g.font=`${11*d}px system-ui`;g.textAlign='center';g.fillText('listener',cx,cy+15*d);g.beginPath();g.arc(cx,cy,3*d,0,Math.PI*2);g.fill();for(const p of view){const a=+$('a').value,b=+$('b').value;g.strokeStyle='#33394f';g.beginPath();g.moveTo(cx,cy);g.lineTo(p.x,p.y);g.stroke();g.fillStyle=$('engine').value==='chuck'?(p.i===a?'#e1903e':p.i===b?'#d17089':'#6777b6'):'#a5b3e8';g.globalAlpha=p.z>0?.65:1;g.beginPath();g.arc(p.x,p.y,7*d,0,Math.PI*2);g.fill();g.globalAlpha=1;g.fillStyle='#fff';g.fillText(String(p.i+1),p.x,p.y-11*d);}const receiving=packet&&now-lastMotion<1200;$('status').textContent=receiving?`${packet.n} moving sources · ${packet.paused?'paused':packet.modes.length+' active modes'} · ${running?'audio on':'audio off'}`:(bus?'Waiting for /wek/ionMotion (select ion-modes input)':'Wekinator bus missing');$('map').textContent=now-lastLearn<1500?'Wekinator: '+learned.map((v,i)=>'wek'+i+' '+v.toFixed(2)).join(' · '):'Wekinator: waiting for 3 continuous outputs; calculated tones work without training.';updateSound(now,xyz);requestAnimationFrame(draw);}
function voiceLabels(){for(const k of ['A','B'])$('val'+k).textContent=$('vol'+k).value+'%';}
$('volA').oninput=$('volB').oninput=voiceLabels;
$('snapshot').onclick=()=>{if(!packet||!ionConfig||packet.n!==ionConfig.ions){$('savestatus').textContent='Waiting for motion settings';return;}const data={format:'ion-spatial-scene/2',coordinateSystem:'right-handed, Y up, listener at origin, forward -Z; units illustrative',ion:ionConfig,positions:sources(),motion:packet,placement:{spread:+$('spread').value,turn:+$('turn').value,height:+$('height').value,orbit:$('orbit').checked,orbitAngle},voiceIons:[+$('a').value,+$('b').value],sound:{engine:$('engine').value,master:+$('volume').value,ions:ionVolumes.slice(),voices:[+$('volA').value,+$('volB').value]},learned,composition:$('code').value};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='ion-spatial-scene.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('savestatus').textContent='Configuration saved';};
$('loadscene').onclick=()=>$('scenefile').click();
$('scenefile').onchange=async()=>{try{const f=$('scenefile').files[0];if(!f)return;if(f.size>1000000)throw Error('File is too large');const c=JSON.parse(await f.text()),p=c.placement,s=c.sound;
 const num=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
 if(c.format!=='ion-spatial-scene/2'||c.ion?.format!=='ion-motion-config/1'||!Number.isInteger(c.ion.ions)||!num(c.ion.ions,2,7)||!p||!num(p.spread,20,170)||!num(p.turn,-180,180)||!num(p.height,-45,45)||typeof p.orbit!=='boolean'||!num(p.orbitAngle,0,2*Math.PI)||!s||!['physics','chuck'].includes(s.engine)||!num(s.master,0,100)||!Array.isArray(s.ions)||s.ions.length!==7||!s.ions.every(x=>num(x,0,100))||!Array.isArray(s.voices)||s.voices.length!==2||!s.voices.every(x=>num(x,0,100))||!Array.isArray(c.voiceIons)||c.voiceIons.length!==2||!c.voiceIons.every(x=>Number.isInteger(x)&&num(x,0,c.ion.ions-1))||typeof c.composition!=='string')throw Error('Choose a valid saved spatial configuration.');
 if(!ionConfig||!packet||performance.now()-lastMotion>1200)throw Error('Open the ion modes input before loading a scene.');
 if(busy)throw Error('Wait for audio to finish starting before loading.');if(running)await stop();
 for(const k of ['spread','turn','height'])$(k).value=p[k];$('orbit').checked=p.orbit;orbitAngle=p.orbitAngle; $('engine').value=s.engine;$('engine').onchange();$('volume').value=s.master;ionVolumes=s.ions.slice();selectors(c.ion.ions);$('a').value=c.voiceIons[0];$('b').value=c.voiceIons[1];$('volA').value=s.voices[0];$('volB').value=s.voices[1];voiceLabels();$('code').value=c.composition;
 bus.send('/wek/ionRestore',[configPeer||'',JSON.stringify(c.ion)]);$('savestatus').textContent='Loaded settings. Audio is off; start when ready.';
 }catch(e){$('savestatus').textContent=e.message;}finally{$('scenefile').value='';}};
selectors(5);requestAnimationFrame(draw);
