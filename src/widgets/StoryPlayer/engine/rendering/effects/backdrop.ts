import {
  Bounds,
  Filter,
  Graphics,
  Texture,
  TexturePool,
  UniformGroup,
  type Container,
  type FilterSystem,
  type RenderSurface,
} from "pixi.js";

import { STORY_HEIGHT, STORY_WIDTH } from "../../types";
import { downsamplePass, programs } from "../core/ScreenFilter";

import { property } from "./animation";

import type { EffectNode } from "./effectSimulation";

// A named GrabPass reads the first capture even when another renderer has
// drawn to this target in the meantime. Do not alias a pooled texture
// between cameras, render targets, or frames.
type Frame = Map<RenderSurface, Map<string, Texture>>;
const frames = new WeakMap<FilterSystem, Frame>();

function grab(system: FilterSystem, output: RenderSurface, name?: string) {
  const { renderer } = system;
  const target = renderer.renderTarget.getRenderTarget(output);
  const width = output instanceof Texture ? output.frame.width : target.width;
  const height =
    output instanceof Texture ? output.frame.height : target.height;
  const capture = () =>
    system.getBackTexture(target, new Bounds(0, 0, width, height));
  if (!name) return capture();
  let frame = frames.get(system);
  if (!frame) {
    const captures: Frame = new Map();
    frames.set(system, captures);
    renderer.runners.postrender.add({
      postrender() {
        for (const copies of captures.values())
          for (const texture of copies.values())
            TexturePool.returnTexture(texture);
        captures.clear();
      },
    });
    frame = captures;
  }
  let copies = frame.get(output);
  if (!copies) frame.set(output, (copies = new Map()));
  let texture = copies.get(name);
  if (!texture) copies.set(name, (texture = capture()));
  return texture;
}

// Sample the complete scene, not just the bounding box of the particle.
// Apply runs after rendering the displacement into a separate transparent
// texture, when the destination is still exactly the pre-pass scene.
export function backdrop(gl: string, gpu: string, grabName?: string) {
  const uniforms = new UniformGroup({
    uSceneScale: { type: "vec2<f32>", value: new Float32Array(2) },
    uSceneClamp: { type: "vec4<f32>", value: new Float32Array(4) },
    uBlend: { type: "f32", value: 1 },
  });
  const filter = new Filter({
    ...programs(
      "avg-grab",
      /* glsl */ `
uniform vec4 uOutputFrame;
uniform vec4 uInputSize;
uniform sampler2D uScene;
uniform vec2 uSceneScale;
uniform vec4 uSceneClamp;
uniform float uBlend;
vec4 sampleScene(vec2 p){
 vec2 uv=(p*uInputSize.xy+uOutputFrame.xy)*uSceneScale;
 return texture(uScene,clamp(uv,uSceneClamp.xy,uSceneClamp.zw));
}
void main(){
  vec4 front=sampleInput(vTextureCoord);
  ${gl}
  if(front.a==0.0) discard;
}`,
      /* wgsl */ `
struct BlendUniforms{uSceneScale:vec2f,uSceneClamp:vec4f,uBlend:f32}
@group(1) @binding(0) var<uniform> blendUniforms:BlendUniforms;
@group(1) @binding(1) var uScene:texture_2d<f32>;
fn sampleScene(p:vec2f)->vec4f{
 let uv=(p*gfu.uInputSize.xy+gfu.uOutputFrame.xy)*blendUniforms.uSceneScale;
 let bounds=blendUniforms.uSceneClamp;
 return textureSample(uScene,uSampler,clamp(uv,bounds.xy,bounds.zw));
}
@fragment
fn mainFragment(@location(0) uv:vec2f)->@location(0) vec4f{
  let front=sampleInput(uv);
  var out=vec4f(0.0);
  ${gpu}
  if(front.a==0.0){discard;}
  return out;
}`,
    ),
    resolution: "inherit",
    blendMode: "none",
    resources: { blendUniforms: uniforms, uScene: Texture.EMPTY.source },
  });
  filter.apply = (system, input, output, clear) => {
    const scene = grab(system, output, grabName);
    try {
      const { source, frame } = scene;
      const hx = 0.5 / source.pixelWidth,
        hy = 0.5 / source.pixelHeight;
      uniforms.uniforms.uSceneScale.set([1 / source.width, 1 / source.height]);
      uniforms.uniforms.uSceneClamp.set([
        hx,
        hy,
        frame.width / source.width - hx,
        frame.height / source.height - hy,
      ]);
      uniforms.update();
      filter.resources.uScene = source;
      system.applyFilter(filter, input, output, clear);
    } finally {
      filter.resources.uScene = Texture.EMPTY.source;
      if (!grabName) TexturePool.returnTexture(scene);
    }
  };
  return filter;
}

export interface VolumeBlur {
  weight: number;
  spread: number;
  degree: number;
  resMode: number;
  quality: number;
}

// HGMobileBlurRenderer.Render (0x186D909F0). A global volume interpolates
// its degree from the inactive profile's zero before pass selection.
export function blurPlan(settings: VolumeBlur, weight = settings.weight) {
  const degree =
    Math.max(0, Math.min(1, weight)) * Math.max(0, settings.degree);
  const strength = Math.max(0, degree - 0.2) / 0.8;
  return {
    downsample: settings.quality === 0 ? 2 : 4,
    passes: strength > 0 ? (settings.resMode === 0 ? 1 : 4) : 0,
    spread: strength * settings.spread,
    mix: Math.min(1, degree / 0.2),
  };
}

function diagonalBlur() {
  const taps = (type: string) =>
    ["-1.,-1.", "-1.,1.", "1.,-1.", "1.,1."]
      .map((v) => `sampleInput(uv+d*${type}(${v}))`)
      .join("+");
  const params = new UniformGroup({ uSpread: { type: "f32", value: 0 } });
  const filter = new Filter({
    ...programs(
      "hg-mobile-blur",
      /* glsl */ `
uniform float uSpread;
void main(){
 vec2 uv=vTextureCoord;
 vec2 d=uInputPixel.zw*uSpread;
 finalColor=(${taps("vec2")})*.25;
}`,
      /* wgsl */ `
struct Params{uSpread:f32}
@group(1) @binding(0) var<uniform> params:Params;
@fragment
fn mainFragment(@location(0) uv:vec2f)->@location(0) vec4f{
 let d=gfu.uInputPixel.zw*params.uSpread;
 return (${taps("vec2f")})*.25;
}`,
    ),
    blendMode: "none",
    resources: { params },
  });
  return { filter, params };
}

// Use Pixi's layer-local backdrop and two temporary downsampled textures.
// The final pass samples the original and processed images separately.
class VolumeFilter extends Filter {
  private readonly downsample = downsamplePass();
  private readonly blur = diagonalBlur();
  plan: ReturnType<typeof blurPlan>;
  constructor(settings: VolumeBlur) {
    const params = new UniformGroup({
      uClamp: { type: "vec4<f32>", value: new Float32Array(4) },
      uScale: { type: "vec2<f32>", value: new Float32Array(2) },
      uMix: { type: "f32", value: 0 },
    });
    super({
      ...programs(
        "hg-mobile-upsample-mix",
        /* glsl */ `
uniform sampler2D uProcessed;
uniform vec4 uClamp;
uniform vec2 uScale;
uniform float uMix;
void main(){
 vec4 src=sampleInput(vTextureCoord);
 vec3 blurred=texture(uProcessed,clamp(vTextureCoord*uScale,uClamp.xy,uClamp.zw)).rgb;
 finalColor=vec4(mix(src.rgb,blurred,uMix),src.a);
}`,
        /* wgsl */ `
struct Params{uClamp:vec4f,uScale:vec2f,uMix:f32}
@group(1) @binding(0) var<uniform> params:Params;
@group(1) @binding(1) var uProcessed:texture_2d<f32>;
@fragment
fn mainFragment(@location(0) uv:vec2f)->@location(0) vec4f{
 let src=sampleInput(uv);
 let blurred=textureSample(uProcessed,uSampler,clamp(uv*params.uScale,params.uClamp.xy,params.uClamp.zw)).rgb;
 return vec4f(mix(src.rgb,blurred,params.uMix),src.a);
}`,
      ),
      blendRequired: true,
      resolution: "inherit",
      blendMode: "none",
      resources: { params, uProcessed: Texture.EMPTY.source },
    });
    this.plan = blurPlan(settings);
  }
  override apply(
    system: FilterSystem,
    _input: Texture,
    output: RenderSurface,
    clear: boolean,
  ) {
    const src = system.activeBackTexture;
    if (!src) return;
    const { downsample, passes, spread, mix } = this.plan;
    const resolution = src.source.resolution / downsample;
    const size = {
      width: Math.max(1, Math.round(src.frame.width * resolution)),
      height: Math.max(1, Math.round(src.frame.height * resolution)),
      resolution: 1,
      scaleMode: "linear" as const,
    };
    const first = TexturePool.getOptimalTexture(size);
    const second = passes ? TexturePool.getOptimalTexture(size) : undefined;
    try {
      system.applyFilter(this.downsample, src, first, true);
      let processed = first;
      if (second) {
        for (let i = 0; i < passes; i++) {
          const target = processed === first ? second : first;
          this.blur.params.uniforms.uSpread = 0.5 + spread * (i + 1);
          this.blur.params.update();
          system.applyFilter(this.blur.filter, processed, target, true);
          processed = target;
        }
      }
      const { source, frame } = processed;
      const params = this.resources.params.uniforms;
      params.uClamp.set([
        0.5 / source.width,
        0.5 / source.height,
        (frame.width - 0.5) / source.width,
        (frame.height - 0.5) / source.height,
      ]);
      params.uScale.set([
        ((frame.width / source.width) * src.source.width) / src.frame.width,
        ((frame.height / source.height) * src.source.height) / src.frame.height,
      ]);
      params.uMix = mix;
      this.resources.params.update();
      this.resources.uProcessed = source;
      system.applyFilter(this, src, output, clear);
    } finally {
      this.resources.uProcessed = Texture.EMPTY.source;
      if (second) TexturePool.returnTexture(second);
      TexturePool.returnTexture(first);
    }
  }
  override destroy() {
    this.downsample.destroy();
    this.blur.filter.destroy();
    super.destroy();
  }
}

export function attachBlur(
  root: Container,
  node: EffectNode,
  settings: VolumeBlur,
) {
  const rect = new Graphics()
    .rect(-STORY_WIDTH / 2, -STORY_HEIGHT / 2, STORY_WIDTH, STORY_HEIGHT)
    .fill(0xffffff);
  const filter = new VolumeFilter(settings);
  rect.filters = [filter];
  rect.once("destroyed", () => filter.destroy());
  root.addChild(rect);
  return () => {
    filter.plan = blurPlan(
      settings,
      property(node, "weight")?.[0] ?? settings.weight,
    );
    rect.visible = node.activeInHierarchy && filter.plan.mix > 0;
  };
}
