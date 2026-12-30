import { listRemoteFiles } from "./files.ts";
import { openBucket } from "./oss.ts";
import {
  BASELINE_FILE,
  readJson,
  RELEASES_DIR,
  writeJson,
  type ReleaseRecord,
} from "./release.ts";

// Wiki 页面全部更新成功后运行，把本次发布标记为完成
const commit = process.env.GITHUB_SHA;
if (!commit) throw new Error("Missing GITHUB_SHA");

const { store, prefix } = openBucket();
const suffix = `-${commit.slice(0, 7)}.json`;
const names = (await listRemoteFiles(store, prefix + RELEASES_DIR))
  .map(({ name }) => name)
  .filter((name) => name !== prefix + BASELINE_FILE && name.endsWith(suffix))
  .sort();
const name = names.at(-1);
if (!name) throw new Error(`没有提交 ${commit} 的发布记录`);

const release = await readJson<ReleaseRecord>(store, name);
if (release.commit !== commit)
  throw new Error(`${name} 记录的是另一个提交 ${release.commit}`);
await writeJson(store, name, {
  ...release,
  status: "committed",
  committedAt: new Date().toISOString(),
} satisfies ReleaseRecord);
console.log(`[INFO] Release committed: ${name}`);
