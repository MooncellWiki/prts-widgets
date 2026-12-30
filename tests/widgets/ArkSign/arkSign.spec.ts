import { createApp, nextTick } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import ArkSign from "@/widgets/ArkSign/index.vue";
import { formatGainDate } from "@/widgets/ArkSign/option";
import {
  filterKeptSelection,
  getPlayerBinding,
  getPlayerInfo,
  parseCred,
  resolveReimportTarget,
  SKLAND_ERROR_MESSAGES,
  SklandError,
} from "@/widgets/ArkSign/skland";
import type {
  BindingListItem,
  Char,
  CharInfo,
  EquipInfo,
  PlayerInfo,
} from "@/widgets/ArkSign/types";

const { snapdomMock, toBlobMock } = vi.hoisted(() => {
  const toBlobMock = vi.fn();
  const snapdomMock = vi.fn(async () => ({
    toBlob: toBlobMock,
  }));
  return { snapdomMock, toBlobMock };
});

vi.mock("@zumer/snapdom", () => ({
  snapdom: snapdomMock,
}));

const BINDING_OFFICIAL: BindingListItem = {
  uid: "1001",
  isOfficial: true,
  isDelete: false,
  nickName: "官服博士#1001",
  channelName: "官服",
  channelMasterId: "1",
};

const BINDING_BILI: BindingListItem = {
  uid: "2002",
  isOfficial: false,
  isDelete: false,
  nickName: "B服博士#2002",
  channelName: "bilibili服",
  channelMasterId: "2",
};

function makeChar(partial: Partial<Char> & { charId: string }): Char {
  return {
    skinId: `${partial.charId}#2`,
    level: 90,
    evolvePhase: 2,
    potentialRank: 0,
    mainSkillLvl: 7,
    skills: [{ id: "sk_default", specializeLevel: 3 }],
    favorPercent: 200,
    defaultSkillId: "sk_default",
    gainTime: 1700000000,
    defaultEquipId: "",
    ...partial,
  };
}

/** 构造带有效 PNG 魔数与 IHDR 宽高的最小 Blob */
function makePngBlob(width: number, height: number): Blob {
  const buf = new ArrayBuffer(24);
  const view = new DataView(buf);
  view.setUint32(0, 0x89504e47);
  view.setUint32(4, 0x0d0a1a0a);
  view.setUint32(8, 13);
  view.setUint32(12, 0x49484452); // IHDR
  view.setUint32(16, width);
  view.setUint32(20, height);
  return new Blob([buf], { type: "image/png" });
}

const CHAR_INFOS: Record<string, CharInfo> = {
  char_1028_texas2: {
    id: "char_1028_texas2",
    name: "缄默德克萨斯",
    rarity: 5,
    profession: "SPECIAL",
  },
  char_4133_logos: {
    id: "char_4133_logos",
    name: "逻各斯",
    rarity: 5,
    profession: "CASTER",
  },
  char_151_myrtle: {
    id: "char_151_myrtle",
    name: "桃金娘",
    rarity: 3,
    profession: "PIONEER",
  },
  char_122_beagle: {
    id: "char_122_beagle",
    name: "米格鲁",
    rarity: 2,
    profession: "TANK",
  },
};

const EQUIP_INFOS: Record<string, EquipInfo> = {
  uniequip_002_texas2: {
    id: "uniequip_002_texas2",
    typeIcon: "EXE-Y",
  },
};

function makePlayerInfo(
  uid: string,
  name: string,
  chars: Char[],
  charInfoMap: Record<string, CharInfo> = CHAR_INFOS,
): PlayerInfo {
  return {
    status: {
      uid,
      name,
      level: 120,
      avatar: { type: "ICON", id: "avatar_def_01" },
    },
    chars,
    charInfoMap,
    equipmentInfoMap: EQUIP_INFOS,
  };
}

const PLAYER_1_CHARS: Char[] = [
  makeChar({
    charId: "char_1028_texas2",
    level: 90,
    evolvePhase: 2,
    potentialRank: 5,
    favorPercent: 200,
    gainTime: 1704067200, // 2024-01-01
    defaultEquipId: "uniequip_002_texas2",
  }),
  makeChar({
    charId: "char_4133_logos",
    level: 80,
    evolvePhase: 2,
    potentialRank: 1,
    favorPercent: 150,
    gainTime: 1735689600, // 2025-01-01
  }),
  makeChar({
    charId: "char_151_myrtle",
    level: 60,
    evolvePhase: 2,
    potentialRank: 5,
    favorPercent: 200,
    gainTime: 1609459200, // 2021-01-01
    skills: [{ id: "sk_myrtle", specializeLevel: 0 }],
    defaultSkillId: "sk_myrtle",
  }),
  makeChar({
    charId: "char_122_beagle",
    skinId: "char_122_beagle#1",
    level: 55,
    evolvePhase: 1,
    potentialRank: 5,
    favorPercent: 100,
    gainTime: 1588291200, // 2020-05-01
    skills: [],
    defaultSkillId: "",
  }),
];

const PLAYER_2_CHARS: Char[] = [
  makeChar({
    charId: "char_4133_logos",
    level: 60,
    evolvePhase: 2,
    potentialRank: 0,
    favorPercent: 100,
  }),
  makeChar({
    charId: "char_151_myrtle",
    level: 40,
    evolvePhase: 1,
    potentialRank: 3,
    favorPercent: 80,
  }),
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function stubSklandFetch(
  bindings: BindingListItem[],
  players: Record<string, PlayerInfo>,
) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/v1/game/player/binding")) {
      return jsonResponse({
        code: 0,
        data: {
          list: [
            {
              appCode: "arknights",
              appName: "明日方舟",
              bindingList: bindings,
            },
          ],
        },
      });
    }
    if (url.includes("/api/v1/game/player/info")) {
      const uid = new URL(url).searchParams.get("uid") ?? "";
      const info = players[uid];
      if (!info) return jsonResponse({ code: 10001 }, 403);
      return jsonResponse({ code: 0, data: info });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("ArkSign skland helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("parses valid credentials and rejects malformed or null/undefined values", () => {
    expect(parseCred("  'abc123 , def456'  ")).toEqual({
      cred: "abc123",
      secret: "def456",
    });
    expect(parseCred('"credA,secretB"')).toEqual({
      cred: "credA",
      secret: "secretB",
    });

    for (const bad of [
      "",
      "no_comma",
      ",only_secret",
      "only_cred,",
      "a,b,c",
      "null,null",
      "undefined,secret",
      "cred,NULL",
    ]) {
      let caught: unknown;
      try {
        parseCred(bad);
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(SklandError);
      expect((caught as SklandError).code).toBe("format");
      expect((caught as SklandError).message).toBe(
        SKLAND_ERROR_MESSAGES.format,
      );
    }
  });

  it("maps Skland API failures cleanly across denied, unbound, service, and network", async () => {
    // 401 -> denied
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: 10001 }, 401)),
    );
    await expect(getPlayerBinding("", "sec", "cred")).rejects.toMatchObject({
      code: "denied",
      message: SKLAND_ERROR_MESSAGES.denied,
    });

    // 503 / 429 -> service (not falsely reported as expired cred)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: 500 }, 503)),
    );
    await expect(getPlayerBinding("", "sec", "cred")).rejects.toMatchObject({
      code: "service",
      message: SKLAND_ERROR_MESSAGES.service,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: 429 }, 429)),
    );
    await expect(
      getPlayerInfo("uid=1", "sec", "cred", "1"),
    ).rejects.toMatchObject({
      code: "service",
    });

    // code: 0 without data.list -> service (not unbound)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: 0, data: {} })),
    );
    await expect(getPlayerBinding("", "sec", "cred")).rejects.toMatchObject({
      code: "service",
    });

    // code: 0 with empty arknights binding -> unbound
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          code: 0,
          data: { list: [{ appCode: "other", bindingList: [] }] },
        }),
      ),
    );
    await expect(getPlayerBinding("", "sec", "cred")).rejects.toMatchObject({
      code: "unbound",
      message: SKLAND_ERROR_MESSAGES.unbound,
    });

    // code: 0 with status but missing chars -> service
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          code: 0,
          data: { status: { name: "博士", level: 120 }, charInfoMap: {} },
        }),
      ),
    );
    await expect(
      getPlayerInfo("uid=1", "sec", "cred", "1"),
    ).rejects.toMatchObject({
      code: "service",
    });

    // Network failure -> network
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(
      getPlayerInfo("uid=1", "sec", "cred", "1"),
    ).rejects.toMatchObject({
      code: "network",
      message: SKLAND_ERROR_MESSAGES.network,
    });
  });

  it("normalizes missing skills and equipmentInfoMap on player info", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          code: 0,
          data: {
            status: { uid: "1", name: "博士", level: 50 },
            chars: [
              {
                charId: "char_122_beagle",
                defaultSkillId: "missing",
                defaultEquipId: "missing_eq",
              },
            ],
            charInfoMap: { char_122_beagle: CHAR_INFOS.char_122_beagle },
          },
        }),
      ),
    );
    const info = await getPlayerInfo("uid=1", "sec", "cred", "1");
    expect(info.equipmentInfoMap).toEqual({});
    expect(info.chars[0].skills).toEqual([]);
    expect(info.chars[0].skinId).toBe("char_122_beagle#1");
    expect(info.avatar).toEqual({ type: "ICON", id: "avatar_def_01" });
  });

  it("validates charInfoMap/equipmentInfoMap entries and normalizes invalid gainTime while allowing unknown professions", async () => {
    // Non-empty chars with empty charInfoMap -> service error
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          code: 0,
          data: {
            status: { uid: "1", name: "博士", level: 50 },
            chars: [{ charId: "char_122_beagle" }],
            charInfoMap: {},
          },
        }),
      ),
    );
    await expect(
      getPlayerInfo("uid=1", "sec", "cred", "1"),
    ).rejects.toMatchObject({ code: "service" });

    // Mismatched status.uid -> service error
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          code: 0,
          data: {
            status: { uid: "9999", name: "博士", level: 50 },
            chars: [{ charId: "char_122_beagle" }],
            charInfoMap: { char_122_beagle: CHAR_INFOS.char_122_beagle },
          },
        }),
      ),
    );
    await expect(
      getPlayerInfo("uid=1", "sec", "cred", "1"),
    ).rejects.toMatchObject({ code: "service" });

    // Corrupted equip entry dropped, unknown profession preserved, bad charInfo recorded in corruptedCharIds, bad gainTime normalized to 0
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          code: 0,
          data: {
            status: { uid: "1", name: "博士", level: 50 },
            chars: [
              {
                charId: "char_future",
                defaultEquipId: "eq_bad",
                gainTime: 1798218000000, // ms timestamp (invalid seconds)
              },
              {
                charId: "char_future", // duplicate
              },
              {
                charId: "char_broken",
                gainTime: 1700000000,
              },
            ],
            charInfoMap: {
              char_future: {
                id: "char_future",
                name: "未来干员",
                rarity: 5,
                profession: "FUTURE_CLASS",
              },
              char_broken: {
                id: "char_broken",
                name: "残缺干员",
                rarity: 5,
                // missing profession
              },
            },
            equipmentInfoMap: {
              eq_bad: { id: "eq_bad" },
              eq_ok: { id: "eq_ok", typeIcon: "EXE-Y" },
            },
          },
        }),
      ),
    );
    const info = await getPlayerInfo("uid=1", "sec", "cred", "1");
    expect(info.chars).toHaveLength(1);
    expect(info.chars[0].charId).toBe("char_future");
    expect(info.chars[0].gainTime).toBe(0);
    expect(info.charInfoMap.char_future.profession).toBe("FUTURE_CLASS");
    expect(info.corruptedCharIds.has("char_broken")).toBe(true);
    expect(info.equipmentInfoMap.eq_bad).toBeUndefined();
    expect(info.equipmentInfoMap.eq_ok?.typeIcon).toBe("EXE-Y");
  });

  it("formats gainTime in UTC+8 across Beijing midnight, year boundary, leap day, and invalid values", () => {
    expect(formatGainDate(Date.UTC(2026, 11, 25, 15, 59, 59) / 1000)).toBe(
      "2026-12-25",
    );
    expect(formatGainDate(Date.UTC(2026, 11, 25, 16, 0, 0) / 1000)).toBe(
      "2026-12-26",
    );
    expect(formatGainDate(Date.UTC(2026, 11, 25, 17, 0, 0) / 1000)).toBe(
      "2026-12-26",
    );
    expect(formatGainDate(Date.UTC(2026, 11, 25, 23, 59, 59) / 1000)).toBe(
      "2026-12-26",
    );
    expect(formatGainDate(Date.UTC(2026, 11, 26, 0, 0, 0) / 1000)).toBe(
      "2026-12-26",
    );
    expect(formatGainDate(Date.UTC(2026, 11, 31, 16, 0, 0) / 1000)).toBe(
      "2027-01-01",
    );
    expect(formatGainDate(Date.UTC(2024, 1, 29, 16, 0, 0) / 1000)).toBe(
      "2024-03-01",
    );
    expect(formatGainDate(0)).toBe("—");
    expect(formatGainDate(-1)).toBe("—");
    expect(formatGainDate(Number.NaN)).toBe("—");
    expect(formatGainDate(1e14)).toBe("—");
    expect(formatGainDate(1798218000000)).toBe("—");
  });

  it("prefers official role by default, keeps current role on re-import, and filters kept selection in order", () => {
    const bindings = [BINDING_BILI, BINDING_OFFICIAL];
    expect(resolveReimportTarget(bindings)).toEqual({
      target: BINDING_OFFICIAL,
      keptRole: false,
    });
    expect(resolveReimportTarget(bindings, BINDING_BILI.uid)).toEqual({
      target: BINDING_BILI,
      keptRole: true,
    });
    expect(resolveReimportTarget([BINDING_OFFICIAL], BINDING_BILI.uid)).toEqual(
      {
        target: BINDING_OFFICIAL,
        keptRole: false,
      },
    );

    const kept = filterKeptSelection(
      ["char_151_myrtle", "char_1028_texas2", "char_4133_logos"],
      PLAYER_2_CHARS,
      CHAR_INFOS,
    );
    expect(kept).toEqual(["char_151_myrtle", "char_4133_logos"]);
  });
});

describe("ArkSign UI", () => {
  let app: ReturnType<typeof createApp> | undefined;

  afterEach(() => {
    app?.unmount();
    app = undefined;
    document.body.innerHTML = "";
    snapdomMock.mockClear();
    toBlobMock.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function mountWidget() {
    const host = document.createElement("div");
    document.body.append(host);
    app = createApp(ArkSign);
    app.mount(host);
    await nextTick();
    return host;
  }

  function setInputValue(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function triggerSubmit(
    host: HTMLElement,
    value: string,
    formSelector = ".as-work .as-import",
  ) {
    const form = host.querySelector<HTMLFormElement>(formSelector)!;
    const input = form.querySelector<HTMLInputElement>("input")!;
    setInputValue(input, value);
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  }

  function bannerCharIds(host: HTMLElement) {
    return [...host.querySelectorAll(".charSignInner .charSignItem")].map(
      (el) => el.getAttribute("data-id"),
    );
  }

  async function submitAndWaitReady(host: HTMLElement, value: string) {
    triggerSubmit(host, value);
    await vi.waitFor(() => {
      expect(host.querySelector(".as-pick")).not.toBeNull();
      // 等待示例横幅 6 张卡片走完 TransitionGroup 离场动画，避免与后续选人断言竞态
      expect(bannerCharIds(host)).toEqual([]);
    });
  }

  it("renders sample banner and inline import form before import, and validates cred errors keeping input", async () => {
    const host = await mountWidget();

    expect(host.querySelector(".as-view__tag")?.textContent?.trim()).toBe(
      "示例",
    );
    expect(host.querySelectorAll(".charSignInner .charSignItem")).toHaveLength(
      6,
    );
    expect(host.querySelector(".as-pick")).toBeNull();
    expect(host.querySelector(".as-work .as-import")).not.toBeNull();

    const input = host.querySelector<HTMLInputElement>(
      ".as-work .as-import input",
    )!;
    const alert = host.querySelector<HTMLElement>(
      ".as-work .as-import [role='alert']",
    )!;

    // Format error keeps user input and shows alert
    triggerSubmit(host, "bad_without_comma");
    await vi.waitFor(() => {
      expect(alert.textContent?.trim()).toBe(SKLAND_ERROR_MESSAGES.format);
    });
    expect(input.value).toBe("bad_without_comma");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(alert.hidden).toBe(false);

    // Denied error
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: 10001 }, 401)),
    );
    triggerSubmit(host, "cred1,sec1");
    await vi.waitFor(() => {
      expect(alert.textContent?.trim()).toBe(SKLAND_ERROR_MESSAGES.denied);
    });
    expect(input.value).toBe("cred1,sec1");

    // Unbound error
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: 0, data: { list: [] } })),
    );
    triggerSubmit(host, "cred1,sec1");
    await vi.waitFor(() => {
      expect(alert.textContent?.trim()).toBe(SKLAND_ERROR_MESSAGES.unbound);
    });

    // Copy command & open help dialog
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    host.querySelector<HTMLButtonElement>(".as-cmd button")!.click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        "localStorage.getItem('SK_OAUTH_CRED_KEY')+','+localStorage.getItem('SK_TOKEN_CACHE_KEY')",
      );
    });

    host.querySelector<HTMLButtonElement>(".as-more")!.click();
    await nextTick();
    const helpDialog =
      host.querySelector<HTMLDialogElement>(".as-help-dialog")!;
    expect(helpDialog.hasAttribute("open")).toBe(true);
    expect(helpDialog.querySelectorAll(".as-shots figure")).toHaveLength(3);
  });

  it("imports Skland data, supports picking, filtering, sorting, keyboard reorder, and display toggles", async () => {
    stubSklandFetch([BINDING_OFFICIAL, BINDING_BILI], {
      "1001": makePlayerInfo("1001", "官服博士#1001", PLAYER_1_CHARS),
      "2002": makePlayerInfo("2002", "B服博士#2002", PLAYER_2_CHARS),
    });

    const host = await mountWidget();
    await submitAndWaitReady(host, "cred_ok,secret_ok");

    expect(host.querySelector(".as-view__tag")).toBeNull();
    expect(host.querySelector(".as-work .as-import")).toBeNull();
    expect(host.querySelector(".as-row__note")?.textContent).toBe("4 名干员");
    expect(host.querySelector(".as-scale__n")?.textContent).toBe("2×");
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 0");
    expect(host.querySelector(".as-tray__hint")?.textContent).toBe(
      "点下面的干员，加进横幅",
    );

    const makeBtn = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-work button"),
    ].find((b) => b.textContent?.includes("生成图片"))!;
    expect(makeBtn.disabled).toBe(true);

    const roleSelect =
      host.querySelector<HTMLSelectElement>(".as-work select")!;
    expect([...roleSelect.options].map((o) => o.textContent)).toEqual([
      "官服博士#1001 · 官服",
      "B服博士#2002 · B服",
    ]);

    const opNames = () =>
      [...host.querySelectorAll(".as-op__name")].map((el) =>
        el.textContent?.trim(),
      );
    const opVals = () =>
      [...host.querySelectorAll(".as-op__val")].map((el) =>
        el.textContent?.trim(),
      );
    expect(opNames()).toEqual(["缄默德克萨斯", "逻各斯", "桃金娘", "米格鲁"]);
    expect(opVals()).toEqual([
      "精二 90 级",
      "精二 80 级",
      "精二 60 级",
      "精一 55 级",
    ]);

    // Rapid back-to-back clicks keep both operators in place with ordinal badges
    const opButtons = () => [
      ...host.querySelectorAll<HTMLButtonElement>(".as-op"),
    ];
    opButtons()[2].click(); // 桃金娘
    opButtons()[0].click(); // 缄默德克萨斯
    await nextTick();

    expect(opNames()).toEqual(["缄默德克萨斯", "逻各斯", "桃金娘", "米格鲁"]);
    expect(opButtons()[2].getAttribute("aria-pressed")).toBe("true");
    expect(opButtons()[2].querySelector(".as-op__no")?.textContent).toBe("1");
    expect(opButtons()[0].querySelector(".as-op__no")?.textContent).toBe("2");
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 2");
    expect(host.querySelector(".as-tray__hint")?.textContent).toBe(
      "拖动调整顺序",
    );
    expect(makeBtn.disabled).toBe(false);
    expect(makeBtn.dataset.akTip).toMatch(/^尺寸：\d+ × 600$/);

    // Keyboard reorder in tray: ArrowLeft moves second item to index 0 and scrolls into view
    const trayOps = () => [
      ...host.querySelectorAll<HTMLButtonElement>(".as-tray__op"),
    ];
    trayOps()[1].focus();
    trayOps()[1].dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
    await nextTick();
    expect(bannerCharIds(host)).toEqual([
      "char_1028_texas2",
      "char_151_myrtle",
    ]);
    expect(opButtons()[0].querySelector(".as-op__no")?.textContent).toBe("1");
    expect(opButtons()[2].querySelector(".as-op__no")?.textContent).toBe("2");

    // Keyboard Delete removes focused item
    trayOps()[0].dispatchEvent(
      new KeyboardEvent("keydown", { key: "Delete", bubbles: true }),
    );
    await vi.waitFor(() => {
      expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 1");
      expect(bannerCharIds(host)).toEqual(["char_151_myrtle"]);
    });

    // Sort by favorPercent -> 信赖 %
    const sortSelect =
      host.querySelector<HTMLSelectElement>(".as-sort select")!;
    sortSelect.value = "favorPercent";
    sortSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await nextTick();
    expect(opVals()[0]).toBe("信赖 200%");

    // Toggle sort direction to asc
    const dirBtn = host.querySelector<HTMLButtonElement>(".as-sort button")!;
    expect(dirBtn.textContent?.trim()).toBe("降序");
    dirBtn.click();
    await nextTick();
    expect(dirBtn.textContent?.trim()).toBe("升序");
    expect(opNames()[0]).toBe("米格鲁");

    // Sort by potentialRank -> 潜能 N
    sortSelect.value = "potentialRank";
    sortSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await nextTick();
    expect(opVals()[0]).toBe("潜能 2");

    // Sort by gainTime -> YYYY-MM-DD
    sortSelect.value = "gainTime";
    sortSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await nextTick();
    expect(opVals()[0]).toBe("2020-05-01");

    // Profession filter & search highlight & empty reset
    const profButtons = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-profs button"),
    ];
    profButtons.find((b) => b.getAttribute("aria-label") === "重装")!.click();
    await nextTick();
    expect(opNames()).toEqual(["米格鲁"]);

    const searchInput = host.querySelector<HTMLInputElement>(
      ".as-filter input[type='search']",
    )!;
    setInputValue(searchInput, "格鲁");
    await nextTick();
    expect(host.querySelector(".as-op__name mark")?.textContent).toBe("格鲁");

    setInputValue(searchInput, "不存在的干员");
    await nextTick();
    expect(host.querySelector(".as-pick .ak-empty")).not.toBeNull();
    host.querySelector<HTMLButtonElement>(".as-pick .ak-empty button")!.click();
    await nextTick();
    expect(opNames()).toHaveLength(4);

    // Rarity filter: 一至三星 (value "0")
    const raritySelect = host.querySelector<HTMLSelectElement>(
      ".as-filter .as-rarity",
    )!;
    raritySelect.value = "0";
    raritySelect.dispatchEvent(new Event("change", { bubbles: true }));
    await nextTick();
    expect(opNames()).toEqual(["米格鲁"]);

    // Display chips toggle banner visibility
    const chips = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-work .ak-chip"),
    ];
    expect(chips).toHaveLength(7);
    const profChip = chips.find((c) => c.textContent?.trim() === "职业")!;
    profChip.click();
    await nextTick();
    expect(profChip.getAttribute("aria-pressed")).toBe("false");
    expect(
      host.querySelector<HTMLElement>(".charSignItem .professionIcon")!.style
        .display,
    ).toBe("none");
  });

  it("keeps role, selection order, and sign on re-import; preserves workbench atomically on malformed response or failed role switch", async () => {
    const player2Initial = makePlayerInfo(
      "2002",
      "B服博士#2002",
      PLAYER_2_CHARS,
    );
    const player2Updated = makePlayerInfo("2002", "B服博士#2002", [
      makeChar({ charId: "char_4133_logos", level: 90, evolvePhase: 2 }),
    ]);

    let phase:
      | "initial"
      | "malformed-reimport"
      | "reimport-same"
      | "reimport-gone"
      | "switch-fail" = "initial";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/game/player/binding")) {
          const list =
            phase === "reimport-gone"
              ? [BINDING_OFFICIAL]
              : [BINDING_OFFICIAL, BINDING_BILI];
          return jsonResponse({
            code: 0,
            data: {
              list: [
                {
                  appCode: "arknights",
                  appName: "明日方舟",
                  bindingList: list,
                },
              ],
            },
          });
        }
        const uid = new URL(url).searchParams.get("uid");
        if (phase === "malformed-reimport") {
          // code: 0 with status but missing chars — must not corrupt existing state
          return jsonResponse({
            code: 0,
            data: { status: { name: "坏响应", level: 1 }, charInfoMap: {} },
          });
        }
        if (phase === "switch-fail") {
          return jsonResponse({ code: 500 }, 503);
        }
        if (uid === "1001") {
          return jsonResponse({
            code: 0,
            data: makePlayerInfo("1001", "官服博士#1001", PLAYER_1_CHARS),
          });
        }
        if (uid === "2002") {
          return jsonResponse({
            code: 0,
            data: phase === "reimport-same" ? player2Updated : player2Initial,
          });
        }
        return jsonResponse({ code: 10001 }, 403);
      }),
    );

    const host = await mountWidget();
    await submitAndWaitReady(host, "cred1,sec1");

    const signInput = host.querySelector<HTMLInputElement>(
      ".as-work input[placeholder='建议不要超过两行']",
    )!;
    setInputValue(signInput, "我的自定义签名");
    await nextTick();
    expect(host.querySelector(".SignText")?.textContent?.trim()).toBe(
      "我的自定义签名",
    );

    // Manually switch to Bilibili role -> selection cleared, sign kept
    const roleSelect =
      host.querySelector<HTMLSelectElement>(".as-work select")!;
    roleSelect.value = "2002";
    roleSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => {
      expect(
        host.querySelector(".codeNameTextInner")?.textContent?.trim(),
      ).toBe("B服博士#2002");
    });
    expect(host.querySelector(".SignText")?.textContent?.trim()).toBe(
      "我的自定义签名",
    );

    // Pick both operators in order: myrtle then logos
    const ops = [...host.querySelectorAll<HTMLButtonElement>(".as-op")];
    ops.find((b) => b.textContent?.includes("桃金娘"))!.click();
    ops.find((b) => b.textContent?.includes("逻各斯"))!.click();
    await nextTick();
    expect(bannerCharIds(host)).toEqual(["char_151_myrtle", "char_4133_logos"]);

    // Malformed re-import must show readable Chinese error and preserve existing workbench atomically
    phase = "malformed-reimport";
    host.querySelector<HTMLButtonElement>(".as-again")!.click();
    await nextTick();
    triggerSubmit(host, "cred_bad,sec_bad", ".as-redo .as-import");
    await vi.waitFor(() => {
      expect(
        host.querySelector(".as-redo [role='alert']")?.textContent?.trim(),
      ).toBe(SKLAND_ERROR_MESSAGES.service);
    });
    expect(roleSelect.value).toBe("2002");
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 2");

    // Closing dialog clears credInput
    const cancelBtn = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-redo button"),
    ].find((b) => b.textContent?.trim() === "取消")!;
    cancelBtn.click();
    await nextTick();
    expect(
      host.querySelector<HTMLDialogElement>(".as-redo")?.hasAttribute("open"),
    ).toBe(false);

    // Failed manual role switch keeps current role & selection intact
    phase = "switch-fail";
    roleSelect.value = "1001";
    roleSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => {
      expect(host.querySelector(".ak-toasts")?.textContent).toContain(
        SKLAND_ERROR_MESSAGES.service,
      );
    });
    expect(host.querySelector(".codeNameTextInner")?.textContent?.trim()).toBe(
      "B服博士#2002",
    );
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 2");

    // Re-import while Bilibili role still exists (myrtle removed, logos leveled to 90)
    phase = "reimport-same";
    host.querySelector<HTMLButtonElement>(".as-again")!.click();
    await nextTick();
    expect(host.querySelector<HTMLInputElement>(".as-redo input")?.value).toBe(
      "",
    );
    triggerSubmit(host, "cred2,sec2", ".as-redo .as-import");
    await vi.waitFor(() => {
      expect(
        host.querySelector<HTMLDialogElement>(".as-redo")?.hasAttribute("open"),
      ).toBe(false);
      // 等待被移除的桃金娘走完 TransitionGroup 离场，再断言保留干员与练度
      expect(bannerCharIds(host)).toEqual(["char_4133_logos"]);
    });
    expect(roleSelect.value).toBe("2002");
    expect(host.querySelector(".SignText")?.textContent?.trim()).toBe(
      "我的自定义签名",
    );
    expect(host.querySelector(".charSignItem .level")?.textContent).toContain(
      "90",
    );
    expect(host.querySelector(".ak-toasts")?.textContent).toContain(
      "练度已更新，保留了 1 名已选干员",
    );

    // Re-import when current role disappears -> falls back to official & clears selection
    phase = "reimport-gone";
    host.querySelector<HTMLButtonElement>(".as-again")!.click();
    await nextTick();
    triggerSubmit(host, "cred3,sec3", ".as-redo .as-import");
    await vi.waitFor(() => {
      expect(roleSelect.value).toBe("1001");
    });
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 0");
    expect(host.querySelector(".SignText")?.textContent?.trim()).toBe(
      "我的自定义签名",
    );
    expect(host.querySelector(".ak-toasts")?.textContent).toContain(
      "已更新，共 4 名干员",
    );
  });

  it("locks controls during capture, removes tooltip while loading, reads real PNG IHDR dimensions, and downloads/copies cleanly", async () => {
    stubSklandFetch([BINDING_OFFICIAL, BINDING_BILI], {
      "1001": makePlayerInfo("1001", "官服博士#1001", PLAYER_1_CHARS),
      "2002": makePlayerInfo("2002", "B服博士#2002", PLAYER_2_CHARS),
    });

    let resolveBlob!: (b: Blob) => void;
    toBlobMock.mockImplementation(
      () =>
        new Promise<Blob>((resolve) => {
          resolveBlob = resolve;
        }),
    );

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-png");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    const writeMock = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { write: writeMock },
    });
    class FakeClipboardItem {
      readonly items: Record<string, Blob>;
      constructor(items: Record<string, Blob>) {
        this.items = items;
      }
    }
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);

    const host = await mountWidget();
    await submitAndWaitReady(host, "cred1,sec1");

    // Pick 1 operator and set clarity to 3x
    host.querySelector<HTMLButtonElement>(".as-op")!.click();
    const slider = host.querySelector<HTMLInputElement>(".ak-slider")!;
    slider.value = "3";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    expect(host.querySelector(".as-scale__n")?.textContent).toBe("3×");

    const bannerEl = host.querySelector<HTMLElement>(".charSignInner")!;
    const finishSpy = vi.fn();
    bannerEl.getAnimations = vi.fn(
      () => [{ finish: finishSpy }] as unknown as Animation[],
    );

    const makeBtn = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-work button"),
    ].find((b) => b.textContent?.includes("生成图片"))!;
    makeBtn.click();

    // While generating: animations flushed, controls locked, tooltip removed so spinner renders
    await vi.waitFor(() => {
      expect(snapdomMock).toHaveBeenCalledTimes(1);
    });
    expect(finishSpy).toHaveBeenCalledTimes(1);
    expect(makeBtn.dataset.akTip).toBeUndefined();
    expect(
      host.querySelector<HTMLSelectElement>(".as-work select")!.disabled,
    ).toBe(true);
    expect(host.querySelector<HTMLButtonElement>(".as-again")!.disabled).toBe(
      true,
    );
    expect(slider.disabled).toBe(true);
    expect(host.querySelector<HTMLButtonElement>(".as-op")!.disabled).toBe(
      true,
    );
    expect(
      host.querySelector<HTMLButtonElement>(".as-work .ak-chip")!.disabled,
    ).toBe(true);

    expect(snapdomMock).toHaveBeenCalledWith(
      bannerEl,
      expect.objectContaining({ scale: 3, dpr: 1 }),
    );
    expect(toBlobMock).toHaveBeenCalledWith({ format: "png", dpr: 1 });

    // Resolve with real PNG IHDR (1350 x 900)
    resolveBlob(makePngBlob(1350, 900));

    const resultDialog = [
      ...host.querySelectorAll<HTMLDialogElement>("dialog"),
    ].find((d) => d.textContent?.includes("图片已生成"))!;
    await vi.waitFor(() => {
      expect(resultDialog.hasAttribute("open")).toBe(true);
    });

    expect(
      resultDialog.querySelector<HTMLImageElement>(".as-result__img")?.src,
    ).toBe("blob:mock-png");
    expect(resultDialog.querySelector(".as-result__note")?.textContent).toBe(
      "尺寸：1350 × 900",
    );

    // Copy image (inline feedback only, no occluded external toast)
    const copyImgBtn = [
      ...resultDialog.querySelectorAll<HTMLButtonElement>("button"),
    ].find((b) => b.textContent?.includes("复制图片"))!;
    copyImgBtn.click();
    await vi.waitFor(() => {
      expect(copyImgBtn.textContent?.trim()).toBe("已复制");
    });
    expect(writeMock).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".ak-toasts")?.textContent?.trim()).toBe("");

    // Download PNG triggers anchor click with expected filename
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const createdLinks: HTMLAnchorElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const el = origCreate(tag);
      if (tag === "a") createdLinks.push(el as HTMLAnchorElement);
      return el;
    }) as typeof document.createElement);

    const downloadBtn = [
      ...resultDialog.querySelectorAll<HTMLButtonElement>("button"),
    ].find((b) => b.textContent?.includes("下载 PNG"))!;
    downloadBtn.click();
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(createdLinks[0]?.download).toBe("arksign-官服博士#1001.png");
    expect(createdLinks[0]?.href).toBe("blob:mock-png");

    // Clipboard failure resets button and shows inline footer alert without external toast
    writeMock.mockRejectedValueOnce(new Error("blocked"));
    copyImgBtn.click();
    await vi.waitFor(() => {
      expect(
        resultDialog.querySelector(".ak-dialog__foot [role='alert']")
          ?.textContent,
      ).toContain("没能复制图片");
    });
    expect(copyImgBtn.textContent?.trim()).toBe("复制图片");
    expect(host.querySelector(".ak-toasts")?.textContent?.trim()).toBe("");
  });

  it("enforces 2 columns across narrow widths (< 640px), handles tray remove/clear, sign overflow, and avatar fallback", async () => {
    stubSklandFetch([BINDING_OFFICIAL], {
      "1001": makePlayerInfo(
        "1001",
        "官服博士#1001",
        [
          ...PLAYER_1_CHARS,
          makeChar({
            charId: "char_4064_mlynar",
            skinId: "char_4064_mlynar@epoque#28",
            level: 80,
            evolvePhase: 2,
          }),
        ],
        {
          ...CHAR_INFOS,
          char_4064_mlynar: {
            id: "char_4064_mlynar",
            name: "玛恩纳",
            rarity: 5,
            profession: "WARRIOR",
          },
        },
      ),
    });

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async () => {
          throw new Error("denied");
        }),
      },
    });
    const selectAllChildren = vi.fn();
    vi.spyOn(window, "getSelection").mockReturnValue({
      selectAllChildren,
    } as unknown as Selection);

    const host = await mountWidget();
    const asRoot = host.querySelector<HTMLElement>(".as")!;
    // 550px is < 640px (previously produced 3 cols); must now enforce 2 cols
    Object.defineProperty(asRoot, "clientWidth", {
      configurable: true,
      get: () => 550,
    });
    window.dispatchEvent(new Event("resize"));
    await nextTick();

    // Clipboard fallback shows inline alert next to command without external toast
    host.querySelector<HTMLButtonElement>(".as-cmd button")!.click();
    await vi.waitFor(() => {
      expect(selectAllChildren).toHaveBeenCalledTimes(1);
    });
    const cmdAlert = host.querySelector<HTMLElement>(".as-cmd__msg")!;
    expect(cmdAlert.hidden).toBe(false);
    expect(cmdAlert.textContent).toContain("命令已选中，请手动复制");
    expect(host.querySelector(".ak-toasts")?.textContent?.trim()).toBe("");

    await submitAndWaitReady(host, "cred1,sec1");
    expect(asRoot.classList.contains("as--narrow")).toBe(true);
    expect(asRoot.style.getPropertyValue("--as-cols")).toBe("2");

    // Default outfit avatar falls back to media once, then hides on second error;
    // @ skin avatar hides immediately without falling back to default outfit
    const texasImg = host.querySelector<HTMLImageElement>(
      '.as-list li[data-id="char_1028_texas2"] .as-op__avatar > img',
    )!;
    texasImg.dispatchEvent(new Event("error"));
    expect(decodeURI(texasImg.src)).toContain("头像_缄默德克萨斯_2.png");
    expect(texasImg.style.visibility).toBe("");
    texasImg.dispatchEvent(new Event("error"));
    expect(texasImg.style.visibility).toBe("hidden");

    const mlynarImg = host.querySelector<HTMLImageElement>(
      '.as-list li[data-id="char_4064_mlynar"] .as-op__avatar > img',
    )!;
    mlynarImg.dispatchEvent(new Event("error"));
    expect(mlynarImg.style.visibility).toBe("hidden");

    // Pick 2, remove 1 via tray X, clear remaining via 清空
    const ops = [...host.querySelectorAll<HTMLButtonElement>(".as-op")];
    ops[0].click();
    ops[1].click();
    await nextTick();
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 2");

    host.querySelector<HTMLButtonElement>(".as-tray__x")!.click();
    await nextTick();
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 1");

    const clearBtn = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-tray button"),
    ].find((b) => b.textContent?.trim() === "清空")!;
    clearBtn.click();
    await nextTick();
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 0");

    // Sign overflow detection (offsetTop + offsetHeight > 300)
    const signTextEl = host.querySelector<HTMLElement>(".SignText")!;
    Object.defineProperty(signTextEl, "offsetTop", {
      configurable: true,
      get: () => 260,
    });
    Object.defineProperty(signTextEl, "offsetHeight", {
      configurable: true,
      get: () => 60,
    });
    const signInput = host.querySelector<HTMLInputElement>(
      ".as-work input[placeholder='建议不要超过两行']",
    )!;
    setInputValue(signInput, "非常长的签名内容导致超出了横幅下边缘");
    await vi.waitFor(() => {
      expect(
        host.querySelector(".as-work .ak-help.is-over")?.textContent?.trim(),
      ).toBe("太长了，横幅上显示不全");
    });
  });

  it("ignores stale re-import response when dialog is canceled mid-request", async () => {
    let resolveBinding!: (resp: Response) => void;
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/game/player/binding")) {
          calls++;
          if (calls === 1) {
            return Promise.resolve(
              jsonResponse({
                code: 0,
                data: {
                  list: [
                    {
                      appCode: "arknights",
                      appName: "明日方舟",
                      bindingList: [BINDING_OFFICIAL],
                    },
                  ],
                },
              }),
            );
          }
          return new Promise<Response>((resolve) => {
            resolveBinding = resolve;
          });
        }
        return Promise.resolve(
          jsonResponse({
            code: 0,
            data: makePlayerInfo("1001", "官服博士#1001", PLAYER_1_CHARS),
          }),
        );
      }),
    );

    const host = await mountWidget();
    await submitAndWaitReady(host, "cred1,sec1");
    host.querySelector<HTMLButtonElement>(".as-op")!.click();
    await nextTick();

    // Open re-import dialog and start submitting
    host.querySelector<HTMLButtonElement>(".as-again")!.click();
    await nextTick();
    triggerSubmit(host, "cred2,sec2", ".as-redo .as-import");
    await vi.waitFor(() => {
      expect(resolveBinding).toBeTypeOf("function");
    });

    // Cancel while request is still in-flight
    const cancelBtn = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-redo button"),
    ].find((b) => b.textContent?.trim() === "取消")!;
    cancelBtn.click();
    await nextTick();

    // Resolve stale binding with different role — must be ignored
    resolveBinding(
      jsonResponse({
        code: 0,
        data: {
          list: [
            {
              appCode: "arknights",
              appName: "明日方舟",
              bindingList: [BINDING_BILI],
            },
          ],
        },
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    await nextTick();

    expect(host.querySelector(".codeNameTextInner")?.textContent?.trim()).toBe(
      "官服博士#1001",
    );
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 1");
  });

  it("gives inline copy feedback inside re-import dialog without external toasts and resets stale states", async () => {
    stubSklandFetch([BINDING_OFFICIAL], {
      "1001": makePlayerInfo("1001", "官服博士#1001", PLAYER_1_CHARS),
    });

    let rejectDeferred!: (err: Error) => void;
    const writeText = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("denied"))
      .mockImplementationOnce(
        () =>
          new Promise<void>((_, reject) => {
            rejectDeferred = reject;
          }),
      );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const selectAllChildren = vi.fn();
    vi.spyOn(window, "getSelection").mockReturnValue({
      selectAllChildren,
    } as unknown as Selection);

    const host = await mountWidget();
    await submitAndWaitReady(host, "cred1,sec1");

    // Open re-import dialog
    host.querySelector<HTMLButtonElement>(".as-again")!.click();
    await nextTick();
    const redoDialog = host.querySelector<HTMLDialogElement>(".as-redo")!;
    const copyBtn =
      redoDialog.querySelector<HTMLButtonElement>(".as-cmd button")!;

    // 1. Success: button changes to 已复制, sr-only status announces, no external toast
    copyBtn.click();
    await vi.waitFor(() => {
      expect(copyBtn.textContent?.trim()).toBe("已复制");
    });
    expect(
      redoDialog.querySelector("[role='status']")?.textContent?.trim(),
    ).toBe("命令已复制");
    expect(host.querySelector(".ak-toasts")?.textContent?.trim()).toBe("");

    // 2. Immediate failure within 2s: resets 已复制, selects command, shows inline alert, no external toast
    copyBtn.click();
    await vi.waitFor(() => {
      const msg = redoDialog.querySelector<HTMLElement>(".as-cmd__msg")!;
      expect(msg.hidden).toBe(false);
      expect(msg.textContent).toContain("命令已选中，请手动复制");
    });
    expect(copyBtn.textContent?.trim()).toBe("复制命令");
    expect(selectAllChildren).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".ak-toasts")?.textContent?.trim()).toBe("");

    // 3. Close dialog while a clipboard request is in flight: late rejection does nothing
    copyBtn.click();
    await vi.waitFor(() => {
      expect(rejectDeferred).toBeTypeOf("function");
    });
    const cancelBtn = [
      ...redoDialog.querySelectorAll<HTMLButtonElement>("button"),
    ].find((b) => b.textContent?.trim() === "取消")!;
    cancelBtn.click();
    await nextTick();

    rejectDeferred(new Error("late failure"));
    await new Promise((r) => setTimeout(r, 20));
    await nextTick();
    expect(host.querySelector(".ak-toasts")?.textContent?.trim()).toBe("");
  });

  it("blocks export and selection mutations while switching role so another role's empty banner is never captured", async () => {
    let resolveRoleB!: (resp: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/game/player/binding")) {
          return Promise.resolve(
            jsonResponse({
              code: 0,
              data: {
                list: [
                  {
                    appCode: "arknights",
                    appName: "明日方舟",
                    bindingList: [BINDING_OFFICIAL, BINDING_BILI],
                  },
                ],
              },
            }),
          );
        }
        if (url.includes("uid=1001")) {
          return Promise.resolve(
            jsonResponse({
              code: 0,
              data: makePlayerInfo("1001", "官服博士#1001", PLAYER_1_CHARS),
            }),
          );
        }
        if (url.includes("uid=2002")) {
          return new Promise<Response>((resolve) => {
            resolveRoleB = resolve;
          });
        }
        throw new Error(`unexpected fetch: ${url}`);
      }),
    );

    const host = await mountWidget();
    await submitAndWaitReady(host, "cred1,sec1");

    // Pick 3 operators on Role A
    const ops = [...host.querySelectorAll<HTMLButtonElement>(".as-op")];
    ops[0].click();
    ops[1].click();
    ops[2].click();
    await nextTick();
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 3");

    // Switch to Role B (deferred)
    const roleSelect =
      host.querySelector<HTMLSelectElement>(".as-work select")!;
    roleSelect.value = "2002";
    roleSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => {
      expect(resolveRoleB).toBeTypeOf("function");
    });
    await nextTick();

    // Generate button, operator picker, and banner drag must all be locked while switching
    const makeBtn = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-work button"),
    ].find((b) => b.textContent?.includes("生成图片"))!;
    expect(makeBtn.disabled).toBe(true);
    expect(makeBtn.dataset.akTip).toBeUndefined();
    expect(host.querySelector<HTMLButtonElement>(".as-op")!.disabled).toBe(
      true,
    );
    expect(
      host
        .querySelector<HTMLElement>(".charSignInner")!
        .classList.contains("is-draggable"),
    ).toBe(false);

    // Attempting to generate or mutate selection while switching must be ignored
    makeBtn.click();
    ops[3].click();
    await nextTick();
    expect(snapdomMock).not.toHaveBeenCalled();
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 3");

    // Resolve Role B -> switches cleanly to B with empty selection and never invoked snapdom
    resolveRoleB(
      jsonResponse({
        code: 0,
        data: makePlayerInfo("2002", "B服博士#2002", PLAYER_2_CHARS),
      }),
    );
    await vi.waitFor(() => {
      expect(
        host.querySelector(".codeNameTextInner")?.textContent?.trim(),
      ).toBe("B服博士#2002");
    });
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 0");
    expect(snapdomMock).not.toHaveBeenCalled();
  });

  it("protects workbench from corrupted selected charInfo on re-import, while falling back cleanly for bad equip typeIcon and unknown professions", async () => {
    let playerInfoPayload: unknown = makePlayerInfo(
      "1001",
      "官服博士#1001",
      PLAYER_1_CHARS,
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/game/player/binding")) {
          return jsonResponse({
            code: 0,
            data: {
              list: [
                {
                  appCode: "arknights",
                  appName: "明日方舟",
                  bindingList: [BINDING_OFFICIAL],
                },
              ],
            },
          });
        }
        return jsonResponse({ code: 0, data: playerInfoPayload });
      }),
    );

    const host = await mountWidget();
    await submitAndWaitReady(host, "cred1,sec1");

    // Select 3 operators (including texas2 with equip)
    const ops = [...host.querySelectorAll<HTMLButtonElement>(".as-op")];
    ops[0].click();
    ops[1].click();
    ops[2].click();
    await nextTick();
    expect(host.querySelectorAll(".charSignItem")).toHaveLength(3);

    // 1. Selected operator missing profession -> rejected, workbench intact
    playerInfoPayload = {
      ...makePlayerInfo("1001", "坏数据博士", PLAYER_1_CHARS),
      charInfoMap: {
        ...CHAR_INFOS,
        char_1028_texas2: {
          id: "char_1028_texas2",
          name: "缄默德克萨斯",
          rarity: 5,
        },
      },
    };
    host.querySelector<HTMLButtonElement>(".as-again")!.click();
    await nextTick();
    triggerSubmit(host, "cred_bad1,sec_bad1", ".as-redo .as-import");
    await vi.waitFor(() => {
      expect(
        host.querySelector(".as-redo .as-row__msg")?.textContent?.trim(),
      ).toBe(SKLAND_ERROR_MESSAGES.service);
    });
    expect(host.querySelector(".codeNameTextInner")?.textContent?.trim()).toBe(
      "官服博士#1001",
    );
    expect(host.querySelectorAll(".charSignItem")).toHaveLength(3);
    expect(host.querySelector(".ak-toasts")?.textContent?.trim()).toBe("");

    // 2. Non-empty chars with empty charInfoMap -> rejected, workbench intact
    playerInfoPayload = makePlayerInfo(
      "1001",
      "空映射博士",
      PLAYER_1_CHARS,
      {},
    );
    triggerSubmit(host, "cred_bad2,sec_bad2", ".as-redo .as-import");
    await vi.waitFor(() => {
      expect(
        host.querySelector(".as-redo .as-row__msg")?.textContent?.trim(),
      ).toBe(SKLAND_ERROR_MESSAGES.service);
    });
    expect(host.querySelectorAll(".charSignItem")).toHaveLength(3);

    // 3. Same role suddenly returns empty chars -> rejected, workbench intact
    playerInfoPayload = makePlayerInfo("1001", "空名单博士", [], CHAR_INFOS);
    triggerSubmit(host, "cred_bad3,sec_bad3", ".as-redo .as-import");
    await vi.waitFor(() => {
      expect(
        host.querySelector(".as-redo .as-row__msg")?.textContent?.trim(),
      ).toBe(SKLAND_ERROR_MESSAGES.service);
    });
    expect(host.querySelectorAll(".charSignItem")).toHaveLength(3);

    // 4. Corrupted equip (missing typeIcon) + new operator with unknown profession -> succeeds cleanly
    const futureChar = makeChar({
      charId: "char_9999_future",
      level: 50,
      evolvePhase: 2,
    });
    playerInfoPayload = {
      status: {
        uid: "1001",
        name: "官服博士#1001",
        level: 120,
        avatar: { type: "ICON", id: "avatar_def_01" },
      },
      chars: [...PLAYER_1_CHARS, futureChar],
      charInfoMap: {
        ...CHAR_INFOS,
        char_9999_future: {
          id: "char_9999_future",
          name: "新职业干员",
          rarity: 5,
          profession: "FUTURE_CLASS",
        },
      },
      equipmentInfoMap: {
        uniequip_002_texas2: { id: "uniequip_002_texas2" }, // missing typeIcon
      },
    };
    triggerSubmit(host, "cred_ok2,sec_ok2", ".as-redo .as-import");
    await vi.waitFor(() => {
      expect(host.querySelector(".ak-toasts")?.textContent).toContain(
        "练度已更新，保留了 3 名已选干员",
      );
    });
    expect(host.querySelectorAll(".charSignItem")).toHaveLength(3);
    const texasEquipImg = host.querySelector<HTMLImageElement>(
      '.charSignItem[data-id="char_1028_texas2"] .equipIcon img',
    )!;
    expect(texasEquipImg.src).toContain("skill_icon_none.png");

    // Unknown profession operator renders cleanly without broken badge or crash
    const futureRow = host.querySelector<HTMLElement>(
      '.as-list li[data-id="char_9999_future"]',
    )!;
    expect(futureRow.querySelector(".as-op__name")?.textContent?.trim()).toBe(
      "新职业干员",
    );
    expect(futureRow.querySelector(".as-op__prof")).toBeNull();
    futureRow.querySelector<HTMLButtonElement>(".as-op")!.click();
    await nextTick();
    expect(host.querySelectorAll(".charSignItem")).toHaveLength(4);
    expect(
      host.querySelector(
        '.charSignItem[data-id="char_9999_future"] .professionIcon',
      ),
    ).toBeNull();
  });

  it("formats gainTime in UTC+8 across Beijing midnight and keeps invalid timestamps at the end", async () => {
    const tBeforeMidnight = Date.UTC(2026, 11, 25, 15, 59, 59) / 1000; // 2026-12-25 23:59:59 CST
    const tAfterMidnight = Date.UTC(2026, 11, 25, 17, 0, 0) / 1000; // 2026-12-26 01:00:00 CST
    stubSklandFetch([BINDING_OFFICIAL], {
      "1001": makePlayerInfo("1001", "官服博士#1001", [
        makeChar({
          charId: "char_1028_texas2",
          gainTime: tAfterMidnight,
        }),
        makeChar({
          charId: "char_4133_logos",
          gainTime: tBeforeMidnight,
        }),
        makeChar({
          charId: "char_151_myrtle",
          gainTime: 1e14, // invalid out-of-range
        }),
      ]),
    });

    const host = await mountWidget();
    await submitAndWaitReady(host, "cred1,sec1");

    const sortSelect =
      host.querySelector<HTMLSelectElement>(".as-sort select")!;
    sortSelect.value = "gainTime";
    sortSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await nextTick();

    const readRows = () =>
      [...host.querySelectorAll<HTMLLIElement>(".as-list li")].map((li) => ({
        id: li.dataset.id,
        val: li.querySelector(".as-op__val")?.textContent?.trim(),
      }));

    // Descending: 2026-12-26 -> 2026-12-25 -> invalid (—)
    expect(readRows()).toEqual([
      { id: "char_1028_texas2", val: "2026-12-26" },
      { id: "char_4133_logos", val: "2026-12-25" },
      { id: "char_151_myrtle", val: "—" },
    ]);

    // Ascending: 2026-12-25 -> 2026-12-26 -> invalid (— still at end)
    host.querySelector<HTMLButtonElement>(".as-sort button")!.click();
    await nextTick();
    expect(readRows()).toEqual([
      { id: "char_4133_logos", val: "2026-12-25" },
      { id: "char_1028_texas2", val: "2026-12-26" },
      { id: "char_151_myrtle", val: "—" },
    ]);
  });
});
