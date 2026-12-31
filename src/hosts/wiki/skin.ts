/** 当前是不是 Arknights 皮肤 */
export const isArknightsSkin = (): boolean =>
  document.body.classList.contains("skin-arknights");

/** 当前页面的标题（下划线形式），不在 Wiki 上时是空串 */
export const wikiPageName = (): string =>
  window.mw?.config?.get("wgPageName") ?? "";
