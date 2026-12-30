import {
  createApp,
  defineComponent,
  h,
  nextTick,
  ref,
  type App,
  type Component,
} from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import StageMap from "@/apps/StageMap/App.vue";
import type { BoardRoute } from "@/apps/StageMap/model/board";
import { Board, type MapData } from "@/apps/StageMap/model/level";
import type { PreviewMarker } from "@/apps/StageMap/state/replay";
import MapBoard from "@/apps/StageMap/ui/MapBoard.vue";

import level0107 from "./fixtures/level_main_01-07.json";

let app: App;
const host = document.createElement("div");
function mount(component: Component, props: Record<string, unknown> = {}) {
  document.body.append(host);
  app = createApp(component, props);
  app.mount(host);
}
afterEach(() => {
  app.unmount();
  host.remove();
});

function mountStage(level = level0107) {
  // 不需要为装置名称发请求；其余使用上游 1-7 样例和真实 store。
  mount(StageMap, { level: { ...level, predefines: null } });
  const label = [...host.querySelectorAll("label")].find((el) =>
    el.textContent.includes("敌人 / 光标预览"),
  )!;
  return label.querySelector<HTMLInputElement>('[role="switch"]')!;
}

const shapeGroup = '[role="radiogroup"][aria-label="路线形状"]';
function shapeRadio(name: string) {
  const radios = host.querySelectorAll<HTMLButtonElement>(
    `.sm-replay ${shapeGroup} [role="radio"]`,
  );
  return [...radios].find((b) => b.textContent.trim() === name)!;
}
function playbackButton() {
  return [
    ...host.querySelectorAll<HTMLButtonElement>(".sm-replay button"),
  ].find((b) => ["播放", "暂停"].includes(b.textContent.trim()))!;
}
function speedSelect() {
  return [
    ...host.querySelectorAll<HTMLSelectElement>(".sm-replay select"),
  ].find((s) => s.closest("label")?.textContent.includes("播放速度"))!;
}

describe("敌人 / 光标预览", () => {
  it("预览开关始终在前，退出回放后恢复右侧的全部路线选择", async () => {
    const preview = mountStage();
    const switches = () =>
      host.querySelectorAll<HTMLInputElement>('.sm-bar input[role="switch"]');
    expect(switches()[0]).toBe(preview);
    expect(switches()[1].closest("label")?.textContent).toContain(
      "显示全部路线",
    );
    switches()[1].click();
    await nextTick();
    preview.click();
    await nextTick();
    expect(switches()).toHaveLength(1);
    expect(switches()[0]).toBe(preview);
    preview.click();
    await nextTick();
    expect(switches()[0]).toBe(preview);
    expect(switches()[1].checked).toBe(true);
  });

  it("默认保留静态地图和表；开启后按秒提交并显示敌人，关闭后恢复原图层", async () => {
    const toggle = mountStage();
    const board = host.querySelector(".sm-board")!;
    const viewBox = board.getAttribute("viewBox");
    const table = host.querySelector(".sm-spawns")!;
    expect(toggle.checked).toBe(false);
    expect(host.querySelector(".sm-replay")).toBeNull();
    expect(board.querySelector(".sm-markers")).toBeNull();
    expect(board.classList.contains("sm-board--replay")).toBe(false);

    toggle.click();
    await nextTick();
    expect(board.classList.contains("sm-board--replay")).toBe(true);
    const panel = host.querySelector(".sm-map .sm-replay")!;
    expect(panel.querySelector(".sm-replay__note")).toBeNull();
    const help = panel.querySelector<HTMLDetailsElement>(".sm-replay__help")!;
    expect(help.open).toBe(false);
    expect(help.textContent).toContain("无阻挡路线预估");
    expect(help.textContent).toContain("已计入敌人基础移速属性符文");
    const cost = panel.querySelector(".sm-replay__cost")!;
    expect(cost.textContent.trim()).toBe("10");
    const input = panel.querySelector<HTMLInputElement>(
      'input[type="number"]',
    )!;
    const slider = panel.querySelector<HTMLInputElement>(
      'input[type="range"]',
    )!;
    input.value = "7.25";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(slider.valueAsNumber).toBe(0);
    // 走浏览器的表单提交路径（与在秒数框内按回车相同），而非派发绑定到特定按键的事件。
    input.form!.requestSubmit(panel.querySelector('button[type="submit"]')!);
    await nextTick();
    expect(slider.valueAsNumber).toBe(218);
    expect(cost.textContent.trim()).toBe("17");
    expect(cost.querySelector(".sm-cost-fill")).not.toBeNull();
    const dot = board.querySelector(".sm-marker--enemy circle")!;
    const y = dot.getAttribute("cy");
    const views = [
      ...host.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    ];
    views.find((b) => b.textContent.trim() === "俯视")!.click();
    await nextTick();
    expect(dot.getAttribute("cy")).not.toBe(y);
    expect(board.classList.contains("sm-board--flat")).toBe(true);
    views.find((b) => b.textContent.trim() === "立体")!.click();
    await nextTick();
    expect(dot.getAttribute("cy")).toBe(y);
    slider.value = slider.max;
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    expect(cost.textContent.trim()).toBe("99");
    expect(cost.querySelector(".sm-cost-max")).not.toBeNull();
    slider.value = "45";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    expect(slider.getAttribute("aria-valuetext")).toBe("1.50 秒 · F45");
    expect(cost.textContent.trim()).toBe("11");
    expect(cost.querySelector(".sm-cost-max")).toBeNull();
    // 焦点停留在费用区域时，拖动进度条应实时刷新浮层文案
    cost.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await nextTick();
    expect(host.querySelector(".sm-tip")?.textContent).toContain("11 / 99");
    slider.value = "300";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.waitFor(() =>
      expect(host.querySelector(".sm-tip")?.textContent).toContain("20 / 99"),
    );
    cost.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await nextTick();
    expect(board.getAttribute("viewBox")).toBe(viewBox);

    toggle.click();
    await nextTick();
    expect(board.classList.contains("sm-board--replay")).toBe(false);
    expect(board.querySelector(".sm-markers")).toBeNull();
    expect(host.querySelector(".sm-replay")).toBeNull();
    expect(host.querySelector(".sm-spawns")).toBe(table);
    expect(board.querySelectorAll(".sm-route--active")).toHaveLength(1);
  });

  it("提供五档倍速，播放 / 暂停与重新打开的面板都读取 store 状态", async () => {
    const toggle = mountStage();
    toggle.click();
    await nextTick();
    const select = speedSelect();
    expect([...select.options].map((o) => Number(o.value))).toEqual([
      0.5, 1, 2, 4, 5,
    ]);
    select.value = "5";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    const play = playbackButton();
    play.click();
    await nextTick();
    expect(play.textContent.trim()).toBe("暂停");
    play.click();
    await nextTick();
    expect(play.textContent.trim()).toBe("播放");
    toggle.click();
    await nextTick();
    toggle.click();
    await nextTick();
    expect(speedSelect().value).toBe("5");
  });

  it("F108 切换路线形状只改底线，切回模拟轨迹恢复原线", async () => {
    const toggle = mountStage();
    expect(host.querySelector(shapeGroup)).toBeNull();
    toggle.click();
    await nextTick();
    expect(shapeRadio("模拟轨迹")?.getAttribute("aria-checked")).toBe("true");
    expect(shapeRadio("示意路线")?.getAttribute("aria-checked")).toBe("false");

    const progress = () =>
      host.querySelector<HTMLInputElement>('.sm-replay input[type="range"]')!;
    const slider = progress();
    slider.value = "108";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    const speed = speedSelect();
    speed.value = "4";
    speed.dispatchEvent(new Event("change", { bubbles: true }));
    await nextTick();

    const board = host.querySelector(".sm-board")!;
    const linePoints = () =>
      [...board.querySelectorAll(".sm-route__line")].map((line) =>
        line.getAttribute("points"),
      );
    const replayState = () => ({
      frame: progress().valueAsNumber,
      range: [progress().min, progress().max],
      clock: host.querySelector(".sm-replay__clock")!.textContent.trim(),
      speed: speedSelect().value,
      button: playbackButton().textContent.trim(),
      cursors: [...board.querySelectorAll(".sm-marker--cursor")].map((c) => ({
        position: c.querySelector("[transform]")!.getAttribute("transform"),
        tail: c.querySelector(".sm-marker__tail")?.getAttribute("points"),
        dim: c.classList.contains("is-dim"),
      })),
      highlights: [
        ...board.querySelectorAll(".sm-route--active .sm-route__start"),
      ].map((start) => [start.getAttribute("x"), start.getAttribute("y")]),
    });
    const before = replayState();
    expect(before).toMatchObject({ frame: 108, speed: "4", button: "播放" });
    expect(before.cursors).toHaveLength(2);
    expect(before.highlights.length).toBeGreaterThan(0);
    const original = linePoints();
    expect(original.some(Boolean)).toBe(true);

    shapeRadio("示意路线").click();
    await nextTick();
    expect(shapeRadio("示意路线").getAttribute("aria-checked")).toBe("true");
    expect(shapeRadio("模拟轨迹").getAttribute("aria-checked")).toBe("false");
    // 至少有一条新的折线；仅重排或隐藏原来的线不算换形状。
    expect(linePoints().some((p) => p && !original.includes(p))).toBe(true);
    expect(replayState()).toEqual(before);

    shapeRadio("模拟轨迹").click();
    await nextTick();
    expect(shapeRadio("模拟轨迹").getAttribute("aria-checked")).toBe("true");
    expect(shapeRadio("示意路线").getAttribute("aria-checked")).toBe("false");
    expect(linePoints()).toEqual(original);
    expect(replayState()).toEqual(before);
  });

  it("预告期间两种画法都沿光标自身轨迹高亮，预告结束后恢复偏移轨迹", async () => {
    const level = structuredClone(level0107);
    level.routes[1].spawnOffset = { x: 0, y: 0.3 };
    mountStage(level).click();
    await nextTick();
    const slider = host.querySelector<HTMLInputElement>(".sm-replay__slider")!;
    const seek = async (frame: number) => {
      slider.value = String(frame);
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      await nextTick();
    };
    const path = () =>
      host
        .querySelector(".sm-route--active .sm-route__line")
        ?.getAttribute("points");
    await seek(108);
    const announced = path();
    expect(announced?.split(" ").length).toBeGreaterThan(2);
    expect(host.querySelectorAll(".sm-routes--dim")).toHaveLength(1);
    expect(
      host.querySelectorAll(".sm-routes--dim .sm-route--dim").length,
    ).toBeGreaterThan(1);
    expect(host.querySelector(".sm-routes--dim .sm-route__shadow")).toBeNull();
    expect(host.querySelector(".sm-routes--dim .sm-route--active")).toBeNull();
    shapeRadio("示意路线").click();
    await nextTick();
    expect(path()).toBe(announced);
    await seek(200);
    expect(path()?.split(" ").length).toBeGreaterThan(2);
    expect(path()).not.toBe(announced);
    await seek(108);
    expect(path()).toBe(announced);
    const labels = [...host.querySelectorAll(".sm-axis text")].map((e) =>
      e.textContent.trim(),
    );
    expect(labels).toEqual([
      ...Array.from({ length: 7 }, (_, i) => String(i)),
      ...Array.from({ length: 11 }, (_, i) => String(i)),
    ]);
    expect(host.querySelector('.sm-tile[data-tip^="(0, 0)"]')).not.toBeNull();
  });

  it("播放中切到示意路线不会暂停", async () => {
    mountStage().click();
    await nextTick();
    playbackButton().click();
    await nextTick();
    expect(playbackButton().textContent.trim()).toBe("暂停");
    shapeRadio("示意路线").click();
    await nextTick();
    expect(shapeRadio("示意路线").getAttribute("aria-checked")).toBe("true");
    expect(playbackButton().textContent.trim()).toBe("暂停");
  });

  it("停驻点在线上显示空心环，回放时红弧随帧缩短并在离开后恢复实心点", async () => {
    const level = structuredClone(level0107);
    const route = level.routes[1];
    // 随机出生偏移使模拟轨迹和静态示意路线的起点不同。
    Object.assign(level, { randomSeed: 1055433261 });
    Object.assign(route, { spawnRandomRange: { x: 0.15, y: 0.15 } });
    route.checkpoints!.unshift({
      ...route.checkpoints![0],
      type: "WAIT_FOR_SECONDS",
      time: 3,
    });
    const toggle = mountStage(level);
    const planned = host.querySelector(".sm-stop")!;
    expect(planned.getAttribute("data-tip")).toBe("停留 3 秒");
    expect(planned.getAttribute("fill")).toBe("none");
    expect(planned.querySelector("rect")).toBeNull();
    expect(planned.querySelector(".sm-stop__seconds")?.textContent).toBe("3s");
    expect(planned.querySelector(".sm-stop__ring")).not.toBeNull();
    const plannedCenter = planned.getAttribute("transform")!.split(" scale")[0];
    const center = () =>
      host
        .querySelector(".sm-wait")
        ?.getAttribute("transform")
        ?.split(" scale")[0];
    toggle.click();
    await nextTick();
    const slider = host.querySelector<HTMLInputElement>(".sm-replay__slider")!;
    const ring = () => host.querySelector(".sm-wait__arc");
    async function seek(frame: number) {
      slider.value = String(frame);
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      await nextTick();
    }
    await seek(108);
    expect(host.querySelector(".sm-stop")).toBeNull();
    expect(ring()).toBeNull();
    await seek(186);
    expect(ring()?.getAttribute("stroke-dashoffset")).toBe("0");
    expect(host.querySelector(".sm-marker--enemy > circle")).toBeNull();
    expect(host.querySelector(".sm-wait")?.getAttribute("fill")).toBe("none");
    expect(ring()?.getAttribute("transform")).toBe("rotate(-90)");
    expect(host.querySelector(".sm-wait text")?.textContent).toBe("3s");
    const sampledCenter = center();
    expect(sampledCenter).not.toBe(plannedCenter);
    const start = host
      .querySelector(".sm-route--active .sm-route__line")!
      .getAttribute("points")!
      .split(" ")[0];
    const [x, y] = sampledCenter!.slice(10, -1).split(" ").map(Number);
    expect(`${x.toFixed(1)},${y.toFixed(1)}`).toBe(start);
    await seek(231);
    expect(host.querySelector(".sm-wait text")?.textContent).toBe("1.5s");
    expect(ring()?.getAttribute("stroke-dashoffset")).toBe("50");
    shapeRadio("示意路线").click();
    await nextTick();
    expect(ring()?.getAttribute("stroke-dashoffset")).toBe("50");
    expect(host.querySelector(".sm-stop")).toBeNull();
    expect(center()).toBe(plannedCenter);
    shapeRadio("模拟轨迹").click();
    await nextTick();
    expect(center()).toBe(sampledCenter);
    await seek(275);
    expect(host.querySelector(".sm-wait text")?.textContent).toBe("0.1s");
    await seek(276);
    expect(ring()).toBeNull();
    expect(host.querySelector(".sm-marker--enemy > circle")).not.toBeNull();
    await seek(186);
    expect(ring()?.getAttribute("stroke-dashoffset")).toBe("0");
    toggle.click();
    await nextTick();
    expect(ring()).toBeNull();
    expect(host.querySelector(".sm-stop")).not.toBeNull();
  });

  it("近邻停驻环等比例收小，远处的环保持原尺寸，环心不偏移", () => {
    const board = new Board(level0107.mapData as MapData);
    const markers: PreviewMarker[] = [0, 0.55, 3].map((x) => ({
      id: String(x),
      kind: "enemy",
      label: "敌人",
      pos: { x, y: 0 },
      fly: false,
      trail: [],
      active: true,
      wait: { remaining: 60, total: 90 },
    }));
    mount(MapBoard, { board, routes: [], tokens: [], markers, mode: "flat" });
    const rings = [...host.querySelectorAll(".sm-wait")].map((el) =>
      el.getAttribute("transform")!,
    );
    expect(rings[0]).toMatch(/^translate\(20 .*scale\(0\./);
    expect(rings[1]).toMatch(/^translate\(42 .*scale\(0\./);
    expect(rings[2]).toMatch(/^translate\(140 .*scale\(1\)$/);
  });

  it("装置使用圆形裁剪，缺图时保留分类图标和计划激活标识", async () => {
    const board = new Board(level0107.mapData as MapData);
    mount(MapBoard, {
      board,
      routes: [],
      mode: "flat",
      tokens: [
        {
          pos: { row: 3, col: 3 },
          kind: "chest",
          name: "宝箱",
          icon: "/test-chest.png",
          hidden: true,
        },
      ],
    });
    const device = host.querySelector(".sm-token .sm-device")!;
    expect(device.querySelector("rect")).toBeNull();
    expect(
      device.querySelector(".sm-device__rim")?.getAttribute("stroke-dasharray"),
    ).toBe("3 2");
    const img = device.querySelector("image")!;
    expect(img.getAttribute("clip-path")).toBe(
      `url(#${device.querySelector("clipPath")!.id})`,
    );
    img.dispatchEvent(new Event("load"));
    await nextTick();
    expect(img.getAttribute("opacity")).toBe("1");
    img.dispatchEvent(new Event("error"));
    await nextTick();
    expect(img.getAttribute("opacity")).toBe("0");
    expect(device.querySelector("path")).not.toBeNull();
  });

  it.each(["flat", "persp"] as const)(
    "%s：高台上的敌人和飞行光标短尾与各自的路线投影重合",
    (mode) => {
      const board = new Board({
        map: [[0, 1]],
        tiles: [
          {
            tileKey: "tile_road",
            heightType: "LOWLAND",
            buildableType: "MELEE",
            passableMask: "ALL",
          },
          {
            tileKey: "tile_wall",
            heightType: "HIGHLAND",
            buildableType: "RANGED",
            passableMask: "FLY_ONLY",
          },
        ],
      });
      const start = { x: 0, y: 0 },
        end = { x: 0.8, y: 0 };
      const trail = [start, end];
      const routes: BoardRoute[] = (["WALK", "FLY"] as const).map((motion) => ({
        path: {
          motion,
          start,
          end,
          patrol: false,
          stops: [],
          legs: [{ kind: motion === "FLY" ? "fly" : "walk", points: trail }],
        },
        state: "active",
      }));
      const markers: PreviewMarker[] = [
        {
          id: "e",
          kind: "enemy",
          label: "敌人",
          pos: end,
          fly: false,
          active: true,
          trail: [],
        },
        {
          id: "c",
          kind: "cursor",
          label: "光标",
          pos: end,
          fly: true,
          active: false,
          trail,
        },
      ];
      mount(MapBoard, { board, routes, tokens: [], markers, mode });
      const dot = host.querySelector(".sm-marker--enemy circle")!;
      const tip = ["cx", "cy"]
        .map((k) => Number(dot.getAttribute(k)).toFixed(1))
        .join(",");
      expect(tip).toBe(
        host
          .querySelector(".sm-route--walk .sm-route__line")!
          .getAttribute("points")!
          .split(" ")
          .at(-1),
      );
      expect(
        host
          .querySelector(".sm-marker--cursor.is-flying .sm-marker__tail")
          ?.getAttribute("points"),
      ).toBe(
        host
          .querySelector(".sm-route--fly .sm-route__line")!
          .getAttribute("points"),
      );
      expect(host.querySelector(".sm-stops")).toBeNull();
    },
  );
});

it("选择器支持同名多段同时指定，全部选空后仍能更改组合", async () => {
  const wave = level0107.waves[0];
  const action = wave.fragments
    .flatMap((f) => f.actions)
    .find((a) => a.actionType === "SPAWN")!;
  const fragment = (key: string, routeIndex: number) => ({
    preDelay: 0,
    actions: ["", key, "disabled"].map((id, i) => ({
      ...action,
      key: id,
      routeIndex,
      count: 1,
      preDelay: 0,
      randomSpawnGroupKey: "g1",
      weight: i === 2 ? 0 : 1,
    })),
  });
  mount(StageMap, {
    level: {
      ...level0107,
      predefines: null,
      branches: null,
      runes: null,
      waves: [
        {
          ...wave,
          fragments: [fragment("one", 1), fragment("two", 2)],
        },
      ],
    },
  });
  const buttons = [
    ...host.querySelectorAll<HTMLButtonElement>(
      '[aria-label="出兵设置"] [role="radio"]',
    ),
  ];
  buttons[1].click();
  await nextTick();
  const selects = [
    ...host.querySelectorAll<HTMLSelectElement>(".sm-choices select"),
  ];
  expect(selects.map((el) => el.getAttribute("aria-label"))).toEqual([
    "第 1 波第 1 段 · g1",
    "第 1 波第 2 段 · g1",
  ]);
  expect(selects[0].options[3].disabled).toBe(true);
  expect(selects[0].options[1].textContent).toContain("不出怪 · 50%");
  const choose = async (i: number, value: string) => {
    selects[i].value = value;
    selects[i].dispatchEvent(new Event("change", { bubbles: true }));
    await nextTick();
  };
  await choose(0, "0");
  await choose(1, "0");
  expect(host.querySelector(".sm-spawns")).toBeNull();
  expect(host.querySelector(".sm-summary")?.textContent).toContain(
    "本次敌人 0",
  );
  await choose(0, "1");
  await choose(1, "1");
  buttons[0].click();
  await nextTick();
  expect(
    [...host.querySelectorAll(".sm-row .sm-enemy__name")].map(
      (el) => el.textContent,
    ),
  ).toEqual(["one", "two"]);
  expect(host.querySelector(".sm-row.is-selected")?.textContent).toContain(
    "two",
  );
  buttons[1].click();
  await nextTick();
  const reset = [
    ...host.querySelectorAll<HTMLButtonElement>(".sm-choices button"),
  ].find((el) => el.textContent.includes("全部自动"))!;
  reset.click();
  await nextTick();
  expect(selects.map((el) => el.value)).toEqual(["-1", "-1"]);
});

it("同坐标连续停驻点聚合为一个环，不叠字；DeviceGlyph 切换为无图再切回同图会重置 loaded", async () => {
  const board = new Board(level0107.mapData as MapData);
  const routes: BoardRoute[] = [
    {
      state: "active",
      path: {
        motion: "WALK",
        start: { x: 1, y: 1 },
        end: { x: 3, y: 1 },
        patrol: false,
        legs: [
          {
            kind: "walk",
            points: [
              { x: 1, y: 1 },
              { x: 3, y: 1 },
            ],
          },
        ],
        stops: [
          { at: { x: 2, y: 1 }, type: "WAIT_FOR_SECONDS", time: 5 },
          { at: { x: 2, y: 1 }, type: "WAIT_FOR_SECONDS", time: 7 },
        ],
      },
    },
  ];
  const tokens = ref([
    {
      id: "0",
      pos: { row: 3, col: 3 },
      kind: "chest" as const,
      name: "宝箱",
      icon: "/a.png" as string | undefined,
      hidden: false,
    },
  ]);
  const Wrapper = defineComponent({
    setup: () => () =>
      h(MapBoard, {
        board,
        routes,
        tokens: tokens.value,
        mode: "flat",
      }),
  });
  mount(Wrapper);
  const stops = host.querySelectorAll(".sm-stop");
  expect(stops).toHaveLength(1);
  expect(stops[0].querySelector(".sm-stop__seconds")?.textContent).toBe("5+7s");
  expect(stops[0].getAttribute("data-tip")).toBe("停留 5 秒；停留 7 秒");

  const img1 = host.querySelector(".sm-device image")!;
  img1.dispatchEvent(new Event("load"));
  await nextTick();
  expect(img1.getAttribute("opacity")).toBe("1");
  tokens.value = [{ ...tokens.value[0], icon: "/b.png" }];
  await nextTick();
  const imgB = host.querySelector(".sm-device image")!;
  expect(imgB.getAttribute("opacity")).toBe("0");
  // 已卸载的旧图晚到 load/error 不得影响当前图状态
  img1.dispatchEvent(new Event("load"));
  await nextTick();
  expect(imgB.getAttribute("opacity")).toBe("0");
  imgB.dispatchEvent(new Event("load"));
  await nextTick();
  expect(imgB.getAttribute("opacity")).toBe("1");
  img1.dispatchEvent(new Event("error"));
  await nextTick();
  expect(imgB.getAttribute("opacity")).toBe("1");

  tokens.value = [{ ...tokens.value[0], icon: undefined }];
  await nextTick();
  expect(host.querySelector(".sm-device image")).toBeNull();
  tokens.value = [{ ...tokens.value[0], icon: "/b.png" }];
  await nextTick();
  const img2 = host.querySelector(".sm-device image")!;
  expect(img2.getAttribute("opacity")).toBe("0");
  expect(host.querySelector(".sm-device path")).not.toBeNull();
  app.unmount();

  // 回放中同坐标多只停驻敌人聚合为一个倒计时环，优先高亮 / 剩余最短者，避免文字叠字
  mount(MapBoard, {
    board,
    routes: [],
    tokens: [],
    mode: "flat",
    markers: [
      {
        id: "0",
        kind: "enemy",
        label: "敌人A",
        pos: { x: 2, y: 1 },
        fly: false,
        trail: [],
        active: false,
        wait: { remaining: 60, total: 150 },
      },
      {
        id: "1",
        kind: "enemy",
        label: "敌人B",
        pos: { x: 2, y: 1 },
        fly: false,
        trail: [],
        active: true,
        wait: { remaining: 120, total: 150 },
      },
      {
        id: "2",
        kind: "enemy",
        label: "敌人C",
        pos: { x: 2, y: 1 },
        fly: false,
        trail: [],
        active: true,
        wait: { remaining: 90, total: 150 },
      },
    ],
  });
  const waitRings = host.querySelectorAll(".sm-wait");
  expect(waitRings).toHaveLength(1);
  expect(waitRings[0].querySelector("text")?.textContent).toBe("3s×3");
  expect(waitRings[0].querySelector("title")?.textContent).toBe(
    "敌人C · 停驻剩余 3.00 秒；敌人B · 停驻剩余 4.00 秒；敌人A · 停驻剩余 2.00 秒",
  );
});

it("出兵表头像失败不串行到新敌人，空选项带包不显示随包未保留，仅落位符文显示敌人而非本次敌人", async () => {
  const wave = level0107.waves[0];
  const action = wave.fragments
    .flatMap((f) => f.actions)
    .find((a) => a.actionType === "SPAWN")!;
  mount(StageMap, {
    level: {
      ...level0107,
      predefines: null,
      branches: null,
      runes: null,
      waves: [
        {
          ...wave,
          fragments: [
            {
              preDelay: 0,
              actions: [
                {
                  ...action,
                  key: "enemy_fail",
                  routeIndex: 1,
                  count: 1,
                  preDelay: 0,
                  randomSpawnGroupKey: "g1",
                  randomSpawnGroupPackKey: "p1",
                  weight: 1,
                },
                {
                  ...action,
                  key: "",
                  actionType: "EMPTY",
                  routeIndex: 1,
                  count: 1,
                  preDelay: 0,
                  randomSpawnGroupKey: "g1",
                  randomSpawnGroupPackKey: "p2",
                  weight: 1,
                },
                {
                  ...action,
                  key: "enemy_ok",
                  routeIndex: 1,
                  count: 1,
                  preDelay: 0,
                  randomSpawnGroupKey: "g1",
                  randomSpawnGroupPackKey: null,
                  weight: 1,
                },
              ],
            },
          ],
        },
      ],
    },
  });
  // 模拟第一个敌人头像加载失败
  const buttons = [
    ...host.querySelectorAll<HTMLButtonElement>(
      '[aria-label="出兵设置"] [role="radio"]',
    ),
  ];
  buttons[1].click();
  await nextTick();
  const select = host.querySelector<HTMLSelectElement>(".sm-choices select")!;
  // 选中第 1 项 enemy_fail
  select.value = "0";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await nextTick();
  buttons[0].click();
  await nextTick();
  const imgFail = host.querySelector<HTMLImageElement>(".sm-enemy__icon")!;
  imgFail.dispatchEvent(new Event("error"));
  await nextTick();
  expect(imgFail.style.visibility).toBe("hidden");
  // 直接切到 enemy_ok（不经过空选项，表格持续挂载）：图片节点因 :key="g.key" 重建，不继承 visibility: hidden
  buttons[1].click();
  await nextTick();
  select.value = "2";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await nextTick();
  buttons[0].click();
  await nextTick();
  const imgOk = host.querySelector<HTMLImageElement>(".sm-enemy__icon")!;
  expect(imgOk).not.toBe(imgFail);
  expect(imgOk.style.visibility).not.toBe("hidden");
  // 切到空选项（带 pack p2）：不应显示「随包未保留」
  buttons[1].click();
  await nextTick();
  select.value = "1";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await nextTick();
  expect(host.querySelector(".sm-choices small")?.textContent).toBe(
    "关联包 p2",
  );
  app.unmount();

  // 仅含有效落位符文、无随机出怪时，顶部摘要显示「敌人」而非「本次敌人」
  const fetchSpy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}"));
  try {
    mount(StageMap, {
      level: {
        ...level0107,
        branches: null,
        predefines: {
          characterInsts: null,
          tokenInsts: [
            {
              position: { row: 3, col: 3 },
              direction: "UP",
              hidden: false,
              alias: "box#1",
              inst: {
                characterKey: "trap_223_dynbox",
                level: 1,
                phase: "PHASE_0",
              },
            },
          ],
        },
        runes: [
          {
            key: "level_predefine_tokens_random_spawn_on_tile",
            difficultyMask: "ALL",
            blackboard: [
              { key: "token_key", valueStr: "trap_223_dynbox", value: 0 },
              { key: "tile", valueStr: "tile_road", value: 0 },
            ],
          },
        ],
      },
    });
    await nextTick();
    const summary = host.querySelector(".sm-summary")!.textContent!;
    expect(summary).toContain("敌人");
    expect(summary).not.toContain("本次敌人");
    app.unmount();

    // 空地图（如 level_sandbox2_empty 中 mapData.map 为 null）安全回退到预览图，不抛错
    mount(StageMap, {
      stageId: "sandbox2_empty",
      level: {
        ...level0107,
        mapData: { map: null as unknown as number[][], tiles: [] },
      },
    });
    await nextTick();
    expect(host.querySelector(".sm-board")).toBeNull();
    expect(
      host.querySelector<HTMLImageElement>(".sm-preview")?.getAttribute("src"),
    ).toContain("sandbox2_empty.png");
  } finally {
    fetchSpy.mockRestore();
  }
});
