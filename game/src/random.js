// Seeded randomness: a small mulberry32 generator plus value noise, so the same
// seed always grows the same terrain, the same rings and the same clouds.

/** A deterministic PRNG from a 32-bit seed; returns floats in [0, 1). */
export function createRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smoothstep interpolation between 0 and 1. */
function smooth(t) {
  return t * t * (3 - 2 * t);
}

/** 1D value noise: deterministic rolling hills from a seed. */
export function makeNoise1D(seed) {
  const rand = createRandom(seed);
  const grid = new Float64Array(512);
  for (let i = 0; i < grid.length; i += 1) grid[i] = rand() * 2 - 1;
  return function noise1(x) {
    const xi = Math.floor(x);
    const xf = x - xi;
    const a = grid[((xi % 512) + 512) % 512];
    const b = grid[(((xi + 1) % 512) + 512) % 512];
    return a + (b - a) * smooth(xf);
  };
}

/** 2D value noise: deterministic bumps over the ground plane. */
export function makeNoise2D(seed) {
  const rand = createRandom(seed);
  const grid = [];
  for (let y = 0; y < 64; y += 1) {
    const row = new Float64Array(64);
    for (let x = 0; x < 64; x += 1) row[x] = rand() * 2 - 1;
    grid.push(row);
  }
  return function noise2(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const x0 = ((xi % 64) + 64) % 64;
    const x1 = (x0 + 1) % 64;
    const y0 = ((yi % 64) + 64) % 64;
    const y1 = (y0 + 1) % 64;
    const top = grid[y0][x0] + (grid[y0][x1] - grid[y0][x0]) * smooth(xf);
    const bottom = grid[y1][x0] + (grid[y1][x1] - grid[y1][x0]) * smooth(xf);
    return top + (bottom - top) * smooth(yf);
  };
}
