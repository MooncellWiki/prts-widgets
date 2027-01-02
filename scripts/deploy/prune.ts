import { discoverApps } from "../../build/apps.ts";
import { legacyFiles } from "../../build/legacy-skin-gate/index.ts";
import { getWidgetPages } from "../api.ts";

import { deleteObjects, listPruneRemoteFiles, PRUNE_SUBDIRS } from "./files.ts";
import { openBucket, ROOT_DIR } from "./oss.ts";
import { planPrune } from "./prune-plan.ts";

/** 默认安全：除非显式传 --apply 或 DRY_RUN=false/0，否则一律只列出不删除 */
const apply =
  process.argv.includes("--apply") ||
  process.env.DRY_RUN === "false" ||
  process.env.DRY_RUN === "0";
const dryRun = process.argv.includes("--dry-run") || !apply;

const { store, prefix } = openBucket();

const remote = await listPruneRemoteFiles(store, prefix, PRUNE_SUBDIRS);
console.log(`[INFO] Remote files: ${remote.length}`);

const pages = await getWidgetPages();
const { widgets, pages: appPages } = await discoverApps(ROOT_DIR);
const managed = new Set(widgets.map(({ name }) => name));

const remoteSet = new Set(remote.map(({ name }) => name));
const standaloneOutputs = new Set([
  ...appPages.map(({ output }) => output),
  ...remote
    .map(({ name }) => name)
    .filter((name) => name.startsWith("pages/") && name.endsWith(".html")),
]);

const readText = async (file: string): Promise<string> => {
  const { content } = await store.get(prefix + file);
  return String(content);
};

const standalonePages = new Map<string, string | undefined>();
for (const output of [...standaloneOutputs].sort()) {
  standalonePages.set(
    output,
    remoteSet.has(output) ? await readText(output) : undefined,
  );
}

// 拿不准就抛错退出，走不到下面的删除
const plan = await planPrune({
  remote,
  legacy: legacyFiles(),
  managedPages: new Map([...managed].map((name) => [name, pages.get(name)])),
  otherPages: new Map([...pages].filter(([name]) => !managed.has(name))),
  standalonePages,
  readFile: readText,
  prefix,
  now: new Date(),
});

for (const warning of plan.warnings) console.warn(`[WARN] ${warning}`);
console.log(`[INFO] Removing files (${plan.files.length}):`);
for (const file of plan.files) console.log(`  - ${file}`);

if (plan.files.length === 0) {
  console.log("[INFO] Nothing to remove.");
} else if (dryRun) {
  console.log(
    `[INFO] Dry run enabled — skipped deleting ${plan.files.length} object(s).`,
  );
} else {
  const deleted = await deleteObjects(
    store,
    plan.files.map((file) => prefix + file),
  );
  console.log(`[INFO] Deleted ${deleted.length} object(s).`);
}
