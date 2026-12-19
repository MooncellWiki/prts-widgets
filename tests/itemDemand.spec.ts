import { createApp, nextTick, type App } from "vue";

import { createPinia, disposePinia, type Pinia } from "pinia";
import { afterEach, assert, describe, expect, it, vi } from "vitest";

import { createStores, prefetch } from "@/utils/pinia";
import {
  demandQuery,
  summarizeDemand,
  type OperatorCost,
} from "@/widgets/ItemDemand/data";
import ItemDemand from "@/widgets/ItemDemand/index.vue";

import { injectShell } from "../scripts/prerender-template";
import { renderShell } from "../src/prerender";
import template from "../templates/ItemDemand.html?raw";

import { settleQueries } from "./helpers/queries";

const amiya: OperatorCost = {
  name: "阿米娅",
  profession: "CASTER",
  rarity: 5,
  elite: 0,
  skill: 2,
  mastery: [0, 2, 0],
  uniequip: 0,
};

describe("材料需求", () => {
  it("预渲染在空容器内放入骨架屏，保留道具参数", async () => {
    const shell = await renderShell("ItemDemand");
    assert.isNotNull(shell);
    const result = injectShell(template, shell);
    assert.isNotNull(result);
    expect(result).toContain(
      `<div id="root" data-item="<!--{$item}-->">${shell.html}</div>`,
    );
    expect(injectShell(result, shell)).toBeNull();
  });

  it("阿米娅三种形态分别累计专精，共享技能仅计入术师卡片和汇总一次", () => {
    const demand = summarizeDemand({
      char_002_amiya: amiya,
      char_1001_amiya2: {
        ...amiya,
        name: "阿米娅(近卫)",
        profession: "WARRIOR",
        mastery: [3, 0],
      },
      char_1037_amiya3: {
        ...amiya,
        name: "阿米娅(医疗)",
        profession: "MEDIC",
        mastery: [0, 1],
      },
      char_010_chen: {
        ...amiya,
        name: "陈",
        rarity: 6,
        profession: "WARRIOR",
        elite: 4,
        mastery: [1, 0, 3],
        uniequip: 5,
      },
    });

    expect(demand.breakdown.map((item) => item.count)).toEqual([4, 4, 10, 5]);
    expect(demand.total).toBe(23);
    expect(demand.operators.map((op) => [op.name, op.total])).toEqual([
      ["陈", 15],
      ["阿米娅", 4],
      ["阿米娅(近卫)", 3],
      ["阿米娅(医疗)", 1],
    ]);
  });

  let app: App | undefined;
  let pinia: Pinia | undefined;

  function mount() {
    const host = document.createElement("div");
    pinia = createPinia();
    app = createApp(ItemDemand, { item: "全新装置" }).use(
      createStores({ pinia }),
    );
    prefetch(pinia, demandQuery("全新装置"));
    app.mount(host);
    return host;
  }

  afterEach(() => {
    app?.unmount();
    if (pinia) disposePinia(pinia);
    app = undefined;
    pinia = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    [280, 2],
    [320, 3],
    [390, 3],
    [600, 4],
    [788, 4],
    [980, 6],
    [1128, 6],
  ])("结果区宽 %i px 时每行排 %i 名干员", async (width, columns) => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(
      width,
    );
    vi.stubGlobal("fetch", async () =>
      Response.json({ char_002_amiya: amiya }),
    );
    const host = mount();
    await settleQueries();
    const grid = host.querySelector<HTMLElement>(".demand-grid")!;
    expect(grid.style.getPropertyValue("--demand-columns")).toBe(
      String(columns),
    );
  });

  it("用图形标记展示三组养成用量，专精保留技能位置，全零时简写为 0", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        char_103_angel: {
          ...amiya,
          name: "能天使",
          rarity: 6,
          profession: "SNIPER",
          elite: 4,
          skill: 0,
          mastery: [6, 6, 0],
        },
        char_002_amiya: { ...amiya, mastery: [0, 0, 0] },
        char_1001_amiya2: {
          ...amiya,
          name: "阿米娅(近卫)",
          profession: "WARRIOR",
          mastery: [0, 3],
        },
        char_1037_amiya3: {
          ...amiya,
          name: "阿米娅(医疗)",
          profession: "MEDIC",
          mastery: [0, 0],
        },
      }),
    );
    const host = mount();
    await settleQueries();
    const cards = host.querySelectorAll(".demand-card");
    for (const card of cards) {
      expect(card.querySelectorAll(".demand-use")).toHaveLength(3);
      expect(card.querySelector(".demand-use--skill dt")?.textContent).toBe(
        "技能培养",
      );
    }
    const values = Array.from(cards, (card) => {
      const masteries = card.querySelector(".demand-masteries")!;
      const bySkill = Array.from(
        masteries.querySelectorAll(".demand-mastery .demand-value"),
        (el) => el.textContent?.trim(),
      );
      return [
        card
          .querySelector(".demand-use--elite .demand-value")
          ?.textContent?.trim(),
        card
          .querySelector(".demand-skill-basic .demand-value")
          ?.textContent?.replaceAll(/\s+/g, ""),
        bySkill.length
          ? bySkill.join("/")
          : masteries.querySelector(".demand-value")?.textContent?.trim(),
        card
          .querySelector(".demand-use--module .demand-value")
          ?.textContent?.trim(),
      ];
    });
    expect(values).toEqual([
      ["4", "0", "6/6/0", "0"],
      ["0", "2", "0", "0"],
      ["0", "2共享", "0/3", "0"],
      ["0", "2共享", "0", "0"],
    ]);
  });

  it("缺名时用干员 ID 展示需求，不生成空链接，也不影响按名字搜索", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        char_new: { ...amiya, name: undefined },
        char_002_amiya: amiya,
      }),
    );
    const host = mount();
    await settleQueries();
    const cards = host.querySelectorAll(".demand-card");
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain("char_new");
    expect(cards[0].hasAttribute("href")).toBe(false);
    expect(
      host.querySelector(".demand-total .ak-stat__value")?.textContent,
    ).toBe("8");

    const search = host.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!;
    search.value = "阿米娅";
    search.dispatchEvent(new Event("input"));
    await nextTick();
    expect(host.querySelectorAll(".demand-card")).toHaveLength(1);
    expect(host.querySelector(".demand-card strong")?.textContent).toBe(
      "阿米娅",
    );
  });

  it("切星级和翻页后仍可跨星级搜索，汇总不变，数据只取一次", async () => {
    const sixStars = Object.fromEntries(
      Array.from({ length: 13 }, (_, i) => [
        `char_${i}`,
        { ...amiya, name: `干员${i}`, rarity: 6 },
      ]),
    );
    const fetch = vi.fn(async () =>
      Response.json({ ...sixStars, char_002_amiya: amiya }),
    );
    vi.stubGlobal("fetch", fetch);
    const host = mount();
    await settleQueries();
    const tabs = host.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(tabs).toHaveLength(3);
    tabs[1].click();
    await nextTick();
    host.querySelector<HTMLButtonElement>('[aria-label="下一页"]')!.click();
    await nextTick();
    expect(host.querySelectorAll(".demand-card")).toHaveLength(1);
    expect(host.textContent).toContain("干员12");

    const search = host.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!;
    search.value = " 阿米娅 ";
    search.dispatchEvent(new Event("input"));
    await nextTick();
    const card = host.querySelector<HTMLAnchorElement>(".demand-card")!;
    expect(decodeURIComponent(card.getAttribute("href")!)).toBe("/w/阿米娅");
    expect(
      Array.from(card.querySelectorAll(".demand-mastery .demand-value"), (el) =>
        el.textContent?.trim(),
      ),
    ).toEqual(["0", "2", "0"]);
    const summary = host.querySelector(".demand-summary")!;
    expect(summary.textContent).not.toContain("全新装置");
    expect(summary.querySelectorAll(".demand-glyph")).toHaveLength(4);
    expect(
      Array.from(summary.querySelectorAll(".ak-stat"), (stat) => [
        stat.querySelector(".demand-glyph")?.getAttribute("aria-label") ??
          stat.querySelector(".ak-stat__label")?.textContent,
        stat.querySelector(".ak-stat__value")?.textContent,
      ]),
    ).toEqual([
      ["精英化", "0"],
      ["技能 1→7", "28"],
      ["技能专精", "28"],
      ["模组", "0"],
      ["总计", "56"],
    ]);

    search.value = "无匹配";
    search.dispatchEvent(new Event("input"));
    await nextTick();
    expect(host.textContent).toContain("没有匹配的干员");
    host.querySelector<HTMLButtonElement>(".ak-empty button")!.click();
    await nextTick();
    expect(host.querySelector(".demand-card strong")?.textContent).toBe(
      "干员0",
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("翻页时若结果顶部被固定顶栏遮住就回滚，完全可见时保持位置", async ({
    onTestFinished,
  }) => {
    vi.stubGlobal("fetch", async () =>
      Response.json(
        Object.fromEntries(
          Array.from({ length: 13 }, (_, i) => [`char_${i}`, amiya]),
        ),
      ),
    );
    const host = mount();
    document.body.append(host);
    onTestFinished(() => host.remove());
    await settleQueries();
    const results = host.querySelector<HTMLElement>(".demand-results")!;
    results.style.scrollMarginTop = "68px";
    const scroll = vi
      .spyOn(results, "scrollIntoView")
      .mockImplementation(() => {});
    const bounds = vi.spyOn(results, "getBoundingClientRect");
    bounds.mockReturnValue(new DOMRect(0, 30, 960, 500));
    host.querySelector<HTMLButtonElement>('[aria-label="下一页"]')!.click();
    await nextTick();
    expect(scroll).toHaveBeenCalledWith({ block: "start" });

    bounds.mockReturnValue(new DOMRect(0, 90, 960, 500));
    host.querySelector<HTMLButtonElement>('[aria-label="上一页"]')!.click();
    await nextTick();
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("查询失败后可以重试，空数据单独提示", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(Response.json({}));
    vi.stubGlobal("fetch", fetch);
    const host = mount();
    const loading = host.querySelector('[role="status"]');
    expect(loading?.getAttribute("aria-label")).toContain("正在读取");
    expect(loading?.querySelectorAll(".skeleton-card")).toHaveLength(12);
    expect(host.querySelector("input, button, img")).toBeNull();
    await settleQueries();
    expect(host.querySelector(".demand-skeleton")).toBeNull();
    expect(host.textContent).toContain("材料需求加载失败");
    expect(warn).toHaveBeenCalledWith(new Error("item/全新装置/demand 503"));
    host.querySelector<HTMLButtonElement>("button")!.click();
    await settleQueries();
    expect(host.textContent).toContain("暂无干员需求");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
