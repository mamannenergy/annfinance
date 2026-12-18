/**
 * Deterministic pseudo-random helpers. Every price on the exchange is a pure
 * function of (symbol, time), so the browser and the server always agree on a
 * price without sharing state.
 */

/** 32-bit FNV-1a hash of a string. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mix three integers into a well-distributed unsigned 32-bit hash. */
export function hash3(a: number, b: number, c: number): number {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h ^ (b | 0), 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h ^ (c | 0), 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h ^ ((c / 4294967296) | 0), 0x165667b1);
  h ^= h >>> 13;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Uniform number in [0, 1). */
export function u01(a: number, b: number, c: number): number {
  return hash3(a, b, c) / 4294967296;
}

/** Approximately standard-normal number (Irwin–Hall with 4 uniforms). */
export function gauss(a: number, b: number, c: number): number {
  const s =
    u01(a, b, c) +
    u01(a ^ 0x5bd1e995, b + 101, c) +
    u01(a ^ 0x1b873593, b + 211, c) +
    u01(a ^ 0x68e31da4, b + 307, c);
  return (s - 2) * 1.7320508075688772;
}

/**
 * One octave of value noise: Gaussian values on a grid spaced `period` apart,
 * linearly interpolated. Returns roughly N(0, 1).
 */
export function valueNoise(seed: number, octave: number, t: number, period: number): number {
  const x = t / period;
  const k = Math.floor(x);
  const f = x - k;
  const a = gauss(seed, octave, k);
  const b = gauss(seed, octave, k + 1);
  return a + (b - a) * f;
}

export function smoothstep(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return x * x * (3 - 2 * x);
}
