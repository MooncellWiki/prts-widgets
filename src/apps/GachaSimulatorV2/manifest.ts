import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "抽卡模拟器",
  wiki: {
    // 卡池数据没到时，组件自己用常驻池的初始状态画出模拟器（见 data.ts 的 EMPTY_POOLS）
    prerender: { props: { gachaPoolId: "", gachaBannerFile: "" } },
  },
} satisfies AppManifest;
