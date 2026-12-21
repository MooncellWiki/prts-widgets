import { bindClip, type Clip, type AnimatedNode } from "./animation";

import type { Ref } from "./effectPrefab";

interface Pointer<T> {
  data: T;
}
interface Transition {
  m_ConditionConstantArray: Pointer<{ m_EventID: number }>[];
  m_DestinationState: number;
  m_HasExitTime: boolean;
  m_ExitTime: number;
  m_TransitionOffset: number;
}
interface State {
  m_BlendTreeConstantArray: Pointer<{
    m_NodeArray: Pointer<{ m_ClipID: number }>[];
  }>[];
  m_TransitionConstantArray: Pointer<Transition>[];
  m_Speed: number;
}
export interface Controller {
  m_AnimationClips: (Ref | null)[];
  m_Controller: {
    m_StateMachineArray: Pointer<{
      m_StateConstantArray: Pointer<State>[];
      m_DefaultState: number;
    }>[];
  };
  m_TOS: [number, string][];
}
export function controller(c: Controller, read: (r: Ref) => Clip) {
  const names = new Map(c.m_TOS);
  const machine = c.m_Controller.m_StateMachineArray[0]?.data;
  const clips = c.m_AnimationClips.map((r) => (r ? read(r) : undefined));
  const states =
    machine?.m_StateConstantArray.map(({ data: s }) => {
      const id =
        s.m_BlendTreeConstantArray[0]?.data.m_NodeArray[0]?.data.m_ClipID;
      const clip = clips[id];
      return {
        clip,
        speed: s.m_Speed,
        transitions: s.m_TransitionConstantArray.map(({ data: t }) => ({
          to: t.m_DestinationState,
          offset: t.m_TransitionOffset,
          exit: t.m_HasExitTime ? t.m_ExitTime : 0,
          conditions: t.m_ConditionConstantArray.map(({ data }) =>
            names.get(data.m_EventID)?.toLowerCase(),
          ),
        })),
      };
    }) ?? [];
  return { initial: machine?.m_DefaultState ?? 0, states };
}

// Animator::EvaluateController (0x900140). The AVG controllers use one
// layer and one leaf clip per state. End/end is set by HideEffect.
export function bindController(
  c: ReturnType<typeof controller>,
  targets: Map<number, AnimatedNode>,
) {
  const states = c.states.map((s) => ({
    ...s,
    apply: s.clip && bindClip(s.clip, targets),
    duration: s.clip
      ? s.clip.m_MuscleClip.m_StopTime - s.clip.m_MuscleClip.m_StartTime
      : 0,
  }));
  let state = states[c.initial],
    start = 0,
    wasExiting = false;
  return (time: number, exiting: boolean) => {
    if (!state) return;
    const elapsed = (time - start) * state.speed;
    const phase = state.duration > 0 ? elapsed / state.duration : 1;
    const next = state.transitions.find((t) =>
      t.conditions.length
        ? t.conditions.every((x) =>
            x === "end" ? exiting && !wasExiting : x === "loop" && !exiting,
          )
        : phase >= t.exit,
    );
    if (next && states[next.to]) {
      state = states[next.to];
      start = time - next.offset * state.duration;
    }
    wasExiting = exiting;
    state.apply?.((time - start) * state.speed);
  };
}
