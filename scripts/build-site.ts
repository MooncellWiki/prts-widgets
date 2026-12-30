import { build } from "vite";

import { FIXED_ENTRIES } from "../build/fixed-entries.ts";
import { siteBuildConfig } from "../build/vite.site.ts";

// 排在主构建之后：主构建会清空 dist/
for (const name of FIXED_ENTRIES) await build(siteBuildConfig(name));
