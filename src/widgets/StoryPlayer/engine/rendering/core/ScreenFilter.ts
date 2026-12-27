import { defaultFilterVert, Filter, GlProgram, GpuProgram } from "pixi.js";

// Common Pixi texture-pool transforms for scene and foreground filters.
const glsl = /* glsl */ `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uInputPixel;
uniform vec4 uInputClamp;

vec4 sampleInput(vec2 uv) {
  return texture(uTexture, clamp(uv, uInputClamp.xy, uInputClamp.zw));
}
`;

const wgsl = /* wgsl */ `
struct GlobalFilterUniforms {
  uInputSize: vec4<f32>,
  uInputPixel: vec4<f32>,
  uInputClamp: vec4<f32>,
  uOutputFrame: vec4<f32>,
  uGlobalFrame: vec4<f32>,
  uOutputTexture: vec4<f32>,
}

@group(0) @binding(0) var<uniform> gfu: GlobalFilterUniforms;
@group(0) @binding(1) var uTexture: texture_2d<f32>;
@group(0) @binding(2) var uSampler: sampler;

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
}

@vertex
fn mainVertex(@location(0) aPosition: vec2<f32>) -> VertexOutput {
  let position = aPosition * gfu.uOutputFrame.zw + gfu.uOutputFrame.xy;
  let ndc = position * 2.0 / gfu.uOutputTexture.xy - vec2<f32>(1.0);
  return VertexOutput(
    vec4<f32>(ndc.x, ndc.y * gfu.uOutputTexture.z, 0.0, 1.0),
    aPosition * gfu.uOutputFrame.zw * gfu.uInputSize.zw,
  );
}

// The downsample pass fills a whole scratch texture of a different size.
@vertex
fn downsampleVertex(@location(0) aPosition: vec2<f32>) -> VertexOutput {
  let ndc = aPosition * 2.0 - vec2<f32>(1.0);
  return VertexOutput(
    vec4<f32>(ndc.x, ndc.y * gfu.uOutputTexture.z, 0.0, 1.0),
    aPosition * gfu.uOutputFrame.zw * gfu.uInputSize.zw,
  );
}

fn sampleInput(uv: vec2<f32>) -> vec4<f32> {
  return textureSample(uTexture, uSampler, clamp(uv, gfu.uInputClamp.xy, gfu.uInputClamp.zw));
}
`;

const downsampleVertex = /* glsl */ `
in vec2 aPosition;
out vec2 vTextureCoord;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

void main() {
  vec2 ndc = aPosition * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, ndc.y * uOutputTexture.z, 0.0, 1.0);
  vTextureCoord = aPosition * uOutputFrame.zw * uInputSize.zw;
}
`;

export function programs(
  name: string,
  glFragment: string,
  gpuFragment: string,
  downsample = false,
) {
  const source = wgsl + gpuFragment;
  return {
    glProgram: GlProgram.from({
      fragment: glsl + glFragment,
      name,
      preferredFragmentPrecision: "highp",
      vertex: downsample ? downsampleVertex : defaultFilterVert,
    }),
    gpuProgram: GpuProgram.from({
      fragment: { entryPoint: "mainFragment", source },
      name,
      vertex: {
        entryPoint: downsample ? "downsampleVertex" : "mainVertex",
        source,
      },
    }),
  };
}

// 2791 PC globalgamemanagers.assets, MobileBlur (PathID 21). Pass 0
// offsets are expressed here in Pixi's top-down texture coordinates.
export function downsamplePass(): Filter {
  const offsets = ["1.0, -1.0", "-0.5, 0.5", "0.5, 0.5", "-0.5, -0.5"];
  const taps = (vector: string) =>
    offsets
      .map((xy) => `sampleInput(uv + ${vector}(${xy}) * texel)`)
      .join(" + ");
  return new Filter({
    ...programs(
      "focus-blur-downsample",
      /* glsl */ `
void main() {
  vec2 uv = vTextureCoord;
  vec2 texel = uInputPixel.zw;
  finalColor = (${taps("vec2")}) * 0.25;
}
`,
      /* wgsl */ `
@fragment
fn mainFragment(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let texel = gfu.uInputPixel.zw;
  return (${taps("vec2<f32>")}) * 0.25;
}
`,
      true,
    ),
    blendMode: "none",
  });
}
