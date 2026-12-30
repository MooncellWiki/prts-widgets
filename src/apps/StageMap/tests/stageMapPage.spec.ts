import { defineComponent, h, type App } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import StageMapPage from "@/apps/StageMap/Page.vue";
import {
  EXAMPLE_STAGE_QUERY,
  parseStageMapParams,
} from "@/apps/StageMap/data/stage";
import type { LevelData } from "@/apps/StageMap/model/level";
import { mountPageApp } from "@/hosts/page/mountPageApp";

const { loadStageMapLevelMock, fetchStageMapExtrasMock } = vi.hoisted(() => ({
  loadStageMapLevelMock: vi.fn(),
  fetchStageMapExtrasMock: vi.fn(),
}));

vi.mock("@/apps/StageMap/data/stage", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/apps/StageMap/data/stage")>();
  return {
    ...actual,
    loadStageMapLevel: loadStageMapLevelMock,
    fetchStageMapExtras: fetchStageMapExtrasMock,
  };
});

vi.mock("@/apps/StageMap/App.vue", () => ({
  default: defineComponent({
    props: {
      level: Object,
      levelId: String,
      stageId: String,
      mapPreviewId: String,
      enemyDb: Object,
      enemyPrefabs: Object,
      tileInfo: Object,
      trapInfo: Object,
    },
    setup: (props) => () =>
      h("div", {
        class: "stage-map-stub",
        "data-has-level": String(props.level !== null),
        "data-level-id": props.levelId ?? "",
        "data-stage-id": props.stageId ?? "",
        "data-map-preview-id": props.mapPreviewId ?? "",
        "data-has-extras": String(Boolean(props.enemyDb)),
      }),
  }),
}));

let app: App | undefined;
let host: HTMLElement | undefined;

function mount(query: string) {
  window.history.replaceState(null, "", `/pages/StageMap.html${query}`);
  host = document.createElement("div");
  host.id = "root";
  document.body.append(host);
  app = mountPageApp(StageMapPage);
}

afterEach(() => {
  app?.unmount();
  app = undefined;
  host?.remove();
  host = undefined;
  vi.clearAllMocks();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.className = "";
  document.title = "";
});

describe("parseStageMapParams", () => {
  it.each([
    [
      "levelId=Obt/Main/level_main_01-07&stageId=main_01-07&theme=dark",
      {
        levelId: "Obt/Main/level_main_01-07",
        stageId: "main_01-07",
        theme: "dark",
      },
    ],
    [
      "levelId=%20Obt/Main/level_main_01-07%20&theme=light",
      {
        levelId: "Obt/Main/level_main_01-07",
        stageId: "",
        theme: "light",
      },
    ],
    [
      "stageId=main_01-07%23f%23&theme=auto",
      {
        levelId: "",
        stageId: "main_01-07#f#",
        theme: undefined,
      },
    ],
    [
      "",
      {
        levelId: "",
        stageId: "",
        theme: undefined,
      },
    ],
  ])("parses %s", (query, expected) => {
    expect(parseStageMapParams(new URLSearchParams(query))).toEqual(expected);
  });
});

describe("StageMap standalone page", () => {
  it("shows a missing-parameter prompt and example link without fetching", () => {
    mount("");

    expect(host!.querySelector('[role="alert"]')?.textContent).toContain(
      "levelId",
    );
    expect(host!.querySelector("a")?.getAttribute("href")).toBe(
      EXAMPLE_STAGE_QUERY,
    );
    expect(loadStageMapLevelMock).not.toHaveBeenCalled();
    expect(fetchStageMapExtrasMock).not.toHaveBeenCalled();
    expect(host!.querySelectorAll(".stage-map-stub")).toHaveLength(0);
  });

  it("shows loading state, fetches level and extras, then mounts StageMap", async () => {
    let resolveLevel!: (value: {
      level: LevelData | null;
      mapPreviewId?: string;
    }) => void;
    loadStageMapLevelMock.mockReturnValue(
      new Promise((resolve) => {
        resolveLevel = resolve;
      }),
    );
    const extras = {
      enemyDb: Promise.resolve({ enemies: [] }),
      enemyPrefabs: Promise.resolve({}),
      tileInfo: Promise.resolve({}),
      trapInfo: Promise.resolve({}),
    };
    fetchStageMapExtrasMock.mockReturnValue(extras);

    mount("?levelId=Obt/Main/level_main_01-07&stageId=main_01-07");

    expect(host!.querySelector('[role="status"]')?.textContent).toContain(
      "正在加载",
    );
    expect(loadStageMapLevelMock).toHaveBeenCalledExactlyOnceWith(
      "Obt/Main/level_main_01-07",
    );
    expect(fetchStageMapExtrasMock).toHaveBeenCalledTimes(1);
    expect(document.title).toBe("main_01-07 · 关卡地图 · PRTS");

    resolveLevel({
      level: { mapData: { map: [[0]], tiles: [] } } as unknown as LevelData,
      mapPreviewId: "preview_01-07",
    });

    await vi.waitFor(() =>
      expect(
        host!.querySelector(".stage-map-stub")?.getAttribute("data-has-level"),
      ).toBe("true"),
    );
    const stub = host!.querySelector(".stage-map-stub")!;
    expect(stub.getAttribute("data-level-id")).toBe(
      "Obt/Main/level_main_01-07",
    );
    expect(stub.getAttribute("data-stage-id")).toBe("main_01-07");
    expect(stub.getAttribute("data-map-preview-id")).toBe("preview_01-07");
    expect(stub.getAttribute("data-has-extras")).toBe("true");
  });

  it("mounts StageMap preview fallback directly when only stageId is provided", () => {
    mount("?stageId=main_01-07");

    expect(loadStageMapLevelMock).not.toHaveBeenCalled();
    expect(fetchStageMapExtrasMock).not.toHaveBeenCalled();
    const stub = host!.querySelector(".stage-map-stub");
    expect(stub?.getAttribute("data-has-level")).toBe("false");
    expect(stub?.getAttribute("data-stage-id")).toBe("main_01-07");
    expect(stub?.getAttribute("data-has-extras")).toBe("false");
  });

  it.each([
    ["dark", "skin-theme-clientpref-night"],
    ["light", "skin-theme-clientpref-day"],
  ])("applies explicit theme=%s query parameter", async (theme, className) => {
    mount(`?stageId=main_01-07&theme=${theme}`);

    expect(document.documentElement.dataset.theme).toBe(theme);
    await vi.waitFor(() =>
      expect(document.documentElement.className).toBe(className),
    );
  });

  it("renders unexpected load failures as an alert with an example link", async () => {
    loadStageMapLevelMock.mockRejectedValue(new Error("network down"));
    fetchStageMapExtrasMock.mockReturnValue({
      enemyDb: Promise.resolve({ enemies: [] }),
      enemyPrefabs: Promise.resolve({}),
      tileInfo: Promise.resolve({}),
      trapInfo: Promise.resolve({}),
    });

    mount("?levelId=Obt/Main/level_main_01-07");

    await vi.waitFor(() =>
      expect(host!.querySelector('[role="alert"]')?.textContent).toContain(
        "network down",
      ),
    );
    expect(host!.querySelector("a")?.getAttribute("href")).toBe(
      EXAMPLE_STAGE_QUERY,
    );
  });
});
