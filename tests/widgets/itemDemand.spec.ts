import { createApp, h, nextTick, ref, type App } from "vue";

import { createPinia, disposePinia, type Pinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStores, prefetch } from "@/shared/store/pinia";
import {
  demandQuery,
  describeDemand,
  groupTiers,
  toOperators,
  type DemandUse,
  type OperatorCost,
} from "@/widgets/ItemDemand/data";
import ItemDemand from "@/widgets/ItemDemand/index.vue";

import { settleQueries } from "../helpers/queries";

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

  function mount(initialItem = "全新装置") {
    const host = document.createElement("div");
    document.body.append(host);
    pinia = createPinia();
    const item = ref(initialItem);
    app = createApp({
      render: () => h(ItemDemand, { item: item.value }),
    }).use(createStores({ pinia }));
    prefetch(pinia, demandQuery(initialItem));
    app.mount(host);
    return { host, item };
  }

  async function mountWith(
    costs: Record<string, OperatorCost>,
    initialItem = "全新装置",
  ) {
    const fetch = vi.fn(async () => Response.json(costs));
    vi.stubGlobal("fetch", fetch);
    const { host, item } = mount(initialItem);
    await settleQueries();
    return { host, item, fetch };
  }

  const names = (host: HTMLElement) =>
    Array.from(host.querySelectorAll(".demand-op__name"), (el) =>
      el.textContent?.trim(),
    );
  const visibleNames = (host: HTMLElement) =>
    Array.from(host.querySelectorAll(".demand-op__name"))
      .filter((el) => !el.closest("[hidden]"))
      .map((el) => el.textContent?.trim());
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

  function stubBeforematch(supported: boolean) {
    const body = document.body;
    const own = Object.getOwnPropertyDescriptor(body, "onbeforematch");
    if (supported) {
      Object.defineProperty(body, "onbeforematch", {
        value: null,
        configurable: true,
      });
    } else if (own) {
      delete (body as unknown as Record<string, unknown>).onbeforematch;
    }
    expect("onbeforematch" in body).toBe(supported);
    return () => {
      if (own) Object.defineProperty(body, "onbeforematch", own);
      else delete (body as unknown as Record<string, unknown>).onbeforematch;
    };
  }

  function mockSize(width: number) {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(
      width,
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(
      width,
    );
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

  it("边框宽 1px 时按内容宽度（clientWidth）算断点和列数", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(560);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(558);
    const { host } = await mountWith({ char_002_amiya: amiya });
    const root = host.querySelector<HTMLElement>(".item-demand")!;
    expect(root.classList.contains("demand--narrow")).toBe(true);
    expect(root.style.getPropertyValue("--demand-columns")).toBe("5");
  });

  it("全部干员直接列出，头像带星级和职业，数据只取一次", async () => {
    const { host, fetch } = await mountWith(
      Object.fromEntries(
        Array.from({ length: 60 }, (_, i) => [
          `char_${i}`,
          { ...chen, name: `干员${i}` },
        ]),
      ),
    );
    expect(names(host)).toHaveLength(60);
    expect(host.querySelector(".demand-tier__more")).toBeNull();
    const op = host.querySelector<HTMLAnchorElement>("a.demand-op")!;
    expect(decodeURIComponent(op.getAttribute("href")!)).toBe("/w/干员0");
    expect(op.querySelector('img[alt="近卫"]')).not.toBeNull();
    expect(op.querySelector('[aria-label="六星"]')).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("一档 60 人不折叠，61 人起先露三整行，可就地展开收起并支持 Ctrl+F 命中展开", async () => {
    mockSize(980);
    const restore = stubBeforematch(true);
    try {
      // 61 人：刚好越过折叠阈值；同时给精英化和模组，让「总计」与「精英化」档位数值不同。
      const { host } = await mountWith(
        Object.fromEntries(
          Array.from({ length: 61 }, (_, i) => [
            `char_${i}`,
            { ...chen, name: `干员${i}`, mastery: [], elite: 4, uniequip: 2 },
          ]),
        ),
      );
      const lists =
        host.querySelectorAll<HTMLUListElement>(".demand-tier__list");
      expect(lists).toHaveLength(2);
      expect(visibleNames(host)).toHaveLength(18);
      expect(lists[1].querySelectorAll("li")).toHaveLength(43);
      expect(lists[1].getAttribute("hidden")).toBe("until-found");

      const more = host.querySelector<HTMLButtonElement>(".demand-tier__more")!;
      expect(more.textContent?.trim()).toBe("展开其余 43 名");
      expect(more.getAttribute("aria-expanded")).toBe("false");
      expect(more.getAttribute("aria-controls")).toBe(lists[1].id);

      // Ctrl+F 命中收起区时自动展开，且不抢走当前焦点。
      const searchInput = host.querySelector<HTMLInputElement>(
        'input[type="search"]',
      )!;
      expect(searchInput.getAttribute("autocomplete")).toBe("off");
      searchInput.focus();
      lists[1]
        .querySelector(".demand-op")!
        .dispatchEvent(new Event("beforematch", { bubbles: true }));
      await nextTick();
      expect(lists[1].hasAttribute("hidden")).toBe(false);
      expect(visibleNames(host)).toHaveLength(61);
      expect(more.getAttribute("aria-expanded")).toBe("true");
      expect(more.textContent?.trim()).toBe("收起");
      expect(document.activeElement).toBe(searchInput);

      // 收起时若档首滚出了视口（或被顶栏遮住），滚回该档开头并保持按钮焦点。
      const tier = host.querySelector<HTMLElement>(".demand-tier")!;
      const scrollIntoView = vi.fn();
      tier.scrollIntoView = scrollIntoView;
      tier.style.scrollMarginTop = "56px";
      vi.spyOn(tier, "getBoundingClientRect").mockReturnValue({
        top: 20,
      } as DOMRect);
      more.focus();
      more.click();
      await nextTick();
      expect(lists[1].getAttribute("hidden")).toBe("until-found");
      expect(visibleNames(host)).toHaveLength(18);
      expect(more.getAttribute("aria-expanded")).toBe("false");
      expect(more.textContent?.trim()).toBe("展开其余 43 名");
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
      expect(document.activeElement).toBe(more);

      // 键盘按 Enter 展开时，焦点移到第一名新增干员，不跳过刚展开的名单。
      more.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      more.click();
      await nextTick();
      expect(more.getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(
        lists[1].querySelector("a.demand-op"),
      );

      // 档首仍在视口内时收起不额外滚动。
      scrollIntoView.mockClear();
      vi.spyOn(tier, "getBoundingClientRect").mockReturnValue({
        top: 120,
      } as DOMRect);
      more.focus();
      more.click();
      await nextTick();
      expect(scrollIntoView).not.toHaveBeenCalled();

      // 手动展开后，空白搜索仍保持折叠规则；真实搜索时不折叠，清空搜索后保留展开状态。
      more.dispatchEvent(new Event("pointerdown"));
      more.click();
      await nextTick();
      expect(more.getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(more);

      await search(host, "   ");
      expect(
        host.querySelector(".demand-tier__more")?.getAttribute("aria-expanded"),
      ).toBe("true");

      await search(host, "干员");
      expect(host.querySelector(".demand-tier__more")).toBeNull();
      expect(host.querySelectorAll(".demand-tier__list")).toHaveLength(1);
      expect(visibleNames(host)).toHaveLength(61);
      await search(host, "");
      expect(
        host.querySelector(".demand-tier__more")?.getAttribute("aria-expanded"),
      ).toBe("true");

      // 切换用途页签再切回「总计」，长档重新收起。
      await click(host, "精英化");
      expect(
        host.querySelector(".demand-tier__more")?.getAttribute("aria-expanded"),
      ).toBe("false");
      await click(host, "总计");
      expect(
        host.querySelector(".demand-tier__more")?.getAttribute("aria-expanded"),
      ).toBe("false");
    } finally {
      restore();
    }
  });

  it("多档独立展开，视口跨列变化时不丢焦点", async () => {
    const restore = stubBeforematch(true);
    let currentWidth = 360;
    const observers: [MockResizeObserver, ResizeObserverCallback][] = [];
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observers.push([this, cb]);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
      () => currentWidth,
    );
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
      () => currentWidth,
    );
    const triggerResize = async (nextWidth: number) => {
      currentWidth = nextWidth;
      for (const [observer, cb] of observers) cb([], observer);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await nextTick();
      await nextTick();
    };
    try {
      const tierA = Array.from({ length: 65 }, (_, i) => [
        `char_a_${i}`,
        { ...chen, name: `甲${i}`, elite: 8, mastery: [], uniequip: 0 },
      ]);
      const tierB = Array.from({ length: 65 }, (_, i) => [
        `char_b_${i}`,
        { ...chen, name: `乙${i}`, elite: 4, mastery: [], uniequip: 0 },
      ]);
      const { host } = await mountWith(
        Object.fromEntries([...tierA, ...tierB]),
      );
      const buttons =
        host.querySelectorAll<HTMLButtonElement>(".demand-tier__more");
      expect(buttons).toHaveLength(2);
      expect(buttons[0].textContent?.trim()).toBe("展开其余 56 名");
      expect(buttons[1].textContent?.trim()).toBe("展开其余 56 名");

      // 只展开第一档，第二档保持收起。
      buttons[0].click();
      await nextTick();
      expect(buttons[0].getAttribute("aria-expanded")).toBe("true");
      expect(buttons[1].getAttribute("aria-expanded")).toBe("false");

      // 第一档展开状态下聚焦第 11 名（char_a_10），扩宽到桌面六列后焦点仍留在同一名干员上，
      // 且若新节点滑出视口则滚回可见区域。
      const op11 = host.querySelector<HTMLAnchorElement>(
        'a.demand-op[data-char-id="char_a_10"]',
      )!;
      vi.spyOn(op11, "getBoundingClientRect").mockReturnValue({
        top: 84,
        bottom: 130,
      } as DOMRect);
      const scrollSpy = vi
        .spyOn(HTMLElement.prototype, "scrollIntoView")
        .mockImplementation(() => {});
      const rectSpy = vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockReturnValue({ top: -65, bottom: -11 } as DOMRect);
      op11.focus();
      await triggerResize(980);
      expect((document.activeElement as HTMLElement)?.dataset.charId).toBe(
        "char_a_10",
      );
      expect(scrollSpy).toHaveBeenCalledWith({
        block: "nearest",
        inline: "nearest",
      });
      rectSpy.mockRestore();
      scrollSpy.mockRestore();

      // 第二档收起状态下聚焦第 9 名（char_b_8），缩窄到 320px 两列（只露 6 名）后焦点移回展开按钮。
      await triggerResize(360);
      const op9 = host.querySelector<HTMLAnchorElement>(
        'a.demand-op[data-char-id="char_b_8"]',
      )!;
      op9.focus();
      await triggerResize(320);
      expect(document.activeElement).toBe(buttons[1]);
    } finally {
      restore();
    }
  });

  it("不支持 beforematch 时退回普通 hidden，窄屏按三列露 9 名", async () => {
    mockSize(360);
    const restore = stubBeforematch(false);
    try {
      const { host } = await mountWith(
        Object.fromEntries(
          Array.from({ length: 65 }, (_, i) => [
            `char_${i}`,
            { ...chen, name: `干员${i}`, mastery: [], uniequip: 0 },
          ]),
        ),
      );
      const lists =
        host.querySelectorAll<HTMLUListElement>(".demand-tier__list");
      expect(lists).toHaveLength(2);
      expect(visibleNames(host)).toHaveLength(9);
      expect(lists[1].querySelectorAll("li")).toHaveLength(56);
      expect(lists[1].getAttribute("hidden")).toBe("");
      expect(
        host.querySelector(".demand-tier__more")?.textContent?.trim(),
      ).toBe("展开其余 56 名");
    } finally {
      restore();
    }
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

  it("查询失败后可以重试，重试期间保持 aria-busy，空数据单独提示", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let resolveRetry!: (resp: Response) => void;
    const retryPromise = new Promise<Response>((resolve) => {
      resolveRetry = resolve;
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockReturnValueOnce(retryPromise);
    vi.stubGlobal("fetch", fetch);
    const { host } = mount();
    const root = host.querySelector<HTMLElement>(".item-demand")!;
    expect(root.getAttribute("aria-busy")).toBe("true");
    expect(host.textContent).toContain("正在读取");
    await settleQueries();
    expect(root.getAttribute("aria-busy")).toBe("false");
    expect(host.textContent).toContain("干员需求加载失败");
    const retryBtn = host.querySelector<HTMLButtonElement>("button")!;
    expect(retryBtn.classList.contains("ak-btn--sm")).toBe(true);
    expect(warn).toHaveBeenCalledWith(new Error("item/全新装置/demand 503"));

    await click(host, "重新加载");
    expect(root.getAttribute("aria-busy")).toBe("true");
    expect(host.textContent).toContain("正在读取");
    resolveRetry(Response.json({}));
    await settleQueries();
    expect(root.getAttribute("aria-busy")).toBe("false");
    expect(host.textContent).toContain("没有干员需要这件道具");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("切换道具时重置用途、星级、搜索和长档展开状态", async () => {
    mockSize(980);
    const makeBatch = (prefix: string, extra: Partial<OperatorCost>) =>
      Object.fromEntries(
        Array.from({ length: 65 }, (_, i) => [
          `${prefix}_${i}`,
          {
            ...chen,
            name: `${prefix}${i}`,
            mastery: [],
            uniequip: 0,
            ...extra,
          },
        ]),
      );
    const fetch = vi.fn(async (url: string) =>
      Response.json(
        url.includes(encodeURIComponent("晶体电路"))
          ? makeBatch("乙", { elite: 2, skill: 0 })
          : makeBatch("甲", { elite: 4, skill: 2, rarity: 5 }),
      ),
    );
    vi.stubGlobal("fetch", fetch);
    const { host, item } = mount("技巧概要·卷3");
    await settleQueries();
    await click(host, "技能 1→7");
    await click(host, "展开其余 47 名");
    expect(
      host.querySelector(".demand-tier__more")?.getAttribute("aria-expanded"),
    ).toBe("true");
    await pickRarity(host, "五星");
    await search(host, "甲0");

    item.value = "晶体电路";
    await settleQueries();
    expect(visibleNames(host)).toHaveLength(18);
    expect(
      host.querySelector(".demand-tier__more")?.getAttribute("aria-expanded"),
    ).toBe("false");
    expect(
      host.querySelector<HTMLInputElement>('input[type="search"]')!.value,
    ).toBe("");
    expect(host.querySelector<HTMLSelectElement>("select")!.value).toBe("0");
    expect(
      host
        .querySelector('[role="tab"][aria-selected="true"]')
        ?.textContent?.trim(),
    ).toContain("总计");
  });
});
