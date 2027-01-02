import { dotweenDefaultEase } from "../core/DotweenEase";

import { bindClip, propertyId, type AnimatedNode } from "./animation";
import { createParticleEmitter, type ParticleFrame } from "./particleEmitter";
import { linearVelocity } from "./particleModules";
import { world, euler, vec, type World } from "./transform";

import type { BattleEffectInput } from "../../types";
import type { EffectPrefab } from "./effectPrefab";

export interface EffectNode extends AnimatedNode {
  world: World;
  readonly invokeAt?: number;
  activeInHierarchy: boolean;
  // For inspection only. Sibling names need not be unique.
  path: string;
  particle?: {
    capacity: number;
    emitter?: ParticleFrame;
    // Mirrors the simulated emitter's Deactivate / Play state.
    readonly stopEmitting: boolean;
  };
}

interface EffectFrame {
  unscaledSeconds?: number;
  capacity?: number;
  sinceSpawn?: number;
  scaledTime?: number;
}

interface DelayedActivation {
  index: number;
  dueTime: number;
  seq: number;
}

interface Animator {
  node: EffectNode;
  clip: ReturnType<typeof bindClip>;
  unscaled?: boolean;
  elapsed: number;
}

type Advance = (seconds: number, unscaledSeconds: number) => void;

// Each instance owns its clocks, node state and particle slots. No scene or
// renderer is needed to run it, including for systems without a material.
export function createEffectSimulation(
  input: BattleEffectInput,
  asset: Pick<EffectPrefab, "nodes" | "fadeSystems" | "fadeType">,
  warn?: (message: string) => void,
  createdAt = 0,
) {
  const placement = world({
    position: vec(input.x, input.y),
    rotation: euler(vec(input.rotationX, input.rotationY, input.rotationZ)),
    scale: vec(1, 1, 1),
  });
  const nodes: EffectNode[] = [];
  const children: number[][] = asset.nodes.map(() => []);
  const animators = new Map<number, Animator>();
  const batch: Animator[] = [];
  const setParticleActive: (((active: boolean) => void) | undefined)[] = [];
  const pending = new Map<number, DelayedActivation>();
  let sequence = 0;
  let now = createdAt;
  let time = 0;
  const updateCapacities: ((factor: number) => void)[] = [];
  const systems: Advance[] = [];
  function updateWorld(i: number, ancestors = false) {
    const node = nodes[i];
    const parent = asset.nodes[i].parent;
    if (ancestors && parent >= 0) updateWorld(parent, true);
    node.world =
      parent < 0 ? placement : world(node.local, nodes[parent].world);
  }
  // ActivateAwakeRecursively (0x297F2C) visits the whole affected subtree
  // before AwakeFromLoadAllQueues (0x297F3D) dispatches any component.
  function collectSubtree(i: number, active: boolean, changed: number[]) {
    const node = nodes[i];
    if (active === node.activeInHierarchy) return;
    node.activeInHierarchy = active;
    changed.push(i);
    for (const child of children[i])
      if (nodes[child].activeSelf) collectSubtree(child, active, changed);
  }
  function setNodeActive(index: number, active: boolean) {
    // A script can synchronously deactivate this subtree during dispatch.
    const changed: number[] = [];
    collectSubtree(index, active, changed);
    // ParticleSystem (16, 0x69CBE7) and Animator (18, 0x69CB0B) run before
    // scripts (21, 0x69ABAC). Even a short-lived child captures defaults.
    for (const i of changed) setParticleActive[i]?.(active);
    for (const i of changed) {
      const animator = animators.get(i);
      if (!animator) continue;
      const keep = asset.nodes[i].keepAnimatorStateOnDisable;
      if (active) animator.clip.activate(keep);
      else {
        animator.clip.deactivate();
        // ClearObject (0x8FF3E8) can retain the controller's local time.
        if (!keep) animator.elapsed = 0;
      }
    }
    if (!active) return;
    // FxDelay.OnEnable (0x1805D9570) disables the GameObject itself.
    // An earlier script may have already closed an ancestor.
    for (const i of changed) {
      const node = nodes[i];
      const delay = asset.nodes[i].delay;
      if (!node.activeInHierarchy || !(delay > 0) || pending.has(i)) continue;
      pending.set(i, {
        index: i,
        dueTime: now + Math.fround(delay),
        seq: sequence++,
      });
      node.activeSelf = false;
    }
  }
  function invokeDelayed() {
    if (!pending.size) return;
    // CallDelayed (0x355560) orders by deadline, then registration order.
    // Snapshot this batch before any callback can schedule another one.
    const due = [...pending.values()]
      .filter((call) => call.dueTime <= now)
      .sort((a, b) => a.dueTime - b.dueTime || a.seq - b.seq);
    for (const call of due) {
      const i = call.index;
      if (pending.get(i) !== call) continue;
      // _DelayFunc (0x1805D96B0) keeps the waiting flag during SetActive.
      nodes[i].activeSelf = true;
      if (pending.get(i) === call) pending.delete(i);
    }
  }
  for (const [i, n] of asset.nodes.entries()) {
    const parent = nodes[n.parent];
    let activeSelf = n.active;
    const node: EffectNode = {
      local: { ...n.local },
      get activeSelf() {
        return activeSelf;
      },
      set activeSelf(active) {
        if (active === activeSelf) return;
        activeSelf = active;
        setNodeActive(i, active && (parent?.activeInHierarchy ?? true));
      },
      get invokeAt() {
        return pending.get(i)?.dueTime;
      },
      renderer: n.renderer,
      properties: new Map(),
      world: parent ? world(n.local, parent.world) : placement,
      activeInHierarchy: false,
      path: parent ? [parent.path, n.name].filter(Boolean).join("/") : "",
    };
    nodes.push(node);
    if (parent) children[n.parent].push(i);
  }
  // CreateAnimatorGenericBindings (0x8E8661) reserves path zero for the
  // host. Traverse its actual children in order (0x8EA3E5), since sibling
  // branches can share a name. The lookup at 0x8E8BE1 takes the first hit.
  function animatorTargets(host: number) {
    const targets = new Map<number, EffectNode>([[0, nodes[host]]]);
    function visit(parent: number, prefix: string) {
      for (const child of children[parent]) {
        const path = prefix + asset.nodes[child].name;
        const id = propertyId(path);
        if (!targets.has(id)) targets.set(id, nodes[child]);
        visit(child, id ? `${path}/` : "");
      }
    }
    visit(host, "");
    return targets;
  }
  asset.nodes.forEach((n, i) => {
    const node = nodes[i];
    // _GenEffect (2801 VA 0x184246C8A) skips _ProcessTimescale when
    // BattleController.hasInstance is false. Standalone stories keep
    // the prefab clocks for both Effect and BgEffect.
    if (n.clip) {
      animators.set(i, {
        node,
        clip: bindClip(n.clip, animatorTargets(i), n.animatorEnabled),
        unscaled: n.unscaledAnimation,
        elapsed: 0,
      });
    }
    if (!n.particle || n.particle.mode === "unsupported") return;
    const { system, mode } = n.particle;
    if (system.VelocityModule && !linearVelocity(system))
      warn?.(
        `Particle Velocity curves must all be in the same mode (${input.url}, ${n.name})`,
      );
    const emitter =
      mode === "simulate" ? createParticleEmitter(node, system) : undefined;
    const maximum = system.InitialModule.maxNumParticles;
    const state = {
      capacity: maximum,
      emitter: emitter?.frame,
      stopEmitting: false,
    };
    node.particle = state;
    // AVGEffectItem._UpdateParticleCount (0x1843030E0) also visits listed
    // systems without EmissionModule. Do not start or seed those systems.
    if (asset.fadeSystems.has(system))
      updateCapacities.push((factor) => {
        state.capacity = Math.trunc(Math.fround(maximum * factor));
      });
    if (emitter) {
      setParticleActive[i] = (active) => {
        // Deactivate sets the bit (0xACA049), Play clears it (0xACF1F0).
        state.stopEmitting = !active;
        if (!active) return emitter.deactivate();
        // AwakeFromLoad -> Play -> Simulate (0xAC71C9, 0xACF1B1) reads
        // the transform before SetActive returns, including earlier writes.
        if (system.prewarm && system.looping) updateWorld(i, true);
        emitter.activate(state.capacity);
      };
      systems.push((seconds, unscaledSeconds) => {
        emitter.advanceTime(
          system.useUnscaledTime ? unscaledSeconds : seconds,
          state.capacity,
          state.stopEmitting,
        );
      });
    }
  });
  // All targets and their initial activeSelf values must exist before
  // the first Animator captures its defaults, including on delayed hosts.
  for (const [i, n] of asset.nodes.entries()) {
    if (n.parent >= 0) continue;
    if (n.active) setNodeActive(i, true);
    // _ExcuteBgEffect (0x184261D5E, 0x184261DC1) toggles the clone
    // before InitEffectShow, even for an instantaneous fade. Use the
    // normal setter so a pending FxDelay keeps its original deadline.
    if (
      input.kind === "background" &&
      input.fade &&
      asset.fadeType !== undefined
    ) {
      nodes[i].activeSelf = false;
      nodes[i].activeSelf = true;
    }
  }

  function advanceAnimators(seconds: number, unscaledSeconds: number) {
    if (!animators.size) return;
    // DirectorManager::ExecuteStage (0x622147, 0x62217C) processes new play
    // commands after the current batch. Only hosts active at entry can join.
    batch.length = 0;
    for (const animator of animators.values()) {
      // Disabled components bind and clear on host activation changes,
      // but never play, advance their clocks or contribute a write job.
      if (!animator.clip.enabled || !animator.node.activeInHierarchy) continue;
      animator.elapsed += animator.unscaled ? unscaledSeconds : seconds;
      animator.clip.sample(animator.elapsed);
      batch.push(animator);
    }
    // Animator::UpdateAvatars completes all Transform jobs (0x90B66E)
    // before checking each owner for generic writes (0x90B6B7, 0x90B6E9).
    // SetActive can synchronously prewarm using another Animator's pose.
    for (const animator of batch) animator.clip.writeTransforms();
    // 0x90B6D8 reloads the current output. A reactivated member now has
    // its rebuilt defaults, while a newly enabled host has no job here.
    for (const animator of batch)
      if (animator.node.activeInHierarchy) animator.clip.writeProperties();
  }
  function advanceTime(
    seconds: number,
    {
      unscaledSeconds = seconds,
      capacity = 1,
      sinceSpawn,
      scaledTime,
    }: EffectFrame = {},
  ) {
    time += seconds;
    // Material time stays scaled. DOLocalMove uses DOTween's float
    // elapsed time. Invoke uses the scaled frame clock.
    const elapsed = sinceSpawn ?? time;
    now = scaledTime ?? createdAt + time;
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
    // Later activations prewarm with the current TWEEN limit.
    for (const update of updateCapacities) update(capacity);
    // DelayedCallManager::Update (0x3583D0) precedes the ordinary Animator
    // pass (0x4AEB0D).
    invokeDelayed();
    advanceAnimators(seconds, unscaledSeconds);
    for (let i = 0; i < nodes.length; i++) updateWorld(i);
    // Invoke and animation update the hierarchy before BeginUpdateAll (0xAC76F0).
    // A newly activated system gets the full frame, including its startDelay.
    for (const simulate of systems) simulate(seconds, unscaledSeconds);
  }
  return {
    nodes,
    get time() {
      return time;
    },
    advanceTime,
  };
}
