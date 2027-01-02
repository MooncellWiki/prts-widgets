import { createApp, nextTick, type App } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import ISEventApp from "@/apps/ISEvent/App.vue";
import ISEventCategory from "@/apps/ISEvent/ISEventCategory.vue";
import { floorSortStore } from "@/apps/ISEvent/state";

function makeSceneData(overrides: {
  name?: string;
  ename?: string;
  etype?: string;
  efloor?: string[];
  subChoose?: string;
}) {
  return [
    {
      etype: overrides.etype,
      efloor: overrides.efloor ?? ["1"],
      edesc: "",
      name: overrides.name ?? "",
      ename: overrides.ename ?? "",
      nav: "起点",
      index: 0,
      image: "test_img",
      text: "<p>首段剧情</p>",
      prtsinfo: "",
      options: [
        {
          title: "继续前进",
          type: "simple",
          icon: "icon1",
          desc1: "进入下一幕",
          desc2: "",
          dest: overrides.subChoose ? 0 : 1,
          index: 0,
          subChoose: overrides.subChoose,
        },
      ],
    },
    {
      name: "后续场景",
      nav: "后续",
      index: 1,
      image: "test_img_2",
      text: "<p>第二段剧情</p>",
      prtsinfo: "",
      options: [],
    },
    {
      name: "分支场景",
      nav: "分支二",
      index: 2,
      image: "test_img_3",
      text: "<p>第三段剧情</p>",
      prtsinfo: "",
      options: [],
    },
  ];
}

describe("ISEvent 锚点跳转与导航", () => {
  const apps: App[] = [];

  afterEach(() => {
    for (const app of apps.splice(0)) app.unmount();
    document.body.innerHTML = "";
    floorSortStore.floorSort.floorList = [];
    floorSortStore.floorSort.curFloorTab = 0;
    floorSortStore.floorSort.eventFloorList = {};
    vi.restoreAllMocks();
  });

  function mount(
    component: Parameters<typeof createApp>[0],
    props: Record<string, unknown>,
  ) {
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(component, props);
    app.mount(host);
    apps.push(app);
    return host;
  }

  function spyScrollIntoView() {
    return vi
      .spyOn(HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(() => {});
  }

  it.each([
    ["数字开头", "123号事件"],
    ["纯数字 ASCII", "123"],
    ["含空格", "不期而遇 密室"],
    ["含 CSS 特殊字符", "事件[1]:测试.名称#副标%20"],
    ["中文名称", "安全的角落"],
  ])("点击选项跳转在%s下不抛错并正确滚动定位", async (_label, eventName) => {
    const scrollIntoView = spyScrollIntoView();

    const host = mount(ISEventApp, {
      sceneData: makeSceneData({ name: eventName }),
      isTheme: "",
    });
    await nextTick();

    const anchor = document.getElementById(eventName);
    expect(anchor).not.toBeNull();
    expect(
      host.querySelectorAll(`[id="${CSS.escape(eventName)}"]`),
    ).toHaveLength(1);

    const optionCard = host.querySelector<HTMLElement>(
      ".n-card__action .n-card",
    );
    expect(optionCard).not.toBeNull();
    optionCard!.click();
    await nextTick();

    expect(host.textContent).toContain("第二段剧情");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth" });
    expect(scrollIntoView.mock.instances[0]).toBe(
      document.getElementById(eventName),
    );
  });

  it("空名称事件不输出空 id，点击选项正常切换场景且不抛错", async () => {
    const scrollIntoView = spyScrollIntoView();

    const host = mount(ISEventApp, {
      sceneData: makeSceneData({ name: "" }),
      isTheme: "",
    });
    await nextTick();

    expect(host.querySelector('[id=""]')).toBeNull();

    const optionCard = host.querySelector<HTMLElement>(
      ".n-card__action .n-card",
    );
    expect(optionCard).not.toBeNull();
    optionCard!.click();
    await nextTick();

    expect(host.textContent).toContain("第二段剧情");
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("ename 优先于 name，并保留旧版 MediaWiki 点编码锚点", async () => {
    const scrollIntoView = spyScrollIntoView();

    const host = mount(ISEventApp, {
      sceneData: makeSceneData({
        etype: "不期而遇",
        name: "原名",
        ename: "优先名 1",
      }),
      isTheme: "",
    });
    await nextTick();

    expect(document.getElementById("优先名 1")).not.toBeNull();
    expect(
      document.getElementById(encodeURI("优先名 1").replace(/%/g, ".")),
    ).not.toBeNull();
    expect(document.getElementById("原名")).toBeNull();

    host.querySelector<HTMLElement>(".n-card__action .n-card")!.click();
    await nextTick();
    expect(scrollIntoView.mock.instances[0]).toBe(
      document.getElementById("优先名 1"),
    );
  });

  it("返回导航按钮滚动到 #ISEventNavHeader，导航头缺失时不抛错", async () => {
    const scrollIntoView = spyScrollIntoView();

    const host = mount(ISEventApp, {
      sceneData: makeSceneData({ name: "测试事件" }),
      isTheme: "",
    });
    await nextTick();

    const backBtn = host.querySelector<HTMLButtonElement>("button");
    expect(backBtn).not.toBeNull();

    // 导航头尚未存在时不抛错
    expect(() => backBtn!.click()).not.toThrow();
    expect(scrollIntoView).not.toHaveBeenCalled();

    const navHeader = document.createElement("h2");
    navHeader.id = "ISEventNavHeader";
    document.body.append(navHeader);

    backBtn!.click();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.instances[0]).toBe(navHeader);
  });

  it("导航栏对特殊名称编码 href，无名事件在 ALL 与具体楼层下均禁用且不带 href", async () => {
    mount(ISEventApp, {
      sceneData: makeSceneData({ name: "事件#1 名称", efloor: ["1"] }),
      isTheme: "",
    });
    const navHost = mount(ISEventCategory, {
      tabList: ["不期而遇"],
      eventNameList: [["事件#1 名称", "？？？"]],
      floorList: ["ALL", "1", "2"],
    });
    await nextTick();

    const links = Array.from(navHost.querySelectorAll<HTMLAnchorElement>("a"));
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute("href")).toBe(
      `#${encodeURIComponent("事件#1 名称")}`,
    );
    expect(links[0].getAttribute("aria-disabled")).toBeNull();
    // 未登记锚点的无名占位项在 ALL 分类下也应禁用，不输出无效 href
    expect(links[1].getAttribute("href")).toBeNull();
    expect(links[1].getAttribute("aria-disabled")).toBe("true");

    // 切换到第 2 层：不在该层的事件与无名事件均安全禁用且不带 href
    const floor2Btn = Array.from(
      navHost.querySelectorAll<HTMLButtonElement>("button"),
    ).find((button) => button.textContent?.trim() === "2");
    expect(floor2Btn).not.toBeNull();
    expect(() => floor2Btn!.click()).not.toThrow();
    await nextTick();

    for (const link of navHost.querySelectorAll<HTMLAnchorElement>("a")) {
      expect(link.getAttribute("href")).toBeNull();
      expect(link.getAttribute("aria-disabled")).toBe("true");
    }
  });

  it("子选项卡片与面包屑下拉均按数字解析场景 ID，无效分支不清空导航历史", async () => {
    const scrollIntoView = spyScrollIntoView();

    const host = mount(ISEventApp, {
      sceneData: makeSceneData({
        name: "子选项事件",
        subChoose: "子分支一;1;;子分支二;2;;无效分支;99",
      }),
      isTheme: "",
    });
    await nextTick();

    // 展开子项列表并点击子项
    const expandBtn = Array.from(
      host.querySelectorAll<HTMLButtonElement>("button"),
    ).find((button) => button.textContent?.includes("展开"));
    expect(expandBtn).not.toBeNull();
    expandBtn!.click();
    await nextTick();

    const subCards = host.querySelectorAll<HTMLElement>(
      ".n-card__action .n-card .n-card",
    );
    expect(subCards).toHaveLength(3);
    // 先点非法目标（99），停留在首段剧情且不抛错
    subCards[2].click();
    await nextTick();
    expect(host.textContent).toContain("首段剧情");
    expect(scrollIntoView).not.toHaveBeenCalled();

    // 再点合法子分支一（1），进入第二段剧情
    subCards[0].click();
    await nextTick();
    expect(host.textContent).toContain("第二段剧情");
    expect(host.querySelectorAll(".n-breadcrumb-item")).toHaveLength(2);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    // Naive UI 嵌套子菜单在 Node/CJS 测试环境下存在循环引用，直接读取 NDropdown 的 options/onSelect
    // 验证 optionsToNavDrop 的数字 destScene 解析及 dropJump 的无效目标保护
    const findVNode = (
      node: unknown,
      predicate: (vnode: Record<string, unknown>) => boolean,
    ): Record<string, unknown> | undefined => {
      if (!node || typeof node !== "object") return undefined;
      const vnode = node as Record<string, unknown>;
      if (predicate(vnode)) return vnode;
      const component = vnode.component as { subTree?: unknown } | undefined;
      if (component?.subTree) {
        const hit = findVNode(component.subTree, predicate);
        if (hit) return hit;
      }
      if (Array.isArray(vnode.children)) {
        for (const child of vnode.children) {
          const hit = findVNode(child, predicate);
          if (hit) return hit;
        }
      }
      return undefined;
    };

    const dropdownVNode = findVNode(
      apps.at(-1)?._container?._vnode,
      (vnode) =>
        typeof vnode.type === "object" &&
        vnode.type !== null &&
        (vnode.type as { name?: string }).name === "Dropdown",
    );
    expect(dropdownVNode).not.toBeUndefined();

    const dropdownProps = dropdownVNode!.props as {
      options: {
        children?: {
          key: string;
          label: string;
          navData?: { destScene: unknown };
        }[];
      }[];
      onSelect: (key: string, option: Record<string, unknown>) => void;
    };
    const subOptions = dropdownProps.options[0]?.children ?? [];
    expect(subOptions.map((item) => item.navData?.destScene)).toEqual([
      1, 2, 99,
    ]);

    // 1) 通过下拉触发无效分支（99）：保持当前场景与面包屑历史，不回退到首幕
    dropdownProps.onSelect(subOptions[2].key, subOptions[2]);
    await nextTick();
    expect(host.textContent).toContain("第二段剧情");
    expect(host.querySelectorAll(".n-breadcrumb-item")).toHaveLength(2);

    // 2) 通过下拉触发当前分支一（1）：数字去重，面包屑仍为 2 项
    dropdownProps.onSelect(subOptions[0].key, subOptions[0]);
    await nextTick();
    expect(host.textContent).toContain("第二段剧情");
    expect(host.querySelectorAll(".n-breadcrumb-item")).toHaveLength(2);

    // 3) 通过下拉切换至分支二（2）：正确替换分支，面包屑仍为 2 项
    dropdownProps.onSelect(subOptions[1].key, subOptions[1]);
    await nextTick();
    expect(host.textContent).toContain("第三段剧情");
    expect(host.querySelectorAll(".n-breadcrumb-item")).toHaveLength(2);
  });
});
