import { Assets, Container, type Mesh } from "pixi.js";
import { expect, it, onTestFinished, vi } from "vitest";

import { LayerGraph } from "@/engines/story-player/rendering/core/LayerGraph";
import {
  bindClip,
  property,
  propertyId,
} from "@/engines/story-player/rendering/effects/animation";
import { instantiateEffect } from "@/engines/story-player/rendering/effects/effectInstance";
import { EffectLifetime } from "@/engines/story-player/rendering/effects/effectLifetime";
import {
  bindParticle,
  readEffectPrefab,
  UnsupportedEffect,
} from "@/engines/story-player/rendering/effects/effectPrefab";
import { createEffectSimulation } from "@/engines/story-player/rendering/effects/effectSimulation";
import { vec } from "@/engines/story-player/rendering/effects/transform";
import { BattleEffectView } from "@/engines/story-player/rendering/panels/BattleEffectView";

import { constant, localBurst } from "../helpers/particleFixture";

const input = {
  url: "https://test.invalid/background/pair.avgfx.tar",
  kind: "background" as const,
  fadeMs: 0,
  delayMs: 0,
  durationMs: 0,
  x: 0,
  y: 0,
  rotationX: 0,
  rotationY: 0,
  rotationZ: 0,
  layer: 1,
};

interface Script {
  name: "FxDelay" | "ParticleEffect";
  enabled?: boolean;
  delay?: number;
}
const delay: Script = { name: "FxDelay", delay: 1 / 8 };
const owner: Script = { name: "ParticleEffect" };

// A non-drawing parent and a visible child share a prefab, never a particle buffer.
function pair(
  mode:
    | "disabled"
    | "none"
    | "empty"
    | "passive"
    | "unsupported"
    | "delayed"
    | "trail"
    | "visible"
    | "missing",
  {
    scripts = [],
    items = [true],
    childDelay,
    childMesh,
    stopAction = 0,
    animator,
  }: {
    scripts?: Script[];
    items?: boolean[];
    childDelay?: number;
    childMesh?: "two" | "emptyFirst";
    stopAction?: number;
    animator?: {
      duplicate?: boolean;
      keep?: boolean;
      unscaled?: boolean;
      enabled?: boolean;
      writeDefaults?: boolean;
      controller?: "none" | readonly ("clip" | null)[];
    };
  } = {},
) {
  const objects: { type: string; data: unknown }[] = [];
  const add = (type: string, data: unknown) => ({
    $ref: objects.push({ type, data }) - 1,
  });
  const behaviour = ({ name, enabled = true, delay }: Script) =>
    add("MonoBehaviour", {
      m_Enabled: Number(enabled),
      m_Script: add("MonoScript", { m_ClassName: name }),
      _delayTime: delay,
    });
  const makeMaterial = (amount: number) =>
    add("Material", {
      m_Shader: add("Shader", { m_Name: "Torappu/Particles/Additive" }),
      m_SavedProperties: {
        m_TexEnvs: [],
        m_Colors: [],
        m_Floats: [["_Amount", amount]],
      },
    });
  const material = makeMaterial(0.25);
  const transform = {
    m_LocalPosition: vec(),
    m_LocalScale: vec(1, 1, 1),
    m_LocalRotation: { ...vec(), w: 1 },
  };
  const renderer = {
    m_Enabled: true,
    m_SortingOrder: 1,
    m_Materials: [material],
    m_Pivot: vec(),
    m_Flip: vec(0.5, 0.5),
    m_RenderMode: 0,
    m_RenderAlignment: 0,
    m_SortMode: 2,
  };
  const object = (name: string, refs: { $ref: number }[]) =>
    add("GameObject", {
      m_Name: name,
      m_IsActive: true,
      m_Component: refs.map((component) => ({ component })),
    });
  const child = localBurst();
  child.InitialModule.maxNumParticles = 2;
  child.EmissionModule.m_Bursts[0].countCurve = constant(2);
  const link = { ...transform, m_Children: [], m_GameObject: { $ref: -1 } };
  const childTransform = add("Transform", link);
  link.m_GameObject = object("child", [
    childTransform,
    ...(childDelay === undefined
      ? []
      : [behaviour({ name: "FxDelay", delay: childDelay })]),
    ...(childMesh
      ? [
          add("MeshFilter", { m_Mesh: add("Mesh", { subMeshes: ["a", "b"] }) }),
          add("MeshRenderer", {
            ...renderer,
            m_Materials: [
              childMesh === "emptyFirst" ? null : material,
              makeMaterial(0.5),
            ],
          }),
        ]
      : [
          add("ParticleSystem", child),
          add("ParticleSystemRenderer", renderer),
        ]),
  ]);
  const parent = localBurst();
  parent.stopAction = stopAction;
  parent.InitialModule.maxNumParticles = 10;
  const particle = add(
    "ParticleSystem",
    mode === "passive"
      ? { ...parent, EmissionModule: undefined }
      : mode === "unsupported"
        ? { ...parent, CollisionModule: {} }
        : mode === "trail"
          ? { ...parent, TrailModule: { mode: 0, dieWithParticles: true } }
          : parent,
  );
  // Write the Animator's local time directly to the child's X position.
  const clip =
    animator &&
    add("AnimationClip", {
      m_Name: "clock",
      m_ClipBindingConstant: {
        genericBindings: [
          {
            typeID: 4,
            path: propertyId("child"),
            attribute: 1,
            isPPtrCurve: 0,
          },
        ],
      },
      m_MuscleClip: {
        m_StartTime: 0,
        m_StopTime: 1,
        m_LoopTime: false,
        m_Clip: {
          data: {
            m_DenseClip: { m_CurveCount: 0 },
            m_ConstantClip: { data: [0, 0] },
            m_StreamedClip: {
              curveCount: 1,
              frames: [{ time: 0, keys: [[0, 0, 0, 1, 0]] }],
            },
          },
        },
      },
    });
  const root = object("root", [
    add("Transform", { ...transform, m_Children: [childTransform] }),
    ...items.map((enabled) =>
      add("MonoBehaviour", {
        m_Enabled: Number(enabled),
        m_Script: add("MonoScript", { m_ClassName: "AVGEffectItem" }),
        _particleSystemList: [particle],
        _fadeType: 2,
      }),
    ),
    ...scripts.map(behaviour),
    ...(animator
      ? [
          add("Animator", {
            m_Enabled: animator.enabled ?? true,
            m_Controller:
              animator.controller === "none"
                ? null
                : add("AnimatorController", {
                    m_AnimationClips: (animator.controller ?? ["clip"]).map(
                      (entry) => entry && clip,
                    ),
                  }),
            m_UpdateMode: animator.unscaled ? 2 : 0,
            m_KeepAnimatorStateOnDisable: animator.keep,
            m_WriteDefaultValuesOnDisable: animator.writeDefaults,
          }),
        ]
      : []),
    ...(animator?.duplicate
      ? [add("Animator", { m_Enabled: false, m_Controller: null })]
      : []),
    ...(mode === "delayed"
      ? [
          add("MonoBehaviour", {
            m_Enabled: 1,
            m_Script: add("MonoScript", { m_ClassName: "ParticleEffect" }),
            _subFXDelayConfigs: [
              { transform: childTransform, delayTime: 1 / 16 },
            ],
          }),
        ]
      : []),
    ...(mode === "missing"
      ? []
      : [
          add("ParticleSystemRenderer", {
            ...renderer,
            m_SortingOrder: -1,
            m_Enabled:
              mode === "trail" ||
              mode === "visible" ||
              mode === "none" ||
              mode === "empty",
            m_RenderMode: mode === "none" ? 5 : 0,
            m_Materials: mode === "empty" ? [] : [material],
          }),
        ]),
    particle,
  ]);
  const prefab = readEffectPrefab(
    { objects, root: root.$ref, schemaVersion: 1, key: "background/pair" },
    input.url,
  );
  return {
    ...prefab,
    textures: new Map(),
    masks: new Map(),
    meshes: new Map(),
    destroy() {},
  };
}

it("measures distance from the current world position on each activation", () => {
  const asset = pair("visible");
  const system = asset.nodes[1].particle!.system;
  system.EmissionModule.m_Bursts = [];
  system.EmissionModule.rateOverDistance = constant(1);
  const sim = createEffectSimulation(input, asset);
  const child = sim.nodes[1];
  const frame = child.particle!.emitter!;
  child.local.position = vec(100);
  sim.advanceTime(1 / 32);
  expect(frame.liveCount).toBe(1);
  expect(frame.particles[0].position.x).toBe(0);

  child.activeSelf = false;
  child.local.position = vec(500);
  child.activeSelf = true;
  sim.advanceTime(1 / 32);
  expect(frame.liveCount).toBe(0);
  child.local.position = vec(600);
  sim.advanceTime(1 / 32);
  expect(frame.liveCount).toBe(1);
});

it.each([
  ["disabled", 1],
  ["none", 1],
  ["empty", 1],
  ["missing", 0],
] as const)(
  "simulates a parent with %s renderer without allocating a draw",
  (mode, rank) => {
    const prefab = pair(mode);
    const sim = createEffectSimulation(input, prefab);
    expect(prefab.nodes[0].draws).toHaveLength(0);
    sim.advanceTime(1 / 32, { capacity: 0.25 });
    expect(sim.nodes[0].particle?.capacity).toBe(2);
    expect(sim.nodes[0].particle?.emitter?.particles).toHaveLength(1);
    expect(sim.nodes[1].particle?.emitter?.particles).toHaveLength(2);
    expect(prefab.ranks.get(1)).toBe(rank);
    const root = new Container();
    onTestFinished(() => root.destroy({ children: true }));
    const playback = instantiateEffect(input, prefab, root);
    playback.advanceTime(1 / 32);
    playback.draw();
    expect(root.children).toHaveLength(1);
    expect(root.children[0].visible).toBe(true);
  },
);

it("finds a disabled root AVGEffectItem without enabling other scripts", () => {
  const asset = pair("disabled", {
    items: [false],
    scripts: [{ ...owner, enabled: false }, delay],
  });
  expect(asset.fadeType).toBe(2);
  const sim = createEffectSimulation(input, asset);
  expect(sim.nodes[0].invokeAt).toBe(1 / 8);
  sim.advanceTime(1 / 32, { capacity: 0.25 });
  expect(sim.nodes[0].particle?.capacity).toBe(2);
});

it.each([
  { root: "active", fade: true, fadeMs: 1000, itemEnabled: true },
  { root: "inactive", fade: true, fadeMs: 1000, itemEnabled: true },
  { root: "waiting", fade: true, fadeMs: 1000, itemEnabled: true },
  { root: "inactive", fade: true, fadeMs: 0, itemEnabled: false },
  { root: "waiting", fade: true, fadeMs: 0, itemEnabled: true },
  { root: "active", fade: false, fadeMs: 0, itemEnabled: true },
  { root: "inactive", fade: false, fadeMs: 0, itemEnabled: true },
  { root: "waiting", fade: false, fadeMs: 0, itemEnabled: true },
])(
  "shows a BgEffect (root=$root, fade=$fade, $fadeMs ms, item enabled=$itemEnabled)",
  ({ root, fade, fadeMs, itemEnabled }) => {
    const waiting = root === "waiting";
    const asset = pair("disabled", {
      scripts: waiting ? [delay] : [],
      animator: { keep: true },
      items: [itemEnabled],
    });
    asset.nodes[0].active = root !== "inactive";
    const request = { ...input, fade, fadeMs };
    const sim = createEffectSimulation(request, asset);
    const [host, child] = sim.nodes;
    const visible = fade || root === "active";
    expect(host.activeSelf).toBe(visible);
    expect(host.invokeAt).toBe(waiting ? 1 / 8 : undefined);
    expect(child.activeInHierarchy).toBe(visible);
    expect(child.local.position.x).toBe(0);
    sim.advanceTime(1 / 32);
    expect(child.local.position.x).toBe(visible ? 1 / 32 : 0);
    sim.advanceTime(3 / 32);
    expect(host.invokeAt).toBeUndefined();
    expect(child.local.position.x).toBe(visible ? 1 / 8 : waiting ? 3 / 32 : 0);

    // Only the parent is listed for TWEEN. Its child can draw immediately.
    Assets.cache.set(request.url, asset);
    const layers = new LayerGraph();
    layers.attach(new Container());
    const view = new BattleEffectView(layers);
    onTestFinished(() => {
      view.clear();
      layers.world.destroy({ children: true });
      Assets.cache.remove(request.url);
    });
    view.show(request);
    view.advanceTime(1000 / 32);
    const container = layers.battleEffects.children[0];
    expect(container.children).toHaveLength(1);
    expect(container.children[0].visible).toBe(visible);
  },
);

it.each([
  { items: [false], fadeMs: 1000, initial: 0, half: 0 },
  { items: [false, true], fadeMs: 1000, initial: 0, half: 0 },
  { items: [false], fadeMs: 0, initial: 1, half: 1 },
  { items: [true, false], fadeMs: 1000, initial: 0, half: 0.5 },
])(
  "initializes the first AVGEffectItem explicitly but only ticks it when enabled ($items, $fadeMs ms)",
  ({ items, fadeMs, initial, half }) => {
    const asset = pair("visible", { items });
    const request = { ...input, fade: true, fadeMs };
    const life = new EffectLifetime(request, asset);
    expect(life.capacity).toBe(initial);
    life.advanceTime(1 / 32, 1000 / 32);
    life.advanceTime(0.5, 500);
    expect(life.capacity).toBe(half);
    life.requestExit(1000);
    life.advanceTime(0.5, 500);
    expect(life.capacity).toBe(half);
    life.advanceTime(0.5, 500);
    expect(life.finished).toBe(items[0]);

    // Only the root system is listed. Continuous emission makes an
    // unintended increase in its cap visible after the first frame.
    const system = asset.nodes[0].particle!.system;
    system.EmissionModule.m_Bursts = [];
    system.EmissionModule.rateOverTime = constant(16);
    Assets.cache.set(input.url, asset);
    const layers = new LayerGraph();
    layers.attach(new Container());
    const view = new BattleEffectView(layers);
    onTestFinished(() => {
      view.clear();
      layers.world.destroy({ children: true });
      Assets.cache.remove(input.url);
    });
    view.show(request);
    view.advanceTime(1000 / 32);
    view.advanceTime(250);
    const [old] = layers.battleEffects.children;
    expect(old.children[0].visible).toBe(half > 0);
    expect(old.children[1].visible).toBe(true);
    view.clear("background", input.layer, 1000);
    view.show(request);
    view.advanceTime(500);
    expect(layers.battleEffects.children).toHaveLength(2);
    const replacement = layers.battleEffects.children[1];
    view.advanceTime(500);
    expect(old.destroyed).toBe(items[0]);
    view.clear("background", input.layer);
    expect(replacement.destroyed).toBe(true);
    view.clear();
    expect(old.destroyed).toBe(true);
  },
);

it.each([false, true])(
  "waits for the root's next Update before finishing a timed hide (clock=%s)",
  (withClock) => {
    const asset = pair("visible", { scripts: [delay] });
    // First activation starts FxDelay. The zero-time InitEffectShow still
    // caches the listed system's capacity for HideEffect (0x184302EDF).
    asset.nodes[0].active = false;
    let now = 100;
    const root = new Container();
    const instance = instantiateEffect(
      { ...input, fade: true, fadeMs: 0 },
      asset,
      root,
      undefined,
      0,
      withClock ? () => now : undefined,
    );
    onTestFinished(() => instance.dispose());
    const step = (seconds: number) => {
      now += seconds * 1000;
      instance.advanceTime(seconds);
    };
    step(1 / 32);
    instance.requestExit(75);
    step(3 / 32); // FxDelay reopens the root after this frame's Update.
    expect(instance.finished).toBe(false);
    step(1 / 32); // The stopwatch still measures the gap since HideEffect.
    expect(instance.finished).toBe(true);
  },
);

it.each([false, true])(
  "keeps an inactive root's hide pending without blocking battle destruction (item enabled=%s)",
  (enabled) => {
    const asset = pair("visible", { items: [enabled] });
    asset.nodes[0].active = false;
    asset.durationMs = 125;
    const bg = instantiateEffect(input, asset, new Container());
    const battle = instantiateEffect(
      { ...input, kind: "battle" },
      asset,
      new Container(),
    );
    onTestFinished(() => {
      bg.dispose();
      battle.dispose();
    });
    bg.advanceTime(1 / 32);
    battle.advanceTime(1 / 32);
    bg.requestExit(125);
    bg.advanceTime(0.25);
    battle.advanceTime(0.25);
    expect(bg.finished).toBe(false);
    expect(battle.finished).toBe(true);
    bg.requestExit(0);
    expect(bg.finished).toBe(true);
  },
);

it("holds capacity per instance even without an EmissionModule", () => {
  const prefab = pair("passive");
  const first = createEffectSimulation(input, prefab);
  const second = createEffectSimulation(input, prefab);
  first.advanceTime(1 / 32, { capacity: 0.25 });
  second.advanceTime(1 / 32);
  expect(first.nodes[0].particle?.emitter).toBeUndefined();
  expect(first.nodes[0].particle?.capacity).toBe(2);
  expect(second.nodes[0].particle?.capacity).toBe(10);
  expect(first.nodes[1].particle?.capacity).toBe(2);
  expect(first.nodes[1].particle?.emitter?.particles[0]).not.toBe(
    second.nodes[1].particle?.emitter?.particles[0],
  );
});

it("retains the missing module of an undrawn parent without silently running a partial simulation", () => {
  const prefab = pair("unsupported");
  expect(prefab.nodes[0].particle).toMatchObject({
    mode: "unsupported",
    reason: "CollisionModule",
  });
  const sim = createEffectSimulation(input, prefab);
  sim.advanceTime(1 / 32);
  expect(sim.nodes[0].particle?.emitter).toBeUndefined();
  expect(sim.nodes[1].particle?.emitter?.particles).toHaveLength(2);
});

it("delays the hidden emitter with its hierarchy and applies the whole activation frame", () => {
  const sim = createEffectSimulation(
    input,
    pair("disabled", { scripts: [{ ...delay, delay: 1 / 16 }] }),
  );
  sim.advanceTime(1 / 32);
  expect(sim.nodes[0].particle?.emitter?.particles).toHaveLength(0);
  sim.advanceTime(1 / 32);
  const particles = sim.nodes[0].particle!.emitter!.particles;
  expect(particles).toHaveLength(1);
  expect(particles[0].agePercent).toBeCloseTo((1e-6 * 100) / 32, 10);
  sim.advanceTime(1 / 32);
  expect(particles[0].agePercent).toBeCloseTo(100 / 32, 4);
});

it("keeps Invoke deadlines on each instance's absolute scaled clock", () => {
  const asset = pair("disabled", { scripts: [delay] });
  const first = createEffectSimulation(input, asset, undefined, 10);
  const second = createEffectSimulation(input, asset, undefined, 10 + 1 / 16);
  first.advanceTime(1 / 32, { scaledTime: 10 + 1 / 8 });
  second.advanceTime(1 / 32, { scaledTime: 10 + 1 / 8 });
  expect(first.nodes[0].invokeAt).toBeUndefined();
  expect(first.nodes[1].activeInHierarchy).toBe(true);
  expect(second.nodes[0].invokeAt).toBe(10 + 3 / 16);
  expect(second.nodes[1].activeInHierarchy).toBe(false);
  second.advanceTime(1 / 16, { scaledTime: 10 + 3 / 16 });
  expect(second.nodes[1].activeInHierarchy).toBe(true);
});

it("does not simulate particles whose surviving trail still occupies a slot", () => {
  const system = localBurst();
  const trail = { mode: 0, dieWithParticles: false };
  expect(bindParticle({ ...system, TrailModule: trail })).toMatchObject({
    mode: "unsupported",
    reason: "TrailModule",
  });
  for (const TrailModule of [
    { ...trail, dieWithParticles: true },
    { ...trail, mode: 1 },
  ]) {
    expect(bindParticle({ ...system, TrailModule })).toMatchObject({
      mode: "simulate",
      visualGap: "TrailModule",
    });
  }
  expect(() => pair("trail")).toThrow("TrailModule");
});

it("keeps trail lifetime scaling only when it needs no incremental SizeModule", () => {
  const system = localBurst();
  system.TrailModule = {
    mode: 0,
    dieWithParticles: true,
    sizeAffectsLifetime: true,
  };
  expect(bindParticle(system).mode).toBe("simulate");
  system.SizeModule = {
    curve: constant(2),
    y: constant(1),
    separateAxes: false,
  };
  expect(bindParticle(system)).toMatchObject({
    mode: "unsupported",
    reason: "TrailModule",
  });
  system.TrailModule.sizeAffectsLifetime = false;
  expect(bindParticle(system).mode).toBe("simulate");
});

it("reuses the completed frame for additional draws without advancing or consuming randomness", () => {
  const root = new Container();
  onTestFinished(() => root.destroy({ children: true }));
  const instance = instantiateEffect(input, pair("visible"), root);
  instance.advanceTime(1 / 32);
  const random = vi.spyOn(Math, "random");
  onTestFinished(() => random.mockRestore());
  const read = () =>
    root.children.map((child) => {
      const geometry = (child as Mesh).geometry;
      return [Array.from(geometry.positions), Array.from(geometry.uvs)];
    });
  instance.draw();
  const first = read();
  expect(first[0][0].some((n) => n !== 0)).toBe(true);
  instance.draw();
  expect(read()).toEqual(first);
  expect(random).not.toHaveBeenCalled();
});

it("releases an instance once and ignores subsequent updates without destroying the shared prefab", () => {
  const prefab = pair("visible");
  const unload = vi.spyOn(prefab, "destroy");
  const root = new Container();
  const instance = instantiateEffect(input, prefab, root);
  const destroy = vi.spyOn(root, "destroy");
  instance.advanceTime(1 / 32);
  instance.requestExit(100);
  instance.advanceTime(0.1);
  expect(instance.finished).toBe(true);
  instance.dispose();
  instance.dispose();
  instance.advanceTime(1 / 32);
  instance.draw();
  expect(destroy).toHaveBeenCalledTimes(1);
  expect(unload).not.toHaveBeenCalled();
});

it("rejects ParticleEffect sub-delay coroutines even with a valid target", () => {
  expect(() => pair("delayed", { scripts: [delay] })).toThrow("ParticleEffect");
});

it.each([{ scripts: [delay, owner] }, { scripts: [owner, delay] }])(
  "suppresses only the ParticleEffect host's main delay ($scripts)",
  ({ scripts }) => {
    const asset = pair("disabled", { scripts, childDelay: 1 / 16 });
    const sim = createEffectSimulation(input, asset);
    const [root, child] = sim.nodes;
    expect(root.activeInHierarchy).toBe(true);
    expect(root.invokeAt).toBeUndefined();
    expect(child.activeSelf).toBe(false);
    expect(child.invokeAt).toBe(1 / 16);
    sim.advanceTime(1 / 16);
    expect(child.particle!.emitter!.liveCount).toBe(2);
  },
);

it("leaves FxDelay enabled when the ParticleEffect is disabled", () => {
  const asset = pair("disabled", {
    scripts: [{ ...owner, enabled: false }, delay],
  });
  const sim = createEffectSimulation(input, asset);
  expect(sim.nodes[0].invokeAt).toBe(1 / 8);
  expect(sim.nodes[1].activeInHierarchy).toBe(false);
  sim.advanceTime(1 / 8);
  expect(sim.nodes[1].activeInHierarchy).toBe(true);
});

it.each([false, true])(
  "captures the first FxDelay even with enabled=%s",
  (enabled) => {
    const scripts = [{ ...delay, enabled }, owner, { ...delay, delay: 1 / 4 }];
    const sim = createEffectSimulation(input, pair("disabled", { scripts }));
    expect(sim.nodes[0].invokeAt).toBe(1 / 4);
  },
);

it("rejects multiple independent waits on one GameObject", () => {
  expect(() => pair("disabled", { scripts: [delay, delay] })).toThrow(
    "Multiple FxDelay",
  );
});

it("rejects a second Animator even when neither has a controller", () => {
  expect(() =>
    pair("disabled", { animator: { controller: "none", duplicate: true } }),
  ).toThrow("Multiple Animator");
});

it("rejects an enabled Animator even when only the second slot has a clip", () => {
  expect(() =>
    pair("disabled", { animator: { controller: [null, "clip"] } }),
  ).toThrow("Animator states");
});

it("checks write defaults for a disabled Animator with mixed slots", () => {
  expect(() =>
    pair("disabled", {
      animator: {
        enabled: false,
        controller: [null, "clip"],
        writeDefaults: true,
      },
    }),
  ).toThrow("Animator write defaults on disable");
});

it.each([false, true])(
  "checks Animator bindings even when enabled=%s",
  (enabled) => {
    const animator = { enabled, writeDefaults: true };
    for (const keep of [false, true]) {
      expect(() =>
        pair("disabled", { animator: { ...animator, keep } }),
      ).toThrow(UnsupportedEffect);
    }
    for (const controller of ["none", [], [null], [null, null]] as const) {
      const asset = pair("disabled", { animator: { ...animator, controller } });
      expect(asset.nodes[0].clip).toBeUndefined();
      const sim = createEffectSimulation(input, asset);
      sim.advanceTime(1 / 32);
      expect(sim.nodes[1].local.position.x).toBe(0);
    }
    for (const controller of [
      ["clip", "clip"],
      [null, "clip", null, "clip"],
    ] as const) {
      expect(() =>
        pair("disabled", { animator: { enabled, controller } }),
      ).toThrow("Animator states");
    }
    const asset = pair("disabled", {
      animator: { enabled, writeDefaults: false },
    });
    expect(asset.nodes[0].clip?.m_Name).toBe("clock");
  },
);

const amountKey = propertyId("_Amount") & 0xfffffff;
function amountBinding(typeID: number, valueType = 2) {
  return {
    path: propertyId("child"),
    typeID,
    customType: 22,
    isPPtrCurve: 0,
    attribute: ((valueType << 30) | amountKey) >>> 0,
  };
}

function animatedBranches(secondName: string, firstEnabled: boolean) {
  const asset = pair("disabled");
  asset.nodes.pop();
  for (const [name, enabled] of [
    ["gate", firstEnabled],
    [secondName, !firstEnabled],
  ] as const) {
    const [host, child] = pair("disabled", { animator: { enabled } }).nodes;
    const clip = host.clip!;
    clip.m_ClipBindingConstant.genericBindings.push(amountBinding(199), {
      typeID: 1,
      path: propertyId("child"),
      attribute: propertyId("m_IsActive"),
      isPPtrCurve: 0,
    });
    clip.m_MuscleClip.m_Clip.data.m_ConstantClip.data.push(
      0.75,
      firstEnabled ? 0 : 1,
    );
    asset.nodes.push(
      { ...host, name, parent: 0 },
      { ...child, parent: asset.nodes.length },
    );
  }
  return createEffectSimulation(input, asset);
}

it.each(["gate", "other"])(
  "limits a disabled Animator's clear list to its own branch (sibling=%s)",
  (name) => {
    const sim = animatedBranches(name, false);
    const [, first, a, second, b] = sim.nodes;
    a.properties.set(amountKey, [0.5]);
    sim.advanceTime(1 / 32);
    expect(property(a, "_Amount")).toEqual([0.5]);
    expect(property(b, "_Amount")).toEqual([0.75]);
    first.activeSelf = false;
    expect(property(a, "_Amount")).toBeUndefined();
    expect(second.activeInHierarchy).toBe(true);
    expect(property(b, "_Amount")).toEqual([0.75]);
    first.activeSelf = true;
    expect(property(b, "_Amount")).toEqual([0.75]);
  },
);

it.each(["gate", "other"])(
  "animates only the owning branch (sibling=%s)",
  (name) => {
    const sim = animatedBranches(name, true);
    const [, , a, , b] = sim.nodes;
    sim.advanceTime(1 / 32);
    expect([a.activeSelf, b.activeSelf]).toEqual([false, true]);
    expect([a.local.position.x, b.local.position.x]).toEqual([1 / 32, 0]);
    expect(property(a, "_Amount")).toEqual([0.75]);
    expect(property(b, "_Amount")).toBeUndefined();
  },
);

it("chooses the first of two same-name children under one Animator", () => {
  const asset = pair("disabled", { animator: {} });
  const [host, child] = asset.nodes;
  host.clip!.m_ClipBindingConstant.genericBindings.push(amountBinding(199));
  host.clip!.m_MuscleClip.m_Clip.data.m_ConstantClip.data.push(0.75);
  asset.nodes.push(structuredClone(child));
  const sim = createEffectSimulation(input, asset);
  sim.advanceTime(1 / 32);
  const [, first, second] = sim.nodes;
  expect([first.local.position.x, second.local.position.x]).toEqual([
    1 / 32,
    0,
  ]);
  expect(property(first, "_Amount")).toEqual([0.75]);
  expect(property(second, "_Amount")).toBeUndefined();
});

it("reserves path zero for the Animator even with an unnamed child", () => {
  const asset = pair("disabled", { animator: {} });
  const [host, child] = asset.nodes;
  child.name = "";
  host.clip!.m_ClipBindingConstant.genericBindings.push({
    ...amountBinding(199),
    path: 0,
  });
  host.clip!.m_MuscleClip.m_Clip.data.m_ConstantClip.data.push(0.75);
  const sim = createEffectSimulation(input, asset);
  sim.advanceTime(1 / 32);
  expect(property(sim.nodes[0], "_Amount")).toEqual([0.75]);
  expect(property(sim.nodes[1], "_Amount")).toBeUndefined();
});

it.each([
  { typeID: 199, keep: false, enabled: false, valueType: 2 },
  { typeID: 199, keep: true, enabled: false, valueType: 2 },
  { typeID: 23, keep: false, enabled: false, valueType: 2 },
  { typeID: 199, keep: false, enabled: true, valueType: 3 },
  { typeID: 23, keep: false, enabled: true, valueType: 3 },
])(
  "clears only bound renderers without writing a material (enabled=$enabled, keep=$keep, type $typeID, value $valueType)",
  ({ typeID, keep, enabled, valueType }) => {
    const asset = pair("disabled", {
      animator: { enabled, writeDefaults: false, keep },
    });
    const clip = asset.nodes[0].clip!;
    clip.m_ClipBindingConstant.genericBindings.push(
      amountBinding(typeID, valueType),
    );
    clip.m_MuscleClip.m_Clip.data.m_ConstantClip.data.push(0.75);
    const sim = createEffectSimulation(input, asset);
    const [root, child] = sim.nodes;
    child.properties.set(amountKey, [0.5]);
    sim.advanceTime(1 / 32);
    expect(child.local.position.x).toBe(enabled ? 1 / 32 : 0);
    expect(property(child, "_Amount")).toEqual([0.5]);
    root.activeSelf = false;
    const remaining = typeID === 199 ? undefined : [0.5];
    expect(property(child, "_Amount")).toEqual(remaining);
    root.activeSelf = true;
    sim.advanceTime(1 / 32);
    expect(child.local.position.x).toBe(enabled ? 1 / 32 : 0);
    expect(property(child, "_Amount")).toEqual(remaining);
  },
);

it("requires dense curve sampling support only for enabled Animators", () => {
  const asset = pair("disabled", { animator: { enabled: false } });
  const host = asset.nodes[0];
  const clip = host.clip!;
  clip.m_ClipBindingConstant.genericBindings = [amountBinding(199)];
  const data = clip.m_MuscleClip.m_Clip.data;
  data.m_StreamedClip = { curveCount: 0, frames: [] };
  data.m_DenseClip.m_CurveCount = 1;
  data.m_ConstantClip.data = [];
  const sim = createEffectSimulation(input, asset);
  const [root, child] = sim.nodes;
  child.properties.set(1, [0.5]);
  sim.advanceTime(1 / 32);
  expect(child.properties.size).toBe(1);
  root.activeSelf = false;
  expect(child.properties.size).toBe(0);

  host.animatorEnabled = true;
  expect(() => createEffectSimulation(input, asset)).toThrow(
    "Dense animation curves",
  );
});

it.each([
  { childMesh: undefined, typeID: 199, amount: 0.25 },
  { childMesh: "two", typeID: 23, amount: 0.25 },
  { childMesh: "emptyFirst", typeID: 23, amount: 0 },
] as const)(
  "binds type $typeID and reads only material slot zero ($childMesh)",
  ({ childMesh, typeID, amount }) => {
    const asset = pair("disabled", { childMesh, animator: {} });
    const [, child] = createEffectSimulation(input, asset).nodes;
    const clip = asset.nodes[0].clip!;
    const binding = amountBinding(typeID);
    // The mismatched curve still consumes the first streamed scalar.
    clip.m_ClipBindingConstant.genericBindings = [
      { ...binding, typeID: typeID === 23 ? 199 : 23 },
      binding,
    ];
    clip.m_MuscleClip.m_Clip.data.m_ConstantClip.data = [0.75];
    const targets = new Map([[binding.path, child]]);
    const writer = bindClip(clip, targets);
    writer.activate();
    expect(child.properties.size).toBe(0);
    writer.writeProperties();
    expect(property(child, "_Amount")).toEqual([amount]);
    writer.sample(1 / 32);
    writer.writeProperties();
    expect(property(child, "_Amount")).toEqual([0.75]);

    // A second Animator with only the wrong component cannot write or clear.
    const mismatch = structuredClone(clip);
    mismatch.m_ClipBindingConstant.genericBindings.pop();
    mismatch.m_MuscleClip.m_Clip.data.m_ConstantClip.data = [];
    const other = bindClip(mismatch, targets);
    other.activate();
    other.sample(1 / 32);
    other.writeProperties();
    expect(property(child, "_Amount")).toEqual([0.75]);
    other.deactivate();
    expect(property(child, "_Amount")).toEqual([0.75]);
    writer.deactivate();
    expect(child.properties.size).toBe(0);
  },
);

it.each([false, true])(
  "starts a delayed Animator on its own clock (unscaled=%s)",
  (unscaled) => {
    const asset = pair("disabled", {
      scripts: [delay],
      animator: { unscaled },
    });
    const sim = createEffectSimulation(input, asset);
    const child = sim.nodes[1];
    sim.advanceTime(3 / 32, { unscaledSeconds: 1 / 2 });
    expect(child.local.position.x).toBe(0);
    sim.advanceTime(1 / 32, { unscaledSeconds: 1 / 16 });
    expect(child.local.position.x).toBe(unscaled ? 1 / 16 : 1 / 32);
    sim.advanceTime(0, { unscaledSeconds: 1 / 16 });
    expect(child.local.position.x).toBe(unscaled ? 1 / 8 : 1 / 32);
  },
);

it.each([
  { keep: undefined, inactiveFrames: [1 / 4] },
  { keep: false, inactiveFrames: [] },
  { keep: true, inactiveFrames: [1 / 4] },
  { keep: true, inactiveFrames: [] },
])(
  "restarts the host emitter independently of the Animator (keep=$keep, inactiveFrames=$inactiveFrames)",
  ({ keep, inactiveFrames }) => {
    const sim = createEffectSimulation(
      input,
      pair("disabled", { animator: { keep } }),
    );
    const [root, child] = sim.nodes;
    const emitter = root.particle!.emitter!;
    sim.advanceTime(3 / 32);
    expect(child.local.position.x).toBe(3 / 32);
    expect(emitter.liveCount).toBe(1);
    root.activeSelf = false;
    expect(emitter.totalBorn).toBe(0);
    for (const dt of inactiveFrames) sim.advanceTime(dt);
    expect(child.local.position.x).toBe(3 / 32);
    root.activeSelf = true;
    sim.advanceTime(1 / 32);
    expect(child.local.position.x).toBe(keep ? 1 / 8 : 1 / 32);
    expect(emitter.totalBorn).toBe(1);
    expect(emitter.liveCount).toBe(1);
  },
);

it.each([1, 2, 3])(
  "rejects stopAction=%s even on hidden or passive parents",
  (stopAction) => {
    for (const mode of ["disabled", "passive", "visible"] as const)
      expect(() => pair(mode, { stopAction })).toThrow(
        "ParticleSystem stop action",
      );
  },
);
