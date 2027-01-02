import { defineComponent, h } from "vue";

import "virtual:uno.css";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { useHostTheme } from "@/hosts/wiki/useHostTheme";

import App from "./App.vue";

// Wiki 模板切换前，同页的旧版剧情模拟器仍会加载 krliov.toolbox.js
// （static.prts.wiki/assets/scenario/krliov.toolbox.js），其中用裸赋值给各原型
// 挂了一组可枚举补丁。pixi 的 AbstractRenderer._addSystems 以 for...in 遍历
// system 数组，Array.prototype 上的补丁函数会被当成 system 类（val.value ===
// undefined），抛出 "ClassRef is not a constructor"。这里按 toolbox 的补丁清单
// 把这些属性还原为不可枚举（与原生原型方法一致）：属性访问不受影响，toolbox
// 之后再用裸赋值更新这些属性时也会保留不可枚举。
const toolboxPrototypePatches: ReadonlyArray<readonly [object, string[]]> = [
  [Array.prototype, ["empty", "getSum", "last", "removeEmpty"]],
  [String.prototype, ["getValue", "getKey", "getPx", "toObject", "toArray"]],
  [
    HTMLElement.prototype,
    ["fadeIn", "fadeOut", "hide", "show", "setClear", "setHide", "setShow"],
  ],
  [HTMLAudioElement.prototype, ["reset", "dispose", "fade"]],
  [Math, ["clamp"]],
];

for (const [proto, keys] of toolboxPrototypePatches) {
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, key);
    if (!descriptor?.enumerable) continue;
    Object.defineProperty(proto, key, { ...descriptor, enumerable: false });
  }
}

const Root = defineComponent({
  props: { script: { type: String, required: true } },
  setup(props) {
    const theme = useHostTheme();
    return () =>
      h(App, {
        script: props.script,
        hostTheme: theme.value,
        feedbackEnabled: true,
      });
  },
});

mountWikiApp(Root, {
  root: "#root",
  props: () => {
    const script = document
      .querySelector<HTMLElement>("#datas_txt")
      ?.textContent?.trim();
    return script ? { script } : null;
  },
});
