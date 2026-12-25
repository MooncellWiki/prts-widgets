import { createApp, nextTick, type App } from "vue";

import { createPinia, disposePinia, type Pinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStores } from "@/utils/pinia";
import MedalComponent from "@/widgets/MedalList/Medal.vue";
import MedalGroupComponent from "@/widgets/MedalList/MedalGroup.vue";
import MedalList from "@/widgets/MedalList/MedalList.vue";
import MedalShowcase from "@/widgets/MedalList/MedalShowcase.vue";
import {
  CATEGORY_ATTRIBUTE,
  formatMedalAnchor,
  GROUP_ATTRIBUTE,
  MEDAL_ATTRIBUTE,
  parseMedalAnchor,
  resolveMedalAnchor,
  SUB_CATEGORY_ATTRIBUTE,
} from "@/widgets/MedalList/anchors";
import {
  createMedalFilterSelection,
  matchesMedalFilters,
} from "@/widgets/MedalList/filters";
import type {
  Medal,
  MedalGroup,
  MedalMetaData,
  RawMedalMetaData,
} from "@/widgets/MedalList/types";
import { normalizeMedalMetaData } from "@/widgets/MedalList/utils";

function makeMedal(overrides: Partial<Medal> & { id: string }): Medal {
  return {
    name: overrides.id,
    rarity: 1,
    desc: "描述文本",
    method: "完成关卡",
    isHidden: false,
    isTrim: false,
    preMedalList: [],
    deprecate: false,
    ...overrides,
  };
}

function makeGroup(
  overrides: Partial<MedalGroup> & { id: string },
): MedalGroup {
  return {
    name: overrides.id,
    desc: "套组描述",
    color: "#336699",
    bindEvent: ["活动名", "活动页"],
    medal: [],
    isTrim: false,
    ...overrides,
  };
}

function createSampleData(): MedalMetaData {
  return {
    medal: {
      m_recruit: makeMedal({
        id: "m_recruit",
        name: "公开招募奖章·III",
        rarity: 2,
        desc: "累计招募<br><i>300次</i>",
        reward: [["道具_带框_测试.png", "1", "测试道具"]],
      }),
      m_space: makeMedal({
        id: "m_space",
        name: "“梦中过往 ”",
        rarity: 3,
        isTrim: true,
        trimId: "m_space_trim",
        trimMethod: "镀层条件",
      }),
      m_group_1: makeMedal({
        id: "m_group_1",
        name: "套组章一",
        rarity: 1,
      }),
      m_group_2: makeMedal({
        id: "m_group_2",
        name: "套组章二",
        rarity: 2,
        deprecate: true,
      }),
      m_hidden: makeMedal({
        id: "m_hidden",
        name: "“烈火中的碎片”",
        rarity: 1,
        isHidden: true,
        method: "谜面",
        decrypt: "条件 <tag>原文</tag>",
      }),
    },
    medalGroup: {
      g_old: makeGroup({
        id: "g_old",
        name: "矢量突破#1 无机物蚀刻章套组",
        medal: ["m_group_1"],
      }),
      g_new: makeGroup({
        id: "g_new",
        name: "卫戍协议：规程 ·序列I蚀刻章套组",
        medal: ["m_group_2"],
      }),
    },
    category: {
      milestoneMedal: {
        name: "进程奖章",
        desc: "进程说明",
        subCategory: {
          playerMedal: {
            name: "履历奖章",
            desc: "履历说明",
            medal: ["m_recruit", "m_space"],
            medalGroup: [],
          },
        },
      },
      rogueMedal: {
        name: "远行奖章",
        desc: "远行说明",
        subCategory: {
          _only: {
            name: "默认子分类（不展示）",
            desc: "",
            medal: [],
            medalGroup: ["g_old", "g_new"],
          },
        },
      },
      hiddenMedal: {
        name: "加密奖章",
        desc: "加密说明",
        extraDesc: ["alert-circle", "剧透警告！", "<p>小心剧透</p>"],
        subCategory: {
          _only: {
            name: "默认子分类（不展示）",
            desc: "",
            medal: ["m_hidden"],
            medalGroup: [],
          },
        },
      },
    },
    groupDeprecateType: {},
  };
}

async function settle() {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
  }
}

describe("normalizeMedalMetaData", () => {
  it("兼容旧版光荣之路/data 结构（数组 subCategory、分类级奖章、2 元素 extraDesc）", () => {
    const legacy: RawMedalMetaData = {
      medal: {
        m1: makeMedal({ id: "m1", name: "测试章" }),
      },
      medalGroup: {
        g1: makeGroup({ id: "g1", name: "测试组", medal: ["m1"] }),
      },
      category: {
        activityMedal: {
          name: "活动奖章",
          desc: "活动说明",
          extraDesc: ["关于活动奖章", "<p>正文</p>"],
          subCategory: [],
          medal: ["m1"],
          medalGroup: ["g1"],
        },
        hiddenMedal: {
          name: "加密奖章",
          desc: "加密说明",
          extraDesc: ["剧透警告！", "<ul><li>提示</li></ul>"],
          subCategory: [],
          medal: [],
          medalGroup: [],
        },
        playerMedal: {
          name: "履历奖章",
          desc: "履历说明",
          extraDesc: null,
          subCategory: [],
          medal: ["m1"],
          medalGroup: [],
        },
      },
      groupDeprecateType: { normal: "已绝版" },
    };

    const normalized = normalizeMedalMetaData(legacy);
    expect(normalized.category.activityMedal.extraDesc).toEqual([
      "information",
      "关于活动奖章",
      "<p>正文</p>",
    ]);
    expect(normalized.category.activityMedal.subCategory._only).toEqual({
      name: "",
      desc: "",
      medal: ["m1"],
      medalGroup: ["g1"],
    });
    expect(normalized.category.hiddenMedal.extraDesc).toEqual([
      "alert-circle",
      "剧透警告！",
      "<ul><li>提示</li></ul>",
    ]);
    expect(normalized.category.playerMedal.extraDesc).toBeUndefined();
    expect(normalized.groupDeprecateType).toEqual({ normal: "已绝版" });
  });

  it("保留新版 devdata 的子分类对象和 3 元素 extraDesc", () => {
    const data = createSampleData();
    const normalized = normalizeMedalMetaData(data);
    expect(normalized).toEqual(data);
  });
});

describe("anchors", () => {
  const data = createSampleData();

  it.each([
    ["#1-进程奖章", { kind: "category", text: "进程奖章" }],
    [
      "#2-%E5%B1%A5%E5%8E%86%E5%A5%96%E7%AB%A0",
      { kind: "subCategory", text: "履历奖章" },
    ],
    ["#m-公开招募奖章·III", { kind: "medalName", text: "公开招募奖章·III" }],
    [
      "#s-矢量突破#1_无机物蚀刻章套组",
      { kind: "groupName", text: "矢量突破#1_无机物蚀刻章套组" },
    ],
    ["#mid-m_recruit", { kind: "medalId", text: "m_recruit" }],
    ["#sid-g_old", { kind: "groupId", text: "g_old" }],
    ["#旧版裸锚点", null],
    ["#m-   ", null],
  ] as const)("解析 %s", (hash, expected) => {
    expect(parseMedalAnchor(hash)).toEqual(expected);
  });

  it("支持 MediaWiki 将空格转为下划线的套组与奖章名称", () => {
    expect(
      resolveMedalAnchor(data, {
        kind: "groupName",
        text: "矢量突破#1_无机物蚀刻章套组",
      }),
    ).toEqual({
      category: "远行奖章",
      selector: [[GROUP_ATTRIBUTE, "g_old"]],
    });

    expect(
      resolveMedalAnchor(data, {
        kind: "groupName",
        text: "卫戍协议：规程_·序列I蚀刻章套组",
      }),
    ).toEqual({
      category: "远行奖章",
      selector: [[GROUP_ATTRIBUTE, "g_new"]],
    });

    expect(
      resolveMedalAnchor(data, {
        kind: "medalName",
        text: "“梦中过往_”",
      }),
    ).toEqual({
      category: "进程奖章",
      selector: [[MEDAL_ATTRIBUTE, "m_space"]],
    });
  });

  it("支持子分类、套组内奖章回退与格式化", () => {
    expect(
      resolveMedalAnchor(data, { kind: "subCategory", text: "履历奖章" }),
    ).toEqual({
      category: "进程奖章",
      selector: [
        [SUB_CATEGORY_ATTRIBUTE, "履历奖章"],
        [CATEGORY_ATTRIBUTE, "进程奖章"],
      ],
    });
    expect(
      resolveMedalAnchor(data, { kind: "medalId", text: "m_group_1" }),
    ).toEqual({
      category: "远行奖章",
      selector: [[GROUP_ATTRIBUTE, "g_old"]],
    });
    expect(
      formatMedalAnchor({ kind: "medalName", text: "公开招募奖章·III" }),
    ).toBe("#m-公开招募奖章·III");
  });
});

describe("filters", () => {
  const star1Trim = makeMedal({ id: "a", rarity: 1, isTrim: true });
  const star2Deprecated = makeMedal({
    id: "b",
    rarity: 2,
    isTrim: true,
    deprecate: true,
  });
  const star3Plain = makeMedal({ id: "c", rarity: 3, isTrim: false });

  it("空选择放行所有奖章", () => {
    const sel = createMedalFilterSelection();
    expect(matchesMedalFilters(star1Trim, sel)).toBe(true);
    expect(matchesMedalFilters(star2Deprecated, sel)).toBe(true);
  });

  it("稀有度行内「或」、特殊属性行内「且」、行间「且」", () => {
    const sel = { rarity: ["1", "2"], special: ["trim", "obtainable"] };
    expect(matchesMedalFilters(star1Trim, sel)).toBe(true);
    expect(matchesMedalFilters(star2Deprecated, sel)).toBe(false);
    expect(matchesMedalFilters(star3Plain, sel)).toBe(false);
  });

  it("未知筛选项不命中任何奖章", () => {
    expect(
      matchesMedalFilters(star1Trim, { rarity: ["99"], special: [] }),
    ).toBe(false);
  });
});

describe("MedalList 组件回归测试", () => {
  const apps: App[] = [];
  const pinias: Pinia[] = [];

  afterEach(() => {
    for (const app of apps.splice(0)) app.unmount();
    for (const pinia of pinias.splice(0)) disposePinia(pinia);
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function mountWidget(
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

  function stubMedalFetch(payload: RawMedalMetaData) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(payload))),
    );
  }

  it("默认折叠时不预渲染分类内的奖章卡片和图片，展开后才挂载；_only 套组倒序排列", async () => {
    stubMedalFetch(createSampleData());
    const host = mountWidget(MedalList);
    await settle();

    // 所有分类默认折叠：不应提前挂载任何奖章卡或套组卡
    expect(host.querySelectorAll(`[${MEDAL_ATTRIBUTE}]`).length).toBe(0);
    expect(host.querySelectorAll(`[${GROUP_ATTRIBUTE}]`).length).toBe(0);

    // 展开「远行奖章」（_only 分类）
    const roguePanel = host.querySelector<HTMLElement>(
      `[${CATEGORY_ATTRIBUTE}="远行奖章"]`,
    )!;
    roguePanel.querySelector<HTMLElement>(".ak-panel__head")!.click();
    await nextTick();

    const groups = Array.from(
      roguePanel.querySelectorAll<HTMLElement>(`[${GROUP_ATTRIBUTE}]`),
    );
    // 倒序：最新在前（g_new 在 g_old 前）
    expect(groups.map((el) => el.getAttribute(GROUP_ATTRIBUTE))).toEqual([
      "g_new",
      "g_old",
    ]);
    // 对话框未打开时不挂载套组内成员奖章
    expect(roguePanel.querySelectorAll("dialog .ak-card").length).toBe(0);
    // 内层卡片不再嵌套额外的 .ak-scope
    expect(host.querySelectorAll(".ak-scope").length).toBe(1);
  });

  it("带奖励的 Medal 不注入 naive-ui 全局 body 样式，且 desc 按 HTML、decrypt 按纯文本渲染", async () => {
    const data = createSampleData();
    const beforeStyleCount = document.head.querySelectorAll(
      'style[cssr-id="n-global"]',
    ).length;

    const host1 = mountWidget(MedalComponent, {
      medalData: data.medal.m_recruit,
    });
    const host2 = mountWidget(MedalComponent, {
      medalData: data.medal.m_hidden,
    });
    await nextTick();

    // 不注入 n-global 的 body 规则
    expect(
      document.head.querySelectorAll('style[cssr-id="n-global"]').length,
    ).toBe(beforeStyleCount);
    // 奖励链接与数量角标正常渲染
    expect(host1.querySelector('a[href="/w/测试道具"]')).not.toBeNull();
    expect(
      host1.querySelector(".medal-reward-badge")?.textContent?.trim(),
    ).toBe("1");
    // desc 渲染 HTML 标签
    expect(host1.querySelector(".whitespace-pre-wrap i")?.textContent).toBe(
      "300次",
    );

    // 切换破译结果：decrypt 保持转义纯文本，不解析 <tag>
    const decryptTrigger = Array.from(host2.querySelectorAll("button")).find(
      (el) => el.textContent?.trim() === "获得方式",
    )!;
    decryptTrigger.click();
    await nextTick();
    expect(host2.querySelector("tag")).toBeNull();
    expect(host2.textContent).toContain("条件 <tag>原文</tag>");
  });

  it("锚点指向锁定的加密奖章时不清空筛选、先滚动到加密分类，解锁后再定位目标", async () => {
    const scrollSpy = vi
      .spyOn(HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(() => {});
    stubMedalFetch(createSampleData());

    const host = mountWidget(MedalList);
    await settle();

    // 先启用 3★ 筛选（会过滤掉 1★ 的隐藏奖章 m_hidden）
    const star3Chip = Array.from(host.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "★★★",
    )!;
    star3Chip.click();
    await nextTick();
    expect(star3Chip.getAttribute("aria-pressed")).toBe("true");

    // 跳转到加密奖章里的 m_hidden
    window.location.hash = "#mid-m_hidden";
    await settle();

    // 展开了加密奖章面板，且滚动落点是分类面板，而非丢失筛选
    const hiddenPanel = host.querySelector<HTMLElement>(
      `[${CATEGORY_ATTRIBUTE}="加密奖章"]`,
    )!;
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy.mock.instances[0]).toBe(hiddenPanel);
    expect(star3Chip.getAttribute("aria-pressed")).toBe("true");

    // 点击「移除加密」后自动清空不匹配的筛选并定位到目标奖章
    const unlockBtn = Array.from(hiddenPanel.querySelectorAll("button")).find(
      (btn) => btn.textContent?.includes("移除加密"),
    )!;
    unlockBtn.click();
    await settle();

    expect(star3Chip.getAttribute("aria-pressed")).toBe("false");
    const targetMedal = hiddenPanel.querySelector<HTMLElement>(
      `[${MEDAL_ATTRIBUTE}="m_hidden"]`,
    );
    expect(targetMedal).not.toBeNull();
    expect(scrollSpy).toHaveBeenCalledTimes(2);
    expect(scrollSpy.mock.instances[1]).toBe(targetMedal);
  });

  it("MedalGroup 弹窗触发器可键盘访问，打开后预览图片关闭不影响外层对话框", async () => {
    const data = createSampleData();
    const host = mountWidget(MedalGroupComponent, {
      groupData: data.medalGroup.g_old,
      medalDataList: [data.medal.m_group_1],
      openAsDialog: true,
    });
    await nextTick();

    const trigger = host.querySelector<HTMLButtonElement>(
      "button.medal-group-trigger",
    );
    expect(trigger).not.toBeNull();
    expect(trigger!.getAttribute("aria-haspopup")).toBe("dialog");
    expect(host.querySelectorAll("dialog .ak-card").length).toBe(0);

    // 激活触发器打开套组对话框
    trigger!.click();
    await nextTick();

    const groupDialog =
      host.querySelector<HTMLDialogElement>("dialog.ak-dialog")!;
    expect(groupDialog.hasAttribute("open")).toBe(true);

    // 在套组对话框内点击图片打开顶层图片预览
    const imgTrigger = groupDialog.querySelector<HTMLButtonElement>(
      "button.medal-image-trigger",
    )!;
    imgTrigger.click();
    await nextTick();

    const previewDialog = groupDialog.querySelector<HTMLDialogElement>(
      "dialog.medal-image-dialog",
    )!;
    expect(previewDialog.hasAttribute("open")).toBe(true);

    // 关闭图片预览（点击关闭按钮 / 触发原生 close），外层套组对话框仍保持打开
    previewDialog
      .querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!
      .click();
    await nextTick();

    expect(groupDialog.querySelector("dialog.medal-image-dialog")).toBeNull();
    expect(groupDialog.hasAttribute("open")).toBe(true);
  });

  it("MedalShowcase（非弹窗模式）不渲染 AkDialog，折叠面板默认不挂载成员奖章", async () => {
    stubMedalFetch(createSampleData());
    const host = mountWidget(MedalShowcase, {
      medalList: ["m_recruit"],
      medalGroupList: ["g_old"],
    });
    await settle();

    expect(host.querySelectorAll("dialog").length).toBe(0);
    // 只有单章 m_recruit 渲染，套组 g_old 折叠时成员奖章尚未挂载
    expect(host.querySelectorAll(".ak-card").length).toBe(3); // 外框 + 单章卡 + 套组卡
    expect(host.querySelectorAll(".ak-scope").length).toBe(1);

    // 展开套组面板后挂载成员奖章
    host.querySelector<HTMLElement>(".ak-panel__head")!.click();
    await nextTick();
    expect(host.querySelectorAll(".ak-card").length).toBe(4);
  });

  it("MedalList 接入旧版光荣之路/data 也能正常显示计数、extraDesc 与奖章", async () => {
    const legacy: RawMedalMetaData = {
      medal: {
        m1: makeMedal({ id: "m1", name: "旧版奖章" }),
      },
      medalGroup: {},
      category: {
        activityMedal: {
          name: "活动奖章",
          desc: "活动说明",
          extraDesc: ["关于活动奖章", "<p>旧版提示正文</p>"],
          subCategory: [],
          medal: ["m1"],
          medalGroup: [],
        },
      },
      groupDeprecateType: {},
    };
    stubMedalFetch(legacy);

    const host = mountWidget(MedalList);
    await settle();

    const panel = host.querySelector<HTMLElement>(
      `[${CATEGORY_ATTRIBUTE}="活动奖章"]`,
    )!;
    expect(panel.textContent).toContain("活动奖章 (1)");

    panel.querySelector<HTMLElement>(".ak-panel__head")!.click();
    await nextTick();

    expect(panel.querySelector(".mdi-information")).not.toBeNull();
    expect(panel.textContent).toContain("关于活动奖章");
    expect(panel.textContent).toContain("旧版提示正文");
    expect(
      panel.querySelector(`[${MEDAL_ATTRIBUTE}="m1"]`)?.textContent,
    ).toContain("旧版奖章");
  });
});
