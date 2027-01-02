import type { ParticleSystem } from "./particleModules";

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
  return Math.fround((n & 0x7fffff) * Math.fround(1 / 0x7fffff));
}
function first(seed: number) {
  return draw(seed, nextWord(nextWord(nextWord(seed))));
}

// Scalar Rand and each lane of Rand4 use the same four-word state.
export function createRandomStream(seed: number) {
  let a = seed,
    b = nextWord(a),
    c = nextWord(b),
    d = nextWord(c);
  function word() {
    const next = draw(a, d);
    a = b;
    b = c;
    c = d;
    d = next;
    return next >>> 0;
  }
  return { word, value: () => unit(word()) };
}

export type RandomStream = ReturnType<typeof createRandomStream>;

// Each Rand4 draw advances every lane, even for a partial group.
function sampleGroup<T>(sample: (lane: number) => T) {
  const group: T[] = [];
  return (index: number) => {
    const lane = index & 3;
    if (lane === 0) {
      for (let i = 0; i < 4; i++) group[i] = sample(i);
    }
    return group[lane];
  };
}

// InitialModule::Start (0xB11010) consumes a draw even for a constant
// property. GenerateProcedural (0xB0EBA0) already drew the lifetime.
function initialSamples(
  attributes: RandomStream,
  initial: ParticleSystem["InitialModule"],
  lifetime?: number,
) {
  const particleSeed = attributes.word();
  return {
    seed: particleSeed,
    lifetime: lifetime ?? attributes.value(),
    size: attributes.value(),
    sizeY: initial.size3D ? attributes.value() : 0,
    sizeZ: initial.size3D ? attributes.value() : 0,
    rotation: attributes.value(),
    rotationX: initial.rotation3D ? attributes.value() : 0,
    rotationY: initial.rotation3D ? attributes.value() : 0,
    color: attributes.value(),
    speed: unit(first(particleSeed + 0x96aa4de3)),
    reverse: unit(first(particleSeed + 0xff2bb1a4)),
  };
}

export type ParticleRandom = ReturnType<typeof createParticleRandom>;
export type BirthSamples = ReturnType<ParticleRandom["birth"]>;

// ResetSeeds (0xAD0CF0) picks one seed per activation. Initial and Shape
// start independent streams from that same seed, even in automatic mode.
export function createParticleRandom(system: ParticleSystem) {
  const seed =
    system.autoRandomSeed === false
      ? (system.randomSeed ?? 0)
      : Math.floor(Math.random() * 0x100000000);
  const { InitialModule: initial, ShapeModule: shape } = system;
  const lanes = () =>
    Array.from({ length: 4 }, (_, i) => createRandomStream(seed + 0x16f * i));
  const attributes = lanes();
  const positions = shape && lanes();
  const position = sampleGroup((i) => {
    const random = positions?.[i];
    return {
      shapeA: random?.value() ?? 0,
      shapeB: random?.value() ?? 0,
      shapeC: random && shape?.type !== 4 ? random.value() : 0,
    };
  });
  const regular = sampleGroup((i) => initialSamples(attributes[i], initial));
  const lifetimes = new Float32Array(4);
  const procedural = sampleGroup((i) =>
    initialSamples(attributes[i], initial, lifetimes[i]),
  );
  return {
    seed,
    delay: unit(first(seed)),
    emission: createRandomStream(seed),
    birth(index: number) {
      return { ...regular(index), ...position(index) };
    },
    prewarmLifetime(lane: number) {
      lifetimes[lane] = attributes[lane].value();
      return lifetimes[lane];
    },
    // UpdateProcedural (0xADB18C) runs ShapeModule::Start once over all
    // committed particles, regardless of the original emission records.
    prewarmBirth(lane: number, slot: number) {
      return { ...procedural(lane), ...position(slot) };
    },
  };
}

// RenderJobCommon (0xED1170) derives the flip choices from the particle.
export function flipSamples(seed: number) {
  return {
    u: unit(first(seed + 0x294fb5c7)),
    v: unit(first(seed + 0x00d4cb82)),
  };
}

export function randomVector(seed: number) {
  const b = nextWord(seed),
    c = nextWord(b);
  const x = draw(seed, nextWord(c));
  const y = draw(b, x);
  return { x: unit(x), y: unit(y), z: unit(draw(c, y)) };
}

// ForceModule (0xAEEC80) reads X and Y before the local Z force.
export function forceSamples(seed: number) {
  return randomVector(seed + 0x12460f3b);
}

// VelocityModule (0xF84160) takes three consecutive draws. Rotation,
// UV start/frame, gravity, size, noise, limit and color each restart RandN.
export function lifetimeSamples(seed: number) {
  return {
    ...randomVector(seed + 0xe0fbd834),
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
