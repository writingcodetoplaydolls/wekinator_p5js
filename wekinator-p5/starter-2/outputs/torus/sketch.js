// Output sketch: a three.js torus knot driven by Wekinator's outputs. No p5 needed here —
// any page that creates a WekOutput is an output sketch.
import * as THREE from 'three';

const wekOut = new WekOutput({ smoothing: 0.6 })   // outputs 1-3 of the hub: hue, spin, twist;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight); document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x14161b);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 100); camera.position.set(0, 0, 7);
scene.add(new THREE.AmbientLight(0xffffff, 0.4));
const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(3, 4, 5); scene.add(key);
const rim = new THREE.PointLight(0x5ec4ff, 20, 30); rim.position.set(-4, -2, 3); scene.add(rim);

const mat = new THREE.MeshStandardMaterial({ color: 0x5ec4ff, metalness: 0.4, roughness: 0.3 });
let mesh = new THREE.Mesh(new THREE.TorusKnotGeometry(1.6, 0.45, 220, 24, 2, 3), mat); scene.add(mesh);
let p = 2, q = 3;

function rebuild(twist) {
  const np = 1 + Math.round(twist * 4), nq = 2 + Math.round(twist * 5);
  if (np === p && nq === q) return; p = np; q = nq;
  mesh.geometry.dispose(); mesh.geometry = new THREE.TorusKnotGeometry(1.6, 0.45, 220, 24, p, q);
}
let rot = 0;
function animate(t) {
  requestAnimationFrame(animate);
  const hue = wekOut.get(0, 0.55), spin = wekOut.get(1, 0.3), twist = wekOut.get(2, 0.3);
  mat.color.setHSL(hue, 0.7, 0.55); rim.color.setHSL((hue + 0.4) % 1, 0.9, 0.6);
  rot += 0.002 + spin * 0.05; mesh.rotation.set(rot * 0.7, rot, 0);
  rebuild(twist);
  renderer.render(scene, camera);
  const s = wekOut.status;
  document.getElementById('st').textContent = s ? `hub: ${s.state} · outputs ${wekOut.values.map((v) => v.toFixed(2)).join(' ')}` : 'hub: not found (open the Wekinator hub sketch)';
}
animate(0);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
