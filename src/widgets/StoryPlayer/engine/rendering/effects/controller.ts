import { hasTweenDuration } from "../../commandParams";

import {
  bindClip,
  bindTransition,
  propertyId,
  type Clip,
  type BindingGap,
  type AnimatedNode,
} from "./animation";

import type { Ref } from "./effectPrefab";

interface Pointer<T> {
  data: T;
}
interface Transition {
  m_ConditionConstantArray: Pointer<{
    m_EventID: number;
    m_ConditionMode: number;
  }>[];
  m_DestinationState: number;
  m_HasExitTime: boolean;
  m_ExitTime: number;
  m_TransitionOffset: number;
  m_TransitionDuration?: number;
  m_HasFixedDuration?: boolean;
}
interface State {
  m_NameID: number;
  m_FullPathID: number;
  m_PathID: number;
  m_BlendTreeConstantArray: Pointer<{
    m_NodeArray: Pointer<{ m_ClipID: number }>[];
  }>[];
  m_TransitionConstantArray: Pointer<Transition>[];
  m_Speed: number;
  m_WriteDefaultValues?: boolean;
}
export interface Controller {
  m_AnimationClips: (Ref | null)[];
  m_Controller: {
    m_Values: Pointer<{
      m_ValueArray: { m_ID: number; m_Type: number; m_Index: number }[];
    }>;
    m_DefaultValues: Pointer<{ m_BoolValues: boolean[] }>;
    m_StateMachineArray: Pointer<{
      m_StateConstantArray: Pointer<State>[];
      m_DefaultState: number;
    }>[];
  };
  m_TOS: [number, string][];
}

// AnimatorStateInfo.IsName (PC 2801 @ 0x186E8B7A0) compares all three hashes.
const destroyId = propertyId("destroy");

export function controller(c: Controller, read: (r: Ref) => Clip) {
  const names = new Map(c.m_TOS);
  const machine = c.m_Controller.m_StateMachineArray[0]?.data;
  const clips = c.m_AnimationClips.map((r) => (r ? read(r) : undefined));
  const parameters = c.m_Controller.m_Values.data.m_ValueArray;
  const defaults = c.m_Controller.m_DefaultValues.data.m_BoolValues;
  const end = parameters.find(
    (p) => names.get(p.m_ID) === "End" && p.m_Type === 4,
  );

  // HideEffect only writes the Bool End. Other parameters keep their initial
  // values, including the serialized loop Trigger in avg_066_mantra_communication.
  function enabled(t: Transition, hiding: boolean, consumed?: Set<number>) {
    return t.m_ConditionConstantArray.every(({ data }) => {
      const p = parameters.find((value) => value.m_ID === data.m_EventID);
      if (!p || (p.m_Type !== 4 && p.m_Type !== 9)) return false;
      const value =
        (hiding && p === end) ||
        (!!defaults[p.m_Index] && !consumed?.has(p.m_ID));
      return data.m_ConditionMode === 1
        ? value
        : data.m_ConditionMode === 2 && !value;
    });
  }

  const states =
    machine?.m_StateConstantArray.map(({ data: s }) => {
      const id =
        s.m_BlendTreeConstantArray[0]?.data.m_NodeArray[0]?.data.m_ClipID;
      return {
        clip: clips[id],
        speed: s.m_Speed,
        defaults: s.m_WriteDefaultValues ?? true,
        destroy: [s.m_NameID, s.m_PathID, s.m_FullPathID].includes(destroyId),
        transitions: s.m_TransitionConstantArray.map(({ data: t }) => ({
          to: t.m_DestinationState,
          offset: t.m_TransitionOffset,
          exit: t.m_HasExitTime ? t.m_ExitTime : 0,
          duration: t.m_TransitionDuration ?? 0,
          fixed: t.m_HasFixedDuration !== false,
          enabled: (hiding: boolean, consumed?: Set<number>) =>
            enabled(t, hiding, consumed),
          triggers: t.m_ConditionConstantArray
            .filter(({ data }) =>
              parameters.some(
                (p) => p.m_ID === data.m_EventID && p.m_Type === 9,
              ),
            )
            .map(({ data }) => data.m_EventID),
        })),
      };
    }) ?? [];

  // This flag describes the graph only. The host still waits for destroy.
  // For instance, avg_060_dust_01 requires End=false on its last edge.
  const initial = machine?.m_DefaultState ?? 0;
  const reachable = new Set<number>(end ? [initial] : []);
  for (const index of reachable) {
    for (const t of states[index]?.transitions ?? [])
      if (t.enabled(true)) reachable.add(t.to);
  }
  const supportsHide = states.some((s, i) => s.destroy && reachable.has(i));
  return { initial, states, supportsHide };
}

// Animator::EvaluateController (0x900140). All 2801 AVG controllers are
// single-layer with at most one leaf per state and no interruptions.
export function bindController(
  c: ReturnType<typeof controller>,
  targets: Map<number, AnimatedNode>,
  unbound?: BindingGap[],
) {
  const states = c.states.map((s) => ({
    ...s,
    apply: s.clip && bindClip(s.clip, targets, unbound),
    duration: s.clip
      ? s.clip.m_MuscleClip.m_StopTime - s.clip.m_MuscleClip.m_StartTime
      : 0,
  }));
  type Active = (typeof states)[number];
  let state = states[c.initial],
    previous: number | undefined,
    elapsed = 0,
    speed = 1,
    hiding = false;
  let blend:
    | {
        target: Active;
        time: number;
        duration: number;
        progress: number;
        apply: ReturnType<typeof bindTransition>;
      }
    | undefined;
  const consumed = new Set<number>();

  function enter(next: Active, offset: number) {
    if (next.defaults) {
      const kept = new Set(next.apply?.assignments.map((a) => a.key));
      for (const a of state.apply?.assignments ?? [])
        if (!kept.has(a.key)) a.reset();
    }
    state = next;
    elapsed = offset;
    blend = undefined;
  }

  return (time: number, exitSeconds?: number, enterSeconds?: number) => {
    if (!state) return false;

    // AVGEffectItem._ProcessAnimatorShow/Hide (0x184302780 / 0x184302430)
    // sets animator.speed once per request, using the current layer-0 length.
    // A zero span (FX09) leaves speed unchanged until runtime length is known.
    let requested = previous === undefined ? enterSeconds : undefined;
    if (!hiding && exitSeconds !== undefined) {
      hiding = true;
      requested = exitSeconds;
    }
    if (
      requested !== undefined &&
      hasTweenDuration(requested) &&
      state.duration > 0
    )
      speed = state.duration / requested;

    const dt = (time - (previous ?? 0)) * speed;
    previous = time;
    elapsed += dt * state.speed;
    if (blend) {
      blend.progress += dt;
      blend.time += dt * blend.target.speed;
      if (blend.progress < blend.duration) {
        blend.apply(elapsed, blend.time, blend.progress / blend.duration);
        return state.destroy;
      }
      enter(blend.target, blend.time);
    } else {
      // Keep elapsed unwrapped for exit times above 1. The clip sampler
      // alone reduces a looping clip to one cycle.
      const phase = state.duration > 0 ? elapsed / state.duration : 1;
      const next = state.transitions.find(
        (t) => phase >= t.exit && t.enabled(hiding, consumed),
      );
      if (next && states[next.to]) {
        for (const id of next.triggers) consumed.add(id);
        const target = states[next.to];
        const duration = next.fixed
          ? next.duration
          : next.duration * state.duration;
        const start = next.offset * target.duration;
        if (duration > 0) {
          blend = {
            target,
            time: start,
            duration,
            progress: 0,
            apply: bindTransition(state.apply, target.apply),
          };
        } else enter(target, start);
      }
    }
    state.apply?.(elapsed);
    return state.destroy;
  };
}
