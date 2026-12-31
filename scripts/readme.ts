import fs from "node:fs";
import path from "node:path";

import { discoverApps } from "../build/apps.ts";
import { updateReadme } from "../build/readme.ts";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");
const file = path.join(ROOT_DIR, "README.md");

fs.writeFileSync(
  file,
  updateReadme(fs.readFileSync(file, "utf8"), await discoverApps(ROOT_DIR)),
);
console.log("README 的子应用列表已更新");
