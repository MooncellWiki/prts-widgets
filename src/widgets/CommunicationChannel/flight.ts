export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 在容器内按比例居中，得到图片实际显示的区域。 */
export function contain(box: Box, ratio: number): Box {
  const width = Math.min(box.width, box.height * ratio);
  const height = width / ratio;
  return {
    left: box.left + (box.width - width) / 2,
    top: box.top + (box.height - height) / 2,
    width,
    height,
  };
}

const RETURN = "cubic-bezier(.4,0,.2,1)";

/**
 * 让 `el` 在两个位置之间飞行。元素始终按目标尺寸排版，缩放只发生在起点一侧，
 * 因此停下时画面清晰。
 */
export function fly(
  el: HTMLElement,
  from: Box,
  to: Box,
  options: {
    duration: number;
    easing: string;
    back?: boolean;
    radius?: [number, number];
  },
) {
  Object.assign(el.style, {
    left: `${to.left}px`,
    top: `${to.top}px`,
    width: `${to.width}px`,
    height: `${to.height}px`,
  });
  const scale = from.width / to.width;
  const [source, target] = options.radius ?? [0, 0];
  const frames = [
    {
      transform: `translate3d(${from.left - to.left}px, ${from.top - to.top}px, 0) scale(${scale})`,
      borderRadius: `${source / scale}px`,
    },
    { transform: "none", borderRadius: `${target}px` },
  ];
  return el.animate(options.back ? frames.reverse() : frames, {
    duration: options.duration,
    easing: options.back ? RETURN : options.easing,
    fill: "both",
  });
}

export function fade(
  el: Element | null | undefined,
  from: number,
  to: number,
  duration: number,
  delay = 0,
) {
  return el?.animate([{ opacity: from }, { opacity: to }], {
    duration,
    delay,
    easing: RETURN,
    fill: "both",
  });
}

export const canFly = (el?: Element | null) =>
  typeof el?.animate === "function" &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const onScreen = (box: Box) =>
  box.width > 0 &&
  box.height > 0 &&
  box.left < window.innerWidth &&
  box.top < window.innerHeight &&
  box.left + box.width > 0 &&
  box.top + box.height > 0;
