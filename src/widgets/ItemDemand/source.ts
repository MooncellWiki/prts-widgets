import { defineQueryOptions } from "@pinia/colada";

import { TORAPPU_ENDPOINT } from "@/utils/consts";

import type { Demand } from "./demand";

async function fetchDemand(item: string): Promise<Demand> {
  const url = `${TORAPPU_ENDPOINT}/api/v1/item/${encodeURIComponent(item)}/demand`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`item/${item}/demand ${resp.status}`);
  return resp.json();
}

/** 这件道具的需求。入口挂载前就先发出去（prefetch），和皮肤样式一起取 */
export const itemDemandQuery = defineQueryOptions((item: string) => ({
  key: ["item-demand", item],
  query: () =>
    fetchDemand(item).catch((error: unknown) => {
      console.error("[ItemDemand] 干员需求读取失败", error);
      throw error;
    }),
}));
