import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "生息演算地图",
  wiki: {
    markup:
      '<div style="display:none" id="MAPDATA" type="json" class="navigation-not-searchable"><!--{$data|escape:\'html\'}--></div><div id="root"></div>',
  },
} satisfies AppManifest;
