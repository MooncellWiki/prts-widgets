import type { Vector3 } from "./particleModules";

// PC 2801, UnityPlayer RVA 0xEF0780 and 0xEEFA80. Improved Perlin noise
// uses the standard permutation and this engine's 16 gradient directions.
// prettier-ignore
const permutation = [
  151,160,137,91,90,15,131,13,201,95,96,53,194,233,7,225,
  140,36,103,30,69,142,8,99,37,240,21,10,23,190,6,148,
  247,120,234,75,0,26,197,62,94,252,219,203,117,35,11,32,
  57,177,33,88,237,149,56,87,174,20,125,136,171,168,68,175,
  74,165,71,134,139,48,27,166,77,146,158,231,83,111,229,122,
  60,211,133,230,220,105,92,41,55,46,245,40,244,102,143,54,
  65,25,63,161,1,216,80,73,209,76,132,187,208,89,18,169,
  200,196,135,130,116,188,159,86,164,100,109,198,173,186,3,64,
  52,217,226,250,124,123,5,202,38,147,118,126,255,82,85,212,
  207,206,59,227,47,16,58,17,182,189,28,42,223,183,170,213,
  119,248,152,2,44,154,163,70,221,153,101,155,167,43,172,9,
  129,22,39,253,19,98,108,110,79,113,224,232,178,185,112,104,
  218,246,97,228,251,34,242,193,238,210,144,12,191,179,162,241,
  81,51,145,235,249,14,239,107,49,192,214,31,181,199,106,157,
  184,84,204,176,115,121,50,45,127,4,150,254,138,236,205,93,
  222,114,67,29,24,72,243,141,128,195,78,66,215,61,156,180,
];
// prettier-ignore
const gradients = [
  [1,1,0], [-1,1,0], [1,-1,0], [-1,-1,0],
  [1,0,1], [-1,0,1], [1,0,-1], [-1,0,-1],
  [0,1,1], [0,-1,1], [0,1,-1], [0,-1,-1],
  [1,1,0], [-1,1,0], [0,-1,1], [0,-1,-1],
];

function fade(t: number) {
  return t * t * t * (t * (6 * t - 15) + 10);
}
function slope(t: number) {
  return 30 * t * t * (t - 1) * (t - 1);
}

// Differentiate the weighted dot products at the eight lattice corners.
// Only the first two partials are needed by the curl below.
function derivatives(x: number, y: number, z: number, frequency: number) {
  x = Math.fround(x * frequency);
  y = Math.fround(y * frequency);
  z = Math.fround(z * frequency);
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z);
  x -= ix;
  y -= iy;
  z -= iz;
  const u = fade(x),
    v = fade(y),
    w = fade(z);
  const du = slope(x),
    dv = slope(y);
  let dx = 0,
    dy = 0;
  for (let i = 0; i < 2; i++) {
    const px = permutation[(ix + i) & 255];
    const wx = i ? u : 1 - u;
    for (let j = 0; j < 2; j++) {
      const pxy = permutation[(px + iy + j) & 255];
      const wy = j ? v : 1 - v;
      for (let k = 0; k < 2; k++) {
        const g = gradients[permutation[(pxy + iz + k) & 255] & 15];
        const dot = g[0] * (x - i) + g[1] * (y - j) + g[2] * (z - k);
        const wz = k ? w : 1 - w;
        dx += wy * wz * (wx * g[0] + dot * (i ? du : -du));
        dy += wx * wz * (wy * g[1] + dot * (j ? dv : -dv));
      }
    }
  }
  return [dx * frequency, dy * frequency] as const;
}

const f32 = Math.fround;

// NoiseModule::CalculateNoise (0xEE2C50) picks one 3D offset per system.
export function noiseOffset(seed: number): Vector3 {
  function nextState(value: number) {
    return Math.imul(value, 0x6c078965) + 1;
  }
  const b = nextState(seed),
    c = nextState(b);
  let last = nextState(c);
  function axis(value: number) {
    const t = value ^ (value << 11);
    last = last ^ (last >>> 19) ^ t ^ (t >>> 8);
    return f32(100 * f32((last & 0x7fffff) * f32(1 / 0x7fffff)));
  }
  return { x: axis(seed), y: axis(b), z: axis(c) };
}

// NoiseModule::CalculateNoiseJob (0xEECBF0), High quality, one octave.
// This is an additive velocity in simulation space, evaluated before clamping.
export function curlNoise(
  position: Vector3,
  offset: Vector3,
  scroll: number,
  frequency: number,
  strength: number,
): Vector3 {
  const x = f32(position.x + offset.x),
    y = f32(position.y + offset.y),
    z = f32(position.z + offset.z);
  const shiftedX = f32(x + 100);
  const a = derivatives(z, y, f32(x + scroll), frequency);
  const b = derivatives(shiftedX, z, f32(y + scroll), frequency);
  const c = derivatives(y, shiftedX, f32(z + scroll), frequency);
  return {
    x: strength * (c[0] - b[1]),
    y: strength * (a[0] - c[1]),
    z: strength * (b[0] - a[1]),
  };
}
