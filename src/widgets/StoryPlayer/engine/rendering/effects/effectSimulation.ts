import { dotweenDefaultEase } from "../core/DotweenEase";

import {
  bindClip,
  propertyId,
  particleProperties,
  type AnimatedNode,
  type BindingGap,
} from "./animation";
import { bindController } from "./controller";
import { EffectFade } from "./effectTiming";
import { createParticleEmitter, type ParticleFrame } from "./particleEmitter";
import { bindParticleLinks } from "./particleLinks";
import { linearVelocity } from "./particleModules";
import { world, euler, compose, vec, type World } from "./transform";

import type { BattleEffectInput } from "../../types";
import type { EffectPrefab } from "./effectPrefab";

export interface EffectNode extends AnimatedNode {
  world: World;
  invokeAt?: number;
  activeInHierarchy: boolean;
  path: string;
  particle?: {
    capacity: number;
    emitter?: ParticleFrame;
    stopEmitting: boolean;
  };
}

interface EffectFrame {
  unscaledSeconds?: number;
  capacity?: number;
  sinceSpawn?: number;
  scaledTime?: number;
  exitSeconds?: number;
}

function updateActivation(
  node: EffectNode,
  parent: EffectNode | undefined,
  delay: number,
  time: number,
) {
  const enabled = node.activeSelf && (parent?.activeInHierarchy ?? true);
  // FxDelay.OnEnable (0x1805D9570) disables the GameObject itself. An
  // Animator can enable it again while Invoke is pending. The waiting bit
  // only prevents a second registration, it does not gate visibility.
  if (
    enabled &&
    !node.activeInHierarchy &&
    delay > 0 &&
    node.invokeAt === undefined
  ) {
    node.invokeAt = time + Math.fround(delay);
    node.activeSelf = false;
    node.activeInHierarchy = false;
  } else node.activeInHierarchy = enabled;
}

// Each instance owns its clocks, node state and particle slots. No scene or
// renderer is needed to run it, including for systems without a material.
export function createEffectSimulation(
  input: BattleEffectInput,
  asset: Pick<EffectPrefab, "nodes" | "fadeSystems"> &
    Partial<
      Pick<
        EffectPrefab,
        "rotationY" | "rotationZ" | "animatorIndex" | "fadeType"
      >
    >,
  warn?: (message: string) => void,
  createdAt = 0,
) {
  const placement = world({
    position: vec(input.x, input.y),
    rotation: euler(
      vec(
        input.rotationX,
        asset.rotationY ? 0 : input.rotationY,
        asset.rotationZ ? 0 : input.rotationZ,
      ),
    ),
    scale: vec(1, 1, 1),
  });
  const nodes: EffectNode[] = [];
  const unbound: BindingGap[] = [];
  const delayed: number[] = [];
  let time = 0;
  let unscaledTime = 0;
  const animations: ((exitSeconds?: number) => boolean)[] = [];
  const sources = asset.nodes.slice();
  const systems: ((
    seconds: number,
    unscaledSeconds: number,
    capacity: number,
  ) => void)[] = [];
  const children: typeof systems = [];
  for (const n of asset.nodes) {
    const parent = nodes[n.parent];
    const local = { ...n.local };
    const y = asset.rotationY === nodes.length ? input.rotationY : 0;
    const z = asset.rotationZ === nodes.length ? input.rotationZ : 0;
    if (parent && (y || z))
      local.rotation = compose(euler(vec(0, y, z)), local.rotation);
    const node: EffectNode = {
      local,
      activeSelf: n.parent < 0 || n.active,
      properties: new Map(),
      volumeScript: n.volumeScript,
      meshMaterial: n.draws.some((draw) => !!draw.mesh),
      world: parent ? world(local, parent.world) : placement,
      activeInHierarchy: false,
      path: parent ? [parent.path, n.name].filter(Boolean).join("/") : "",
    };
    updateActivation(node, parent, n.delay, createdAt);
    if (n.delay > 0) delayed.push(nodes.length);
    nodes.push(node);
  }
  asset.nodes.forEach((n, i) => {
    const node = nodes[i];
    // _GenEffect (2801 VA 0x184246C8A) skips _ProcessTimescale when
    // BattleController.hasInstance is false. Standalone stories keep
    // the prefab clocks for both Effect and BgEffect.
    if (n.clip || n.controller) {
      const targets = new Map<number, EffectNode>([[0, node]]);
      const prefix = node.path ? `${node.path}/` : "";
      for (const child of nodes)
        if (child.path.startsWith(prefix) && child !== node)
          targets.set(propertyId(child.path.slice(prefix.length)), child);
      // Clone only systems touched by animation. Resolve all links against
      // the instance copies, including targets preceding their Animator.
      const clips = n.controller?.states.map((state) => state.clip) ?? [n.clip];
      for (const clip of clips)
        for (const binding of clip?.m_ClipBindingConstant.genericBindings ??
          []) {
          if (binding.typeID !== 198) continue;
          const target = targets.get(binding.path);
          if (!target || target.particleFields) continue;
          const index = nodes.indexOf(target);
          const source = sources[index];
          if (!source.particle) continue;
          const { system, fields } = particleProperties(source.particle.system);
          sources[index] = {
            ...source,
            particle: { ...source.particle, system },
          };
          target.particleFields = fields;
        }
      const clock = () => (n.unscaledAnimation ? unscaledTime : time);
      if (n.controller) {
        const animate = bindController(n.controller, targets, unbound);
        const target =
          asset.fadeType === EffectFade.Animator && asset.animatorIndex === i;
        const entry =
          target && input.kind === "background" && input.fade !== false
            ? Math.fround(input.fadeMs / 1000)
            : undefined;
        animations.push((exitSeconds) => {
          const ended = animate(
            clock(),
            target ? exitSeconds : undefined,
            entry,
          );
          return target && exitSeconds !== undefined && ended;
        });
      } else if (n.clip) {
        const animate = bindClip(n.clip, targets, unbound);
        animations.push(() => {
          animate(clock());
          return false;
        });
      }
    }
  });
  const links = bindParticleLinks(sources);
  sources.forEach((n, i) => {
    const node = nodes[i];
    if (!n.particle || n.particle.mode === "unsupported") return;
    const { system, mode } = n.particle;
    if (system.VelocityModule && !linearVelocity(system))
      warn?.(
        `Particle Velocity curves must all be in the same mode (${input.url}, ${n.name})`,
      );
    const emitter =
      mode === "simulate"
        ? createParticleEmitter(node, system, links[i])
        : undefined;
    const maximum = system.InitialModule.maxNumParticles;
    const state = {
      capacity: maximum,
      emitter: emitter?.frame,
      stopEmitting: false,
    };
    node.particle = state;
    const tween = asset.fadeSystems.has(asset.nodes[i].particle!.system);
    // AVGEffectItem._UpdateParticleCount (0x1843030E0) also visits listed
    // systems without EmissionModule. Do not start or seed those systems.
    if (tween || emitter)
      (links[i].incoming ? children : systems).push(
        (seconds, unscaledSeconds, capacity) => {
          if (tween)
            state.capacity = Math.trunc(Math.fround(maximum * capacity));
          emitter?.advanceTime(
            system.useUnscaledTime ? unscaledSeconds : seconds,
            state.capacity,
            state.stopEmitting,
          );
        },
      );
  });
  // Sources must finish recording before any linked target consumes its queue.
  systems.push(...children);
  function advanceTime(
    seconds: number,
    {
      unscaledSeconds = seconds,
      capacity = 1,
      sinceSpawn,
      scaledTime,
      exitSeconds,
    }: EffectFrame = {},
  ) {
    time += seconds;
    unscaledTime += unscaledSeconds;
    // Material time stays scaled. DOLocalMove uses DOTween's float
    // elapsed time. Invoke uses the scaled frame clock.
    const elapsed = sinceSpawn ?? time;
    const now = scaledTime ?? createdAt + time;
    // Both commands use DOLocalMove with the default DOTween ease. Move
    // the emitter itself so that world-space particles keep their positions.
    const move = input.move;
    // DoUpdateDelay (0x1848AD120) waits for positive time past the delay,
    // even for an instantaneous move.
    if (move && elapsed > move.delay) {
      const t =
        move.duration > 0
          ? Math.min(1, (elapsed - move.delay) / move.duration)
          : 1;
      const progress = dotweenDefaultEase(t);
      placement.position.x = input.x + (move.x - input.x) * progress;
      placement.position.y = input.y + (move.y - input.y) * progress;
    }
    // DelayedCallManager::Update (0x3583D0) precedes the ordinary Animator
    // pass (0x4AEB0D). _DelayFunc (0x1805D96B0) reactivates before clearing
    // the pending flag. If the parent is off, its later activation starts
    // another full delay on the child.
    for (const i of delayed) {
      const node = nodes[i];
      if (node.invokeAt === undefined || now < node.invokeAt) continue;
      node.activeSelf = true;
      node.activeInHierarchy =
        nodes[asset.nodes[i].parent]?.activeInHierarchy ?? true;
      node.invokeAt = undefined;
    }
    let ended = false;
    for (const animate of animations) if (animate(exitSeconds)) ended = true;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i],
        n = asset.nodes[i],
        parent = nodes[n.parent];
      updateActivation(node, parent, n.delay, now);
      node.activeTime = node.activeInHierarchy
        ? (node.activeTime ?? 0) + seconds
        : 0;
      if (
        node.particle &&
        exitSeconds !== undefined &&
        asset.fadeType === EffectFade.Emission
      )
        node.particle.stopEmitting = true;
      node.world = parent ? world(node.local, parent.world) : placement;
    }
    // Invoke and animation update the hierarchy before BeginUpdateAll (0xAC76F0).
    // A newly activated system gets the full frame, including its startDelay.
    for (const simulate of systems)
      simulate(seconds, unscaledSeconds, capacity);
    return ended;
  }
  return {
    nodes,
    // Keep offline diagnostics local to this prefab. Unmatched paths never
    // resolve against another instance or change the following track offsets.
    unbound,
    get time() {
      return time;
    },
    advanceTime,
  };
}
