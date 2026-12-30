import { inject, type InjectionKey } from "vue";

import { PRTS_BASE_DOMAIN } from "@/shared/domain/consts";

/**
 * 同一个子应用放在 Wiki 页面和独立页里时，两边不一样的能力。
 * 只提供能力，不提供「现在是哪个宿主」：功能代码一旦按宿主分支，两边的差异就会散得到处都是。
 */
export interface Host {
  /** 站内页面的地址 */
  wikiUrl: (title: string) => string;
}

const wikiPath = (title: string) =>
  `/w/${encodeURIComponent(title.replaceAll(" ", "_"))}`;

export const wikiHost: Host = { wikiUrl: wikiPath };

/** 独立页不在 prts.wiki 上，站内链接要写全 */
export const pageHost: Host = {
  wikiUrl: (title) => PRTS_BASE_DOMAIN + wikiPath(title),
};

export const hostKey: InjectionKey<Host> = Symbol("host");

/** 没有特别提供时按 Wiki 算（微件、外壳预渲染） */
export const useHost = (): Host => inject(hostKey, wikiHost);
