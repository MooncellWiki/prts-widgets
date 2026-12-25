import { createApp, nextTick, type App } from "vue";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  matchOperators,
  toOperators,
  toTiers,
  useParts,
  type Demand,
  type DemandCost,
} from "@/widgets/ItemDemand/demand";
import ItemDemand from "@/widgets/ItemDemand/index.vue";
import { itemDemandQuery } from "@/widgets/ItemDemand/source";

import { installQuery, settleQueries } from "./helpers/queries";

const cost = (overrides: Partial<DemandCost>): DemandCost => ({
  name: "干员",
  profession: "CASTER",
  rarity: 5,
  elite: 0,
  skill: 0,
  mastery: [],
  uniequip: 0,
  ...overrides,
});

const DEMAND: Demand = {
  char_002_amiya: cost({ name: "阿米娅", skill: 2, mastery: [0, 2, 0] }),
  char_1001_amiya2: cost({
    name: "阿米娅(近卫)",
    profession: "WARRIOR",
    skill: 2,
    mastery: [0, 0],
  }),
  char_1037_amiya3: cost({
    name: "阿米娅(医疗)",
    profession: "MEDIC",
    skill: 2,
    mastery: [3, 0],
  }),
  char_010_chen: cost({
    name: "陈",
    profession: "WARRIOR",
    rarity: 6,
    skill: 4,
    mastery: [4, 0, 0],
  }),
  char_187_ccheal: cost({
    name: "嘉维尔",
    profession: "MEDIC",
    rarity: 4,
    elite: 13,
  }),
};

const op = (name: string) =>
  toOperators(DEMAND).find((operator) => operator.name === name)!;

describe("干员需求数据", () => {
  it("阿米娅的技能 1→7 三种形态共用，只记在术师形态上", () => {
    const operators = toOperators(DEMAND);
    expect(operators.map(({ name }) => name)).not.toContain("阿米娅(近卫)");
    expect(op("阿米娅").shared).toBe(true);
    expect(op("阿米娅").use).toMatchObject({ total: 4, skill: 2, mastery: 2 });
    // 有别的用量的形态照列，只是不再算技能 1→7
    expect(op("阿米娅(医疗)").use).toMatchObject({
      total: 3,
      skill: 0,
      mastery: 3,
    });
  });

  it("按每人用量从多到少分档，同一档里星级高的在前", () => {
    const tiers = toTiers(
      toOperators({
        ...DEMAND,
        char_a: cost({ name: "四星", rarity: 4, elite: 8 }),
      }),
      "total",
    );
    expect(
      tiers.map(({ amount, ops }) => [amount, ops.map(({ name }) => name)]),
    ).toEqual([
      [13, ["嘉维尔"]],
      [8, ["陈", "四星"]],
      [4, ["阿米娅"]],
      [3, ["阿米娅(医疗)"]],
    ]);
  });

  it("只列用得到的用途；只用在一个技能上时写明是哪个技能", () => {
    expect(useParts(op("嘉维尔"), "total").map(({ label }) => label)).toEqual([
      "精英化",
    ]);
    expect(useParts(op("陈"), "mastery")[0].label).toBe("一技能专精");
    expect(useParts(op("陈"), "total").map(({ label }) => label)).toEqual([
      "技能 1→7",
      "专精",
    ]);
  });

  it("星级和搜索一起过滤", () => {
    const operators = toOperators(DEMAND);
    const names = (rarity: number, q: string) =>
      matchOperators(operators, { rarity, q }).map(({ name }) => name);
    expect(names(6, "")).toEqual(["陈"]);
    expect(names(0, " 阿米娅 ")).toEqual(["阿米娅", "阿米娅(医疗)"]);
    expect(names(6, "阿米娅")).toEqual([]);
  });
});

describe("干员需求渲染", () => {
  let app: App | undefined;
  let host: HTMLElement;

  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    host = document.createElement("div");
    document.body.append(host);
  });
  afterEach(() => {
    app?.unmount();
    app = undefined;
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const mount = async (state: Parameters<typeof installQuery>[2]) => {
    app = createApp(ItemDemand, { item: "全新装置" });
    installQuery(app, itemDemandQuery("全新装置").key, state);
    app.mount(host);
    await settleQueries();
  };
  const tab = (label: string) =>
    [...host.querySelectorAll<HTMLButtonElement>(".ak-tab")].find((el) =>
      el.textContent.includes(label),
    );

  it("页签只出用得到的用途，点了换一套分档", async () => {
    await mount({ data: DEMAND });
    expect(tab("总计")?.textContent).toContain("28");
    expect(tab("模组")).toBeUndefined();

    tab("精英化")!.click();
    await nextTick();
    expect(tab("精英化")!.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelectorAll(".dm-tier")).toHaveLength(1);
    expect(host.querySelector(".dm-tier")!.textContent).toContain("嘉维尔");
  });

  it("搜不到时给出清空搜索的退路", async () => {
    await mount({ data: DEMAND });
    const input = host.querySelector<HTMLInputElement>(".dm-search input")!;
    input.value = "不存在";
    input.dispatchEvent(new Event("input"));
    await nextTick();
    expect(host.textContent).toContain("没有匹配的干员");

    [...host.querySelectorAll("button")]
      .find((el) => el.textContent.includes("清空搜索"))!
      .click();
    await nextTick();
    expect(host.querySelectorAll(".dm-tier").length).toBeGreaterThan(0);
  });

  it("没有需求、读取中、读取失败各有交代", async () => {
    await mount({ data: {} });
    expect(host.textContent).toContain("没有干员需要这件道具");
    app!.unmount();

    await mount("pending");
    expect(host.querySelector("[role=status]")!.textContent).toContain(
      "正在读取",
    );
    app!.unmount();

    await mount("failed");
    expect(host.querySelector("[role=alert]")!.textContent).toContain(
      "干员需求加载失败",
    );
  });
});
