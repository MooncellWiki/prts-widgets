import { TORAPPU_ENDPOINT } from "@/shared/domain/consts";

import type { SpineMeta } from "./model";

/** 干员的模型清单（torappu.prts.wiki/assets/char_spine/<charId>/meta.json） */
export async function fetchSpineMeta(charId: string): Promise<SpineMeta> {
  const resp = await fetch(
    `${TORAPPU_ENDPOINT}/assets/char_spine/${charId}/meta.json`,
  );
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return await resp.json();
}

/** 页面里 {{spineId}} 写在 #SPINEDATA 的那份清单 */
export function readSpineMeta(element: Element | null): SpineMeta {
  const meta = JSON.parse(element!.textContent) as SpineMeta;
  return {
    ...meta,
    prefix: meta.prefix.replace(
      "https://static.prts.wiki/spine/",
      "https://static.prts.wiki/spine38/",
    ),
  };
}
