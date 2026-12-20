import { createApp, nextTick, type App } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createStores } from "../src/utils/pinia";
import StoryNavigation from "../src/widgets/StoryNavigation/index.vue";

import type { Chapter } from "../src/widgets/StoryNavigation/source";

const chapters: Chapter[] = [
  {
    id: "main_15",
    name: "离解复合",
    code: "EP15",
    category: "main",
    items: [
      {
        code: "15-17",
        name: "“她”",
        parts: [{ label: "行动后", page: "15-17 “她”/END" }],
      },
    ],
  },
  {
    id: "act11d0",
    name: "沃伦姆德的薄暮",
    code: "TW",
    category: "sidestory",
    items: [
      {
        code: "TW-ST-1",
        name: "老栎树下",
        parts: [{ label: "剧情", page: "TW-ST-1 老栎树下/NBT" }],
      },
      {
        code: "TW-8",
        name: "月光沉沦",
        parts: [
          { label: "行动前", page: "TW-8 月光沉沦/BEG" },
          { label: "行动后", page: "TW-8 月光沉沦/END" },
        ],
      },
    ],
  },
  {
    id: "main-sp",
    name: "主线",
    code: "",
    category: "special",
    items: [
      {
        code: "15-17",
        name: "“她”",
        parts: [
          { label: "SIDE:ACCEPT", page: "15-17 “她”/END/SP1" },
          { label: "SIDE:REJECT", page: "15-17 “她”/END/SP2" },
        ],
      },
    ],
  },
];

const index = { version: 1, chapters };
let app: App;
const root = document.createElement("div");
const get = (selector: string) => root.querySelector<HTMLElement>(selector)!;
const active = () => get('[role="tab"][aria-selected="true"]');

async function mount(page?: string, first = index) {
  document.body.append(root);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(first))
    .mockResolvedValue(Response.json(index));
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("mw", { config: { get: () => "TW-ST-1_老栎树下/NBT" } });
  app = createApp(StoryNavigation, { page }).use(createStores());
  app.mount(root);
  await vi.waitFor(() =>
    expect(root.querySelector("button")).toBeInstanceOf(HTMLButtonElement),
  );
  return fetch;
}

async function search(query: string) {
  const input = get("input") as HTMLInputElement;
  input.value = query;
  input.dispatchEvent(new Event("input"));
  await nextTick();
}

async function key(key: string) {
  active().dispatchEvent(new KeyboardEvent("keydown", { key }));
  await nextTick();
}

afterEach(() => {
  app.unmount();
  root.remove();
  vi.unstubAllGlobals();
});

describe("剧情导航", () => {
  it("按页面名定位，当前独立剧情不可点，行动前后共用一行", async () => {
    const fetch = await mount();
    expect(fetch).toHaveBeenCalledWith(
      "https://torappu.prts.wiki/assets/story_navigation/index.json",
    );
    expect(active().textContent).toContain("沃伦姆德");
    expect(get('[aria-current="page"]').textContent).toContain("老栎树下");
    expect(root.querySelector("a[aria-current]")).toBeNull();
    expect(root.querySelectorAll(".sn-ep")).toHaveLength(2);
    expect(root.querySelectorAll(".sn-ep:last-child a")).toHaveLength(2);
    expect(decodeURIComponent(get("a").getAttribute("href")!)).toBe(
      "/w/TW-8_月光沉沦/BEG",
    );
  });

  it("章节代号为空时只显示分类和章名，保留关卡代号", async () => {
    await mount();
    expect(active().querySelector(".sn-code")?.textContent).toBe("TW");
    await search("特殊剧情");
    expect(active().querySelector(".sn-code")).toBeNull();
    expect(active().textContent).toBe("特殊剧情主线");
    expect(get(".sn-ep .sn-code").textContent).toBe("15-17");
  });

  it("仅将指定分支标为当前，切章后独立剧情整行可点", async () => {
    await mount("15-17 “她”/END/SP2");
    expect(active().textContent).toContain("主线");
    expect(get("[aria-current]").textContent).toBe("SIDE:REJECT");
    expect(get("a").textContent).toBe("SIDE:ACCEPT");
    await key("ArrowUp");
    expect(decodeURIComponent(get("a.sn-ep").getAttribute("href")!)).toBe(
      "/w/TW-ST-1_老栎树下/NBT",
    );
  });

  it("分类与检索组合，章名显示整章，关卡仅显示匹配行，空结果可回到当前", async () => {
    const fetch = await mount();
    await search("薄暮");
    expect(root.querySelectorAll(".sn-ep")).toHaveLength(2);
    await search(" tw-8 ");
    expect(root.querySelectorAll(".sn-ep")).toHaveLength(1);
    expect(get("mark").textContent).toBe("TW-8");
    get(".sn-cats button:nth-child(2)").click();
    await nextTick();
    expect(root.textContent).toContain("未找到匹配的剧情");
    get(".sn-empty button").click();
    await nextTick();
    expect(document.activeElement).toBe(active());
    expect(active().textContent).toContain("沃伦姆德");
    expect(root.querySelectorAll('[role="tab"]')).toHaveLength(3);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("同名关卡保留不同章节，方向键在结果中循环，Home / End 定位首尾", async () => {
    await mount("剧情一览");
    expect(root.querySelector("[aria-current]")).toBeNull();
    await search("15-17");
    expect(root.querySelectorAll('[role="tab"]')).toHaveLength(2);
    await key("ArrowUp");
    expect(active().textContent).toContain("特殊剧情");
    expect(document.activeElement).toBe(active());
    expect(get('[role="tabpanel"]').getAttribute("aria-labelledby")).toBe(
      active().id,
    );
    await key("ArrowDown");
    expect(active().textContent).toContain("离解复合");
    await key("End");
    expect(active().textContent).toContain("特殊剧情");
    await key("Home");
    expect(active().textContent).toContain("离解复合");
  });

  it("索引版本不兼容时保留剧情一览入口，可重新读取", async () => {
    const fetch = await mount("", { version: 2, chapters });
    expect(get("a").textContent).toBe("剧情一览");
    get("button").click();
    await vi.waitFor(() => expect(active()?.textContent).toContain("沃伦姆德"));
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
