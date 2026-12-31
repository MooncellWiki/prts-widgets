/** 设计系统的令牌 + 作用域 + 组件，与官网字体（数值 / 代号用的 Bender 等） */
export const SKIN_STYLES = [
  "skins.arknights.components",
  "skins.arknights.fonts",
] as const;

/** ResourceLoader 长时间未响应时的兜底等待上限 */
export const STYLE_READY_TIMEOUT_MS = 15_000;

/**
 * 等皮肤样式就位再执行 mount。Arknights 皮肤已经加载全套，是空操作；Vector / Minerva 上动态加载。
 * 加载失败或超时也照样 mount：样式不全总比一直停在骨架屏上好。
 *
 * 要走 RLQ，而且必须是数组形式：mw.loader.using 定义在 mediawiki.base 里，那是 startup 之后才异步插入的脚本，
 * 微件（defer）经常比它先跑。往 RLQ 里放函数的话，startup 一结束就会执行，这时 using 还不存在，等于没等样式；
 * 数组形式（[模块, 回调]）才会留到 mediawiki.base 就绪后处理。
 */
export function whenStylesReady(
  mount: () => void,
  modules: readonly string[] = SKIN_STYLES,
  timeoutMs = STYLE_READY_TIMEOUT_MS,
): void {
  // using 的成功回调里抛错时会再走失败回调，超时后迟到的回调也可能触发，别挂载两次
  let mounted = false;
  let mountError: unknown;
  let hasMountError = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const mountOnce = () => {
    if (mounted) return;
    mounted = true;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    try {
      mount();
    } catch (error) {
      hasMountError = true;
      mountError = error;
      throw error;
    }
  };

  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = setTimeout(() => {
      console.error("等待皮肤样式超时，直接挂载");
      mountOnce();
    }, timeoutMs);
  }

  (window.RLQ = window.RLQ || []).push([
    ["mediawiki.base"],
    () => {
      if (mounted) return;
      const using = window.mw?.loader?.using;
      if (typeof using !== "function") {
        console.error("mw.loader.using 不可用，直接挂载");
        mountOnce();
        return;
      }
      using([...modules], mountOnce, (error: unknown) => {
        if (mounted) {
          // 成功回调里的 mount() 同步抛错时，MediaWiki 会再进失败回调；超时后的迟到失败则忽略
          if (hasMountError && error === mountError)
            console.error("微件挂载失败", error);
          return;
        }
        console.error("皮肤样式加载失败，直接挂载", error);
        mountOnce();
      });
    },
  ]);
}
