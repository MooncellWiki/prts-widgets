import { createApp, nextTick, type App } from "vue";

import { createPinia, disposePinia, type Pinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";

import MemoryList from "@/apps/MemoryList/App.vue";
import {
  buildMedalIndex,
  memoryQuery,
  resolveMemoryMedal,
  resolveMemoryTime,
} from "@/apps/MemoryList/data";
import type {
  CargoCharMemory,
  CharMemory,
  MemoryTime,
} from "@/apps/MemoryList/model/types";
import MemoryCard from "@/apps/MemoryList/ui/Memory.vue";
import type { Medal, RawMedalMetaData } from "@/domains/medal/model";
import { createStores } from "@/shared/store/pinia";

function makeRawMedal(overrides: Partial<Medal> & { id: string }): Medal {
  return {
    name: overrides.id,
    rarity: 1,
    desc: "蚀刻章描述",
    method: "",
    isHidden: false,
    isTrim: false,
    preMedalList: [],
    deprecate: false,
    ...overrides,
  };
}

function makeCargoRow(
  overrides: Partial<CargoCharMemory> = {},
): CargoCharMemory {
  return {
    page: "阿米娅",
    charID: "1",
    charEID: "R001",
    rarity: "4",
    elite: "2",
    level: "1",
    favor: "50",
    medal: "",
    storySetName: "回忆",
    storyIntro: "一段简介",
    storyTxt: "阿米娅/干员密录/1",
    storyIndex: "1",
    ...overrides,
  };
}

function stubFetch(routes: Record<string, () => Response>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = decodeURIComponent(
        input instanceof Request ? input.url : String(input),
      );
      calls.push(url);
      for (const [part, respond] of Object.entries(routes)) {
        if (url.includes(part)) return respond();
      }
      throw new Error(`unexpected fetch ${url}`);
    }),
  );
  return calls;
}

async function runMemoryQuery(): Promise<CharMemory[]> {
  return await (memoryQuery.query as () => Promise<CharMemory[]>)();
}

async function settle() {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
  }
}

describe("buildMedalIndex & resolveMemoryMedal", () => {
  const normalMedal = makeRawMedal({
    id: "medal_story_ami_1",
    name: "“回忆”",
    method: "解锁干员阿米娅的干员密录《回忆》",
  });
  const hiddenDecryptMedal = makeRawMedal({
    id: "medal_hidden_story_ncdeer",
    name: "“大慈恻隐”",
    isHidden: true,
    method: "“远方的善人向您敞开心扉，您将听闻她的故事。”",
    decrypt: "解锁干员九色鹿的干员密录《大慈恻隐》",
  });
  const idOnlyMedal = makeRawMedal({
    id: "medal_story_fallback",
    name: "“兜底章”",
    method: "其他条件",
  });

  it("支持普通 method、加密章 decrypt、奖章 ID 兜底三种匹配", () => {
    const index = buildMedalIndex({
      [normalMedal.id]: normalMedal,
      [hiddenDecryptMedal.id]: hiddenDecryptMedal,
      [idOnlyMedal.id]: idOnlyMedal,
    });

    expect(
      resolveMemoryMedal(index, {
        page: "阿米娅",
        storySetName: "回忆",
        medal: "",
      }),
    ).toEqual(normalMedal);

    expect(
      resolveMemoryMedal(index, {
        page: "九色鹿",
        storySetName: "大慈恻隐",
        medal: "",
      }),
    ).toEqual(hiddenDecryptMedal);

    expect(
      resolveMemoryMedal(index, {
        page: "未知干员",
        storySetName: "未知密录",
        medal: "medal_story_fallback",
      }),
    ).toEqual(idOnlyMedal);
  });

  it("按 method > decrypt > medalId 优先级匹配，同级保留首次命中", () => {
    const condition = "解锁干员能天使的干员密录《派对时间》";
    const firstMethod = makeRawMedal({
      id: "m_method_1",
      method: condition,
    });
    const secondMethod = makeRawMedal({
      id: "m_method_2",
      method: condition,
    });
    const firstDecrypt = makeRawMedal({
      id: "m_decrypt_1",
      method: "谜面1",
      decrypt: condition,
    });
    const secondDecrypt = makeRawMedal({
      id: "m_decrypt_2",
      method: "谜面2",
      decrypt: condition,
    });
    const byId = makeRawMedal({
      id: "m_id",
      method: "别的条件",
    });

    const fullIndex = buildMedalIndex({
      m_decrypt_1: firstDecrypt,
      m_method_1: firstMethod,
      m_method_2: secondMethod,
      m_decrypt_2: secondDecrypt,
      m_id: byId,
    });
    expect(
      resolveMemoryMedal(fullIndex, {
        page: "能天使",
        storySetName: "派对时间",
        medal: "m_id",
      })?.id,
    ).toBe("m_method_1");

    const decryptIndex = buildMedalIndex({
      m_decrypt_1: firstDecrypt,
      m_decrypt_2: secondDecrypt,
      m_id: byId,
    });
    expect(
      resolveMemoryMedal(decryptIndex, {
        page: "能天使",
        storySetName: "派对时间",
        medal: "m_id",
      })?.id,
    ).toBe("m_decrypt_1");
  });

  it("空 id 回退字典键并补全返回对象的 id，跳过非法条目且重复 id 保留首次命中", () => {
    const emptyIdMedal = makeRawMedal({
      id: "",
      name: "补全 ID 章",
      method: "解锁干员德克萨斯的干员密录《意料之外》",
    });
    const dupFirst = makeRawMedal({
      id: "m_dup",
      name: "首个重复 ID",
    });
    const dupSecond = makeRawMedal({
      id: "m_dup",
      name: "后一个重复 ID",
    });

    const index = buildMedalIndex({
      fallback_key: emptyIdMedal,
      bad_array: [] as unknown as Medal,
      bad_null: null as unknown as Medal,
      first_entry: dupFirst,
      second_entry: dupSecond,
    });

    const matchedByMethod = resolveMemoryMedal(index, {
      page: "德克萨斯",
      storySetName: "意料之外",
      medal: "",
    });
    expect(matchedByMethod?.id).toBe("fallback_key");
    expect(matchedByMethod?.name).toBe("补全 ID 章");

    const matchedByKey = resolveMemoryMedal(index, {
      page: "无",
      storySetName: "无",
      medal: "fallback_key",
    });
    expect(matchedByKey?.id).toBe("fallback_key");

    const matchedDup = resolveMemoryMedal(index, {
      page: "无",
      storySetName: "无",
      medal: "m_dup",
    });
    expect(matchedDup?.name).toBe("首个重复 ID");
  });

  it.each([
    ["空字符串 ID", ""],
    ["未知 ID", "medal_not_found"],
    ["原型链属性 constructor", "constructor"],
    ["原型链属性 __proto__", "__proto__"],
    ["原型链属性 toString", "toString"],
  ])("安全处理%s，不误命中", (_label, medalId) => {
    const index = buildMedalIndex({ [normalMedal.id]: normalMedal });
    expect(
      resolveMemoryMedal(index, {
        page: "无匹配",
        storySetName: "无匹配",
        medal: medalId,
      }),
    ).toBeUndefined();
  });

  it.each([
    ["空对象", {}],
    ["undefined", undefined],
    ["null", null],
    ["空数组", [] as unknown as RawMedalMetaData["medal"]],
  ])("奖章字典为%s时安全返回 undefined", (_label, rawMedals) => {
    const index = buildMedalIndex(rawMedals);
    expect(
      resolveMemoryMedal(index, {
        page: "阿米娅",
        storySetName: "回忆",
        medal: "medal_story_ami_1",
      }),
    ).toBeUndefined();
  });
});

describe("resolveMemoryTime", () => {
  const inheritedTimes = Object.assign(
    Object.create({
      inheritedChar: {
        stageTime: 0,
        stories: [{ story: "回忆", time: 1700000000 }],
      },
    }),
    {
      阿米娅: {
        stageTime: 1600000000,
        stories: [
          null as unknown as MemoryTime["stories"][number],
          { story: "回忆", time: 1700000000 },
          {
            story: "字符串时间",
            time: "1700000500" as unknown as number,
          },
          { story: "空串时间", time: "   " as unknown as number },
          { story: "无效时间", time: Number.NaN },
          { story: "超范围时间", time: 1e13 },
        ],
      },
    },
  ) as Record<string, MemoryTime>;

  it("命中数字和数字字符串时间戳时按秒转换为 Date", () => {
    expect(
      resolveMemoryTime(inheritedTimes, {
        page: "阿米娅",
        storySetName: "回忆",
      }),
    ).toEqual(new Date(1700000000 * 1000));
    expect(
      resolveMemoryTime(inheritedTimes, {
        page: "阿米娅",
        storySetName: "字符串时间",
      }),
    ).toEqual(new Date(1700000500 * 1000));
  });

  it.each([
    ["缺干员", inheritedTimes, { page: "不存在", storySetName: "回忆" }],
    ["缺密录条目", inheritedTimes, { page: "阿米娅", storySetName: "不存在" }],
    [
      "空串时间值",
      inheritedTimes,
      { page: "阿米娅", storySetName: "空串时间" },
    ],
    [
      "无效时间值",
      inheritedTimes,
      { page: "阿米娅", storySetName: "无效时间" },
    ],
    [
      "超出 Date 范围时间戳",
      inheritedTimes,
      { page: "阿米娅", storySetName: "超范围时间" },
    ],
    [
      "原型链继承干员名",
      inheritedTimes,
      { page: "inheritedChar", storySetName: "回忆" },
    ],
    ["空时间表", null, { page: "阿米娅", storySetName: "回忆" }],
  ])("%s时回退到 epoch 0", (_label, inputTimes, row) => {
    expect(resolveMemoryTime(inputTimes, row).getTime()).toBe(0);
  });
});

describe("memoryQuery 数据加载", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const sampleMedals: RawMedalMetaData["medal"] = {
    medal_story_ami_1: makeRawMedal({
      id: "medal_story_ami_1",
      name: "“回忆”",
      desc: "阿米娅密录奖章",
      method: "解锁干员阿米娅的干员密录《回忆》",
    }),
    medal_hidden_story_ncdeer: makeRawMedal({
      id: "medal_hidden_story_ncdeer",
      name: "“大慈恻隐”",
      desc: "九色鹿密录奖章",
      isHidden: true,
      method: "“远方的善人向您敞开心扉，您将听闻她的故事。”",
      decrypt: "解锁干员九色鹿的干员密录《大慈恻隐》",
    }),
  };

  const sampleTimes: Record<string, MemoryTime> = {
    阿米娅: { stageTime: 0, stories: [{ story: "回忆", time: 1700000000 }] },
    九色鹿: {
      stageTime: 0,
      stories: [{ story: "大慈恻隐", time: 1700000000 }],
    },
  };

  const sampleCargo = [
    {
      title: makeCargoRow({
        page: "阿米娅",
        charID: "1",
        storySetName: "回忆",
      }),
    },
    {
      title: makeCargoRow({
        page: "九色鹿",
        charID: "2",
        storySetName: "大慈恻隐",
        storyTxt: "九色鹿/干员密录/1",
      }),
    },
  ];

  it.each([
    [
      "新版 subCategory 分类结构",
      {
        medal: sampleMedals,
        category: {
          storyMedal: {
            name: "故事奖章",
            desc: "",
            subCategory: {
              _only: {
                name: "",
                desc: "",
                medal: ["medal_story_ami_1"],
                medalGroup: [],
              },
            },
          },
          hiddenMedal: {
            name: "加密奖章",
            desc: "",
            subCategory: {
              _only: {
                name: "",
                desc: "",
                medal: ["medal_hidden_story_ncdeer"],
                medalGroup: [],
              },
            },
          },
        },
      },
    ],
    [
      "旧版分类级 medal 数组结构",
      {
        medal: sampleMedals,
        category: {
          storyMedal: {
            name: "故事奖章",
            desc: "",
            subCategory: [],
            medal: ["medal_story_ami_1"],
          },
          hiddenMedal: {
            name: "加密奖章",
            desc: "",
            subCategory: [],
            medal: ["medal_hidden_story_ncdeer"],
          },
        },
      },
    ],
    ["完全缺失 category 字段", { medal: sampleMedals }],
  ])(
    "在%s下匹配结果一致，且最新批次并列均标 isNew",
    async (_label, payload) => {
      stubFetch({
        "光荣之路/data": () => new Response(JSON.stringify(payload)),
        "干员密录一览/time": () => new Response(JSON.stringify(sampleTimes)),
        cargoquery: () =>
          new Response(JSON.stringify({ cargoquery: sampleCargo })),
      });

      const data = await runMemoryQuery();
      expect(data).toHaveLength(2);
      expect(data[0].memories[0].medal?.id).toBe("medal_story_ami_1");
      expect(data[1].memories[0].medal?.id).toBe("medal_hidden_story_ncdeer");
      expect(data[0].memories[0].isNew).toBe(true);
      expect(data[1].memories[0].isNew).toBe(true);
    },
  );

  it("仅最晚有效批次（含并列）标 isNew；早期批次与缺失时间不标，全部缺失时均不标", async () => {
    const mixedCargo = [
      ...sampleCargo,
      {
        title: makeCargoRow({
          page: "早批次干员",
          charID: "3",
          storySetName: "旧故事",
          storyTxt: "早批次干员/干员密录/1",
        }),
      },
      {
        title: makeCargoRow({
          page: "缺时间干员",
          charID: "4",
          storySetName: "未知故事",
          storyTxt: "缺时间干员/干员密录/1",
        }),
      },
    ];

    stubFetch({
      "光荣之路/data": () => new Response(JSON.stringify({ medal: {} })),
      "干员密录一览/time": () =>
        new Response(
          JSON.stringify({
            ...sampleTimes,
            早批次干员: {
              stageTime: 0,
              stories: [{ story: "旧故事", time: 1600000000 }],
            },
          }),
        ),
      cargoquery: () =>
        new Response(JSON.stringify({ cargoquery: mixedCargo })),
    });

    const mixed = await runMemoryQuery();
    expect(mixed.map((c) => [c.char, c.memories[0].isNew])).toEqual([
      ["阿米娅", true],
      ["九色鹿", true],
      ["早批次干员", false],
      ["缺时间干员", false],
    ]);
    expect(mixed[3].memories[0].time.getTime()).toBe(0);
    expect(mixed[0].memories[0].medal).toBeUndefined();

    stubFetch({
      "光荣之路/data": () => new Response(JSON.stringify({ medal: {} })),
      "干员密录一览/time": () => new Response(JSON.stringify({})),
      cargoquery: () =>
        new Response(JSON.stringify({ cargoquery: sampleCargo })),
    });

    const allMissing = await runMemoryQuery();
    expect(allMissing[0].memories[0].isNew).toBe(false);
    expect(allMissing[1].memories[0].isNew).toBe(false);
  });

  it("Cargo 返回空数组时正常返回空列表", async () => {
    stubFetch({
      "光荣之路/data": () => new Response(JSON.stringify({ medal: {} })),
      "干员密录一览/time": () => new Response(JSON.stringify({})),
      cargoquery: () => new Response(JSON.stringify({ cargoquery: [] })),
    });

    expect(await runMemoryQuery()).toEqual([]);
  });

  it.each([
    [
      "光荣之路/data HTTP 500",
      {
        "光荣之路/data": () => new Response("", { status: 500 }),
        "干员密录一览/time": () => new Response(JSON.stringify(sampleTimes)),
        cargoquery: () => new Response(JSON.stringify({ cargoquery: [] })),
      },
      /光荣之路\/data 500/,
    ],
    [
      "干员密录一览/time HTTP 503",
      {
        "光荣之路/data": () =>
          new Response(JSON.stringify({ medal: sampleMedals })),
        "干员密录一览/time": () => new Response("", { status: 503 }),
        cargoquery: () => new Response(JSON.stringify({ cargoquery: [] })),
      },
      /干员密录一览\/time 503/,
    ],
    [
      "cargoquery HTTP 502",
      {
        "光荣之路/data": () =>
          new Response(JSON.stringify({ medal: sampleMedals })),
        "干员密录一览/time": () => new Response(JSON.stringify(sampleTimes)),
        cargoquery: () => new Response("", { status: 502 }),
      },
      /cargoquery 502/,
    ],
    [
      "cargoquery HTTP 200 业务错误（即使同时带 cargoquery 数组）",
      {
        "光荣之路/data": () =>
          new Response(JSON.stringify({ medal: sampleMedals })),
        "干员密录一览/time": () => new Response(JSON.stringify(sampleTimes)),
        cargoquery: () =>
          new Response(
            JSON.stringify({
              error: { code: "badquery", info: "Cargo query failed" },
              cargoquery: [],
            }),
          ),
      },
      /Cargo query failed/,
    ],
    [
      "cargoquery 返回残缺行结构",
      {
        "光荣之路/data": () =>
          new Response(JSON.stringify({ medal: sampleMedals })),
        "干员密录一览/time": () => new Response(JSON.stringify(sampleTimes)),
        cargoquery: () =>
          new Response(JSON.stringify({ cargoquery: [{ title: {} }] })),
      },
      /Invalid cargoquery response/,
    ],
    [
      "cargoquery 缺失 elite/level/favor 等分组字段",
      {
        "光荣之路/data": () =>
          new Response(JSON.stringify({ medal: sampleMedals })),
        "干员密录一览/time": () => new Response(JSON.stringify(sampleTimes)),
        cargoquery: () =>
          new Response(
            JSON.stringify({
              cargoquery: [
                {
                  title: {
                    page: "阿米娅",
                    storySetName: "回忆",
                    storyIntro: "简介",
                    storyTxt: "阿米娅/干员密录/1",
                  },
                },
              ],
            }),
          ),
      },
      /Invalid cargoquery response/,
    ],
  ])("%s 时抛出异常", async (_label, routes, expectedError) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch(routes);
    await expect(runMemoryQuery()).rejects.toThrow(expectedError);
  });
});

describe("Memory & MemoryList 组件渲染", () => {
  const apps: App[] = [];
  const pinias: Pinia[] = [];

  afterEach(() => {
    for (const app of apps.splice(0)) app.unmount();
    for (const pinia of pinias.splice(0)) disposePinia(pinia);
    document.body.innerHTML = "";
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

  it("有奖章时显示奖章入口，无奖章时正常展示密录内容且不渲染奖章入口", async () => {
    const charMemory: CharMemory = {
      char: "九色鹿",
      charID: "219",
      charEID: "YD09",
      rarity: "4",
      memories: [
        {
          elite: "2",
          level: "1",
          favor: "50",
          name: "大慈恻隐",
          time: new Date(1641801600 * 1000),
          isNew: false,
          medal: makeRawMedal({
            id: "medal_hidden_story_ncdeer",
            name: "“大慈恻隐”",
            desc: "如梦如幻",
          }),
          info: [{ intro: "简介一", link: "九色鹿/干员密录/1" }],
        },
        {
          elite: "2",
          level: "30",
          favor: "100",
          name: "未配章密录",
          time: new Date(0),
          isNew: false,
          medal: undefined,
          info: [{ intro: "简介二", link: "九色鹿/干员密录/2" }],
        },
      ],
    };

    const host = mountWidget(MemoryCard, { charMemory });
    await nextTick();

    const sets = host.querySelectorAll(".ml-memory__set");
    expect(sets).toHaveLength(2);

    const firstTrigger = sets[0].querySelector(".ml-memory__medal-trigger");
    expect(firstTrigger).not.toBeNull();
    expect(firstTrigger?.querySelector("img")?.getAttribute("src")).toContain(
      "medal_hidden_story_ncdeer.png",
    );
    expect(sets[0].querySelector(".ml-medal__name")?.textContent?.trim()).toBe(
      "“大慈恻隐”",
    );
    expect(sets[0].querySelector(".ml-medal__desc")?.textContent?.trim()).toBe(
      "如梦如幻",
    );

    expect(sets[1].textContent).toContain("未配章密录");
    expect(sets[1].textContent).toContain("简介二");
    expect(sets[1].querySelector(".ml-memory__medal-trigger")).toBeNull();
  });

  it("MemoryList 正确展示无奖章与加密章密录，失败时可重试", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    let fail = true;
    stubFetch({
      "光荣之路/data": () =>
        fail
          ? new Response("", { status: 500 })
          : new Response(
              JSON.stringify({
                medal: {
                  medal_hidden_story_ncdeer: makeRawMedal({
                    id: "medal_hidden_story_ncdeer",
                    name: "“大慈恻隐”",
                    desc: "如梦如幻",
                    isHidden: true,
                    method: "谜面",
                    decrypt: "解锁干员九色鹿的干员密录《大慈恻隐》",
                  }),
                },
              }),
            ),
      "干员密录一览/time": () =>
        new Response(
          JSON.stringify({
            九色鹿: {
              stageTime: 0,
              stories: [{ story: "大慈恻隐", time: 1641801600 }],
            },
          }),
        ),
      cargoquery: () =>
        new Response(
          JSON.stringify({
            cargoquery: [
              {
                title: makeCargoRow({
                  page: "九色鹿",
                  charID: "219",
                  storySetName: "大慈恻隐",
                }),
              },
              {
                title: makeCargoRow({
                  page: "新干员",
                  charID: "999",
                  storySetName: "新密录",
                }),
              },
            ],
          }),
        ),
    });

    const host = mountWidget(MemoryList);
    await settle();
    expect(host.textContent).toContain("密录数据读取失败");

    fail = false;
    const retryBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("重新读取"),
    );
    expect(retryBtn).not.toBeNull();
    retryBtn!.click();
    await settle();

    const cards = Array.from(host.querySelectorAll(".ml-card"));
    expect(cards).toHaveLength(2);
    const deerCard = cards.find((card) => card.textContent?.includes("九色鹿"));
    const newOpCard = cards.find((card) =>
      card.textContent?.includes("新干员"),
    );
    expect(deerCard).not.toBeUndefined();
    expect(newOpCard).not.toBeUndefined();
    expect(
      deerCard!.querySelectorAll(".ml-memory__medal-trigger"),
    ).toHaveLength(1);
    expect(
      deerCard!.querySelector(".ml-medal__name")?.textContent?.trim(),
    ).toBe("“大慈恻隐”");
    expect(
      newOpCard!.querySelectorAll(".ml-memory__medal-trigger"),
    ).toHaveLength(0);
  });

  it("搜索输入防抖 300ms 后生效，组件卸载后不残留回调", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    stubFetch({
      "光荣之路/data": () => new Response(JSON.stringify({ medal: {} })),
      "干员密录一览/time": () => new Response(JSON.stringify({})),
      cargoquery: () =>
        new Response(
          JSON.stringify({
            cargoquery: [
              {
                title: makeCargoRow({
                  page: "阿米娅",
                  charID: "1",
                  storySetName: "回忆",
                }),
              },
              {
                title: makeCargoRow({
                  page: "九色鹿",
                  charID: "219",
                  storySetName: "大慈恻隐",
                }),
              },
            ],
          }),
        ),
    });

    const host = mountWidget(MemoryList);
    await settle();
    expect(host.querySelectorAll(".ml-card")).toHaveLength(2);

    vi.useFakeTimers();
    try {
      const input = host.querySelector<HTMLInputElement>(
        ".ml-toolbar__search input",
      );
      expect(input).not.toBeNull();

      input!.value = "九色";
      input!.dispatchEvent(new Event("input", { bubbles: true }));
      await nextTick();

      // 尚未到 300ms，不立即过滤
      vi.advanceTimersByTime(200);
      await nextTick();
      expect(host.querySelectorAll(".ml-card")).toHaveLength(2);

      // 连续输入应重置防抖计时
      input!.value = "九色鹿";
      input!.dispatchEvent(new Event("input", { bubbles: true }));
      await nextTick();
      vi.advanceTimersByTime(200);
      await nextTick();
      expect(host.querySelectorAll(".ml-card")).toHaveLength(2);

      // 满 300ms 后完成过滤
      vi.advanceTimersByTime(100);
      await nextTick();
      const cards = Array.from(host.querySelectorAll(".ml-card"));
      expect(cards).toHaveLength(1);
      expect(cards[0].textContent).toContain("九色鹿");

      // 触发新的防抖后立刻卸载，待执行的防抖定时器应立即取消
      input!.value = "阿米娅";
      input!.dispatchEvent(new Event("input", { bubbles: true }));
      await nextTick();
      expect(vi.getTimerCount()).toBe(1);
      apps.pop()!.unmount();
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(500);
      await nextTick();
    } finally {
      vi.useRealTimers();
    }
  });

  it("移除多余外层容器，且按容器宽度 639/640 同步切换筛选、分页与卡片窄排布", async () => {
    let callback: ResizeObserverCallback | undefined;
    let target: Element | undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: ResizeObserverCallback) {
          callback = cb;
        }
        observe(el: Element) {
          target = el;
        }
        disconnect() {}
      },
    );
    const resize = (width: number) => {
      callback!(
        [
          {
            target: target!,
            borderBoxSize: [{ inlineSize: width, blockSize: 400 }],
            contentBoxSize: [{ inlineSize: width, blockSize: 400 }],
            contentRect: {
              width,
              height: 400,
              x: 0,
              y: 0,
              top: 0,
              left: 0,
              bottom: 400,
              right: width,
              toJSON: () => ({}),
            },
            devicePixelContentBoxSize: [],
          } as unknown as ResizeObserverEntry,
        ],
        {} as ResizeObserver,
      );
    };

    stubFetch({
      "光荣之路/data": () => new Response(JSON.stringify({ medal: {} })),
      "干员密录一览/time": () => new Response(JSON.stringify({})),
      cargoquery: () =>
        new Response(
          JSON.stringify({
            cargoquery: [
              {
                title: makeCargoRow({
                  page: "阿米娅",
                  charID: "1",
                  storySetName: "回忆",
                }),
              },
              {
                title: makeCargoRow({
                  page: "九色鹿",
                  charID: "219",
                  storySetName: "大慈恻隐",
                }),
              },
            ],
          }),
        ),
    });

    const host = mountWidget(MemoryList);
    await settle();

    // 不再存在多余的 .ml-layout 外层留白容器
    expect(host.querySelector(".ml-layout")).toBeNull();
    const rootEl = host.querySelector<HTMLElement>(".ml-root")!;
    const probeEl = host.querySelector<HTMLElement>(".ml-width-probe")!;
    expect(rootEl).not.toBeNull();
    expect(probeEl).not.toBeNull();
    expect(target).toBe(probeEl);

    // 640px 宽排布
    resize(640);
    await nextTick();
    expect(rootEl.classList.contains("ml--narrow")).toBe(false);
    expect(host.querySelectorAll(".ml-card--narrow")).toHaveLength(0);
    expect(host.querySelectorAll(".ml-pager--narrow")).toHaveLength(0);

    // 639px 切窄排布
    resize(639);
    await nextTick();
    expect(rootEl.classList.contains("ml--narrow")).toBe(true);
    expect(host.querySelectorAll(".ml-card--narrow")).toHaveLength(2);
    expect(host.querySelectorAll(".ml-pager--narrow")).toHaveLength(2);

    // 640px 恢复宽排布
    resize(640);
    await nextTick();
    expect(rootEl.classList.contains("ml--narrow")).toBe(false);
    expect(host.querySelectorAll(".ml-card--narrow")).toHaveLength(0);
    expect(host.querySelectorAll(".ml-pager--narrow")).toHaveLength(0);
  });
});
