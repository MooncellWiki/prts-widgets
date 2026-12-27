import { curveIntegral, curveRange } from "./particleCurveRange";
import { inverseLifetime, particleReciprocal } from "./particleLifetime";
import {
  colorByte,
  createCurveSampler,
  createSheetSampler,
  emitsOverTime,
  linearVelocity,
  mix,
  normalizedAge,
  prepareLifetimeColor,
  sample,
  sampleColor,
  type Color,
  type Curve,
  type ParticleSystem,
  type Vector3,
} from "./particleModules";
import { curlNoise, noiseOffset } from "./particleNoise";
import {
  clippedBirths,
  maxParticleStep,
  particleStep,
  ProceduralPrewarm,
  supportsProcedural,
} from "./particleProcedural";
import {
  createParticleRandom,
  forceSamples,
  lifetimeSamples,
  type BirthSamples,
  type RandomStream,
} from "./particleRandom";
import { vec, add, scale, mul, rotate, euler } from "./transform";

const f32 = Math.fround;
const defaultSamples = lifetimeSamples(0);
// Update1b (0xAD7738) checks the selected step before accumulating time.
const minParticleStep = Math.fround(1e-5);
// StartModules (0xAD557B–0xAD55FA) clamps the burst's birth fraction.
const birthFraction = f32(1e-6);
// UnityPlayer RVA 0x1761560, shared by direction normalization and speed limits.
const minLengthSq = Math.fround(1e-30);

export interface EmitterSpace {
  stopped?: boolean;
  position: Vector3;
  gravity?: Vector3;
  toLocalVector?: (v: Vector3) => Vector3;
  transformVector: (v: Vector3) => Vector3;
}

export interface Particle {
  seed: number;
  position: Vector3;
  velocity: Vector3;
  agePercent: number;
  inverseLifetime: number;
  startSizeX: number;
  startSizeY: number;
  sizeX: number;
  sizeY: number;
  rotationX: number;
  rotationY: number;
  rotation: number;
  framePosition: number;
  frame: number;
  color: Color;
  alive: boolean;
}

// ShapeModule::Start -> StartCone (0xEFC190) -> EmitterStoreData (0xF0D6B0).
// The radial sample interpolates squared radii, with a 0.01 floor even at
// full thickness. Normalize the direction AFTER scaling its XY components.
function startCone(
  shape: NonNullable<ParticleSystem["ShapeModule"]>,
  arcSample: number,
  radiusSample: number,
) {
  const azimuth = (arcSample * shape.arc.value * Math.PI) / 180;
  const r = Math.sqrt(
    mix(1, Math.max(0.01, 1 - shape.radiusThickness), radiusSample),
  );
  const x = r * Math.cos(azimuth);
  const y = r * Math.sin(azimuth);
  const angle = (shape.angle * Math.PI) / 180;
  const sin = Math.sin(angle),
    cos = Math.cos(angle);
  const norm = Math.hypot(r * sin, cos);
  return {
    position: { x: shape.radius.value * x, y: shape.radius.value * y, z: 0 },
    direction: { x: (x * sin) / norm, y: (y * sin) / norm, z: cos / norm },
  };
}

interface State extends Particle {
  forceZ: number;
  rotationSign: 1 | -1;
  startColor: Color;
  baseVelocity: Vector3;
  random: ReturnType<typeof lifetimeSamples>;
}

function initialColor(
  color: ParticleSystem["InitialModule"]["startColor"],
  phase: number,
  random: number,
): Color {
  const { r, g, b, a } = sampleColor(color, phase, random);
  return {
    r: colorByte(r) / 255,
    g: colorByte(g) / 255,
    b: colorByte(b) / 255,
    a: colorByte(a) / 255,
  };
}

// InitialModule::Start (0xB11010) keeps a segment per property across
// batches. Two instances of the same prefab can be on different segments.
function prepareBirth({
  InitialModule: initial,
  ShapeModule: shape,
}: ParticleSystem) {
  return {
    lifetime: createCurveSampler(initial.startLifetime),
    size: createCurveSampler(initial.startSize),
    sizeY: initial.size3D ? createCurveSampler(initial.startSizeY) : undefined,
    rotation: createCurveSampler(initial.startRotation),
    speed: createCurveSampler(initial.startSpeed),
    shapeRotation: shape && euler(shape.m_Rotation),
  };
}

function normalizedAxis(axis: Vector3) {
  const lengthSq = axis.x * axis.x + axis.y * axis.y + axis.z * axis.z;
  return f32(lengthSq) > minLengthSq
    ? mul(axis, 1 / Math.sqrt(lengthSq))
    : undefined;
}

function spawn(
  system: ParticleSystem,
  space: EmitterSpace,
  phase: number,
  birthPhase: number,
  start: ReturnType<typeof prepareBirth>,
  samples: BirthSamples,
  lifetimeInverse: number,
): State {
  const initial = system.InitialModule;
  // InitialModule::Start (0xB11010) bounds the sampled sizes.
  const sizeX = Math.max(0, start.size(phase, samples.size));
  const sizeY = start.sizeY
    ? Math.max(0, start.sizeY(phase, samples.sizeY))
    : sizeX;
  // StartModules (0xAD5320) gives InitialModule the step endpoint.
  // Only StartVelocity (0xAD5F10) gets the interpolated birth phase.
  const speed = start.speed(birthPhase, samples.speed);
  const shape = system.ShapeModule;
  const { shapeRotation } = start;
  let offset = vec(),
    direction: Vector3;
  let alignX = 0,
    alignY = 0;
  if (shape && shapeRotation) {
    const cone =
      shape.type === 5
        ? {
            // StartBox draws Z, Y, X in that order.
            position: vec(
              0.5 - samples.shapeC,
              0.5 - samples.shapeB,
              0.5 - samples.shapeA,
            ),
            direction: vec(0, 0, 1),
          }
        : startCone(shape, samples.shapeA, samples.shapeB);
    // EmitterStoreData (0xF0D6B0) adds the untransformed cone angles to
    // the initial rotation, even when only the Z start curve is enabled.
    if (shape.alignToDirection) {
      const { x, y, z } = cone.direction;
      alignX = -Math.atan2(y, Math.hypot(x, z));
      alignY = Math.atan2(x, -z);
    }
    // PC ShapeModule::Start 0xF0FC13 selects ConeVolume for type 8.
    const depth = shape.type === 8 ? shape.length * samples.shapeC : 0;
    offset = add(
      shape.m_Position,
      rotate(
        shapeRotation,
        scale(add(cone.position, mul(cone.direction, depth)), shape.m_Scale),
      ),
    );
    offset = space.transformVector(offset);
    // EmitterStoreData (0xF0D6B0) normalizes in shape space. StartParticles
    // (0xAD5A00) supplies the full emitter basis for world-space shapes.
    const axis = rotate(shapeRotation, scale(cone.direction, shape.m_Scale));
    // A collapsed direction falls back to +Z before the emitter transform.
    direction = space.transformVector(normalizedAxis(axis) ?? vec(0, 0, 1));
  } else {
    // InitialModule::Start (0xB11010) normalizes the third column of
    // the birth matrix. A collapsed column yields zero initial velocity.
    direction = normalizedAxis(space.transformVector(vec(0, 0, 1))) ?? vec();
  }

  const force = system.ForceModule;
  // ForceModule::Update (0xAF2CF1) dispatches all three axes on x.minMaxState.
  const forceZ = force
    ? sample(
        { ...force.z, minMaxState: force.x.minMaxState === 3 ? 3 : 0 },
        0,
        forceSamples(samples.seed).z,
      )
    : 0;
  const startColor = initialColor(initial.startColor, phase, samples.color);
  const baseVelocity = mul(direction, speed);
  const position = add(space.position, offset);
  // InitialModule::Start (0xB1152D) and RotationModule (0xAFC929) test
  // reverse < random01 without guarding zero, so random01 === 0 flips even at 0.
  const reverse = Math.max(0, Math.min(1, initial.randomizeRotationDirection));
  const sign = samples.reverse <= reverse ? -1 : 1;
  return {
    seed: samples.seed,
    forceZ: f32(forceZ),
    rotationSign: sign,
    startColor,
    baseVelocity,
    random: defaultSamples,
    framePosition: 0,
    frame: 0,
    position,
    velocity: { ...baseVelocity },
    agePercent: 0,
    inverseLifetime: lifetimeInverse,
    startSizeX: sizeX,
    startSizeY: sizeY,
    sizeX,
    sizeY,
    rotationX:
      alignX +
      (initial.rotation3D
        ? sign * sample(initial.startRotationX, 0, samples.rotationX)
        : 0),
    rotationY:
      alignY +
      (initial.rotation3D
        ? sign * sample(initial.startRotationY, 0, samples.rotationY)
        : 0),
    rotation: sign * start.rotation(phase, samples.rotation),
    color: { ...startColor },
    alive: true,
  };
}

// ClampVelocityModule::Update (2801 RVA 0xB01470), MagnitudeUpdateTpl
// (0xAF8720). Dampen only the excess speed, relative to a 30 Hz step.
function limitVelocity(
  velocity: Vector3,
  cap: number,
  dampen: number,
  dt: number,
) {
  const { x, y, z } = velocity;
  const speedSq = x * x + y * y + z * z;
  // MagnitudeUpdateTpl (0xAF83B0) masks degenerate directions even when
  // a Hermite segment dips below zero. Moving particles keep the signed cap.
  if (Math.fround(speedSq) <= minLengthSq) {
    velocity.x = velocity.y = velocity.z = 0;
    return;
  }
  const speed = Math.sqrt(speedSq);
  if (speed <= cap || dampen === 0) return;
  const retained = (1 - dampen) ** (30 * Math.abs(dt));
  const ratio = (cap + (speed - cap) * retained) / speed;
  velocity.x *= ratio;
  velocity.y *= ratio;
  velocity.z *= ratio;
}

type CurveSampler = ReturnType<typeof createCurveSampler>;

function prepareNoise(
  noise: NonNullable<ParticleSystem["NoiseModule"]>,
  seed: number,
  scrollSpeed: CurveSampler,
) {
  const frequency = Math.max(f32(1e-4), Math.min(100000, noise.frequency));
  return {
    origin: noiseOffset(seed),
    frequency,
    divisor: noise.damping ? frequency : 1,
    strength: createCurveSampler(noise.strength),
    scrollSpeed,
    scroll: 0,
  };
}

// CalculateNoise (0xEE2C50) balances the live range over jobs of at most
// 500 particles. Each job starts on a four-particle boundary.
function noiseJobSize(count: number) {
  const jobs = Math.ceil(count / 500);
  return 4 * Math.ceil(count / (4 * jobs));
}

interface SimulationFrame {
  space: EmitterSpace;
  noise: ReturnType<typeof prepareNoise> | undefined;
  forceAxis: Vector3;
  gravity: Vector3 | undefined;
  randomGravity: CurveSampler | undefined;
  linear: ReturnType<typeof linearVelocity>;
  angular: CurveSampler | undefined;
  limit: { magnitude: CurveSampler; dampen: number } | undefined;
}

// ForceModule::Update (0xAF2C90 → 0xAEFBE0) rounds each multiply and
// stores the sum as a float before the next step or speed-based UV lookup.
function applyForce(speed: number, axis: number, force: number, dt: number) {
  const acceleration = f32(f32(axis) * force);
  return f32(f32(speed) + f32(acceleration * dt));
}

// GetGravity (0xB0FF00) supplies a world vector. UpdateProcedural
// (0xADAE0B) applies the constant modifier before the local transform.
// Incremental simulation samples its modifier during each step.
function simulationGravity(space: EmitterSpace, scale: number) {
  const gravity = space.gravity ?? vec(0, -9.81);
  const scaled = (value: number) => f32(f32(value) * f32(scale));
  const world = vec(scaled(gravity.x), scaled(gravity.y), scaled(gravity.z));
  const local = space.toLocalVector?.(world);
  return local ? vec(f32(local.x), f32(local.y), f32(local.z)) : world;
}

// UpdateProcedural (0xADAD10) reconstructs initial motion and gravity from
// the compacted emission record. Modules read the stored age percentage.
function integrateProcedural(
  system: ParticleSystem,
  p: State,
  { gravity, forceAxis, linear }: SimulationFrame,
  recordAge: number,
  remainingLifetime: number,
) {
  const remaining = f32(remainingLifetime * p.inverseLifetime);
  const elapsed = Math.max(0, Math.min(1, f32(1 - remaining)));
  p.agePercent = f32(100 * elapsed);
  // 0xF81027 multiplies by 0.01f again, which can change the sampled key.
  const t = normalizedAge(p.agePercent);
  for (const axis of ["x", "y", "z"] as const) {
    // 0xADB7EB–0xADB8E1 stores the impulse and base speed separately
    // from the drift used by speed-based sheet animation.
    const delta = gravity ? f32(gravity[axis] * recordAge) : 0;
    const speed = f32(p.baseVelocity[axis]);
    const travel = f32(f32(speed * recordAge) + f32(0.5 * recordAge * delta));
    p.position[axis] = f32(f32(p.position[axis]) + travel);
    p.baseVelocity[axis] = f32(speed + delta);
    let drift = 0;
    if (linear && system.VelocityModule) {
      // VelocityModule::UpdateProcedural (0xF86210).
      const curve = system.VelocityModule[axis];
      const r = p.random[axis];
      const area = curveIntegral(curve, t, r, linear.optimized);
      p.position[axis] = f32(p.position[axis] + f32(area / p.inverseLifetime));
      drift = linear.procedural[axis](t, r);
    }
    if (p.forceZ !== 0 && forceAxis[axis] !== 0) {
      // ForceModule::UpdateProcedural (0xAE99E0) integrates in normalized
      // time, then scales velocity by lifetime and distance by its square.
      const lifetime = particleReciprocal(p.inverseLifetime);
      const impulse = f32(p.forceZ * t);
      const speed = f32(impulse * lifetime);
      const distance = f32(f32(0.5 * impulse * t) * squareFloat(lifetime));
      p.baseVelocity[axis] = f32(
        f32(p.baseVelocity[axis]) + f32(forceAxis[axis] * speed),
      );
      p.position[axis] = f32(
        f32(p.position[axis]) + f32(forceAxis[axis] * distance),
      );
    }
    p.velocity[axis] = f32(p.baseVelocity[axis] + f32(drift));
  }
  if (system.RotationModule) {
    // RotationModule::UpdateProcedural (0xB01F80).
    const angle = curveIntegral(
      system.RotationModule.curve,
      t,
      p.random.rotation,
    );
    const turn = f32(angle * particleReciprocal(p.inverseLifetime));
    p.rotation = f32(f32(p.rotation) + p.rotationSign * turn);
  }
}

// UpdateModulesPreSimulationIncremental (0xADAA50). Only base velocity
// carries over. Force changes it permanently, noise is added for this step.
function integrate(
  particle: State,
  {
    space,
    noise,
    forceAxis,
    gravity,
    randomGravity,
    linear: v,
    angular,
    limit,
  }: SimulationFrame,
  phase: number,
  dt: number,
) {
  const { baseVelocity, forceZ, random } = particle;
  const { position, velocity } = particle;
  const t = normalizedAge(particle.agePercent);
  const drift = noise
    ? curlNoise(
        position,
        noise.origin,
        noise.scroll,
        noise.frequency,
        noise.strength(t, random.noise) / noise.divisor,
      )
    : { x: 0, y: 0, z: 0 };
  if (v) {
    // VelocityModule::Update (0xF85940) maps local velocity to simulation
    // space. Noise is already in that space.
    const extra = space.transformVector(
      vec(v.x(t, random.x), v.y(t, random.y), v.z(t, random.z)),
    );
    drift.x += extra.x;
    drift.y += extra.y;
    drift.z += extra.z;
  }
  if (gravity) {
    // 0xB138D9 multiplies a per-particle weight after the inverse transform.
    const weight = randomGravity ? randomGravity(phase, random.gravity) : 1;
    baseVelocity.x = f32(f32(baseVelocity.x) + f32(gravity.x * weight));
    baseVelocity.y = f32(f32(baseVelocity.y) + f32(gravity.y * weight));
    baseVelocity.z = f32(f32(baseVelocity.z) + f32(gravity.z * weight));
  }
  // RotationModule::Update (0xB01C10) reuses the initial direction.
  if (angular)
    particle.rotation +=
      particle.rotationSign * angular(t, random.rotation) * dt;
  if (forceZ !== 0) {
    baseVelocity.x = applyForce(baseVelocity.x, forceAxis.x, forceZ, dt);
    baseVelocity.y = applyForce(baseVelocity.y, forceAxis.y, forceZ, dt);
    baseVelocity.z = applyForce(baseVelocity.z, forceAxis.z, forceZ, dt);
  }
  // A rounded drift sum must not feed back into an unconstrained base.
  velocity.x = f32(f32(baseVelocity.x) + f32(drift.x));
  velocity.y = f32(f32(baseVelocity.y) + f32(drift.y));
  velocity.z = f32(f32(baseVelocity.z) + f32(drift.z));
  if (limit) {
    limitVelocity(velocity, limit.magnitude(t, random.limit), limit.dampen, dt);
    baseVelocity.x = f32(velocity.x - f32(drift.x));
    baseVelocity.y = f32(velocity.y - f32(drift.y));
    baseVelocity.z = f32(velocity.z - f32(drift.z));
  }
  position.x += velocity.x * dt;
  position.y += velocity.y * dt;
  position.z += velocity.z * dt;
}

function sizeFactor(particle: State, curve: CurveSampler) {
  // SizeModule::Update (0xB07BC0) clamps after curve interpolation.
  return Math.max(
    0,
    curve(normalizedAge(particle.agePercent), particle.random.size),
  );
}

// SimulateParticles (0xAD3F00) saturates at the next float after 100.
// Expired slots can still be sampled as padding on a subsequent step.
function nextAge(age: number, dtPercent: number, inverseLifetime: number) {
  return Math.min(100 + 2 ** -17, f32(age + f32(dtPercent * inverseLifetime)));
}

// UpdateModulesPreSimulationIncremental (0xADAA50) and SizeModule::Update
// (0xB07BC0) visit whole groups of four before UpdateBounds replaces the tail.
// Keep unused ages independently of copies moved into the live prefix.
function createCurvePadding(
  motion: (CurveSampler | undefined)[],
  size: (CurveSampler | undefined)[],
) {
  const needsPadding = (
    curve: CurveSampler | undefined,
  ): curve is CurveSampler => !!curve?.dependsOnHistory;
  const perStep = motion.filter(needsPadding);
  const sizeCurves = size.filter(needsPadding);
  if (!perStep.length && !sizeCurves.length) return;
  const ages = new Float32Array(4);
  const inverseLifetimes = new Float32Array(4);
  return {
    save(index: number, p: Particle) {
      const lane = index & 3;
      ages[lane] = p.agePercent;
      inverseLifetimes[lane] = p.inverseLifetime;
    },
    advance(count: number, dtPercent: number) {
      for (let i = count; i % 4 !== 0; i++) {
        const lane = i & 3;
        const t = normalizedAge(ages[lane]);
        // Both bounds are evaluated before the random blend. Discard its value.
        for (const curve of perStep) curve(t, 0);
        ages[lane] = nextAge(ages[lane], dtPercent, inverseLifetimes[lane]);
      }
    },
    updateSize(count: number) {
      if (!sizeCurves.length) return;
      for (let i = count; i % 4 !== 0; i++) {
        const t = normalizedAge(ages[i & 3]);
        for (const curve of sizeCurves) curve(t, 0);
      }
    },
    repeatLast(count: number, particles: Particle[]) {
      for (let i = count; i % 4 !== 0; i++) this.save(i, particles[count - 1]);
    },
  };
}

// UVModule::Transfer (0xF12960, 0x1CEF90) bounds each serialized scalar.
// The later sum of start frame and animated progress can still wrap.
function sheetCurve(curve: Curve): Curve {
  // Transfer stores the clamped scalars as float32.
  const clamp = (n: number) => f32(Math.max(0, Math.min(f32(0.9999), n)));
  return {
    ...curve,
    scalar: clamp(curve.scalar),
    minScalar: clamp(curve.minScalar),
  };
}

function squareFloat(value: number) {
  const x = f32(value);
  return f32(x * x);
}

type Sheet = NonNullable<ParticleSystem["UVModule"]>;

// UVModule::Update (0xF40C90) dispatches to lifetime, speed or FPS timing.
function prepareSheetTiming(uv: Sheet): {
  progress: (particle: State) => number;
  begin?: (render: boolean) => void;
} {
  if (uv.timeMode === 2) {
    // UpdateSheetTpl<2> (0xF13FB0) advances by elapsed seconds, independent
    // of the lifetime curve and cycles. A single row loops after tilesX.
    const count = uv.animationType === 1 ? uv.tilesX : uv.tilesX * uv.tilesY;
    const rate = f32(f32(uv.fps) / count);
    return {
      progress({ agePercent, inverseLifetime }) {
        const age =
          inverseLifetime > 0
            ? f32(normalizedAge(agePercent) / inverseLifetime)
            : 0;
        return f32(age * rate);
      },
    };
  }
  if (uv.timeMode === 1) {
    // 0xAB7D70 constructs a linear speed remap, including reversed ranges.
    // UpdateSheetTpl<1> (0xF13580) keeps the upper endpoint on the last tile.
    const x = f32(uv.speedRange.x),
      y = f32(uv.speedRange.y);
    const span = f32(y - x);
    const scale = Math.abs(span) > 1e-9 ? f32(1 / span) : x;
    const offset = f32(-x * scale);
    const cycles = f32(f32(uv.cycles) * f32(0.999999));
    return {
      progress({ velocity }) {
        // 0xF392F0 rounds the speed product and offset separately.
        const yz = f32(squareFloat(velocity.y) + squareFloat(velocity.z));
        const speed = f32(Math.sqrt(f32(yz + squareFloat(velocity.x))));
        const mapped = f32(f32(speed * scale) + offset);
        return f32(Math.min(1, Math.max(0, mapped)) * cycles);
      },
    };
  }
  // UpdateSheetTpl<0> (0xF141F0) repeats the curve over each cycle.
  // Only the whole-sheet, two-single-constant fast path scales its value.
  const curve = sheetCurve(uv.frameOverTime);
  const cycles = f32(uv.cycles);
  if (
    uv.animationType === 0 &&
    curve.minMaxState === 0 &&
    uv.startFrame.minMaxState === 0
  ) {
    const progress = f32(curve.scalar * cycles);
    return { progress: () => progress };
  }
  // 0xF3F0C0 -> 0xACC270 keeps the segment across lanes and frames.
  const sampler = createSheetSampler(curve);
  return {
    progress(p) {
      const t = f32(normalizedAge(p.agePercent) * cycles);
      return sampler.evaluate(t - Math.floor(t), p.random.frame);
    },
    begin: sampler.begin,
  };
}

function prepareSheet(uv: Sheet) {
  const startFrame = createSheetSampler(sheetCurve(uv.startFrame));
  const timing = prepareSheetTiming(uv);
  return {
    uv,
    startFrame: startFrame.evaluate,
    progress: timing.progress,
    begin:
      startFrame.begin || timing.begin
        ? (render: boolean) => {
            startFrame.begin?.(render);
            timing.begin?.(render);
          }
        : undefined,
  };
}

function updateFrame(sheet: ReturnType<typeof prepareSheet>, particle: State) {
  const { uv, startFrame } = sheet;
  const { random } = particle;
  const frame = f32(
    startFrame(0, random.startFrame) + sheet.progress(particle),
  );
  const { tilesX, tilesY } = uv;
  let progress = f32(frame - Math.floor(frame));
  if (uv.animationType === 1) {
    // UpdateSingleRow2Tpl (0xF2F930). The mesh count passed to rowMode=2 is
    // zero unless RenderMode Mesh (4) fills it (0xED40C0 -> 0xABB060); admitted
    // RenderMode 0/1 renderers therefore select row 0 for any rowIndex.
    const height = f32(f32(1 / (tilesX * tilesY)) * tilesX);
    let row = 0;
    if (uv.rowMode === 0) {
      // The fixed row goes through normalized coordinates first. For a
      // 5 by 5 sheet, row 1 rounds just below 1 and selects row 0.
      const index = Math.max(0, Math.min(tilesY - 1, uv.rowIndex));
      row = Math.floor(f32(f32(index * height) * tilesY));
    } else if (uv.rowMode === 1)
      row = Math.min(tilesY - 1, Math.floor(f32(random.row * tilesY)));
    const bottom = f32(row * height);
    const span = f32(f32(bottom + height) - bottom);
    progress = f32(bottom + f32(span * progress));
  }
  // The quad jobs (0xEA8E10, 0xE9C7A0) pass the full product to 0xED0B10.
  particle.framePosition = f32(progress * (tilesX * tilesY));
  particle.frame = Math.floor(particle.framePosition);
}

// KillParticles (0xAC0550) scans four slots at a time, highest index first.
// KillParticle (0xABA7F0) fills each hole from the tail. Check the group
// again because a replacement may also have expired on this step.
function compactParticles(
  particles: Particle[],
  liveCount: number,
  padding: ReturnType<typeof createCurvePadding>,
) {
  let first = 0;
  while (first < liveCount) {
    const before = liveCount;
    for (let i = Math.min(first + 4, before) - 1; i >= first; i--) {
      const p = particles[i];
      if (p.alive) continue;
      liveCount--;
      // CopyParticle (0xADCEF0) leaves the source slot intact.
      padding?.save(liveCount, particles[liveCount]);
      particles[i] = particles[liveCount];
      particles[liveCount] = p;
    }
    if (liveCount === before) first += 4;
  }
  return liveCount;
}

// cvttss2si eax returns INT_MIN for an invalid or out-of-range float.
function truncateInt32(value: number) {
  const x = f32(value);
  return x >= -0x80000000 && x < 0x80000000 ? Math.trunc(x) : -0x80000000;
}

// EmissionModule::EmitOverTime (0xAF19F0) shares the transferred
// rate and burst curves across the trial and live simulation.
function prepareEmission(system: ParticleSystem) {
  const { rateOverTime, m_Bursts } = system.EmissionModule;
  const duration = f32(system.lengthInSec);
  const sampleRate = emitsOverTime(rateOverTime)
    ? createCurveSampler(rateOverTime)
    : undefined;
  const burst = m_Bursts[0];
  const burstCount = burst && createCurveSampler(burst.countCurve);

  // EmitBursts (0xAF0D60) includes the left endpoint only.
  function emitBurst(from: number, to: number, stream?: RandomStream) {
    if (!burst || burst.time < from || burst.time >= to) return 0;
    // AccumulateBurst (0xAF0B80) draws an inclusive integer for two constants.
    const curve = burst.countCurve;
    if (curve.minMaxState === 0) return truncateInt32(curve.scalar);
    if (curve.minMaxState === 3) {
      const lo = truncateInt32(Math.min(curve.minScalar, curve.scalar));
      const hi = truncateInt32(Math.max(curve.minScalar, curve.scalar));
      // An overflowing upper endpoint can reverse the draw (0xAF0C8A).
      const width = hi + 1 - lo;
      if (!width) return lo;
      return lo + Math.sign(width) * ((stream?.word() ?? 0) % Math.abs(width));
    }
    return truncateInt32(burstCount(f32(to / duration), stream?.value() ?? 0));
  }

  // EmitOverTime samples the right endpoint of each part of a wrapped
  // interval. EmitCommon (0xAF17A0) carries only the fractional rate count.
  function emit(
    from: number,
    to: number,
    carry: number,
    stream?: RandomStream,
  ) {
    // A rounded prewarm start can be negative. Clamp the interval for
    // rates and bursts (0xAF1AB8, 0xAF1B9F) without changing the clock.
    from = Math.max(0, from);
    to = Math.max(0, to);
    // 0xAF19F0 consumes one draw even for a constant rate, before bursts.
    const random = stream?.value() ?? 0;
    const rate = (at: number) => {
      const value = sampleRate?.(f32(at / duration), random) ?? 0;
      // Both 0xAF1B06 and 0xAF1B77 select zero for a NaN sample.
      return value > 0 ? f32(value) : 0;
    };
    // 0xAF1AFD evaluates the new endpoint before the old tail (0xAF1B4A).
    // Even a zero-length head refreshes the shared segment cache.
    const endRate = rate(to);
    const wrap = from > to;
    const amount = wrap
      ? f32(f32(rate(duration) * f32(duration - from)) + f32(endRate * to))
      : f32(endRate * f32(to - from));
    const total = f32(carry + amount);
    // EmitCommon (0xAF17D5) truncates toward zero even for a negative
    // wrap tail. Keep the low bits for clipping, then subtract the
    // unsigned count rounded back to float (0xAF17EC–0xAF180E).
    const continuous =
      total >= -(2 ** 63) && total < 2 ** 64 ? Math.trunc(total) : 2 ** 63;
    const emitted = continuous < 0 ? f32(2 ** 64 + continuous) : continuous;
    carry = f32(total - emitted);
    const spacing = amount >= f32(1e-4) ? f32(1 / amount) : 1;
    // On wrap, extend the tail to include a burst exactly at duration.
    const extra = wrap
      ? emitBurst(from, f32(duration + 1e-4), stream) + emitBurst(0, to, stream)
      : emitBurst(from, to, stream);
    // 0xAF1BFB sign-extends the burst. Keep it separate until clipping
    // so even a rate above 2^53 cannot lose small burst groups.
    return { burst: extra, continuous, spacing, carry };
  }

  // ComputePrewarmStartParameters (0xAC8EF1–0xAC8F9C) steps on the
  // unwrapped clock. Only the sampled segments escape the trial. Both
  // curves of a range are always visited, regardless of its random weight.
  function trial(from: number, to: number) {
    if (!sampleRate?.dependsOnHistory && !burstCount?.dependsOnHistory) return;
    for (let t = from; f32(t + f32(1e-4)) < to;) {
      const next = f32(t + maxParticleStep);
      emit(f32(t % duration), f32(next % duration), 0);
      t = next;
    }
  }
  return { emit, trial };
}

// Deactivate -> Clear (0xAC9FC0 -> 0xAC8650) keeps the component's
// transferred curves. AwakeFromLoad (0xAC70D0) reuses their segments.
export function prepareParticleCurves(system: ParticleSystem) {
  // InitialModule::GetGravity (0xB0FF00) checks scalar before sampling
  // on the system clock, even for a two-constant range.
  const modifier = system.InitialModule.gravityModifier;
  const gravityModifier =
    modifier.scalar !== 0 ? createCurveSampler(modifier) : undefined;
  const { ClampVelocityModule: clamp, SizeModule: size } = system;
  // ClampVelocityModule::Update (0xB01470) skips MagnitudeUpdateTpl when dampen is 0.
  const limit =
    clamp && clamp.dampen > 0
      ? {
          magnitude: createCurveSampler(clamp.magnitude),
          dampen: clamp.dampen,
        }
      : undefined;
  return {
    emission: prepareEmission(system),
    start: prepareBirth(system),
    gravityModifier,
    linear: linearVelocity(system),
    angular:
      system.RotationModule && createCurveSampler(system.RotationModule.curve),
    limit,
    sizeX: size && createCurveSampler(size.curve),
    sizeY: size?.separateAxes ? createCurveSampler(size.y) : undefined,
    scrollSpeed:
      system.NoiseModule && createCurveSampler(system.NoiseModule.scrollSpeed),
    sheet: system.UVModule && prepareSheet(system.UVModule),
  };
}

export function createParticleSystem(
  system: ParticleSystem,
  emitter: () => EmitterSpace,
  initialCapacity = system.InitialModule.maxNumParticles,
  curves = prepareParticleCurves(system),
) {
  const {
    emission,
    start,
    gravityModifier,
    linear,
    angular,
    limit,
    sizeX,
    sizeY,
    sheet,
  } = curves;
  const streams = createParticleRandom(system);
  const duration = f32(system.lengthInSec);
  const inverseDuration = particleReciprocal(duration);
  const modifier = system.InitialModule.gravityModifier;
  // InitialModule.size3D enables all three axes (0xAC69C2) even with one
  // shared size curve. A later axis can inherit the previous axis's cache.
  const sharedSize3D =
    system.InitialModule.size3D && !sizeY && sizeX?.dependsOnHistory;
  const noise =
    system.NoiseModule &&
    curves.scrollSpeed &&
    prepareNoise(system.NoiseModule, streams.seed, curves.scrollSpeed);
  const padding = createCurvePadding(
    [linear?.x, linear?.y, linear?.z, angular, limit?.magnitude],
    [sizeX, sizeY],
  );
  const gradient = system.ColorModule?.gradient;
  const updateColor = gradient && prepareLifetimeColor(gradient);
  // Sample randomized lifetime curves once per particle, never once per frame.
  const randomize =
    system.UVModule ||
    system.RotationModule ||
    system.VelocityModule ||
    (gradient && gradient.minMaxState >= 2) ||
    [
      system.InitialModule.gravityModifier,
      system.SizeModule?.curve,
      system.SizeModule?.y,
      system.NoiseModule?.strength,
      limit && system.ClampVelocityModule?.magnitude,
    ].some((curve) => curve && curve.minMaxState >= 2);
  // Dead slots stay behind the compacted live prefix until the next emission.
  const particles: State[] = [];
  const births: State[] = [];
  let liveCount = 0;
  let totalBorn = 0;
  let carry = 0;
  let stopped = false;
  // Play (0xACF090) skips CalculateStartDelay on the prewarm flag alone.
  let delay = system.prewarm
    ? 0
    : f32(sample(system.startDelay, 0, streams.delay));
  let systemTime = 0;
  let pending = 0;
  let previousPosition: Vector3 | undefined;
  let emitterVelocity: Vector3 | undefined;

  // Update1b (0xAD7530) tracks world motion even while waiting for the burst.
  // A new or reactivated system has no previous frame to interpolate from.
  function trackEmitter(position: Vector3, seconds: number) {
    if (seconds > 0.0001) {
      if (system.emitterVelocityMode === 2)
        emitterVelocity = system.InitialModule.customEmitterVelocity;
      else if (previousPosition)
        emitterVelocity = mul(
          add(position, mul(previousPosition, -1)),
          1 / seconds,
        );
    }
    previousPosition = { ...position };
  }

  // InitialModule::Update folds a common weight into dt (0xB13A55)
  // before scaling world gravity and transforming to simulation space.
  // Two constants or curves share only the transformed dt impulse (0xB1354C).
  function stepGravity(frame: SimulationFrame, phase: number, dt: number) {
    if (!gravityModifier) return;
    const scale = frame.randomGravity
      ? dt
      : f32(dt * f32(gravityModifier(phase, 0)));
    frame.gravity = simulationGravity(frame.space, scale);
  }

  function updateExisting(
    frame: SimulationFrame,
    phase: number,
    active: number,
  ) {
    if (!liveCount) return;
    stepGravity(frame, phase, active);
    // NoiseModule::Update (0xEF15F0) advances scroll once for the live
    // range. Births on this step sample the same offset.
    if (noise)
      noise.scroll = f32(
        noise.scroll + f32(active * noise.scrollSpeed(phase, 1)),
      );
    const jobSize = noise ? noiseJobSize(liveCount) : 0;
    // 0xAD9E4E updates motion before 0xAD9E7D advances age and kills
    // particles. Even the last step of a dying particle can change a cache.
    let expired = false;
    const dtPercent = f32(active * 100);
    for (let i = 0; i < liveCount; i++) {
      // CalculateNoiseJob (0xEECBF0) has its own pair of curve segments.
      if (noise && i % jobSize === 0) noise.strength.resetForJob();
      const p = particles[i];
      integrate(p, frame, phase, active);
      p.agePercent = nextAge(p.agePercent, dtPercent, p.inverseLifetime);
      if (p.agePercent > 100) {
        p.alive = false;
        expired = true;
      }
    }
    padding?.advance(liveCount, dtPercent);
    if (expired) liveCount = compactParticles(particles, liveCount, padding);
  }

  function commitBirths(survivors: number) {
    let endLane = births.length;
    for (let i = 0; i < endLane;) {
      if (births[i].agePercent <= 100) i++;
      else {
        births[i] = births[--endLane];
        if (survivors) survivors--;
      }
    }
    // 0xAC98D0 fills the gap before the aligned batch from its tail.
    const gap = Math.min(survivors, -liveCount & 3);
    const remaining = survivors - gap;
    // If all births fit in the gap, Size still sees the previous tail.
    if (padding) {
      for (let i = remaining; i % 4 !== 0; i++) padding.save(i, births[i]);
    }
    for (let i = remaining; i < survivors; i++)
      particles[liveCount++] = births[i];
    for (let i = 0; i < remaining; i++) particles[liveCount++] = births[i];
    births.length = 0;
  }

  function createParticle(
    space: EmitterSpace,
    phase: number,
    birthPhase: number,
    samples: BirthSamples,
    lifetimeInverse = inverseLifetime(start.lifetime(phase, samples.lifetime)),
  ) {
    const p = spawn(
      system,
      space,
      phase,
      birthPhase,
      start,
      samples,
      lifetimeInverse,
    );
    if (randomize) p.random = lifetimeSamples(p.seed);
    return p;
  }

  function startParticles(
    frame: SimulationFrame,
    phase: number,
    active: number,
    rest: number,
    born: number,
    continuous: number,
    spacing: number,
  ) {
    // StartParticles (0xAD5A00) multiplies by the reciprocal. This is
    // separate from EmitOverTime's division and the procedural path.
    const initialPhase = f32(systemTime * inverseDuration);
    // StartModules interpolates the normalized endpoints for StartVelocity.
    const fromPhase = f32(f32(systemTime - active) * inverseDuration);
    const phaseDelta = f32(fromPhase - initialPhase);
    // AddNewParticles (0xAC66A0) reserves whole SIMD groups. StartModules
    // checks all rate lanes for expiry, even if capacity clipped the count.
    const aligned = Math.ceil(born / 4) * 4;
    // StartModules (0xAD5346, 0xAD557B) compares the signed low word.
    const rateLanes = continuous | 0;
    // Padded lanes also sample StartVelocity at their own birth phase.
    let lanes =
      padding || start.speed.dependsOnHistory
        ? aligned
        : Math.min(aligned, Math.max(born, rateLanes));
    let previousDt: number | undefined;
    for (let i = 0; i < lanes; i++) {
      // StartModules (0xAD5320) lays out rate births newest first, then
      // clamps the separate burst group to the end of the step.
      const fraction =
        i < rateLanes
          ? Math.max(birthFraction, Math.min(1, f32(f32(i + carry) * spacing)))
          : birthFraction;
      const dt = f32(active * fraction);
      const birthPhase = Math.max(
        0,
        Math.min(1, f32(initialPhase + f32(phaseDelta * fraction))),
      );
      const p = createParticle(
        frame.space,
        initialPhase,
        birthPhase,
        streams.birth(i),
      );
      // StartModules (0xAD5650) submits each group of four separately.
      if ((i & 3) === 0) noise?.strength.resetForJob();
      // A burst shares one duration and inverse transform across its lanes.
      if (dt !== previousDt) {
        stepGravity(frame, phase, dt);
        previousDt = dt;
      }
      integrate(p, frame, phase, dt);
      if (emitterVelocity) {
        const rewind = (active * (rest + fraction)) / system.simulationSpeed;
        p.position.x -= emitterVelocity.x * rewind;
        p.position.y -= emitterVelocity.y * rewind;
        p.position.z -= emitterVelocity.z * rewind;
      }
      p.agePercent = nextAge(0, f32(dt * 100), p.inverseLifetime);
      births[i] = p;
      // 0xAD5990 fills a hole from the aligned tail before truncation.
      // Even without curve history a replacement needs the full batch.
      if (p.agePercent > 100) lanes = aligned;
    }
    const previous = liveCount;
    commitBirths(born);
    totalBorn += liveCount - previous;
  }

  function updateAppearance() {
    if (!sizeX && !updateColor) return;
    for (let i = 0; i < liveCount; i++) {
      const p = particles[i];
      if (sizeX) {
        const x = sizeFactor(p, sizeX);
        p.sizeX = p.startSizeX * x;
        if (!sharedSize3D)
          p.sizeY = p.startSizeY * (sizeY ? sizeFactor(p, sizeY) : x);
      }
      updateColor?.(p.agePercent, p.random.color, p.startColor, p.color);
    }
    padding?.updateSize(liveCount);
    if (!sharedSize3D) return;
    // SizeModule::Update finishes each axis, including its padded lanes,
    // before the next one. Z only contributes to the next frame's cache.
    for (let i = 0; i < liveCount; i++) {
      const p = particles[i];
      p.sizeY = p.startSizeY * sizeFactor(p, sizeX);
    }
    padding?.updateSize(liveCount);
    for (let i = 0; i < liveCount; i++)
      sizeX(normalizedAge(particles[i].agePercent), 0);
    padding?.updateSize(liveCount);
  }

  // Keep frame/framePosition readable between updates and draws. Stateless
  // sheets can reuse the preview. History-sensitive curves run in slot order
  // on each PrepareForRenderThreaded (0xABBFBD -> 0xADA856). Their padded
  // lanes repeat the last live particle.
  function updateSheet(render: boolean) {
    if (!sheet || (render && !sheet.begin)) return;
    sheet.begin?.(render);
    for (let i = 0; i < liveCount; i++) updateFrame(sheet, particles[i]);
    if (!sheet.begin) return;
    for (let i = liveCount; i % 4 !== 0; i++) {
      const last = particles[liveCount - 1];
      sheet.startFrame(0, last.random.startFrame);
      sheet.progress(last);
    }
  }

  function simulate(frameSeconds: number, capacity: number, fixed: boolean) {
    // Update1b (0xAD7530) reads a float before multiplying by simulationSpeed.
    const seconds = f32(frameSeconds);
    const delta = f32(seconds * f32(system.simulationSpeed));
    if (delta <= 0 || (!liveCount && !system.looping && systemTime >= duration))
      return;
    const space = emitter();
    stopped = !!space.stopped;
    if (system.moveWithTransform === 1) trackEmitter(space.position, seconds);
    // 0xACDA60 selects the fixed step even for a smaller prewarm delta.
    const step = fixed
      ? maxParticleStep
      : f32(delta / Math.ceil(f32(delta / maxParticleStep)));
    if (step < minParticleStep) return;
    // Simulate (0xAD38C0) sets the procedural flag only for eligible systems.
    const procedural =
      fixed && supportsProcedural(system)
        ? new ProceduralPrewarm(capacity)
        : undefined;
    const frame = {
      space,
      linear,
      angular,
      limit,
      noise,
      gravity:
        procedural && gravityModifier
          ? simulationGravity(space, modifier.scalar)
          : undefined,
      randomGravity: modifier.minMaxState >= 2 ? gravityModifier : undefined,
      forceAxis: system.ForceModule
        ? space.transformVector(vec(0, 0, 1))
        : vec(),
    };
    // Update1b (0xAD7530) leaves a partial fixed step for the next frame.
    pending = f32(pending + delta);
    let elapsed = step;
    while (pending >= (fixed ? step : f32(1e-6))) {
      elapsed = particleStep(pending, duration, step, elapsed);
      const rest = Math.max(0, f32(f32(pending / elapsed) - 1));
      const remaining = f32(pending - elapsed);
      if (remaining === pending) break;
      pending = remaining;
      const active = f32(elapsed - delay);
      delay = Math.max(0, -active);
      if (active <= 0) continue;

      const from = systemTime;
      const end = f32(from + active);
      systemTime = system.looping
        ? f32(end % duration)
        : Math.min(duration, end);
      const phase = f32(systemTime / duration);
      if (!procedural) updateExisting(frame, phase, active);
      // Update1Incremental (0xAD6F40) stops emitting on the terminal tick.
      if (stopped || (!system.looping && systemTime >= duration)) continue;

      // Update1Incremental nudges the left endpoint when a step spans an
      // entire cycle, distinguishing a wrap from an empty interval.
      const emitted = emission.emit(
        elapsed >= duration ? f32(from + 1e-6) : from,
        systemTime,
        carry,
        streams.emission,
      );
      carry = emitted.carry;
      if (procedural) {
        procedural.record(systemTime, active, emitted);
        continue;
      }
      const { burst, continuous, spacing } = emitted;
      const born = clippedBirths(liveCount, capacity, continuous + burst);
      if (born < 0) {
        // A negative request can wrap back below the current slot count.
        // AddNewParticles lowers the destination (0xAC6751), then
        // CopyParticlesToUnalignedDst adds the same delta (0xAC9968).
        const end = Math.max(0, liveCount + 2 * born);
        while (liveCount > end) particles[--liveCount].alive = false;
        continue;
      }
      if (!born) continue;
      startParticles(frame, phase, active, rest, born, continuous, spacing);
    }
    procedural?.generate(
      duration,
      streams,
      start.lifetime,
      (phase, speedPhase, samples, lifetime, age, remainingLifetime) => {
        const p = createParticle(
          space,
          phase,
          speedPhase,
          samples,
          particleReciprocal(lifetime),
        );
        integrateProcedural(system, p, frame, age, remainingLifetime);
        particles[liveCount++] = p;
        totalBorn++;
      },
    );
    // UpdateProcedural (0xADB103) pads before Size. On regular steps Size
    // (0xAD73E0) sees the original lanes, then UpdateBounds (0xAD7875 ->
    // 0xAD7D2F) repeats the last particle for rendering and the next step.
    if (procedural) padding?.repeatLast(liveCount, particles);
    updateAppearance();
    padding?.repeatLast(liveCount, particles);
    updateSheet(false);
  }

  // Play -> Simulate -> ComputePrewarmStartParameters (0xAC8CC0).
  // At Play the requested time is zero. Walk back by the longest lifetime
  // and wrap the start into the loop before applying the fixed clock.
  if (system.looping && system.prewarm) {
    const max = curveRange(system.InitialModule.startLifetime)[1];
    const span = Number.isFinite(max) ? f32(Math.max(0, max)) : duration;
    // 0xAC8E0B–18 converts ceilf to int32 before returning to float.
    // Overflow can leave a negative phase even when the guard aborts.
    const cycles = truncateInt32(Math.ceil(f32(span / duration)));
    const from = f32(f32(f32(cycles) * duration) - span);
    const to = f32(from + span);
    systemTime = f32(from % duration);
    // 0xAC8EAD checks both unwrapped endpoints. On failure Simulate
    // stops and clears (0xAD3A15). The outer Play on the active object
    // resumes emission at the phase already stored above (0xACF1E5).
    if (f32(from + maxParticleStep) > from && f32(to + maxParticleStep) > to) {
      emission.trial(from, to);
      simulate(
        f32(span / Math.max(f32(0.001), f32(system.simulationSpeed))),
        initialCapacity,
        true,
      );
    }
  }

  function advanceTime(
    seconds: number,
    capacity = system.InitialModule.maxNumParticles,
  ) {
    simulate(seconds, capacity, false);
  }
  return {
    particles,
    advanceTime,
    prepareForRender: () => updateSheet(true),
    get totalBorn() {
      return totalBorn;
    },
    get liveCount() {
      return liveCount;
    },
    get stopped() {
      return stopped || (!system.looping && systemTime >= duration);
    },
  };
}
