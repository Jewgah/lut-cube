import * as THREE from 'three/webgpu';
import { instancedBufferAttribute, mix, sRGBTransferEOTF, step, uniform, uv } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { applyLut, LOOKS, parseCube } from './lut.js';

const MAX_POINTS = 45000; // image pixels sampled into the cube
const LATTICE = 17;       // points per axis in lattice view
const SIDE = 6;           // world size of the cube
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (id) => document.getElementById(id);
const status = (msg) => { $('status').textContent = msg; };

// ---------- scene ----------
const renderer = new THREE.WebGPURenderer({ antialias: true }); // WebGL2 fallback is automatic
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0c0d12');
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 100);
camera.position.set(8.5, 6, 11);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, -1.1, 0); // lifts the cube clear of the bottom panel
Object.assign(controls, { enableDamping: true, autoRotate: !reduceMotion, autoRotateSpeed: 0.6, minDistance: 5, maxDistance: 30 });

// Each dot sits at its own color: x = red, y = green, z = blue. `amount` slides it from the original to the graded color.
const before = new THREE.InstancedBufferAttribute(new Float32Array(MAX_POINTS * 3), 3);
const after = new THREE.InstancedBufferAttribute(new Float32Array(MAX_POINTS * 3), 3);
const amount = uniform(0);
const dotSize = uniform(0.042);
const mat = new THREE.SpriteNodeMaterial();
const rgb = mix(instancedBufferAttribute(before), instancedBufferAttribute(after), amount);
mat.positionNode = rgb.sub(0.5).mul(SIDE);
mat.colorNode = sRGBTransferEOTF(rgb); // pixel values are sRGB: decode so the renderer's own encode returns them unchanged
mat.opacityNode = step(uv().sub(0.5).length(), 0.5);
mat.alphaTest = 0.5;
mat.scaleNode = dotSize;
const dots = new THREE.Sprite(mat);
dots.count = 0;
dots.frustumCulled = false;
scene.add(dots);

// Cube frame: every edge is tinted with the colors of the corners it joins. The diagonal is the grey axis.
{
  const pos = [], col = [];
  const edge = (a, b) => { for (const p of [a, b]) { pos.push(...p.map((v) => (v - 0.5) * SIDE)); col.push(...p.map((v) => v * 0.85 + 0.15)); } };
  for (let i = 0; i < 8; i++) for (let axis = 0; axis < 3; axis++) {
    const a = [i & 1, (i >> 1) & 1, (i >> 2) & 1];
    if (a[axis]) continue;
    const b = [...a]; b[axis] = 1;
    edge(a, b);
  }
  edge([0, 0, 0], [1, 1, 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  scene.add(new THREE.LineSegments(g, new THREE.LineBasicNodeMaterial({ vertexColors: true, transparent: true, opacity: 0.55 })));
}

// ---------- state ----------
const state = { look: Object.keys(LOOKS)[0], luts: { ...LOOKS }, view: 'image', pixels: null, source: null, auto: !reduceMotion, amount: reduceMotion ? 1 : 0 };
const sample = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
const preview = $('preview').getContext('2d', { willReadFrequently: true });
const graded = document.createElement('canvas').getContext('2d');
let previewDrawn = -1;

const fit = (w, h, maxArea) => { const k = Math.min(1, Math.sqrt(maxArea / (w * h))); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };

const rebuild = () => {
  const lut = state.luts[state.look];
  const a = before.array, b = after.array;
  let n = 0;
  if (state.view === 'image') {
    const px = state.pixels;
    for (let i = 0; i < px.length; i += 4, n++) {
      a[n * 3] = px[i] / 255; a[n * 3 + 1] = px[i + 1] / 255; a[n * 3 + 2] = px[i + 2] / 255;
      applyLut(lut, a[n * 3], a[n * 3 + 1], a[n * 3 + 2], b, n * 3);
    }
    dotSize.value = 0.042;
  } else {
    const m = LATTICE - 1;
    for (let z = 0; z <= m; z++) for (let y = 0; y <= m; y++) for (let x = 0; x <= m; x++, n++) {
      a[n * 3] = x / m; a[n * 3 + 1] = y / m; a[n * 3 + 2] = z / m;
      applyLut(lut, x / m, y / m, z / m, b, n * 3);
    }
    dotSize.value = 0.075;
  }
  dots.count = n;
  before.needsUpdate = true;
  after.needsUpdate = true;

  // Graded copy of the preview, computed once per image or look; the slider only cross-fades it.
  const { width: w, height: h } = $('preview');
  preview.globalAlpha = 1;
  preview.drawImage(state.source, 0, 0, w, h);
  const img = preview.getImageData(0, 0, w, h);
  const out = [0, 0, 0];
  for (let i = 0; i < img.data.length; i += 4) {
    applyLut(lut, img.data[i] / 255, img.data[i + 1] / 255, img.data[i + 2] / 255, out);
    img.data[i] = out[0] * 255; img.data[i + 1] = out[1] * 255; img.data[i + 2] = out[2] * 255;
  }
  graded.canvas.width = w; graded.canvas.height = h;
  graded.putImageData(img, 0, 0);
  previewDrawn = -1;
  syncUi();
};

const setImage = (source, w, h) => {
  state.source = source;
  const [sw, sh] = fit(w, h, MAX_POINTS);
  sample.canvas.width = sw; sample.canvas.height = sh;
  sample.drawImage(source, 0, 0, sw, sh);
  state.pixels = sample.getImageData(0, 0, sw, sh).data;
  const [pw, ph] = fit(w, h, 300 * 200);
  $('preview').width = pw; $('preview').height = ph;
  rebuild();
};

// Demo picture drawn in code (no photo, nothing to license): a dusk over water, picked for its spread of colors.
const demoImage = () => {
  const c = document.createElement('canvas');
  c.width = 600; c.height = 400;
  const x = c.getContext('2d');
  const grad = (y0, y1, stops) => { const g = x.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; };
  x.fillStyle = grad(0, 250, [[0, '#1b2a6b'], [0.45, '#7a4fa3'], [0.75, '#f08a4b'], [1, '#ffd27a']]);
  x.fillRect(0, 0, 600, 250);
  const sun = x.createRadialGradient(380, 235, 4, 380, 235, 130);
  sun.addColorStop(0, '#fff6d8'); sun.addColorStop(0.25, '#ffc66b'); sun.addColorStop(1, '#ff7a3c00');
  x.fillStyle = sun; x.fillRect(200, 80, 380, 180);
  const ridge = (base, amp, col, seed) => {
    x.fillStyle = col; x.beginPath(); x.moveTo(0, 250);
    for (let i = 0; i <= 600; i += 12) x.lineTo(i, base - amp * (0.5 + 0.5 * Math.sin(i * 0.013 + seed) * Math.cos(i * 0.031 + seed * 2)));
    x.lineTo(600, 250); x.fill();
  };
  ridge(215, 60, '#5b4a8f', 1); ridge(232, 48, '#3a3a78', 2.6); ridge(246, 34, '#22305c', 4.1);
  x.fillStyle = grad(250, 400, [[0, '#f3a55c'], [0.2, '#8c5f9a'], [0.6, '#2c4f8f'], [1, '#12244f']]);
  x.fillRect(0, 250, 600, 150);
  x.fillStyle = '#ffd98a66';
  for (let i = 0; i < 26; i++) x.fillRect(380 - (60 - i * 1.6) + Math.sin(i * 2.1) * 14, 254 + i * 5.5, (60 - i * 1.6) * 2, 2);
  x.fillStyle = grad(330, 400, [[0, '#2f7d4f'], [1, '#0f3d2b']]);
  x.beginPath(); x.moveTo(0, 400); x.lineTo(0, 345);
  for (let i = 0; i <= 260; i += 10) x.lineTo(i, 345 + i * 0.2 - 9 * Math.abs(Math.sin(i * 0.21)));
  x.lineTo(300, 400); x.fill();
  [['#e23b4e', 40, 372], ['#f2c230', 95, 384], ['#e23b4e', 150, 380], ['#f5f0e6', 200, 390], ['#3fc1c9', 70, 392]].forEach(([col, px, py]) => { x.fillStyle = col; x.beginPath(); x.arc(px, py, 6, 0, 7); x.fill(); });
  // Grain, so the smooth gradients spread into a cloud with some volume instead of thin curves.
  const img = x.getImageData(0, 0, 600, 400);
  for (let i = 0; i < img.data.length; i++) if (i % 4 !== 3) img.data[i] += (Math.random() - 0.5) * 34;
  x.putImageData(img, 0, 0);
  return c;
};

// ---------- UI ----------
const buildLooks = () => {
  $('looks').replaceChildren(...Object.keys(state.luts).map((name) => {
    const b = document.createElement('button');
    b.className = 'pill'; b.textContent = name; b.dataset.look = name;
    b.onclick = () => { state.look = name; rebuild(); };
    return b;
  }));
};

const syncUi = () => {
  document.querySelectorAll('[data-look]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.look === state.look)));
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  $('auto').setAttribute('aria-pressed', String(state.auto));
  const lut = state.luts[state.look];
  $('info').textContent = state.view === 'image'
    ? `${dots.count.toLocaleString('en')} pixels of the picture, each placed at its own red, green and blue. LUT: ${lut.size} points per axis.`
    : `The LUT itself: a ${LATTICE} x ${LATTICE} x ${LATTICE} grid of colors, and where each one is sent.`;
};

const loadFiles = async (fileList) => {
  for (const f of [...fileList]) { // copied first: the input is cleared (and its live list emptied) before the first await returns
    try {
      if (/\.cube$/i.test(f.name)) {
        if (f.size > 40e6) throw new Error('That .cube file is larger than 40 MB.');
        const lut = parseCube(await f.text());
        const name = f.name.replace(/\.cube$/i, '').slice(0, 28);
        state.luts[name] = lut; state.look = name;
        buildLooks(); rebuild(); status('');
      } else if (f.type.startsWith('image/')) {
        const bmp = await createImageBitmap(f);
        setImage(bmp, bmp.width, bmp.height); status('');
      } else status(`${f.name}: drop an image or a .cube LUT.`);
    } catch (e) {
      status(/LUT|cube/i.test(e.message) ? `${f.name}: ${e.message}` : `Could not read ${f.name}.`);
    }
  }
};

$('files').onchange = (e) => { loadFiles(e.target.files); e.target.value = ''; };
$('pick').onclick = () => $('files').click();
$('auto').onclick = () => { state.auto = !state.auto; syncUi(); };
$('amount').oninput = (e) => { state.auto = false; state.amount = +e.target.value / 100; syncUi(); };
document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => { state.view = b.dataset.view; rebuild(); }; });
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drag'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('drag'); loadFiles(e.dataTransfer.files); });

buildLooks();
const demo = demoImage();
setImage(demo, demo.width, demo.height);

// ---------- loop ----------
renderer.setAnimationLoop((t) => {
  if (state.auto) state.amount = 0.5 - 0.5 * Math.cos(t * 0.0011); // eases out at both ends, so before and after each get a pause
  amount.value = state.amount;
  const pct = Math.round(state.amount * 100);
  if (pct !== previewDrawn) {
    previewDrawn = pct;
    const { width: w, height: h } = $('preview');
    preview.globalAlpha = 1; preview.drawImage(state.source, 0, 0, w, h);
    preview.globalAlpha = state.amount; preview.drawImage(graded.canvas, 0, 0);
    $('pct').textContent = pct === 0 ? 'Original' : `Graded ${pct}%`;
    if (!$('amount').matches(':active')) $('amount').value = pct;
  }
  controls.update();
  renderer.render(scene, camera);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
