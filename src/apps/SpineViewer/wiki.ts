import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";

import App from "./App.vue";
import { readSpineMeta } from "./data";
import { Spine } from "./engine/SpineApi";

// 站内其他脚本直接调这个全局
window.SpineApi = Spine;
window.dispatchEvent(new Event("spine_api_ready"));

mountWikiApp(App, {
  root: "#spine-root",
  props: ({ dataset: { id } }) => ({
    id,
    // 有 data-id 时等点了「载入模型」再从 torappu 取
    conf: id ? null : readSpineMeta(document.querySelector("#SPINEDATA")),
  }),
});
