export interface FluidParams {
  scale?: number;
  yStretch?: number;
  octaves?: number;
  warp?: number;
  hue?: number;
  edgePos?: number;
  edgeWidth?: number;
  glowIntensity?: number;
  speed?: number;
  windSpeed?: number;
  colorOverrides?: {
    bgWhite?: string;
    shadowGray?: string;
    accentGlow?: string;
  };
}

// 帖文没有给出的参数使用频道网页的默认值。
const DEFAULTS = {
  scale: 0.5,
  yStretch: 4.2,
  octaves: 2,
  warp: 0.5,
  hue: 170,
  edgePos: 0.4,
  edgeWidth: 0.15,
  glowIntensity: 0.7,
  speed: 0.048,
  windSpeed: 0.08,
};
export const fluidHue = (params?: FluidParams) =>
  Number.isFinite(params?.hue) ? params!.hue! : DEFAULTS.hue;

const VERTEX = `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const FRAGMENT = `
precision highp float;
varying vec2 vUv;
uniform float time, scale, yStretch, octaves, warp, hue;
uniform float edgePos, edgeWidth, glowIntensity, speed, windSpeed;
uniform float zoom, radius, softness;
uniform vec4 bgWhite, shadowGray, accentGlow;

vec3 mod289(vec3 x) { return x - floor(x / 289.0) * 289.0; }
vec3 permute(vec3 x) { return mod289((x * 34.0 + 1.0) * x); }

// 二维单纯形噪声。
float noise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                      -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = x0.x > x0.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = i - floor(i / 289.0) * 289.0;
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m * m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 a0 = x - floor(x + 0.5);
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g = vec3(a0.x * x0.x + h.x * x0.y, a0.yz * x12.xz + h.yz * x12.yw);
  return 130.0 * dot(m, g);
}

float layers(vec2 uv) {
  float value = 0.0, amplitude = 0.5, frequency = 1.0, total = 0.0;
  for (int i = 0; i < 6; i++) {
    if (float(i) >= octaves) break;
    value += amplitude * noise(uv * frequency);
    uv.x += time * speed * 5.0;
    frequency *= 2.0;
    total += amplitude;
    amplitude *= 0.5;
  }
  return value / total;
}

vec3 hsl(float s, float l) {
  vec3 rgb = clamp(abs(mod(hue / 60.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return (rgb - 0.5) * (1.0 - abs(2.0 * l - 1.0)) * s + l;
}

void main() {
  vec2 center = vUv - 0.5;
  float dist = length(center);
  vec3 outside = hsl(0.45, 0.94);
  vec2 uv = center / zoom + 0.5;
  vec2 wave = vec2((uv.x + time * windSpeed) * scale, uv.y * yStretch - time * speed);
  float first = layers(wave);
  float value = layers(wave + vec2(first * warp, first * warp * 0.6)) * 0.5 + 0.5;
  vec3 light = mix(hsl(0.16, 0.98), bgWhite.rgb, bgWhite.a);
  vec3 shade = mix(hsl(0.16, 0.86), shadowGray.rgb, shadowGray.a);
  vec3 glow = mix(hsl(0.78, 0.64), accentGlow.rgb, accentGlow.a);
  vec3 color = mix(shade, light, smoothstep(0.3, 0.7, value));
  float edge = 1.0 - smoothstep(0.0, edgeWidth, abs(value - edgePos));
  color = mix(color, glow, edge * glowIntensity);
  gl_FragColor = vec4(mix(color, outside, smoothstep(radius - softness, radius + softness, dist)), 1.0);
}`;

function rgba(value?: string) {
  const hex = /^#(?:([\da-f]{3})|([\da-f]{6}))$/i.exec(value?.trim() ?? "");
  if (!hex) return [0, 0, 0, 0];
  const digits = hex[1] ? [...hex[1]].map((c) => c + c) : hex[2].match(/../g)!;
  return [...digits.map((c) => Number.parseInt(c, 16) / 255), 1];
}

/** 圆形范围内的流体占画布中央一半，与封面圆盘重合。 */
export function fluidRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", {
    antialias: false,
    premultipliedAlpha: false,
  });
  const program = gl?.createProgram();
  if (!gl || !program) return;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const position = gl.getAttribLocation(program, "aPosition");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const set = (name: string, value: number) =>
    gl.uniform1f(gl.getUniformLocation(program, name), value);
  return {
    render(params: FluidParams, time: number) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      for (const [name, fallback] of Object.entries(DEFAULTS)) {
        const value = params[name as keyof typeof DEFAULTS];
        set(name, Number.isFinite(value) ? value! : fallback);
      }
      set("time", time);
      set("zoom", 1 / 0.96);
      set("radius", 0.5);
      set("softness", 0.5 / canvas.width);
      for (const name of ["bgWhite", "shadowGray", "accentGlow"] as const)
        gl.uniform4fv(
          gl.getUniformLocation(program, name),
          rgba(params.colorOverrides?.[name]),
        );
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
