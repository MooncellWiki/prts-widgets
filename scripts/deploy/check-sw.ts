import fs from "node:fs";
import path from "node:path";

import { sameScript } from "./files.ts";

const LIVE_URL = "https://prts.wiki/sw.js";
const BUILT_FILE = path.resolve(import.meta.dirname, "../../dist/sw.js");

// Service Worker 只能放在站点根目录，由维护者手工部署，发布流程碰不到它。
// 这里只提醒，不影响发布结果：比不了（网络问题等）也只是警告。
function warn(message: string): void {
  console.log(`::warning title=sw.js::${message}`);
}

try {
  const response = await fetch(LIVE_URL, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (sameScript(await response.text(), fs.readFileSync(BUILT_FILE, "utf8")))
    console.log(`[check-sw] ${LIVE_URL} 与本次构建一致`);
  else
    warn(
      `${LIVE_URL} 与本次构建的 sw.js 不同，需要维护者手工更新，步骤见 README「全站脚本」`,
    );
} catch (error) {
  warn(`没能比较 ${LIVE_URL}：${(error as Error).message}`);
}
