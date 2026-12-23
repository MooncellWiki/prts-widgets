import { createApp, nextTick, type App } from "vue";

import { createPinia, disposePinia, type Pinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStores, prefetch } from "@/utils/pinia";
import {
  demandQuery,
  describeDemand,
  groupTiers,
  toOperators,
  type DemandUse,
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
const amiyaGuard: OperatorCost = {
  ...amiya,
  name: "阿米娅(近卫)",
  profession: "WARRIOR",
  mastery: [3, 0],
};
const amiyaMedic: OperatorCost = {
  ...amiya,
  name: "阿米娅(医疗)",
  profession: "MEDIC",
  mastery: [0, 0],
};
const chen: OperatorCost = {
  name: "陈",
  profession: "WARRIOR",
  rarity: 6,
  elite: 4,
  skill: 0,
  mastery: [1, 0, 3],
  uniequip: 5,
};

describe("干员需求的数据", () => {
  it("技能 1→7 只计入术师阿米娅，其他形态没有别的用量时不列出", () => {
    const operators = toOperators({
      char_002_amiya: amiya,
      char_1001_amiya2: amiyaGuard,
      char_1037_amiya3: amiyaMedic,
      char_010_chen: chen,
    });
    expect(operators.map((op) => [op.name, op.need])).toEqual([
      ["陈", { total: 13, elite: 4, skill: 0, mastery: 4, module: 5 }],
      ["阿米娅", { total: 4, elite: 0, skill: 2, mastery: 2, module: 0 }],
      ["阿米娅(近卫)", { total: 3, elite: 0, skill: 0, mastery: 3, module: 0 }],
    ]);
  });

  it("按所选用途的用量从多到少分档，同档星级高的在前", () => {
    const operators = toOperators({
      a: { ...chen, name: "甲", rarity: 4, elite: 2, uniequip: 0 },
      b: { ...chen, name: "乙", elite: 2, uniequip: 0 },
      c: { ...chen, name: "丙", elite: 9 },
    });
    const names = (use: DemandUse) =>
      groupTiers(operators, use).map((tier) => [
        tier.count,
        tier.operators.map((op) => op.name).join("、"),
      ]);
    expect(names("total")).toEqual([
      [18, "丙"],
      [6, "乙、甲"],
    ]);
    expect(names("mastery")).toEqual([[4, "乙、丙、甲"]]);
    expect(names("module")).toEqual([[5, "丙"]]);
  });

  it.each<[string, DemandUse, Partial<OperatorCost>, string]>([
    ["只有一种用途时不重复数量", "total", { elite: 7 }, "精英化"],
    [
      "只专精一个技能时写明是哪个",
      "total",
      { mastery: [0, 7, 0] },
      "二技能专精",
    ],
    [
      "专精和别的用途并列时按技能顺序写",
      "total",
      { elite: 10, mastery: [0, 3] },
      "精英化 ×10，专精 0/3",
    ],
    [
      "四种用途都写出来",
      "total",
      { elite: 1, skill: 2, mastery: [3, 0, 4], uniequip: 5 },
      "精英化 ×1，技能 1→7 ×2，专精 3/0/4，模组 ×5",
    ],
    [
      "只看专精时不提别的用途",
      "mastery",
      { elite: 10, mastery: [0, 3] },
      "二技能专精",
    ],
    ["只看其他用途时不用再说明", "elite", { elite: 10, uniequip: 2 }, ""],
  ])("%s", (_, use, cost, expected) => {
    const [op] = toOperators({
      char_x: { ...chen, elite: 0, mastery: [], uniequip: 0, ...cost },
    });
    const text = describeDemand(op, use)
      .map(({ label, amount }) => (amount ? `${label} ${amount}` : label))
      .join("，")
      .replaceAll("\u2009", "");
    expect(text).toBe(expected);
  });

  it("术师阿米娅的技能 1→7 注明三种形态共用", () => {
    const [op] = toOperators({ char_002_amiya: amiya });
    const labels = (use: DemandUse) =>
      describeDemand(op, use).map((part) => part.label);
    expect(labels("total")).toEqual(["技能 1→7", "三种形态共用", "专精"]);
    expect(labels("skill")).toEqual(["三种形态共用"]);
    expect(labels("mastery")).toEqual(["二技能专精"]);
  });
});

describe("干员需求", () => {
  let app: App | undefined;
  let pinia: Pinia | undefined;

  function mount() {
    const host = document.createElement("div");
    document.body.append(host);
    pinia = createPinia();
    app = createApp(ItemDemand, { item: "全新装置" }).use(
      createStores({ pinia }),
    );
    prefetch(pinia, demandQuery("全新装置"));
    app.mount(host);
    return host;
  }

  async function mountWith(costs: Record<string, OperatorCost>) {
    const fetch = vi.fn(async () => Response.json(costs));
    vi.stubGlobal("fetch", fetch);
    const host = mount();
    await settleQueries();
    return { host, fetch };
  }

  const names = (host: HTMLElement) =>
    Array.from(host.querySelectorAll(".demand-op__name"), (el) =>
      el.textContent?.trim(),
    );
  const tabs = (host: HTMLElement) =>
    Array.from(host.querySelectorAll('[role="tab"]'), (tab) =>
      Array.from(tab.children, (el) => el.textContent?.trim()).join(" "),
    );
  async function search(host: HTMLElement, text: string) {
    const input = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = text;
    input.dispatchEvent(new Event("input"));
    await nextTick();
  }
  async function pickRarity(host: HTMLElement, label: string) {
    const select = host.querySelector("select")!;
    const option = Array.from(select.options).find((el) => el.text === label)!;
    option.selected = true;
    select.dispatchEvent(new Event("change"));
    await nextTick();
  }
  async function click(host: HTMLElement, text: string) {
    const button = Array.from(host.querySelectorAll("button")).find((el) =>
      el.textContent?.includes(text),
    )!;
    button.click();
    await nextTick();
  }

  afterEach(() => {
    app?.unmount();
    if (pinia) disposePinia(pinia);
    app = undefined;
    pinia = undefined;
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    [320, 2, false],
    [360, 3, true],
    [390, 3, true],
    [600, 3, false],
    [768, 4, false],
    [980, 6, false],
  ])("组件宽 %i px 时每行排 %i 名干员", async (width, columns, threeUp) => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(
      width,
    );
    const { host } = await mountWith({ char_002_amiya: amiya });
    const root = host.querySelector<HTMLElement>(".item-demand")!;
    expect(root.style.getPropertyValue("--demand-columns")).toBe(
      String(columns),
    );
    expect(root.classList.contains("demand--narrow")).toBe(width < 560);
    expect(root.classList.contains("demand--three-up")).toBe(threeUp);
  });

  it("全部干员直接列出，头像带星级和职业，数据只取一次", async () => {
    const { host, fetch } = await mountWith(
      Object.fromEntries(
        Array.from({ length: 40 }, (_, i) => [
          `char_${i}`,
          { ...chen, name: `干员${i}` },
        ]),
      ),
    );
    expect(names(host)).toHaveLength(40);
    const op = host.querySelector<HTMLAnchorElement>("a.demand-op")!;
    expect(decodeURIComponent(op.getAttribute("href")!)).toBe("/w/干员0");
    expect(op.querySelector('img[alt="近卫"]')).not.toBeNull();
    expect(op.querySelector('[aria-label="六星"]')).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("一档超过一行且用法全相同时，用途只写一次", async () => {
    const same = Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => [
        `char_${i}`,
        { ...chen, name: `干员${i}` },
      ]),
    );
    const { host } = await mountWith(same);
    expect(host.querySelectorAll(".demand-tier__common")).toHaveLength(1);
    expect(host.querySelectorAll(".demand-op__uses")).toHaveLength(0);

    app?.unmount();
    const { host: mixed } = await mountWith({
      ...same,
      char_x: { ...chen, elite: 5, uniequip: 4 },
    });
    expect(mixed.querySelectorAll(".demand-tier__common")).toHaveLength(0);
    expect(mixed.querySelectorAll(".demand-op__uses")).toHaveLength(8);
  });

  it("页签只列用得到的用途，合计跟着星级和搜索变", async () => {
    const { host } = await mountWith({
      char_002_amiya: amiya,
      char_1001_amiya2: amiyaGuard,
      char_010_chen: { ...chen, uniequip: 0 },
    });
    expect(tabs(host)).toEqual([
      "总计 15",
      "精英化 4",
      "技能 1→7 2",
      "技能专精 9",
    ]);

    await click(host, "技能专精");
    expect(names(host)).toEqual(["陈", "阿米娅(近卫)", "阿米娅"]);

    await pickRarity(host, "五星");
    expect(names(host)).toEqual(["阿米娅(近卫)", "阿米娅"]);
    expect(tabs(host)).toEqual([
      "总计 7",
      "精英化 0",
      "技能 1→7 2",
      "技能专精 5",
    ]);

    await search(host, " 近卫 ");
    expect(names(host)).toEqual(["阿米娅(近卫)"]);
    expect(host.querySelector("mark")?.textContent).toBe("近卫");
  });

  it("没有匹配时先放宽用途和星级，再清空搜索", async () => {
    const { host } = await mountWith({
      char_002_amiya: amiya,
      char_010_chen: chen,
    });
    await click(host, "模组");
    await search(host, "阿米娅");
    expect(host.textContent).toContain("没有匹配的干员");
    await click(host, "在全部干员里查找");
    expect(names(host)).toEqual(["阿米娅"]);
    expect(document.activeElement).toBe(host.querySelector("input"));

    await search(host, "无匹配");
    await click(host, "清空搜索");
    expect(names(host)).toEqual(["陈", "阿米娅"]);
  });

  it("缺名时用干员 ID 展示，不生成空链接，也不影响搜索", async () => {
    const { host } = await mountWith({
      char_new: { ...amiya, name: undefined },
      char_010_chen: chen,
    });
    expect(names(host)).toEqual(["陈", "char_new"]);
    const ops = host.querySelectorAll(".demand-op");
    expect(ops[1].hasAttribute("href")).toBe(false);
    await search(host, "陈");
    expect(names(host)).toEqual(["陈"]);
  });

  it("查询失败后可以重试，空数据单独提示", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(Response.json({}));
    vi.stubGlobal("fetch", fetch);
    const host = mount();
    expect(host.textContent).toContain("正在读取");
    await settleQueries();
    expect(host.textContent).toContain("干员需求加载失败");
    expect(warn).toHaveBeenCalledWith(new Error("item/全新装置/demand 503"));
    await click(host, "重新加载");
    await settleQueries();
    expect(host.textContent).toContain("没有干员需要这件道具");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
