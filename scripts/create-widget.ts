import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { create, login } from "./api.ts";
import { assertWidgetName, devWidget } from "./dev/widget.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  if (process.argv[2] === "-h" || process.argv.length < 5) {
    console.log("pnpm run create WidgetName username password");
    return;
  }

  let name = process.argv[2];
  name = name[0].toUpperCase() + name.slice(1);
  // 写文件、建页面之前先校验，免得非法名称留下建了一半的状态
  assertWidgetName(name);
  const username = process.argv[3];
  const password = process.argv[4];

  const widgetDir = path.resolve(__dirname, `../src/widgets/${name}`);
  mkdirSync(widgetDir, { recursive: true });

  const component = path.join(widgetDir, "index.vue");
  writeFileSync(
    component,
    `<script setup lang="ts">
import { AkScope } from "@mooncellwiki/prts-design-vue";

import { useHostTheme } from "@/shared/composables/useHostTheme";

const scopeTheme = useHostTheme();
</script>

<template>
  <AkScope class="ak-not-prose" :theme="scopeTheme">
    <div>${name}</div>
  </AkScope>
</template>
`,
  );
  console.log(`${component} created`);

  const entry = path.join(widgetDir, "entry.ts");
  writeFileSync(
    entry,
    `import { createApp } from "vue";

import ${name} from "./index.vue";

const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];
const ele = document.getElementById("root");
if (ele) {
  (window.RLQ = window.RLQ || []).push([
    STYLE_MODULES,
    () => {
      createApp(${name}).mount(ele);
    },
  ]);
} else {
  console.error("#root not found");
}
`,
  );
  console.log(`${entry} created`);

  const tmplEntry = path.join(widgetDir, "template.html");
  writeFileSync(
    tmplEntry,
    `<includeonly><div id="root"></div><head></head><script type="module" src="./entry.ts"></script></includeonly><noinclude>{{Documentation}}[[分类:由机器人维护的小部件]]</noinclude>\n`,
  );
  console.log(`${tmplEntry} created`);

  await login(username, password);
  console.log(`login as ${username}`);

  await create(
    `Widget:${name}`,
    `
<includeonly><div id="root"></div><!--inject your release script here--></includeonly><noinclude>{{Documentation}}[[分类:由机器人维护的小部件]]</noinclude>
  `,
  );
  console.log(`https://prts.wiki/w/Widget:${name} created`);

  await create(
    `Widget:${name}/doc`,
    `
[https://github.com/MooncellWiki/prts-widgets 源码]
{{#widget:${name}}}
  `,
  );
  console.log(`https://prts.wiki/w/Widget:${name}/doc created`);

  await create(`Widget:${name}/dev`, devWidget(name));
  console.log(`https://prts.wiki/w/Widget:${name}/dev created`);
  console.log("success!");
}

await main();
