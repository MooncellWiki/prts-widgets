import type { InjectionKey, Ref } from "vue";

export const mapDarkKey: InjectionKey<Readonly<Ref<boolean>>> =
  Symbol("XbMapViewer.isDark");

export interface BlockDefine {
  icon?: string;
  img?: string;
  desc: string;
}

export interface XbConstData {
  blockmap: Record<string, BlockDefine>;
}

export async function getConstData(): Promise<XbConstData> {
  const resp = await fetch(
    `/index.php?${new URLSearchParams({
      title: "模板:XbMapViewer/const",
      action: "raw",
    })}`,
  );
  return await resp.json();
}
