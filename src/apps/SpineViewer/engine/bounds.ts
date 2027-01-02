import { FPS } from "./anims";
import spine from "./runtime/spine-webgl";

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const FALLBACK_BOUNDS: Bounds = { x0: -200, y0: 0, x1: 200, y1: 400 };

const MIN_VISIBLE_ALPHA = 0.02;
const XY_STRIDE = 2;
const CLIPPED_VERTEX_STRIDE = 8;
// clipTriangles 要求传入 light / dark Color；twoColor=false 且取景只读 xy，仅作占位。
const DUMMY_COLOR = new spine.Color(1, 1, 1, 1);

export function isValidBounds(b: Bounds): boolean {
  return (
    Number.isFinite(b.x0) &&
    Number.isFinite(b.x1) &&
    Number.isFinite(b.y0) &&
    Number.isFinite(b.y1) &&
    b.x1 > b.x0 &&
    b.y1 >= b.y0
  );
}

/** 合并多个动作的可见范围；全部为空时才回退到默认范围，避免空动作污染连播取景。 */
export function mergeBounds(list: readonly (Bounds | null)[]): Bounds {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const b of list) {
    if (!b || !isValidBounds(b)) continue;
    x0 = Math.min(x0, b.x0);
    y0 = Math.min(y0, b.y0);
    x1 = Math.max(x1, b.x1);
    y1 = Math.max(y1, b.y1);
  }
  const merged: Bounds = { x0, y0, x1, y1 };
  return isValidBounds(merged) ? merged : FALLBACK_BOUNDS;
}

/** 合并同一动作各采样帧的可见范围。 */
export class AnimationBounds {
  readonly value: Bounds = {
    x0: Infinity,
    y0: Infinity,
    x1: -Infinity,
    y1: -Infinity,
  };
  private readonly verts: number[] = [];
  private readonly clipper = new spine.SkeletonClipping();

  addPose(sk: spine.Skeleton): void {
    try {
      for (const slot of sk.drawOrder) {
        const att = slot.bone.active ? slot.getAttachment() : null;
        // 同 SkeletonRenderer.draw：遮罩本身的透明度不影响裁剪。
        if (att instanceof spine.ClippingAttachment) {
          this.clipper.clipStart(slot, att);
          continue;
        }
        if (
          (att instanceof spine.RegionAttachment ||
            att instanceof spine.MeshAttachment) &&
          sk.color.a * slot.color.a * att.color.a >= MIN_VISIBLE_ALPHA
        ) {
          this.addAttachment(slot, att);
        }
        // 结束插槽也在遮罩内，即使它没有可见附件，也要在这里解除裁剪。
        this.clipper.clipEndWithSlot(slot);
      }
    } finally {
      this.clipper.clipEnd();
    }
  }

  private addAttachment(
    slot: spine.Slot,
    att: spine.RegionAttachment | spine.MeshAttachment,
  ): void {
    const v = this.verts;
    const region = att instanceof spine.RegionAttachment;
    const n = region ? 8 : att.worldVerticesLength;
    spine.Utils.setArraySize(v, n, 0);
    if (region) att.computeWorldVertices(slot.bone, v, 0, XY_STRIDE);
    else att.computeWorldVertices(slot, 0, n, v, 0, XY_STRIDE);

    if (!this.clipper.isClipping()) {
      this.addVertices(v, XY_STRIDE);
      return;
    }
    const triangles = region
      ? spine.webgl.SkeletonRenderer.QUAD_TRIANGLES
      : att.triangles;
    this.clipper.clipTriangles(
      v,
      n,
      triangles,
      triangles.length,
      att.uvs,
      DUMMY_COLOR,
      DUMMY_COLOR,
      false,
    );
    // twoColor=false 时每个顶点依次为 xy、rgba、uv，取景只读 xy。
    this.addVertices(this.clipper.clippedVertices, CLIPPED_VERTEX_STRIDE);
  }

  private addVertices(v: number[], stride: number): void {
    const b = this.value;
    for (let i = 0; i < v.length; i += stride) {
      b.x0 = Math.min(b.x0, v[i]);
      b.x1 = Math.max(b.x1, v[i]);
      b.y0 = Math.min(b.y0, v[i + 1]);
      b.y1 = Math.max(b.y1, v[i + 1]);
    }
  }
}

/** 采样单个动作（或初始姿态）全程的可见范围，骨骼单位、不算翻转；无可见几何时返回 null。 */
export function sampleAnimationBounds(
  sk: spine.Skeleton,
  anim: spine.Animation | null,
  pose: (anim: spine.Animation | null, t: number) => void,
  samples: number,
): Bounds | null {
  const sx = sk.scaleX;
  const bounds = new AnimationBounds();
  const frames = anim ? Math.round(anim.duration * FPS) : 0;
  const step = Math.max(1, Math.ceil(frames / samples));
  try {
    sk.scaleX = 1;
    for (let f = 0; f < frames; f += step) {
      pose(anim, f / FPS);
      bounds.addPose(sk);
    }
    // 显式采样终点，避免 frames 不能被 step 整除时漏掉末帧（含 0 帧定格姿态）。
    pose(anim, anim ? anim.duration : 0);
    bounds.addPose(sk);
  } finally {
    sk.scaleX = sx;
  }
  return isValidBounds(bounds.value) ? bounds.value : null;
}
