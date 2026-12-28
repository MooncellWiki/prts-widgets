import { packTar } from "modern-tar";
import { Assets } from "pixi.js";
import { expect, it, vi, onTestFinished } from "vitest";

import type { EffectAsset } from "@/widgets/StoryPlayer/engine/rendering/effects/effectAsset";
import {
  prepareMeshShape,
  sampleMesh,
} from "@/widgets/StoryPlayer/engine/rendering/effects/meshShape";
import { unsupportedModule } from "@/widgets/StoryPlayer/engine/rendering/effects/particleModules";
import { sampleShape } from "@/widgets/StoryPlayer/engine/rendering/effects/particleShape";
import { createParticleSystem } from "@/widgets/StoryPlayer/engine/rendering/effects/particleSystem";
import { vec } from "@/widgets/StoryPlayer/engine/rendering/effects/transform";

import {
  burstSettings,
  constant,
  localBurst,
} from "../helpers/particleFixture";

function random(...values: number[]) {
  const draw = vi.spyOn(Math, "random").mockReturnValue(0.5);
  for (const value of values) draw.mockReturnValueOnce(value);
  onTestFinished(() => draw.mockRestore());
}
function shape(type: number) {
  return { ...burstSettings().ShapeModule!, type, radius: { value: 2 } };
}

it.each([0, 2])(
  "samples the volume of sphere type %i with a hollow core",
  (type) => {
    random(0, 0.25, 0.25);
    const result = sampleShape({ ...shape(type), radiusThickness: 0.5 });
    const { x, y, z } = result.position;
    expect(Math.hypot(x, y, z) ** 3).toBeCloseTo(6.25);
    expect(result.direction.z).toBe(type === 2 ? 0.25 : -0.5);
  },
);

it("samples a partial circle between the outer radius and the 0.01 inner limit", () => {
  random(0.5, 0.25);
  const result = sampleShape({
    ...shape(10),
    arc: { value: 180, mode: 0, spread: 0 },
  });
  expect(result.position.x).toBeCloseTo(0);
  expect(result.position.y).toBeCloseTo(1.5025, 5);
  expect(result.direction.y).toBeCloseTo(1);
});

it.each([
  { value: 60, degrees: [0, 30, 60] },
  { value: 360, degrees: [0, 90, 180, 270] },
  { value: 60, degrees: [0] },
])("distributes a burst across a $value degree arc", ({ value, degrees }) => {
  const system = localBurst();
  const cone = {
    ...shape(4),
    radiusThickness: 0,
    arc: { value, mode: 3, spread: 0 },
  };
  system.ShapeModule = cone;
  expect(unsupportedModule(system)).toBeUndefined();
  degrees.forEach((angle, i) => {
    const { position } = sampleShape(cone, i, degrees.length);
    expect(position.x).toBeCloseTo(2 * Math.cos((angle * Math.PI) / 180));
    expect(position.y).toBeCloseTo(2 * Math.sin((angle * Math.PI) / 180));
  });
});

it.each([
  { type: 8, value: 360, turns: 1.25, degrees: 90 },
  { type: 10, value: 230, turns: -0.25, degrees: 140 },
])(
  "wraps type $type Loop turns within the arc",
  ({ type, value, turns, degrees }) => {
    const system = localBurst();
    system.ShapeModule = {
      ...shape(type),
      radiusThickness: 0,
      arc: { value, mode: 1, spread: 0, speed: constant(turns > 0 ? 5 : -7) },
    };
    expect(unsupportedModule(system)).toBeUndefined();
    const { position } = sampleShape(system.ShapeModule, 0, 1, turns);
    expect(position.x).toBeCloseTo(2 * Math.cos((degrees * Math.PI) / 180));
    expect(position.y).toBeCloseTo(2 * Math.sin((degrees * Math.PI) / 180));
  },
);

it("rejects Loop without a constant arc speed and PingPong", () => {
  const system = localBurst();
  system.ShapeModule = { ...shape(8), arc: { value: 360, mode: 1, spread: 0 } };
  expect(unsupportedModule(system)).toBe("ShapeModule");
  system.ShapeModule.arc.speed = { ...constant(1), minMaxState: 1 };
  expect(unsupportedModule(system)).toBe("ShapeModule");
  system.ShapeModule.arc = {
    value: 360,
    mode: 2,
    spread: 0,
    speed: constant(1),
  };
  expect(unsupportedModule(system)).toBe("ShapeModule");
});

it.each([4, 10])(
  "snaps a random type %i arc to the start of a sector",
  (type) => {
    random(0.29);
    const system = localBurst();
    system.ShapeModule = {
      ...shape(type),
      radiusThickness: 0,
      arc: { value: 360, mode: 0, spread: 0.1 },
    };
    expect(unsupportedModule(system)).toBeUndefined();
    const { position } = sampleShape(system.ShapeModule);
    expect(position.x).toBeCloseTo(2 * Math.cos(0.4 * Math.PI));
    expect(position.y).toBeCloseTo(2 * Math.sin(0.4 * Math.PI));
  },
);

it("keeps an edge on its local X axis before the shape transform", () => {
  random(0.75);
  expect(sampleShape(shape(12)).position).toEqual(vec(1));
});

it.each([
  [5, 0],
  [15, 1],
  [16, 2],
])("constrains box type %i to the requested boundary", (type, boundaries) => {
  random(0.1, 0.2, 0.3);
  const p = sampleShape(shape(type)).position;
  expect(Object.values(p).filter((v) => Math.abs(v) === 0.5)).toHaveLength(
    boundaries,
  );
});

const triangle = {
  count: 3,
  positions: new Float32Array([0, 0, 0, 2, 0, 0, 0, 4, 0]),
  indices: [new Uint32Array([0, 1, 2])],
  colors: new Float32Array([1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 1]),
};
const normals = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);

it.each([
  { mode: 0, position: vec(2), alpha: 0 },
  { mode: 1, position: vec(1), alpha: 0.5 },
  { mode: 2, position: vec(0.5, 1), alpha: 0.75 },
])(
  "interpolates the position, normal and alpha together for placement $mode",
  ({ mode, position, alpha }) => {
    random(...[[0.5], [0, 0.5], [0, 0.25, 0.5]][mode]);
    const sample = sampleMesh(prepareMeshShape(triangle, normals, mode), true);
    expect(sample.position).toEqual(position);
    expect(sample.direction).toEqual(vec(0, 1));
    expect(sample.color?.a).toBeCloseTo(alpha);
  },
);

it("includes multiple submeshes and skips zero-area triangles", () => {
  const mesh = prepareMeshShape(
    { ...triangle, indices: [new Uint32Array([1, 1, 1]), ...triangle.indices] },
    normals,
    2,
  );
  expect(mesh.indices).toEqual([0, 1, 2]);
  expect(sampleMesh(mesh, false).color).toBeUndefined();
});

it("rejects invalid indices before drawing from the shared table", () => {
  expect(() =>
    prepareMeshShape(
      { ...triangle, indices: [new Uint32Array([0, 1, 3])] },
      normals,
      2,
    ),
  ).toThrow("indices");
});

it("does not admit shapes requiring missing samplers or an unsupported spawn order", () => {
  const s = localBurst();
  s.ShapeModule = shape(6);
  expect(unsupportedModule(s)).toBe("ShapeModule");
  s.ShapeModule = {
    ...s.ShapeModule,
    m_Mesh: { $ref: 0 },
    placementMode: 1,
    m_MeshSpawn: { mode: 1, spread: 0 },
  };
  expect(unsupportedModule(s)).toBe("ShapeModule");
  s.ShapeModule = { ...s.ShapeModule, placementMode: 2 };
  expect(unsupportedModule(s)).toBeUndefined();
  s.ShapeModule = { ...s.ShapeModule, m_Texture: { $ref: 1 } };
  expect(unsupportedModule(s)).toBe("ShapeModule");
});

it("loads a shared mesh for a non-drawing emitter and applies its Color32 alpha at birth", async () => {
  await import("@/widgets/StoryPlayer/engine/rendering/effects/effectAsset");
  await Assets.init({ skipDetections: true });
  const url = "https://test.invalid/battle/shape.avgfx.tar";
  const objects: { type: string; data: unknown }[] = [];
  const add = (type: string, data: unknown) => ({
    $ref: objects.push({ type, data }) - 1,
  });
  const mesh = add("Mesh", {
    vertexCount: 3,
    attributes: {
      Vertices: { size: 3, file: "vertices" },
      Normals: { size: 3, file: "normals" },
      Colors: { size: 4, file: "colors" },
    },
    subMeshes: ["indices"],
  });
  const material = add("Material", {
    m_Shader: add("Shader", { m_Name: "Torappu/Particles/Additive" }),
    m_SavedProperties: { m_TexEnvs: [], m_Colors: [], m_Floats: [] },
  });
  function node(active: boolean) {
    const transform = {
      m_LocalPosition: vec(),
      m_LocalScale: vec(1, 1, 1),
      m_LocalRotation: { ...vec(), w: 1 },
      m_Children: [] as { $ref: number }[],
      m_GameObject: { $ref: -1 },
    };
    const t = add("Transform", transform);
    const settings = localBurst();
    settings.ShapeModule = {
      ...shape(6),
      m_Mesh: mesh,
      placementMode: 0,
      m_UseMeshColors: true,
    };
    const components = [
      t,
      add("ParticleSystem", settings),
      add("ParticleSystemRenderer", {
        m_Enabled: active,
        m_Materials: [material],
        m_RenderMode: 0,
        m_SortingOrder: 0,
        m_SortMode: 0,
        m_RenderAlignment: 0,
      }),
    ];
    transform.m_GameObject = add("GameObject", {
      m_IsActive: true,
      m_Name: "Emitter",
      m_Component: components.map((component) => ({ component })),
    });
    return { t, transform };
  }
  const parent = node(false),
    child = node(true);
  parent.transform.m_Children.push(child.t);
  const files = {
    "manifest.json": new TextEncoder().encode(
      JSON.stringify({
        root: parent.transform.m_GameObject.$ref,
        objects,
        schemaVersion: 1,
        key: "battle/shape",
      }),
    ),
    vertices: new Uint8Array(triangle.positions.buffer),
    normals: new Uint8Array(normals.buffer),
    colors: new Uint8Array(triangle.colors.map((v) => v * 255).buffer),
    indices: new Uint8Array(triangle.indices[0].buffer),
  };
  const tar = await packTar(
    Object.entries(files).map(([name, body]) => ({
      header: { name, size: body.byteLength },
      body,
    })),
  );
  vi.stubGlobal("fetch", async () => new Response(tar));
  onTestFinished(async () => {
    if (Assets.cache.has(url)) await Assets.unload(url);
    vi.unstubAllGlobals();
  });
  const asset = await Assets.load<EffectAsset>(url);
  expect(asset.nodes[0].draws).toHaveLength(0);
  const system = asset.nodes[0].particle!.system;
  expect(system.ShapeModule!.mesh?.source.count).toBe(3);
  expect(system.ShapeModule!.mesh).toBe(
    asset.nodes[1].particle!.system.ShapeModule!.mesh,
  );
  random(0.5);
  const cpu = createParticleSystem(system, () => ({
    position: vec(),
    rotate: (v) => v,
    transformVector: (v) => v,
  }));
  cpu.advanceTime(0.016);
  expect(cpu.particles[0].position).toEqual(vec(2));
  expect(cpu.particles[0].color.a).toBe(0);
});
