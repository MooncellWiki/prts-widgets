// 2801 RandN (0xAC4E90) initializes each SIMD lane from the particle seed
// plus a module-specific offset. Random01 (0xACF510) uses the low 23 bits.
function nextWord(n: number) {
  return (Math.imul(1812433253, n) + 1) | 0;
}
function draw(first: number, last: number) {
  const x = first ^ (first << 11);
  return x ^ (x >>> 8) ^ last ^ (last >>> 19);
}
function unit(n: number) {
  return Math.fround((n & 0x7fffff) / 0x7fffff);
}
function first(seed: number) {
  return draw(seed, nextWord(nextWord(nextWord(seed))));
}

// VelocityModule (0xF84160) takes three consecutive draws. Rotation,
// UV start/frame, gravity, size, noise, limit and color each restart RandN.
export function lifetimeSamples(seed: number) {
  const a = seed + 0xe0fbd834;
  const b = nextWord(a),
    c = nextWord(b);
  const x = draw(a, nextWord(c));
  const y = draw(b, x);
  return {
    x: unit(x),
    y: unit(y),
    z: unit(draw(c, y)),
    rotation: unit(first(seed + 0x6aed452e)),
    startFrame: unit(first(seed + 0x56b3dbb0)),
    frame: unit(first(seed + 0x13740583)),
    row: unit(first(seed + 0xaf502044)),
    gravity: unit(first(seed + 0xe2b7c3c3)),
    size: unit(first(seed + 0x8d2c8431)),
    noise: unit(first(seed + 0x3edcba94)),
    limit: unit(first(seed + 0x13371337)),
    // ColorModule::Update uses the vector at RVA 0x187BD70.
    color: unit(first(seed + 0x591bc05c)),
  };
}
