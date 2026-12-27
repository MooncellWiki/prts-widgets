import { property, type AnimatedNode } from "./animation";

export interface UVScript {
  keepInitOffset?: number;
  protectMainUV?: number;
  protectSecondUV?: number;
  useSharedMaterial?: number;
  _propertyName?: string;
  tweenRepeat?: number;
  tweenAnmTime?: number;
  xspeed?: number;
  yspeed?: number;
  useSecondMap?: number;
  secondMapName?: string;
  secondXSpeed?: number;
  secondYSpeed?: number;
  _rotateTex1?: number;
  _rotateTex2?: number;
  _rotateTex3?: number;
  _rotateTex4?: number;
  angle1?: number;
  _angle2?: number;
  _angle3?: number;
  _angle4?: number;
}

// FxUVTweener / Advance and FxUVRotation apply to the bound material.
// Keep the transform on the instance even for useSharedMaterial.
export function uvMatrix(
  node: AnimatedNode,
  scripts: UVScript[],
  name: string,
  time: number,
  sx: number,
  sy: number,
  x: number,
  y: number,
) {
  let degrees = 0;
  const slot =
    name === "_MainTex"
      ? 0
      : name.startsWith("_DissolveTex")
        ? 1
        : name.startsWith("_Distur")
          ? 2
          : 3;
  for (const s of scripts) {
    if ([s._rotateTex1, s._rotateTex2, s._rotateTex3, s._rotateTex4][slot]) {
      const key = slot === 0 ? "angle1" : `_angle${slot + 1}`;
      degrees =
        property(node, key)?.[0] ??
        property(node, s._propertyName ?? "_Rotation")?.[slot] ??
        [s.angle1, s._angle2, s._angle3, s._angle4][slot] ??
        0;
    }
    if (s.xspeed === undefined) continue;
    const main = name === "_MainTex";
    if (!main && (!s.useSecondMap || name !== s.secondMapName)) continue;
    const elapsed = node.activeTime ?? time;
    const t =
      s.tweenRepeat === 0
        ? Math.min(elapsed, s.tweenAnmTime ?? elapsed)
        : elapsed;
    const dx = (main ? s.xspeed : s.secondXSpeed) ?? 0;
    const dy = (main ? s.yspeed : s.secondYSpeed) ?? 0;
    x = (s.keepInitOffset ? x : 0) + 2 * t * dx;
    y = (s.keepInitOffset ? y : 0) + 2 * t * dy;
    // FxUVTweener.Update and FxUVTweenerAdvance.Update wrap the pair
    // only when the map scrolls. Remainder would break negative speeds.
    const repeat =
      s.tweenRepeat ?? (main ? s.protectMainUV : s.protectSecondUV);
    if ((dx || dy) && repeat) {
      x -= Math.floor(x);
      y -= Math.floor(y);
    }
  }
  if (!degrees) return { sx, sy, xy: 0, yx: 0, x, y };
  const a = (degrees * Math.PI) / 180,
    c = Math.cos(a),
    sn = Math.sin(a);
  return {
    sx: sx * c,
    sy: sy * c,
    xy: -sy * sn,
    yx: sx * sn,
    x: x + (1 - c + sn) / 2,
    y: y + (1 - c - sn) / 2,
  };
}
