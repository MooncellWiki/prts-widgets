import { BlendModeFilter, Graphics, type Container } from "pixi.js";

import { STORY_HEIGHT, STORY_WIDTH } from "../../types";

import { property } from "./animation";

import type { EffectNode } from "./effectInstance";

export interface VolumeBlur {
  weight: number;
  spread: number;
  degree: number;
}

// The back texture can be larger than the viewport (Pixi's texture pool).
// Clamp each sample to the actual frame, including on a cropped camera.
export function backdrop(gl: string, gpu: string) {
  return new BlendModeFilter({
    gl: {
      functions: `uniform vec4 uInputClamp;
 uniform highp vec4 uInputSize;
 vec4 sampleScene(vec2 p){return texture(uBackTexture,clamp(p,uInputClamp.xy,uInputClamp.zw));}`,
      main: gl,
    },
    gpu: {
      functions: `fn sampleScene(p: vec2f)->vec4f {return textureSample(uBackTexture,uSampler,clamp(p,gfu.uInputClamp.xy,gfu.uInputClamp.zw));}`,
      main: gpu,
    },
  });
}

// Approximate HGMobileBlur's downsample and diagonal taps in one pass.
// The mask belongs to the volume's own layer, below subsequent AVG panels.
export function attachBlur(
  root: Container,
  node: EffectNode,
  settings: VolumeBlur,
) {
  const rect = new Graphics()
    .rect(-STORY_WIDTH / 2, -STORY_HEIGHT / 2, STORY_WIDTH, STORY_HEIGHT)
    .fill(0xffffff);
  const taps = [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((y) => [1, 2, 3].map((i) => [i * x, i * y])),
  );
  const sum = (uv: string, vec: string) =>
    taps
      .map(([x, y]) => `sampleScene(${uv}+d*${vec}(${x}.0,${y}.0))`)
      .join("+");
  const filter = backdrop(
    `vec2 d=uInputSize.zw*uBlend*front.a;
 finalColor=(back*4.0+${sum("vTextureCoord", "vec2")})/16.0;`,
    `let d=gfu.uInputSize.zw*blendUniforms.uBlend*front.a;
 out=(back*4.0+${sum("uv", "vec2f")})/16.0;`,
  );
  filter.resources.blendUniforms.uniforms.uBlend =
    settings.spread * settings.degree;
  rect.filters = [filter];
  rect.on("destroyed", () => filter.destroy());
  root.addChild(rect);
  return () => {
    rect.alpha = Math.max(
      0,
      Math.min(1, property(node, "weight")?.[0] ?? settings.weight),
    );
    rect.visible = node.visible && rect.alpha > 0;
  };
}
