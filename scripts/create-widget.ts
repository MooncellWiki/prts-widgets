import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { discoverApps } from "../build/apps.ts";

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

  const rootDir = path.resolve(__dirname, "..");
  const appsDir = path.join(rootDir, "src/apps");
  const existing = readdirSync(appsDir, { withFileTypes: true }).find(
    (entry) => entry.name.toLowerCase() === name.toLowerCase(),
  );
  const widgetDir = path.join(appsDir, name);
  if (existing || existsSync(widgetDir)) {
    throw new Error(
      `子应用 ${existing?.name ?? name} 已存在，拒绝覆盖：${widgetDir}`,
    );
  }
  const { pages } = await discoverApps(rootDir);
  const collidingPage = pages.find(
    ({ inputName }) => inputName.toLowerCase() === name.toLowerCase(),
  );
  if (collidingPage) {
    throw new Error(
      `子应用名 ${name} 与独立页入口名 ${collidingPage.inputName}（来自 ${collidingPage.name}）冲突`,
    );
  }
  mkdirSync(widgetDir);

  const component = path.join(widgetDir, "App.vue");
  writeFileSync(
    component,
    `<script setup lang="ts">
import { AkScope } from "@mooncellwiki/prts-design-vue";

import { useHostTheme } from "@/hosts/wiki/useHostTheme";

const scopeTheme = useHostTheme();
</script>

<template>
  <AkScope class="ak-not-prose" :theme="scopeTheme">
    <div>${name}</div>
  </AkScope>
</template>
`,
    { flag: "wx" },
  );
  console.log(`${component} created`);

  const entry = path.join(widgetDir, "wiki.ts");
  writeFileSync(
    entry,
    `import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";

import App from "./App.vue";

mountWikiApp(App, { root: "#root" });
`,
    { flag: "wx" },
  );
  console.log(`${entry} created`);

  const manifest = path.join(widgetDir, "manifest.ts");
  writeFileSync(
    manifest,
    `import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "${name}",
  wiki: {},
} satisfies AppManifest;
`,
    { flag: "wx" },
  );
  console.log(`${manifest} created，记得把 title 改成中文名`);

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
  console.log("success! 运行 pnpm readme 更新 README 里的子应用列表");
}

await main();
