import { createApp, nextTick, type App } from "vue";

import { createPinia, disposePinia, type Pinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStores, prefetch } from "@/utils/pinia";
import {
  demandQuery,
  summarizeDemand,
  type OperatorCost,
} from "@/widgets/ItemDemand/data";
import ItemDemand from "@/widgets/ItemDemand/index.vue";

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
  it("专精按实际技能数累计，近卫阿米娅的共享技能只计入一次", () => {
    const demand = summarizeDemand({
      char_002_amiya: amiya,
      char_1001_amiya2: {
        ...amiya,
        name: "阿米娅(近卫)",
        profession: "WARRIOR",
        mastery: [3, 0],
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

    expect(demand.breakdown.map((item) => item.count)).toEqual([4, 4, 9, 5]);
    expect(demand.total).toBe(22);
    expect(demand.operators.map((op) => [op.name, op.total])).toEqual([
      ["陈", 15],
      ["阿米娅", 4],
      ["阿米娅(近卫)", 5],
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
  });

  it("每位干员的四行用途顺序固定，专精保留技能位置，全零时简写为 0", async () => {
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
      }),
    );
    const host = mount();
    await settleQueries();
    const cards = host.querySelectorAll(".demand-card");
    for (const card of cards) {
      expect(
        Array.from(card.querySelectorAll("dt"), (el) => el.textContent),
      ).toEqual(["精英化：", "技能1→7：", "技能专精：", "模组："]);
    }
    const values = Array.from(cards, (card) =>
      Array.from(card.querySelectorAll("dd"), (el) => el.textContent?.trim()),
    );
    expect(values).toEqual([
      ["4", "0", "6/6/0", "0"],
      ["0", "2", "0", "0"],
      ["0", "2共享", "0/3", "0"],
    ]);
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
    expect(card.textContent).toContain("0/2/0");
    const summary = host.querySelector(".demand-summary")!;
    expect(summary.textContent).not.toContain("全新装置");
    expect(summary.querySelector("img")).toBeNull();
    expect(
      Array.from(summary.querySelectorAll(".ak-stat"), (stat) => [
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

  it("查询失败后可以重试，空数据单独提示", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(Response.json({}));
    vi.stubGlobal("fetch", fetch);
    const host = mount();
    expect(host.textContent).toContain("正在读取");
    await settleQueries();
    expect(host.textContent).toContain("材料需求加载失败");
    host.querySelector<HTMLButtonElement>("button")!.click();
    await settleQueries();
    expect(host.textContent).toContain("暂无干员需求");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
