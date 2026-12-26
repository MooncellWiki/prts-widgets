import { onScopeDispose, ref, type Ref } from "vue";

const reduced = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** 图片横向拖动翻页。松手后按位移和速度决定是否翻页，用时随剩余距离变化。 */
export function useCarousel(
  root: Readonly<Ref<HTMLElement | null>>,
  index: Ref<number>,
  count: () => number,
) {
  const offset = ref(0);
  const duration = ref(0);
  const dragging = ref(false);
  let start: { x: number; y: number; id: number } | undefined;
  let last = { x: 0, time: 0, speed: 0 };
  let moved = 0;
  let timer = 0;

  function settle(next: number, speed = 0) {
    const width = root.value?.clientWidth ?? 0;
    const distance = Math.abs((index.value - next) * width - offset.value);
    duration.value = reduced()
      ? 80
      : clamp(distance / Math.max(Math.abs(speed), 0.8), 160, 260);
    index.value = next;
    offset.value = 0;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      duration.value = 0;
    }, duration.value);
  }
  function step(delta: number) {
    const next = index.value + delta;
    if (next >= 0 && next < count() && !dragging.value) settle(next);
  }
  function down(e: PointerEvent) {
    if (e.button || count() < 2 || !e.isPrimary) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    last = { x: e.clientX, time: e.timeStamp, speed: 0 };
  }
  function move(e: PointerEvent) {
    if (!start || e.pointerId !== start.id) return;
    const x = e.clientX - start.x;
    const y = Math.abs(e.clientY - start.y);
    if (!dragging.value) {
      if (Math.max(Math.abs(x), y) < 8) return;
      if (Math.abs(x) <= 1.1 * y) {
        start = undefined;
        return;
      }
      dragging.value = true;
      duration.value = 0;
      root.value?.setPointerCapture(e.pointerId);
    }
    const speed = clamp(
      (e.clientX - last.x) / Math.max(1, e.timeStamp - last.time),
      -3,
      3,
    );
    last = {
      x: e.clientX,
      time: e.timeStamp,
      speed: 0.55 * last.speed + 0.45 * speed,
    };
    const edge = x > 0 ? index.value === 0 : index.value === count() - 1;
    offset.value = edge ? 0 : x;
  }
  function up(e: PointerEvent) {
    if (!start || e.pointerId !== start.id) return;
    start = undefined;
    if (!dragging.value) return;
    dragging.value = false;
    moved = performance.now();
    const x = offset.value;
    const width = root.value?.clientWidth ?? 0;
    const far = Math.abs(x) >= clamp(0.2 * width, 48, 120);
    const fast =
      Math.abs(x) >= 12 &&
      Math.abs(last.speed) >= 0.5 &&
      Math.sign(x) === Math.sign(last.speed);
    const next = far || fast ? index.value + (x < 0 ? 1 : -1) : index.value;
    settle(
      e.type === "pointercancel" ? index.value : clamp(next, 0, count() - 1),
      last.speed,
    );
  }
  onScopeDispose(() => clearTimeout(timer));
  return {
    dragging,
    step,
    /** 拖动结束时浏览器仍会派发一次点击，需要忽略。 */
    dragged: () => performance.now() - moved < 300,
    handlers: {
      pointerdown: down,
      pointermove: move,
      pointerup: up,
      pointercancel: up,
    },
    style: () => ({
      transform: `translate3d(calc(${-100 * index.value}% + ${offset.value}px), 0, 0)`,
      transitionDuration: `${duration.value}ms`,
    }),
  };
}
