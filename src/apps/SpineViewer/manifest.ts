import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "Spine",
  wiki: {
    // disablePatch 仓库里没有读取的地方，但站内可能还有人用，先留着
    markup: [
      '<span style="display:none" id="SPINEDATA" type="json" class="navigation-not-searchable"><!--{$data|escape:\'html\'}--></span>',
      '<div id="spine-root" data-id="<!--{$id|escape:\'html\'}-->" data-disable-patch="<!--{$disablePatch|escape:\'html\'}-->"></div>',
    ].join(""),
  },
} satisfies AppManifest;
