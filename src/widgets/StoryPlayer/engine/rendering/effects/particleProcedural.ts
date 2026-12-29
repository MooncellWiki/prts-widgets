import { repeats, type Curve, type ParticleSystem } from "./particleModules";

const f32 = Math.fround;
// PC 2801 globalgamemanagers, both Fixed Timestep and Maximum Particle Timestep.
export const maxParticleStep = f32(0.0333333);

// CurvesSupportProcedural (0xAC9F70 -> 0x4921D0) accepts at most eight
// polynomial segments. Only clamped tails can add a constant segment.
function procedural(curve: Curve) {
  const fits = ({
    m_Curve: keys,
    m_PreInfinity,
    m_PostInfinity,
  }: Curve["maxCurve"]) => {
    let segments = keys.length - 1;
    if (keys[0].time !== 0) {
      if (repeats(m_PreInfinity)) return false;
      segments++;
    }
    if (keys[keys.length - 1].time !== 1) {
      if (repeats(m_PostInfinity)) return false;
      segments++;
    }
    return segments <= 8;
  };
  return (
    curve.minMaxState === 0 ||
    curve.minMaxState === 3 ||
    (fits(curve.maxCurve) && (curve.minMaxState !== 2 || fits(curve.minCurve)))
  );
}

// PC 2801 DetermineSupportsProcedural (0xACA0E0) for modules admitted by
// unsupportedModule. Prewarm and bounds use the same predicate.
export function supportsProcedural(system: ParticleSystem) {
  const {
    InitialModule: initial,
    ShapeModule: shape,
    VelocityModule: velocity,
    RotationModule: rotation,
  } = system;
  return !(
    system.moveWithTransform !== 0 ||
    system.stopAction ||
    (velocity && ![velocity.x, velocity.y, velocity.z].every(procedural)) ||
    (rotation && !procedural(rotation.curve)) ||
    (shape && shape.type !== 5 && shape.arc.mode !== 0) ||
    system.NoiseModule ||
    system.ClampVelocityModule ||
    initial.gravityModifier.minMaxState !== 0 ||
    initial.startLifetime.scalar === Infinity
  );
}
