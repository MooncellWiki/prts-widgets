import { computed, getCurrentScope, onScopeDispose, ref, watch } from "vue";

import {
  belongsToGroup,
  type PreviewDispatch,
  type SpawnGroup,
} from "../model/timeline";

import type { Vec2 } from "../model/level";
import type { MotionTrack, WaitCountdown } from "../model/motionPreview";

export const REPLAY_RATES = [0.5, 1, 2, 4, 5] as const;
const FPS = 30;
const TAIL_FRAMES = 15;

export interface PreviewMarker {
  id: string;
  kind: PreviewDispatch["kind"];
  pos: Vec2;
  fly: boolean;
  trail: Vec2[];
  wait?: WaitCountdown;
  active: boolean;
  label: string;
}

export const routeKey = (e: { extraRoute: boolean; routeIndex: number }) =>
  `${e.extraRoute ? "x" : "m"}:${e.routeIndex}`;
export const scopeKey = (branch: SpawnGroup["branch"]) =>
  branch ? JSON.stringify([branch.key, branch.phase]) : "main";

export interface ReplayActor {
  event: PreviewDispatch;
  track: MotionTrack;
  fly: boolean;
  label: string;
}

function upperBound<T>(list: T[], frame: number, at: (item: T) => number) {
  let lo = 0,
    hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (at(list[mid]) <= frame) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function createReplay(
  actors: () => ReplayActor[],
  selected: () => SpawnGroup | undefined,
  focus: () => string | null,
  options: {
    deviceScopes?: () => readonly { key: string; label: string }[];
    lastDeviceFrame?: (scope: string) => number;
    plannedStop?: (event: PreviewDispatch, index: number) => Vec2 | undefined;
  } = {},
) {
  const enabled = ref(false),
    playing = ref(false),
    frame = ref(0),
    rate = ref(1);
  const scope = ref("main");
  const scopes = computed(() => {
    const choices = new Map<string, string>([["main", "主波次"]]);
    if (enabled.value) {
      for (const { event: e } of actors())
        if (e.branch)
          choices.set(
            scopeKey(e.branch),
            `${e.branch.key} · 第 ${e.branch.phase + 1} 段`,
          );
      for (const s of options.deviceScopes?.() ?? [])
        choices.set(s.key, s.label);
    }
    return [...choices].map(([key, label]) => ({ key, label }));
  });
  const scene = computed(() => {
    const items = enabled.value
      ? actors().filter((a) => scopeKey(a.event.branch) === scope.value)
      : [];
    const entries = items
      .map((actor, i) => ({
        ...actor,
        id: String(i),
        end:
          actor.event.frame +
          actor.track.duration +
          (actor.event.kind === "cursor" ? TAIL_FRAMES : 0),
      }))
      .sort((a, b) => a.event.frame - b.event.frame);
    let last = 0;
    const prefixEnd = entries.map((e) => (last = Math.max(last, e.end)));
    return { entries, prefixEnd, last };
  });
  const maxFrame = computed(() =>
    enabled.value
      ? Math.max(scene.value.last, options.lastDeviceFrame?.(scope.value) ?? 0)
      : scene.value.last,
  );
  const current = computed(() => {
    const { entries, prefixEnd } = scene.value,
      f = frame.value,
      group = selected();
    const first = upperBound(prefixEnd, f - 1, (x) => x),
      end = upperBound(entries, f, (e) => e.event.frame);
    const visible: (PreviewMarker & { route: string; track: MotionTrack })[] =
      [];
    for (let i = first; i < end; i++) {
      const { event: e, track, fly, label, id, end: until } = entries[i];
      if (until < f) continue;
      const key = routeKey(e),
        age = f - e.frame,
        isCursor = e.kind === "cursor";
      // 互斥的随机组不是同一局；只显示当前选中的候选，不把它们同时画成已出场。
      if (e.chance !== null && e.chance < 1 && !belongsToGroup(e, group))
        continue;
      const head = track.sample(Math.min(age, track.duration));
      if (!head) continue;
      const trail: Vec2[] = [];
      if (isCursor) {
        for (
          let j = Math.max(0, age - TAIL_FRAMES);
          j <= Math.min(age, track.duration);
          j++
        ) {
          const s = track.sample(j);
          if (!s || s.part !== head.part) {
            trail.length = 0;
            continue;
          }
          trail.push(s.pos);
        }
        if (!trail.length) continue;
      }
      // 只调整示意图的环心，模拟轨迹始终使用逐帧采样位置。
      const stop =
        head.stopIndex === undefined
          ? undefined
          : options.plannedStop?.(e, head.stopIndex);
      visible.push({
        kind: e.kind,
        pos: stop ?? head.pos,
        wait: head.wait,
        trail,
        fly,
        id,
        label,
        route: key,
        track,
        active: false,
      });
    }
    return visible;
  });
  // 同一编号可因出生偏移产生多条轨迹，只点亮在场实例。
  const visibleTracks = computed(() => {
    const byRoute = new Map<string, Set<MotionTrack>>();
    for (const m of current.value) {
      if (m.kind !== "enemy") continue;
      let group = byRoute.get(m.route);
      if (!group) byRoute.set(m.route, (group = new Set()));
      group.add(m.track);
    }
    return byRoute;
  });
  const cursorRoutes = computed(
    () =>
      new Set(
        current.value.filter((m) => m.kind === "cursor").map((m) => m.route),
      ),
  );
  const highlights = computed(() => {
    const pinned = focus();
    if (pinned) return new Set([pinned]);
    return cursorRoutes.value.size
      ? cursorRoutes.value
      : new Set(current.value.map((m) => m.route));
  });
  const markers = computed<PreviewMarker[]>(() =>
    current.value.map((m) => ({ ...m, active: highlights.value.has(m.route) })),
  );

  let request: number | null = null,
    anchor = 0,
    start = 0;
  function stop() {
    if (request !== null) cancelAnimationFrame(request);
    playing.value = false;
    request = null;
  }
  function position(now: number) {
    return Math.min(
      maxFrame.value,
      anchor + (Math.max(0, now - start) * FPS * rate.value) / 1000,
    );
  }
  function pause() {
    if (playing.value) {
      anchor = position(performance.now());
      frame.value = Math.floor(anchor);
    }
    stop();
  }
  function seek(f: number) {
    if (!Number.isFinite(f)) return;
    stop();
    anchor = frame.value = Math.max(0, Math.min(maxFrame.value, Math.round(f)));
  }
  function tick(now: number) {
    frame.value = Math.floor(position(now));
    if (frame.value >= maxFrame.value) {
      anchor = frame.value;
      stop();
    } else request = requestAnimationFrame(tick);
  }
  function setRate(value: number) {
    if (!REPLAY_RATES.some((v) => v === value)) return;
    if (playing.value) {
      const now = performance.now();
      anchor = position(now);
      frame.value = Math.floor(anchor);
      start = now;
    }
    rate.value = value;
  }
  function togglePlay() {
    if (playing.value) {
      pause();
      return;
    }
    if (!enabled.value || !maxFrame.value) return;
    if (frame.value >= maxFrame.value) seek(0);
    start = performance.now();
    playing.value = true;
    request = requestAnimationFrame(tick);
  }
  function setEnabled(on: boolean) {
    if (on === enabled.value) return;
    if (!on) pause();
    enabled.value = on;
    if (on) {
      const target = scopeKey(selected()?.branch ?? null);
      scope.value = scopes.value.some((s) => s.key === target)
        ? target
        : (scopes.value[0]?.key ?? "main");
    }
  }
  function selectScope(key: string) {
    if (!scopes.value.some((s) => s.key === key)) return;
    scope.value = key;
  }
  watch(scope, () => seek(0), { flush: "sync" });
  watch(
    [scope, scopes],
    ([key, list]) => {
      if (enabled.value && !list.some((s) => s.key === key))
        scope.value = list[0]?.key ?? "main";
    },
    { flush: "sync" },
  );
  watch(maxFrame, (end) => {
    if (enabled.value && frame.value > end) seek(end);
  });
  if (typeof document !== "undefined" && getCurrentScope()) {
    const onVisibility = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("visibilitychange", onVisibility);
    onScopeDispose(() => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    });
  }
  return {
    enabled,
    playing,
    frame,
    rate,
    maxFrame,
    markers,
    highlights,
    cursorRoutes,
    visibleTracks,
    scope,
    scopes,
    selectScope,
    seek,
    setRate,
    togglePlay,
    setEnabled,
  };
}
