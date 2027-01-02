import type { Apps } from "./apps.ts";

const START =
  "<!-- apps:start 由 pnpm readme 按各子应用的 manifest.ts 生成，不要手改 -->";
const END = "<!-- apps:end -->";

/** README 里的子应用列表 */
function renderAppList({ manifests }: Pick<Apps, "manifests">): string {
  return [...manifests]
    .map(([name, { note = "", page, title, wiki }]) => {
      const links = [
        ...(wiki
          ? [`[Widget:${name}/dev](https://prts.wiki/w/Widget:${name}/dev)`]
          : []),
        ...(page ? [`独立页 \`/pages/${name}.html\``] : []),
      ];
      return `- ${title} ${links.join("、")}${note}`;
    })
    .join("\n");
}

/** 把 README 里两个标记之间的内容换成当前的子应用列表 */
export function updateReadme(
  readme: string,
  apps: Pick<Apps, "manifests">,
): string {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (start === -1 || end < start)
    throw new Error("README 里没有子应用列表的标记");
  return `${readme.slice(0, start + START.length)}\n\n${renderAppList(apps)}\n\n${readme.slice(end)}`;
}
