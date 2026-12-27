import type {
  Curve,
  ParticleSystem,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleModules";

export function constant(scalar: number): Curve {
  return {
    minMaxState: 0,
    scalar,
    minScalar: scalar,
    maxCurve: { m_Curve: [] },
  };
}

// A zero-angle cone at the origin moves at one unit per second along Z.
// The linear alpha ramp is quantized to a Color32 before material tinting.
export function burstSettings(): ParticleSystem {
  const origin = { x: 0, y: 0, z: 0 };
  const white = { r: 1, g: 1, b: 1, a: 1 };
  return {
    lengthInSec: 1,
    looping: false,
    prewarm: false,
    playOnAwake: true,
    simulationSpeed: 1,
    startDelay: constant(0),
    moveWithTransform: 1,
    emitterVelocityMode: 0,
    scalingMode: 1,
    InitialModule: {
      maxNumParticles: 1,
      customEmitterVelocity: origin,
      size3D: false,
      startSizeY: constant(1),
      rotation3D: false,
      startRotationX: constant(0),
      startRotationY: constant(0),
      startRotation: constant(0),
      randomizeRotationDirection: 0,
      gravityModifier: constant(0),
      startLifetime: constant(0.04),
      startSize: constant(1),
      startSpeed: constant(1),
      startColor: { minMaxState: 0, minColor: white, maxColor: white },
    },
    EmissionModule: {
      rateOverTime: constant(0),
      rateOverDistance: constant(0),
      m_Bursts: [
        { time: 0, countCurve: constant(1), cycleCount: 1, probability: 1 },
      ],
    },
    ShapeModule: {
      type: 4,
      length: 0,
      angle: 0,
      radius: { value: 0 },
      radiusThickness: 1,
      arc: { value: 360, mode: 0, spread: 0 },
      m_Position: origin,
      m_Rotation: origin,
      m_Scale: { x: 1, y: 1, z: 1 },
      m_Texture: null,
      alignToDirection: false,
      randomDirectionAmount: 0,
      sphericalDirectionAmount: 0,
      randomPositionAmount: 0,
    },
    ColorModule: {
      gradient: {
        minMaxState: 1,
        maxGradient: {
          m_Mode: 0,
          m_NumColorKeys: 1,
          m_NumAlphaKeys: 2,
          key0: { ...white, a: 0 },
          key1: white,
          ctime0: 0,
          atime0: 0,
          atime1: 65535,
        },
      },
    },
  };
}

export function localBurst() {
  const s = burstSettings();
  delete s.ShapeModule;
  delete s.ColorModule;
  s.moveWithTransform = 0;
  s.InitialModule.startLifetime = constant(1);
  s.InitialModule.startSpeed = constant(0);
  s.InitialModule.size3D = true;
  s.InitialModule.startSize = constant(2);
  return s;
}
