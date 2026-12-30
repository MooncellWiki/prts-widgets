import { discoverApps } from "../../build/apps.ts";
import { legacyFiles } from "../../build/legacy-skin-gate/index.ts";
import { getWidgetPages } from "../api.ts";

import {
  collectOwnedSubdirs,
  listPruneRemoteFiles,
  listRemoteFiles,
} from "./files.ts";
import { openBucket, ROOT_DIR } from "./oss.ts";
import { planPrune } from "./prune-plan.ts";
import {
  BASELINE_FILE,
  readJson,
  RELEASES_DIR,
  type BaselineRecord,
  type ReleaseRecord,
} from "./release.ts";

const dryRun =
  process.argv.includes("--dry-run") ||
  process.env.DRY_RUN === "true" ||
  process.env.DRY_RUN === "1";

const { store, prefix } = openBucket();

let baseline: BaselineRecord | null = null;
const releases = new Map<string, ReleaseRecord>();
for (const { name } of await listRemoteFiles(store, prefix + RELEASES_DIR)) {
  if (name === prefix + BASELINE_FILE)
    baseline = await readJson<BaselineRecord>(store, name);
  else if (name.endsWith(".json"))
    releases.set(name, await readJson<ReleaseRecord>(store, name));
}
console.log(`[INFO] Release records: ${releases.size}`);

const remote = await listPruneRemoteFiles(
  store,
  prefix,
  collectOwnedSubdirs([...releases.values()].flatMap(({ files }) => files)),
);
console.log(`[INFO] Remote files: ${remote.length}`);

const pages = await getWidgetPages();
const { widgets } = await discoverApps(ROOT_DIR);
const managed = new Set(widgets.map(({ name }) => name));

// 拿不准就抛错退出，走不到下面的删除
const plan = planPrune({
  remote,
  releases,
  baseline,
  legacy: legacyFiles(),
  managedPages: new Map([...managed].map((name) => [name, pages.get(name)])),
  otherPages: new Map([...pages].filter(([name]) => !managed.has(name))),
  prefix,
  now: new Date(),
});

for (const warning of plan.warnings) console.warn(`[WARN] ${warning}`);
console.log("[INFO] Removing files:", plan.files);
console.log("[INFO] Removing records:", plan.records);

// 文件先删、记录后删：中途失败时，下次还能凭记录接着算
const names = [...plan.files.map((file) => prefix + file), ...plan.records];
if (names.length === 0) {
  console.log("[INFO] Nothing to remove.");
} else if (dryRun) {
  console.log(
    `[INFO] Dry run enabled — skipped deleting ${names.length} object(s).`,
  );
} else {
  // OSS DeleteMultipleObjects 单次最多 1000 个对象。
  for (let offset = 0; offset < names.length; offset += 1000) {
    const result = await store.deleteMulti(names.slice(offset, offset + 1000));
    console.log("[INFO] Delete result:", result.deleted);
  }
}
