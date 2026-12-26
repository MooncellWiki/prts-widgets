import { onScopeDispose, type Ref } from "vue";

import { useEventListener } from "@vueuse/core";

/** 用鼠标拖动列表，松手后按惯性滑行。触屏使用浏览器自带的滚动。 */
export function useDragScroll(
  feed: Readonly<Ref<HTMLElement | null>>,
  pull: { enabled: () => boolean; move: (px: number) => void; end: () => void },
) {
  let start: { y: number; top: number } | undefined;
  let dragging = false;
  let pulled = false;
  let trail: { y: number; time: number }[] = [];
  let frame = 0;

  const stop = () => cancelAnimationFrame(frame);
  function glide(speed: number) {
    let last = performance.now();
    const tick = (now: number) => {
      const el = feed.value;
      if (!el) return;
      const decay = Math.exp(-(now - last) / 325);
      last = now;
      const before = el.scrollTop;
      el.scrollTop = before - 325 * speed * (1 - decay);
      speed *= decay;
      if (Math.abs(speed) >= 0.02 && el.scrollTop !== before)
        frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  useEventListener(feed, "mousedown", (e: MouseEvent) => {
    stop();
    const target = e.target as Element;
    if (e.button || !target.closest(".open, .sheet")) return;
    if (target.closest("button:not(.open), a, input")) return;
    start = { y: e.clientY, top: feed.value!.scrollTop };
    trail = [{ y: e.clientY, time: e.timeStamp }];
  });
  useEventListener(feed, "wheel", stop, { passive: true });
  useEventListener(feed, "dragstart", (e: DragEvent) => e.preventDefault());
  useEventListener(window, "mousemove", (e: MouseEvent) => {
    if (!start || !feed.value) return;
    if (!(e.buttons & 1)) {
      finish();
      return;
    }
    const distance = e.clientY - start.y;
    if (!dragging && Math.abs(distance) <= 6) return;
    dragging = true;
    feed.value.style.cursor = "grabbing";
    trail = [
      ...trail.filter((p) => e.timeStamp - p.time <= 80),
      { y: e.clientY, time: e.timeStamp },
    ];
    const top = start.top - distance;
    feed.value.scrollTop = top;
    if (pull.enabled() && (top < 0 || pulled)) {
      pulled = true;
      pull.move(Math.max(0, -top));
    }
  });
  function finish(e?: MouseEvent) {
    if (!start) return;
    start = undefined;
    if (feed.value) feed.value.style.cursor = "";
    if (!dragging) return;
    dragging = false;
    if (pulled) {
      pulled = false;
      pull.end();
    } else {
      const [first] = trail;
      const last = trail.at(-1)!;
      if (e && first !== last && e.timeStamp - last.time <= 80)
        glide((last.y - first.y) / Math.max(1, last.time - first.time));
    }
    // 松手时浏览器仍会派发点击，避免误打开卡片。
    const swallow = (click: MouseEvent) => {
      if (!click.detail) return;
      click.preventDefault();
      click.stopImmediatePropagation();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => {
      window.removeEventListener("click", swallow, { capture: true });
    });
  }
  useEventListener(window, "mouseup", finish);
  onScopeDispose(stop);
}
