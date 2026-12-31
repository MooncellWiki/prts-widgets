import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "材料需求",
  wiki: {
    // 资源标签放在隐藏的 div 里，沿用一直以来的写法
    markup:
      '<div id="root" data-item="<!--{$item|escape:\'html\'}-->"></div><div style="display:none"><head></head></div>',
  },
} satisfies AppManifest;
