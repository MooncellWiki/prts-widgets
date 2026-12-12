import { createApp, nextTick, type App, type Component } from "vue";

import { afterEach, describe, expect, it } from "vitest";

import MapBoard, { type BoardRoute } from "@/widgets/StageMap/MapBoard.vue";
import StageMap from "@/widgets/StageMap/index.vue";
import { Board } from "@/widgets/StageMap/level";
import type { PreviewMarker } from "@/widgets/StageMap/replay";

import level0107 from "./fixtures/level_main_01-07.json";

let app: App;
const host = document.createElement("div");
function mount(component: Component, props: Record<string, unknown>) {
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
    expect(panel.textContent).toContain(
      "无阻挡路线预估；随机候选非同时出场；分支按触发计时",
    );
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
    slider.value = "45";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    expect(slider.getAttribute("aria-valuetext")).toBe("1.50 秒");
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

  it("回放使用随帧缩短的停驻红环，切换路线、倒拖和退出预览时保持正确", async () => {
    const level = structuredClone(level0107);
    const route = level.routes[1];
    route.checkpoints!.unshift({
      ...route.checkpoints![0],
      type: "WAIT_FOR_SECONDS",
      time: 3,
    });
    const toggle = mountStage(level);
    expect(host.querySelector(".sm-stop")).not.toBeNull();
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
    expect(host.querySelector(".sm-marker--enemy > circle")).not.toBeNull();
    await seek(231);
    expect(ring()?.getAttribute("stroke-dashoffset")).toBe("50");
    shapeRadio("示意路线").click();
    await nextTick();
    expect(ring()?.getAttribute("stroke-dashoffset")).toBe("50");
    expect(host.querySelector(".sm-stop")).toBeNull();
    await seek(276);
    expect(ring()).toBeNull();
    await seek(186);
    expect(ring()?.getAttribute("stroke-dashoffset")).toBe("0");
    toggle.click();
    await nextTick();
    expect(ring()).toBeNull();
    expect(host.querySelector(".sm-stop")).not.toBeNull();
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
