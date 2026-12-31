import "virtual:uno.css";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";

import App from "./App.vue";

function isValidMap(value: unknown): value is { mapData: object } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { mapData } = value as { mapData?: unknown };
  return !!mapData && typeof mapData === "object" && !Array.isArray(mapData);
}

mountWikiApp(App, {
  root: "#root",
  props: () => {
    const data = document.querySelector("#MAPDATA")?.textContent;
    if (!data) return null;
    try {
      const parsed: unknown = JSON.parse(data);
      if (!isValidMap(parsed)) {
        console.error("[XbMapViewer] #MAPDATA 缺少有效的 mapData");
        return null;
      }
      return { map: parsed };
    } catch (error) {
      console.error("[XbMapViewer] #MAPDATA JSON 解析失败", error);
      return null;
    }
  },
  styles: false,
});
