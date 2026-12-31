import type { InjectionKey, Ref } from "vue";

export const mapDarkKey: InjectionKey<Readonly<Ref<boolean>>> =
  Symbol("XbMapViewer.isDark");
