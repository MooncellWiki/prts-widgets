import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "剧情播放器",
  wiki: {
    markup:
      '<!--{if isset($data_txt)}--><pre id="datas_txt" hidden><!--{$data_txt|escape:\'html\'}--></pre><!--{/if}--><div id="root"></div>',
  },
  page: {
    loading: "正在加载剧情……",
    noscript: "请启用 JavaScript 后使用剧情播放器。",
  },
} satisfies AppManifest;
