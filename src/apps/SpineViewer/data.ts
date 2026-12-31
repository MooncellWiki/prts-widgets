import { TORAPPU_ENDPOINT } from "@/shared/endpoints";

import type { SpineMeta } from "./model";

/** 干员的模型清单（torappu.prts.wiki/assets/char_spine/<charId>/meta.json） */
export async function fetchSpineMeta(charId: string): Promise<SpineMeta> {
  const resp = await fetch(
    `${TORAPPU_ENDPOINT}/assets/char_spine/${charId}/meta.json`,
  );
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return await resp.json();
}

function hasValidSkin(skin: unknown): skin is SpineMeta["skin"] {
  if (!skin || typeof skin !== "object" || Array.isArray(skin)) return false;
  const skinEntries = Object.values(skin as Record<string, unknown>);
  if (skinEntries.length === 0) return false;
  return skinEntries.every((models) => {
    if (!models || typeof models !== "object" || Array.isArray(models))
      return false;
    const modelEntries = Object.values(models as Record<string, unknown>);
    if (modelEntries.length === 0) return false;
    return modelEntries.every(
      (entry) =>
        !!entry &&
        typeof entry === "object" &&
        typeof (entry as { file?: unknown }).file === "string" &&
        (entry as { file: string }).file.length > 0,
    );
  });
}

/** 页面里 {{spineId}} 写在 #SPINEDATA 的那份清单；缺失或格式损坏时返回 null */
export function readSpineMeta(element: Element | null): SpineMeta | null {
  const raw = element?.textContent?.trim();
  if (!raw) return null;
  try {
    const meta = JSON.parse(raw) as Partial<SpineMeta> | null;
    if (
      !meta ||
      typeof meta !== "object" ||
      typeof meta.prefix !== "string" ||
      !hasValidSkin(meta.skin)
    )
      return null;
    return {
      ...(meta as SpineMeta),
      prefix: meta.prefix.replace(
        "https://static.prts.wiki/spine/",
        "https://static.prts.wiki/spine38/",
      ),
    };
  } catch (error) {
    console.error("[SpineViewer] #SPINEDATA JSON 解析失败", error);
    return null;
  }
}
