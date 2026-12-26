import { computed, type ComputedRef, type Ref } from "vue";

import { useElementSize, type MaybeComputedElementRef } from "@vueuse/core";

/**
 * 小部件的排布分档，全站同一套，单位 px，比较的是小部件根节点自己的宽度（border-box），不是视口：
 * 侧栏收起 / 展开、目录导轨、宿主皮肤的留白都会改变它，看视口会判错。
 * 确实要看视口的（弹窗、独立页、iframe）用设计系统的断点写 @media：≤ 639 手机，≤ 1119 平板及以下。
 */
export const WIDGET_LAYOUT = {
  /** 窄于它是手机排布：标签叠在选项上方、工具条铺满一行；同设计系统的 640 断点 */
  NARROW: 640,
  /** 窄于它放不下多列数值表，表格换成卡片 */
  CARDS: 1000,
} as const;

export interface WidgetLayout {
  /** 根节点宽度；挂载前（含外壳预渲染）是 +∞，先按最宽的排布出 */
  width: Ref<number>;
  narrow: ComputedRef<boolean>;
  cards: ComputedRef<boolean>;
}

/** 量小部件自己的宽度，给出排布分档。个别小部件还要别的档位时拿 width 自己比 */
export function useWidgetLayout(root: MaybeComputedElementRef): WidgetLayout {
  const { width } = useElementSize(
    root,
    { width: Number.POSITIVE_INFINITY, height: 0 },
    { box: "border-box" },
  );
  return {
    width,
    narrow: computed(() => width.value < WIDGET_LAYOUT.NARROW),
    cards: computed(() => width.value < WIDGET_LAYOUT.CARDS),
  };
}
