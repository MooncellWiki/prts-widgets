import { createApp, nextTick, type App } from "vue";

import { createPinia, disposePinia, type Pinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";

import EquipListApp from "@/apps/EquipList/App.vue";
import {
  normalizeEquipType,
  parseMaterials,
} from "@/apps/EquipList/data/wikitext";
import type { CharEquips, EquipRow } from "@/apps/EquipList/model/types";
import { useEquipListStore } from "@/apps/EquipList/state";
import EquipCard from "@/apps/EquipList/ui/Equip.vue";
import EquipTable from "@/apps/EquipList/ui/EquipTable.vue";
import SubContainer from "@/apps/EquipList/ui/SubContainer.vue";
import { createStores } from "@/shared/store/pinia";

function stubResizeObserver() {
  const entries: { target: Element; callback: ResizeObserverCallback }[] = [];

  class MockResizeObserver implements ResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) {
      entries.push({ target, callback: this.callback });
    }
    unobserve() {}
    disconnect() {}
  }

  vi.stubGlobal("ResizeObserver", MockResizeObserver);

  const resize = (target: Element, width: number, height = 400) => {
    const matched = entries.filter((entry) => entry.target === target);
    expect(matched.length).toBeGreaterThan(0);
    for (const entry of matched) {
      entry.callback(
        [
          {
            target,
            borderBoxSize: [{ inlineSize: width, blockSize: height }],
            contentBoxSize: [{ inlineSize: width, blockSize: height }],
            contentRect: {
              width,
              height,
              x: 0,
              y: 0,
              top: 0,
              left: 0,
              bottom: height,
              right: width,
              toJSON: () => ({}),
            },
            devicePixelContentBoxSize: [],
          } as unknown as ResizeObserverEntry,
        ],
        {} as ResizeObserver,
      );
    }
  };

  return { resize };
}

function char(name: string, equips: string[]): CharEquips {
  return {
    char: {
      name,
      nameEN: name,
      nameJP: name,
      type: "先锋",
      subtype: "尖兵",
      rarity: "5",
      id: 1,
    },
    equips: equips.map((equip) => ({ name: equip, type: `${name}-X` })),
  };
}

describe("材料解析", () => {
  it("拆出道具名、图片、链接和数量", () => {
    const html =
      '<div class="prts-item-icon">[[文件:道具 带框 模组数据块.png|50px|link=模组数据块]]<span class="prts-item-quantity-label">1</span></div>' +
      '<div class="prts-item-icon">[[文件:道具 带框 龙门币.png|50px|link=龙门币]]<span class="prts-item-quantity-label">2万</span></div>';

    expect(parseMaterials(html)).toEqual([
      {
        name: "模组数据块",
        src: expect.stringContaining("道具_带框_模组数据块.png"),
        href: "/w/模组数据块",
        count: "1",
      },
      {
        name: "龙门币",
        src: expect.stringContaining("道具_带框_龙门币.png"),
        href: "/w/龙门币",
        count: "2万",
      },
    ]);
  });
});

describe("模组一览：展开 / 收起", () => {
  let app: App | undefined;
  let pinia: Pinia | undefined;

  afterEach(() => {
    app?.unmount();
    if (pinia) disposePinia(pinia);
    app = undefined;
    pinia = undefined;
  });

  function mount(chars: CharEquips[]) {
    pinia = createPinia();
    const host = document.createElement("div");
    app = createApp(SubContainer, { title: "尖兵", chars }).use(pinia);
    app.mount(host);
    return { host, store: useEquipListStore(pinia) };
  }

  const avatars = (host: HTMLElement) =>
    host.querySelectorAll<HTMLElement>(".sub-avatar__pic");

  it("点头像展开这名干员的全部模组，再点收起", async () => {
    const { host, store } = mount([
      char("干员甲", ["模组A", "模组B"]),
      char("干员乙", ["模组C"]),
    ]);

    // PRTS 面板外壳：标题、分支名、本组人数
    expect(host.querySelector(".ak-panel")).toBeInstanceOf(HTMLElement);
    expect(host.querySelector(".el-sub__title")?.textContent).toBe("尖兵");

    avatars(host)[0].click();
    await nextTick();
    expect([...store.shown]).toEqual(["模组A", "模组B"]);
    expect(host.querySelectorAll(".modbody")).toHaveLength(2);

    avatars(host)[0].click();
    await nextTick();
    expect(store.shown.size).toBe(0);
    expect(host.querySelectorAll(".modbody")).toHaveLength(0);
  });

  it("全部展开 / 全部收起", async () => {
    const { host, store } = mount([
      char("干员甲", ["模组A"]),
      char("干员乙", ["模组C"]),
    ]);

    host.querySelector<HTMLElement>(".el-sub__expand")!.click();
    await nextTick();
    expect([...store.shown]).toEqual(["模组A", "模组C"]);
    expect(host.querySelectorAll(".modbody")).toHaveLength(2);

    host.querySelector<HTMLElement>(".el-sub__collapse")!.click();
    await nextTick();
    expect(store.shown.size).toBe(0);
  });
});

describe("模组类型规范化", () => {
  it("把后缀的拉丁字母转换成希腊字母", () => {
    expect(normalizeEquipType("SWO-A")).toBe("SWO-α");
    expect(normalizeEquipType("SWO-B")).toBe("SWO-β");
    expect(normalizeEquipType("SWO-D")).toBe("SWO-Δ");
    expect(normalizeEquipType("SWO-X")).toBe("SWO-X");
    expect(normalizeEquipType(null)).toBe("");
    expect(normalizeEquipType(undefined)).toBe("");
  });
});

describe("模组一览：去外层留白与容器宽度响应式", () => {
  const apps: App[] = [];
  const pinias: Pinia[] = [];

  afterEach(() => {
    for (const app of apps.splice(0)) app.unmount();
    for (const pinia of pinias.splice(0)) disposePinia(pinia);
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function mountWithStores(
    component: Parameters<typeof createApp>[0],
    props: Record<string, unknown> = {},
  ) {
    const host = document.createElement("div");
    document.body.append(host);
    const pinia = createPinia();
    pinias.push(pinia);
    const app = createApp(component, props).use(createStores({ pinia }));
    app.mount(host);
    apps.push(app);
    return host;
  }

  it("EquipList 根节点无多余 .ep-page 包装，且按容器宽度 639/640 同步切换 ep--narrow 与 list--narrow", async () => {
    const { resize } = stubResizeObserver();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = decodeURIComponent(
          input instanceof Request ? input.url : String(input),
        );
        if (url.includes("action=ask")) {
          return new Response(JSON.stringify({ query: { results: {} } }));
        }
        if (url.includes("cargoquery")) {
          return new Response(JSON.stringify({ cargoquery: [] }));
        }
        return new Response(JSON.stringify([]));
      }),
    );

    const host = mountWithStores(EquipListApp);
    await nextTick();

    expect(host.querySelector(".ep-page")).toBeNull();
    const rootEl = host.querySelector<HTMLElement>(".ep-root")!;
    const probeEl = host.querySelector<HTMLElement>(".ep-width-probe")!;
    expect(rootEl).not.toBeNull();
    expect(probeEl).not.toBeNull();

    resize(probeEl, 640);
    await nextTick();
    expect(rootEl.classList.contains("ep--narrow")).toBe(false);
    expect(rootEl.classList.contains("list--narrow")).toBe(false);

    resize(probeEl, 639);
    await nextTick();
    expect(rootEl.classList.contains("ep--narrow")).toBe(true);
    expect(rootEl.classList.contains("list--narrow")).toBe(true);

    resize(probeEl, 640);
    await nextTick();
    expect(rootEl.classList.contains("ep--narrow")).toBe(false);
    expect(rootEl.classList.contains("list--narrow")).toBe(false);
  });

  it("EquipTable 按容器宽度分档（1000/999/640/639/480/479），跨越 640 保持展开状态且不看 UA", async () => {
    const { resize } = stubResizeObserver();
    const rows: EquipRow[] = [
      {
        name: "模组A",
        type: "SWO-X",
        operator: "干员甲",
        oprarity: "5",
        opid: 1,
        data: { name: "模组A", type: "SWO-X", typeIcon: "swo-x" },
      },
    ];

    const host = mountWithStores(EquipTable, { data: rows });
    await nextTick();

    const wrap = host.querySelector<HTMLElement>(".ep-table-wrap")!;
    const probe = host.querySelector<HTMLElement>(".ep-table-probe")!;
    // 1000px：常规表格
    resize(probe, 1000);
    await nextTick();
    expect(host.querySelector(".ep-table")).not.toBeNull();
    expect(host.querySelector(".ak-table--compact")).toBeNull();
    expect(host.querySelector(".ep-cards")).toBeNull();

    // 999px 与 640px：紧凑表格（不再依赖 UA）
    resize(probe, 999);
    await nextTick();
    expect(host.querySelector(".ak-table--compact")).not.toBeNull();

    resize(probe, 640);
    await nextTick();
    expect(host.querySelector(".ak-table--compact")).not.toBeNull();

    // 展开第一行后缩窄到 639px，切卡片且保持展开并带 mod-narrow
    host.querySelector<HTMLButtonElement>(".ep-table__toggle")!.click();
    await nextTick();
    expect(host.querySelector(".ep-table__detail")).not.toBeNull();

    resize(probe, 639);
    await nextTick();
    expect(host.querySelector(".ep-table")).toBeNull();
    expect(host.querySelector(".ep-cards")).not.toBeNull();
    expect(host.querySelector(".ep-card__detail")).not.toBeNull();
    expect(host.querySelector(".modbody.mod-narrow")).not.toBeNull();
    expect(wrap.classList.contains("ep-table-wrap--narrow")).toBe(false);

    // 479px：启用分页窄排布
    resize(probe, 479);
    await nextTick();
    expect(wrap.classList.contains("ep-table-wrap--narrow")).toBe(true);

    // 480px：退出分页窄排布
    resize(probe, 480);
    await nextTick();
    expect(wrap.classList.contains("ep-table-wrap--narrow")).toBe(false);
  });

  it("Equip 紧凑字号与图标仅由 narrow prop 决定，不受移动 UA 影响", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile",
    );

    const wideHost = mountWithStores(EquipCard, {
      name: "干员甲",
      data: [{ name: "模组A", type: "SWO-X" }],
      narrow: false,
    });
    const narrowHost = mountWithStores(EquipCard, {
      name: "干员甲",
      data: [{ name: "模组A", type: "SWO-X" }],
      narrow: true,
    });
    await nextTick();

    expect(wideHost.querySelector(".modbody.mod-narrow")).toBeNull();
    expect(narrowHost.querySelector(".modbody.mod-narrow")).not.toBeNull();
  });
});
