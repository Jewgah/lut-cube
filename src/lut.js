// 3D LUT core: parse a .cube file, build a LUT from a function, apply one with trilinear interpolation.
// A LUT is { size, min, max, data } with data in .cube order: red varies fastest, then green, then blue.

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

export const parseCube = (text) => {
  let size = 0, min = [0, 0, 0], max = [1, 1, 1];
  const vals = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const parts = line.split(/\s+/);
    if (/^([-+.\d]|nan\b|inf)/i.test(line)) { vals.push(+parts[0], +parts[1], +parts[2]); continue; }
    const key = parts[0].toUpperCase();
    if (key === 'LUT_1D_SIZE') throw new Error('This is a 1D LUT. Only 3D .cube LUTs are supported.');
    if (key === 'LUT_3D_SIZE') size = parseInt(parts[1], 10);
    else if (key === 'DOMAIN_MIN') min = parts.slice(1, 4).map(Number);
    else if (key === 'DOMAIN_MAX') max = parts.slice(1, 4).map(Number);
    // TITLE and any other keyword: ignored
  }
  if (!(size >= 2 && size <= 129)) throw new Error('No valid LUT_3D_SIZE found in this file.');
  const data = Float32Array.from(vals);
  if (data.length !== size ** 3 * 3) throw new Error(`A ${size}-point LUT needs ${size ** 3} rows, this file has ${Math.floor(vals.length / 3)}.`);
  if (data.some(Number.isNaN) || [...min, ...max].some(Number.isNaN) || min.some((v, i) => max[i] <= v)) throw new Error('This .cube file has unreadable values.');
  return { size, min, max, data };
};

// Sample fn(r, g, b) -> [r, g, b] on a size^3 lattice.
export const makeLut = (size, fn) => {
  const data = new Float32Array(size ** 3 * 3);
  const m = size - 1;
  let i = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const c = fn(r / m, g / m, b / m);
    data[i++] = clamp01(c[0]); data[i++] = clamp01(c[1]); data[i++] = clamp01(c[2]);
  }
  return { size, min: [0, 0, 0], max: [1, 1, 1], data };
};

// Writes the graded color (clamped to 0..1) into out[o..o+2].
export const applyLut = (lut, r, g, b, out, o = 0) => {
  const { size: n, min, max, data } = lut;
  const m = n - 1;
  const x = clamp01((r - min[0]) / (max[0] - min[0])) * m;
  const y = clamp01((g - min[1]) / (max[1] - min[1])) * m;
  const z = clamp01((b - min[2]) / (max[2] - min[2])) * m;
  const x0 = Math.min(Math.floor(x), m - 1), y0 = Math.min(Math.floor(y), m - 1), z0 = Math.min(Math.floor(z), m - 1);
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const base = (x0 + y0 * n + z0 * n * n) * 3;
  const dx = 3, dy = n * 3, dz = n * n * 3;
  for (let c = 0; c < 3; c++) {
    const i = base + c;
    const c00 = data[i] + (data[i + dx] - data[i]) * fx;
    const c10 = data[i + dy] + (data[i + dy + dx] - data[i + dy]) * fx;
    const c01 = data[i + dz] + (data[i + dz + dx] - data[i + dz]) * fx;
    const c11 = data[i + dz + dy] + (data[i + dz + dy + dx] - data[i + dz + dy]) * fx;
    const c0 = c00 + (c10 - c00) * fy, c1 = c01 + (c11 - c01) * fy;
    out[o + c] = clamp01(c0 + (c1 - c0) * fz);
  }
};

// ---------- built-in looks (plain color math, sampled into a 33-point LUT) ----------
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const curve = (x, k) => x + (x * x * (3 - 2 * x) - x) * k; // k = contrast
const sat = (c, s) => { const l = luma(...c); return c.map((v) => l + (v - l) * s); };

const LOOK_FNS = {
  'Teal & Orange': (r, g, b) => {
    const l = luma(r, g, b);
    const c = sat([curve(r, 0.5), curve(g, 0.5), curve(b, 0.5)], 1.15);
    return [c[0] - 0.07 * (1 - l) + 0.1 * l, c[1] + 0.03, c[2] + 0.09 * (1 - l) - 0.1 * l];
  },
  'Warm Film': (r, g, b) => {
    const c = sat([curve(r, 0.3), curve(g, 0.3), curve(b, 0.3)], 0.82);
    return [0.05 + 0.93 * c[0] * 1.05, 0.04 + 0.92 * c[1], 0.05 + 0.84 * c[2]];
  },
  'Bleach Bypass': (r, g, b) => sat([curve(r, 1), curve(g, 1), curve(b, 1)], 0.4),
  'Cross Process': (r, g, b) => [curve(r, 0.9), curve(g, 0.4) * 1.04 + 0.02, 0.16 + 0.66 * b],
  'Night Blue': (r, g, b) => {
    const c = sat([r, g, b], 0.6);
    return [c[0] * 0.62, c[1] * 0.78, 0.06 + c[2] * 0.95];
  },
};

export const LOOKS = Object.fromEntries(Object.entries(LOOK_FNS).map(([name, fn]) => [name, makeLut(33, fn)]));
