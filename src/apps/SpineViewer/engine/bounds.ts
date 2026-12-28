import spine from "./runtime/spine-webgl";

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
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
        slot.color.a >= 0.02 &&
        att.color.a >= 0.02
      ) {
        this.addAttachment(slot, att);
      }
      // 结束插槽也在遮罩内，即使它没有可见附件，也要在这里解除裁剪。
      this.clipper.clipEndWithSlot(slot);
    }
    this.clipper.clipEnd();
  }

  private addAttachment(
    slot: spine.Slot,
    att: spine.RegionAttachment | spine.MeshAttachment,
  ): void {
    const v = this.verts;
    const region = att instanceof spine.RegionAttachment;
    const n = region ? 8 : att.worldVerticesLength;
    spine.Utils.setArraySize(v, n, 0);
    if (region) att.computeWorldVertices(slot.bone, v, 0, 2);
    else att.computeWorldVertices(slot, 0, n, v, 0, 2);

    if (!this.clipper.isClipping()) {
      this.addVertices(v, 2);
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
      slot.color,
      att.color,
      false,
    );
    // twoColor=false 时每个顶点依次为 xy、rgba、uv，取景只读 xy。
    this.addVertices(this.clipper.clippedVertices, 8);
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
