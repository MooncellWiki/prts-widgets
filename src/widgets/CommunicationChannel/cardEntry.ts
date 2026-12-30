import { onScopeDispose, shallowReactive, type Ref } from "vue";

import { usePreferredReducedMotion } from "@vueuse/core";

type State = "pending" | "animating" | "settled";

/**
 * 卡片入场。首屏按行依次飞入，其余卡片向下滚动到视口高度的 75% 以内才飞入。
 * 离开视口下方的卡片会复位，再次滚动到时重新播放。
 */
export function useEntry(
  feed: Readonly<Ref<HTMLElement | null>>,
  tiles: Readonly<Ref<HTMLElement[] | null>>,
) {
  const motion = usePreferredReducedMotion();
  const states = shallowReactive(new Map<string, State>());
  const timers = new Map<string, number>();
  let started = false;
  let lastTop = 0;

  const id = (el: HTMLElement) => el.dataset.post!;
  function visit(each: (id: string, y: number, height: number) => void) {
    const height = feed.value?.clientHeight ?? 0;
    const top = feed.value?.scrollTop ?? 0;
    for (const el of tiles.value ?? [])
      each(id(el), height ? el.offsetTop - top : 0, height);
  }
  function reset() {
    started = false;
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    states.clear();
  }
  function start() {
    reset();
    started = true;
    lastTop = feed.value?.scrollTop ?? 0;
    const rows: { id: string; y: number }[] = [];
    visit((key, y, height) => {
      if (!height) states.set(key, "settled");
      else if (y < height) rows.push({ id: key, y });
    });
    rows.sort((a, b) => a.y - b.y);
    let row = -1;
    let previous = Number.NaN;
    for (const { id: key, y } of rows) {
      if (!(Math.abs(y - previous) <= 1)) {
        row++;
        previous = y;
      }
      const run = () => {
        timers.delete(key);
        states.set(key, "animating");
      };
      if (row) timers.set(key, window.setTimeout(run, 200 * row));
      else run();
    }
  }
  /** `added` 用于追加内容或改变布局后，视口内的新卡片直接入场。 */
  function update(added = false) {
    if (!started) return;
    const el = feed.value;
    const top = el?.scrollTop ?? 0;
    const down = top > lastTop;
    const up = top < lastTop;
    lastTop = top;
    const bottom = !!el && top + el.clientHeight >= el.scrollHeight - 2;
    visit((key, y, height) => {
      const state = states.get(key) ?? "pending";
      if (state === "settled") {
        if (height && y >= height) states.set(key, "pending");
        return;
      }
      if (state !== "pending" || timers.has(key) || y >= height) return;
      if (up) states.set(key, "settled");
      else if (added || bottom || (down && y <= 0.75 * height))
        states.set(key, "animating");
    });
  }
  function finish(event: AnimationEvent) {
    const el = event.currentTarget as HTMLElement;
    if (event.target === el) states.set(id(el), "settled");
  }
  onScopeDispose(reset);
  return {
    start,
    reset,
    update,
    finish,
    state: (key: string): State =>
      motion.value === "reduce" ? "settled" : (states.get(key) ?? "pending"),
  };
}
