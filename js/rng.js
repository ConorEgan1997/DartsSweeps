// Randomness for the draw.
//
// Every choice uses the browser's Web Crypto random number generator
// (crypto.getRandomValues), which is seeded from the operating system's
// entropy source — the same generator used for encryption keys.
// randInt uses rejection sampling so every outcome is exactly equally likely
// (a plain `value % n` would favour some outcomes very slightly).

const buf = new Uint32Array(1);
const next32 = () => { crypto.getRandomValues(buf); return buf[0]; };

/** A uniformly random whole number from 0 to n-1. */
export function randInt(n) {
  if (!Number.isInteger(n) || n < 1) throw new RangeError('randInt needs n >= 1');
  const limit = Math.floor(0x100000000 / n) * n; // largest multiple of n below 2^32
  let x;
  do { x = next32(); } while (x >= limit);
  return x % n;
}

/** Where inside the winning segment the pointer stops (cosmetic only, kept for replays). */
export function randFrac() {
  return 0.12 + 0.76 * (next32() / 0x100000000);
}
