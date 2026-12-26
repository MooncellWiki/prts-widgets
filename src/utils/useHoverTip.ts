import { nextTick, onBeforeUnmount, onMounted, ref, type Ref } from "vue";

export interface TipAnchorRect {
  left: number;
  width: number;
  top: number;
  bottom: number;
}

/**
 * 计算按视口定位的气泡坐标：优先居中贴在锚点上方，上方留白不足且下方放得下则翻到下方；
 * 两侧留白都不足时选剩余空间更大的一侧，必要时缩小留白并限制在视口内；
 * 水平方向保持在视口留白内，气泡比可用视口还宽时不再把 left 夹成负数。
 */
export function positionTip(
  anchor: TipAnchorRect,
  tipWidth: number,
  tipHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 8,
  gap = 6,
): { left: number; top: number } {
  const maxLeft = viewportWidth - tipWidth - margin;
  const left =
    maxLeft < margin
      ? Math.max(0, Math.round((viewportWidth - tipWidth) / 2))
      : Math.round(
          Math.min(
            Math.max(margin, anchor.left + anchor.width / 2 - tipWidth / 2),
            maxLeft,
          ),
        );

  const above = anchor.top - tipHeight - gap;
  const below = anchor.bottom + gap;
  const maxTop = viewportHeight - tipHeight;
  const roomAbove = above;
  const roomBelow = maxTop - below;
  const preferredTop =
    roomAbove >= margin
      ? above
      : roomBelow >= margin
        ? below
        : roomAbove >= roomBelow
          ? above
          : below;
  const top = Math.min(
    Math.max(0, Math.floor(maxTop)),
    Math.max(0, Math.round(preferredTop)),
  );
  return { left, top };
}

/**
 * 锚点（selector 命中、带 data-tip 的元素）的提示气泡：干员一览特性里的术语、公招计算的干员头像。
 * 悬停 / 键盘聚焦时出，按视口定位（position: fixed）——贴在锚点上方，放不下就放下方，左右不出视口，不会被表格裁掉。
 * 锚点常在 v-html 里或成百上千个，所以事件委托在根节点上：返回的 handlers 用 v-on 绑到根节点；bubble 是气泡元素的模板 ref，用来量尺寸。
 */
export function useHoverTip(
  bubble: Readonly<Ref<HTMLElement | null>>,
  selector: string,
) {
  const tip = ref<{ text: string; left: number; top: number } | null>(null);
  let current: HTMLElement | null = null;
  let observer: MutationObserver | null = null;

  const stopObserving = () => {
    observer?.disconnect();
    observer = null;
  };
  const hide = () => {
    stopObserving();
    tip.value = null;
    current = null;
  };
  async function position(el: HTMLElement) {
    await nextTick();
    if (el !== current || !tip.value || !bubble.value || !el.isConnected)
      return;
    const { clientWidth, clientHeight } = document.documentElement;
    const { left, top } = positionTip(
      el.getBoundingClientRect(),
      bubble.value.offsetWidth,
      bubble.value.offsetHeight,
      clientWidth,
      clientHeight,
    );
    tip.value = { text: el.dataset.tip ?? "", left, top };
  }
  async function show(el: HTMLElement) {
    stopObserving();
    current = el;
    // 先离屏渲染量尺寸，再摆到位
    tip.value = { text: el.dataset.tip ?? "", left: -9999, top: -9999 };
    if (typeof MutationObserver !== "undefined") {
      observer = new MutationObserver(() => {
        if (el !== current || !tip.value) return;
        const text = el.dataset.tip ?? "";
        if (text === tip.value.text) return;
        tip.value = { ...tip.value, text };
        position(el);
      });
      observer.observe(el, { attributes: true, attributeFilter: ["data-tip"] });
    }
    await position(el);
  }

  const anchor = (e: Event) =>
    e.target instanceof Element
      ? e.target.closest<HTMLElement>(selector)
      : null;
  const onEnter = (e: Event) => {
    const el = anchor(e);
    // 在锚点的子元素之间移动也会冒泡上来：同一个锚点不重画
    if (el && el !== current) show(el);
  };
  const onLeave = (e: MouseEvent | FocusEvent) => {
    const el = anchor(e);
    if (!el) return;
    if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
    hide();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") hide();
  };

  onMounted(() => {
    window.addEventListener("scroll", hide, { passive: true });
    document.addEventListener("keydown", onKey);
  });
  onBeforeUnmount(() => {
    stopObserving();
    window.removeEventListener("scroll", hide);
    document.removeEventListener("keydown", onKey);
  });

  return {
    tip,
    handlers: {
      mouseover: onEnter,
      focusin: onEnter,
      mouseout: onLeave,
      focusout: onLeave,
    },
  };
}
