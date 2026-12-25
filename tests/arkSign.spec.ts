import { createApp, nextTick } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import ArkSign from "@/widgets/ArkSign/index.vue";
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

async function flush() {
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 10));
    await nextTick();
  }
}

describe("ArkSign skland helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("parses valid credentials with optional quotes/whitespace and rejects malformed inputs", () => {
    expect(parseCred("  'abc123 , def456'  ")).toEqual({
      cred: "abc123",
      secret: "def456",
    });
    expect(parseCred('"credA,secretB"')).toEqual({
      cred: "credA",
      secret: "secretB",
    });

    for (const bad of ["", "no_comma", ",only_secret", "only_cred,", "a,b,c"]) {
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

  it("maps Skland API failures to denied / unbound / network error codes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: 10001 }, 401)),
    );
    await expect(getPlayerBinding("", "sec", "cred")).rejects.toMatchObject({
      code: "denied",
      message: SKLAND_ERROR_MESSAGES.denied,
    });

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
    await flush();
    return host;
  }

  function setInputValue(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  async function submitCred(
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
    await flush();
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

    // Format error keeps user input and shows alert
    await submitCred(host, "bad_without_comma");
    const input = host.querySelector<HTMLInputElement>(
      ".as-work .as-import input",
    )!;
    const alert = host.querySelector<HTMLElement>(
      ".as-work .as-import [role='alert']",
    )!;
    expect(input.value).toBe("bad_without_comma");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(alert.hidden).toBe(false);
    expect(alert.textContent?.trim()).toBe(SKLAND_ERROR_MESSAGES.format);

    // Denied error
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: 10001 }, 401)),
    );
    await submitCred(host, "cred1,sec1");
    expect(input.value).toBe("cred1,sec1");
    expect(alert.textContent?.trim()).toBe(SKLAND_ERROR_MESSAGES.denied);

    // Unbound error
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: 0, data: { list: [] } })),
    );
    await submitCred(host, "cred1,sec1");
    expect(alert.textContent?.trim()).toBe(SKLAND_ERROR_MESSAGES.unbound);

    // Copy command & open help dialog
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const copyBtn = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-cmd button"),
    ][0];
    copyBtn.click();
    await flush();
    expect(writeText).toHaveBeenCalledWith(
      "localStorage.getItem('SK_OAUTH_CRED_KEY')+','+localStorage.getItem('SK_TOKEN_CACHE_KEY')",
    );

    const helpBtn = host.querySelector<HTMLButtonElement>(".as-more")!;
    helpBtn.click();
    await flush();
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
    await submitCred(host, "cred_ok,secret_ok");

    // Workbench ready, sample tag gone, default scale 2x, 0 picked
    expect(host.querySelector(".as-view__tag")).toBeNull();
    expect(host.querySelector(".as-work .as-import")).toBeNull();
    expect(host.querySelector(".as-pick")).not.toBeNull();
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

    // Role select options format
    const roleSelect =
      host.querySelector<HTMLSelectElement>(".as-work select")!;
    expect([...roleSelect.options].map((o) => o.textContent)).toEqual([
      "官服博士#1001 · 官服",
      "B服博士#2002 · B服",
    ]);

    // Default order: level desc (texas2 E2 90, logos E2 80, myrtle E2 60, beagle E1 55)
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

    // Click two operators: they stay in place with ordinal badges 1 & 2
    const opButtons = () => [
      ...host.querySelectorAll<HTMLButtonElement>(".as-op"),
    ];
    opButtons()[2].click(); // 桃金娘
    opButtons()[0].click(); // 缄默德克萨斯
    await flush();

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

    // Keyboard reorder in tray: ArrowLeft moves second item (缄默德克萨斯) to index 0
    const trayOps = () => [
      ...host.querySelectorAll<HTMLButtonElement>(".as-tray__op"),
    ];
    trayOps()[1].focus();
    trayOps()[1].dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
    await flush();
    expect(
      [...host.querySelectorAll(".charSignInner .charSignItem")].map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual(["char_1028_texas2", "char_151_myrtle"]);
    expect(opButtons()[0].querySelector(".as-op__no")?.textContent).toBe("1");
    expect(opButtons()[2].querySelector(".as-op__no")?.textContent).toBe("2");

    // Keyboard Delete removes focused item
    trayOps()[0].dispatchEvent(
      new KeyboardEvent("keydown", { key: "Delete", bubbles: true }),
    );
    await flush();
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 1");
    expect(
      [...host.querySelectorAll(".charSignInner .charSignItem")].map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual(["char_151_myrtle"]);

    // Sort by favorPercent -> reading updates to 信赖 %
    const sortSelect =
      host.querySelector<HTMLSelectElement>(".as-sort select")!;
    sortSelect.value = "favorPercent";
    sortSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(opVals()[0]).toBe("信赖 200%");

    // Toggle sort direction to asc
    const dirBtn = host.querySelector<HTMLButtonElement>(".as-sort button")!;
    expect(dirBtn.textContent?.trim()).toBe("降序");
    dirBtn.click();
    await flush();
    expect(dirBtn.textContent?.trim()).toBe("升序");
    expect(opNames()[0]).toBe("米格鲁");

    // Sort by potentialRank -> reading updates to 潜能 N
    sortSelect.value = "potentialRank";
    sortSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(opVals()[0]).toBe("潜能 2"); // logos potentialRank=1 -> 潜能 2

    // Sort by gainTime -> reading updates to YYYY-MM-DD
    sortSelect.value = "gainTime";
    sortSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(opVals()[0]).toBe("2020-05-01");

    // Profession filter & search highlight & empty reset
    const profButtons = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-profs button"),
    ];
    const tankBtn = profButtons.find(
      (b) => b.getAttribute("aria-label") === "重装",
    )!;
    tankBtn.click();
    await flush();
    expect(opNames()).toEqual(["米格鲁"]);

    const searchInput = host.querySelector<HTMLInputElement>(
      ".as-filter input[type='search']",
    )!;
    setInputValue(searchInput, "格鲁");
    await flush();
    expect(host.querySelector(".as-op__name mark")?.textContent).toBe("格鲁");

    // Unmatched search -> empty state + reset
    setInputValue(searchInput, "不存在的干员");
    await flush();
    expect(host.querySelector(".as-pick .ak-empty")).not.toBeNull();
    host.querySelector<HTMLButtonElement>(".as-pick .ak-empty button")!.click();
    await flush();
    expect(opNames()).toHaveLength(4);

    // Rarity filter: 一至三星 (value "0")
    const raritySelect = host.querySelector<HTMLSelectElement>(
      ".as-filter .as-rarity",
    )!;
    raritySelect.value = "0";
    raritySelect.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(opNames()).toEqual(["米格鲁"]);

    // Display chips toggle banner visibility
    const chips = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-work .ak-chip"),
    ];
    expect(chips).toHaveLength(7);
    const profChip = chips.find((c) => c.textContent?.trim() === "职业")!;
    profChip.click();
    await flush();
    expect(profChip.getAttribute("aria-pressed")).toBe("false");
    const profIcon = host.querySelector<HTMLElement>(
      ".charSignItem .professionIcon",
    )!;
    expect(profIcon.style.display).toBe("none");
  });

  it("keeps role, selection order, and custom sign on re-import; clears when switching role or when role disappears", async () => {
    const player2Initial = makePlayerInfo(
      "2002",
      "B服博士#2002",
      PLAYER_2_CHARS,
    );
    const player2Updated = makePlayerInfo("2002", "B服博士#2002", [
      makeChar({ charId: "char_4133_logos", level: 90, evolvePhase: 2 }),
    ]);

    let phase: "initial" | "reimport-same" | "reimport-gone" = "initial";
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
    await submitCred(host, "cred1,sec1");

    // Edit custom sign
    const signInput = host.querySelector<HTMLInputElement>(
      ".as-work input[placeholder='建议不要超过两行']",
    )!;
    setInputValue(signInput, "我的自定义签名");
    await flush();
    expect(host.querySelector(".SignText")?.textContent?.trim()).toBe(
      "我的自定义签名",
    );

    // Manually switch to Bilibili role -> selection cleared, sign kept
    const roleSelect =
      host.querySelector<HTMLSelectElement>(".as-work select")!;
    roleSelect.value = "2002";
    roleSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(host.querySelector(".codeNameTextInner")?.textContent?.trim()).toBe(
      "B服博士#2002",
    );
    expect(host.querySelector(".SignText")?.textContent?.trim()).toBe(
      "我的自定义签名",
    );

    // Pick both operators in order: myrtle then logos
    const ops = [...host.querySelectorAll<HTMLButtonElement>(".as-op")];
    const myrtleBtn = ops.find((b) => b.textContent?.includes("桃金娘"))!;
    const logosBtn = ops.find((b) => b.textContent?.includes("逻各斯"))!;
    myrtleBtn.click();
    logosBtn.click();
    await flush();
    expect(
      [...host.querySelectorAll(".charSignInner .charSignItem")].map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual(["char_151_myrtle", "char_4133_logos"]);

    // Re-import while Bilibili role still exists (myrtle removed in updated data, logos leveled to 90)
    phase = "reimport-same";
    host.querySelector<HTMLButtonElement>(".as-again")!.click();
    await flush();
    expect(
      host.querySelector<HTMLDialogElement>(".as-redo")?.hasAttribute("open"),
    ).toBe(true);
    await submitCred(host, "cred2,sec2", ".as-redo .as-import");

    // Stayed on Bilibili role, kept logos (updated to 90), dropped missing myrtle, kept sign
    expect(
      host.querySelector<HTMLDialogElement>(".as-redo")?.hasAttribute("open"),
    ).toBe(false);
    expect(roleSelect.value).toBe("2002");
    expect(host.querySelector(".SignText")?.textContent?.trim()).toBe(
      "我的自定义签名",
    );
    expect(
      [...host.querySelectorAll(".charSignInner .charSignItem")].map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual(["char_4133_logos"]);
    expect(host.querySelector(".charSignItem .level")?.textContent).toContain(
      "90",
    );
    expect(host.querySelector(".ak-toasts")?.textContent).toContain(
      "练度已更新，保留了 1 名已选干员",
    );

    // Re-import when current role (2002) is no longer bound -> falls back to default (1001) & clears selection
    phase = "reimport-gone";
    host.querySelector<HTMLButtonElement>(".as-again")!.click();
    await flush();
    await submitCred(host, "cred3,sec3", ".as-redo .as-import");
    expect(roleSelect.value).toBe("1001");
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 0");
    expect(host.querySelector(".SignText")?.textContent?.trim()).toBe(
      "我的自定义签名",
    );
    expect(host.querySelector(".ak-toasts")?.textContent).toContain(
      "已更新，共 4 名干员",
    );
  });

  it("captures .charSignInner with dpr: 1 and supports copying and downloading PNG in result dialog", async () => {
    stubSklandFetch([BINDING_OFFICIAL], {
      "1001": makePlayerInfo("1001", "官服博士#1001", PLAYER_1_CHARS),
    });

    const pngBlob = new Blob(["fake-png"], { type: "image/png" });
    toBlobMock.mockResolvedValue(pngBlob);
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
    await submitCred(host, "cred1,sec1");

    // Pick 1 operator and set clarity to 3x
    host.querySelector<HTMLButtonElement>(".as-op")!.click();
    const slider = host.querySelector<HTMLInputElement>(".ak-slider")!;
    slider.value = "3";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(host.querySelector(".as-scale__n")?.textContent).toBe("3×");

    // Click generate image
    const makeBtn = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-work button"),
    ].find((b) => b.textContent?.includes("生成图片"))!;
    makeBtn.click();
    await flush();

    const bannerEl = host.querySelector(".charSignInner");
    expect(snapdomMock).toHaveBeenCalledWith(bannerEl, { scale: 3, dpr: 1 });
    expect(toBlobMock).toHaveBeenCalledWith({ format: "png", dpr: 1 });

    // Result dialog opened with PNG preview and copy/download actions
    const dialogs = [...host.querySelectorAll<HTMLDialogElement>("dialog")];
    const resultDialog = dialogs.find((d) =>
      d.textContent?.includes("图片已生成"),
    )!;
    expect(resultDialog.hasAttribute("open")).toBe(true);
    expect(
      resultDialog.querySelector<HTMLImageElement>(".as-result__img")?.src,
    ).toBe("blob:mock-png");
    expect(
      resultDialog.querySelector(".as-result__note")?.textContent,
    ).toContain("× 900");

    const copyImgBtn = [
      ...resultDialog.querySelectorAll<HTMLButtonElement>("button"),
    ].find((b) => b.textContent?.includes("复制图片"))!;
    copyImgBtn.click();
    await flush();
    expect(writeMock).toHaveBeenCalledTimes(1);
    expect(copyImgBtn.textContent?.trim()).toBe("已复制");
  });

  it("handles narrow layout width, tray remove/clear, sign overflow warning, and clipboard fallback", async () => {
    stubSklandFetch([BINDING_OFFICIAL], {
      "1001": makePlayerInfo("1001", "官服博士#1001", PLAYER_1_CHARS),
    });

    // Clipboard failure fallback selects the command text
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
    Object.defineProperty(asRoot, "clientWidth", {
      configurable: true,
      get: () => 375,
    });
    window.dispatchEvent(new Event("resize"));
    await flush();

    // Clipboard fallback
    host.querySelector<HTMLButtonElement>(".as-cmd button")!.click();
    await flush();
    expect(selectAllChildren).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".ak-toasts")?.textContent).toContain(
      "没能复制，命令已选中，请手动复制",
    );

    // Import and verify narrow class & cols = 2
    await submitCred(host, "cred1,sec1");
    expect(asRoot.classList.contains("as--narrow")).toBe(true);
    expect(asRoot.style.getPropertyValue("--as-cols")).toBe("2");

    // Pick 2, remove 1 via tray X, clear remaining via 清空
    const ops = [...host.querySelectorAll<HTMLButtonElement>(".as-op")];
    ops[0].click();
    ops[1].click();
    await flush();
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 2");

    host.querySelector<HTMLButtonElement>(".as-tray__x")!.click();
    await flush();
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 1");

    const clearBtn = [
      ...host.querySelectorAll<HTMLButtonElement>(".as-tray button"),
    ].find((b) => b.textContent?.trim() === "清空")!;
    clearBtn.click();
    await flush();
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
    await flush();
    const signHelp = host.querySelector<HTMLElement>(
      ".as-work .ak-help.is-over",
    );
    expect(signHelp?.textContent?.trim()).toBe("太长了，横幅上显示不全");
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
    await submitCred(host, "cred1,sec1");
    host.querySelector<HTMLButtonElement>(".as-op")!.click();
    await flush();

    // Open re-import dialog and start submitting
    host.querySelector<HTMLButtonElement>(".as-again")!.click();
    await flush();
    const redoForm = host.querySelector<HTMLFormElement>(
      ".as-redo .as-import",
    )!;
    const redoInput = redoForm.querySelector<HTMLInputElement>("input")!;
    setInputValue(redoInput, "cred2,sec2");
    redoForm.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await flush();

    // Cancel while request is still in-flight
    const cancelBtn = [
      ...redoForm.querySelectorAll<HTMLButtonElement>("button"),
    ].find((b) => b.textContent?.trim() === "取消")!;
    cancelBtn.click();
    await flush();

    // Resolve stale binding with different role — should be ignored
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
    await flush();

    expect(host.querySelector(".codeNameTextInner")?.textContent?.trim()).toBe(
      "官服博士#1001",
    );
    expect(host.querySelector(".as-tray__n")?.textContent).toBe("已选 1");
  });
});
