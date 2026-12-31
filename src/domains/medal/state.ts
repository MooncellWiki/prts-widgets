import { createSharedComposable, useMediaQuery } from "@vueuse/core";

/** 与 PRTS CSS 断点对齐；多个奖章卡片共用同一个 matchMedia 监听 */
export const useMedalMobile = createSharedComposable(() =>
  useMediaQuery("(max-width: 640px)"),
);
