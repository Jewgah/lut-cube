// npm test: fails if the .cube parser or the trilinear lookup breaks.
import assert from 'node:assert/strict';
import { applyLut, makeLut, parseCube, LOOKS } from '../src/lut.js';

const near = (a, b, eps = 1e-5) => a.every((v, i) => Math.abs(v - b[i]) < eps);
const out = [0, 0, 0];
const at = (lut, r, g, b) => { applyLut(lut, r, g, b, out); return [...out]; };

// Text in the exact shape LUTMatch writes: TITLE, LUT_3D_SIZE, then "r g b" rows with 6 decimals, red fastest.
const cubeText = (n, fn, header = `TITLE "LUTMatch"\nLUT_3D_SIZE ${n}\n`) => {
  let t = header;
  const m = n - 1;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) t += fn(r / m, g / m, b / m).map((v) => v.toFixed(6)).join(' ') + '\n';
  return t;
};

// Identity survives parse + lookup, which also proves the red-fastest ordering (a wrong order would swap channels).
const id = parseCube(cubeText(17, (r, g, b) => [r, g, b]));
assert.equal(id.size, 17);
for (const p of [[0.25, 0.5, 0.75], [0, 0, 0], [1, 1, 1], [0.9, 0.1, 0.33], [1, 0, 0.5]]) assert.ok(near(at(id, ...p), p), `identity ${p}`);

// A linear LUT is reproduced exactly by trilinear interpolation, even on a 2-point lattice.
const inv = parseCube(cubeText(2, (r, g, b) => [1 - r, 1 - g, 1 - b]));
assert.ok(near(at(inv, 0.2, 0.5, 0.9), [0.8, 0.5, 0.1]));

// Comments, blank lines, CRLF, DOMAIN lines and out-of-range input.
const dom = parseCube(`# made by hand\r\n\r\nDOMAIN_MIN 0 0 0\r\nDOMAIN_MAX 2 2 2\r\n${cubeText(2, (r, g, b) => [r, g, b], 'LUT_3D_SIZE 2\n').replace(/\n/g, '\r\n')}`);
assert.ok(near(at(dom, 1, 1, 1), [0.5, 0.5, 0.5]), 'DOMAIN_MAX 2 halves the input');
assert.ok(near(at(id, -1, 2, 0.5), [0, 1, 0.5]), 'input is clamped');

// makeLut agrees with the function it samples, and every built-in look stays inside 0..1.
const lin = makeLut(5, (r, g, b) => [b, r, g]);
assert.ok(near(at(lin, 0.1, 0.6, 0.8), [0.8, 0.1, 0.6]));
for (const [name, lut] of Object.entries(LOOKS)) assert.ok(lut.data.every((v) => v >= 0 && v <= 1), `${name} in range`);

// Bad files are refused with a message, never half-loaded.
assert.throws(() => parseCube('LUT_1D_SIZE 4\n0 0 0\n'), /1D LUT/);
assert.throws(() => parseCube('TITLE "x"\n0 0 0\n'), /LUT_3D_SIZE/);
assert.throws(() => parseCube('LUT_3D_SIZE 2\n0 0 0\n1 1 1\n'), /needs 8 rows/);
assert.throws(() => parseCube(cubeText(2, () => [NaN, 0, 0])), /unreadable/);
assert.throws(() => parseCube('LUT_3D_SIZE 2\n' + '0.5 abc 0\n'.repeat(8)), /unreadable/);

console.log('lut self-check passed');
