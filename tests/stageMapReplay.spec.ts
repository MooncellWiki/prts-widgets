import { effectScope, nextTick, ref } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createReplay, type ReplayActor } from "../src/widgets/StageMap/replay";

function actor(
  kind: "enemy" | "cursor",
  frame: number,
  index = 0,
): ReplayActor {
  return {
    event: {
      kind,
      frame,
      routeIndex: index,
      key: "slime",
      waveStartFrame: 0,
      fragmentStartFrame: 0,
      branch: null,
      extraRoute: false,
      chance: null,
    },
    fly: false,
    label: kind,
    track: {
      duration: 60,
      sample(age: number) {
        return age < 0 || age > 60
          ? null
          : { pos: { x: age, y: 0 }, part: age < 15 ? 0 : 1 };
      },
    },
  };
}

describe("StageMap 回放", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("首次开启才建场景；游标先于敌人显示，可回跳同一帧且拖尾不跨传送", () => {
    const make = vi.fn(() => [
      actor("cursor", 93),
      actor("cursor", 103),
      actor("enemy", 185, 1),
    ]);
    const r = createReplay(
      make,
      () => undefined,
      () => null,
    );
    expect(r.markers.value).toEqual([]);
    expect(make).not.toHaveBeenCalled();
    r.setEnabled(true);
    r.seek(108);
    const first = r.markers.value;
    expect(first.map((x) => x.kind)).toEqual(["cursor", "cursor"]);
    expect(first[0].trail).toEqual([{ x: 15, y: 0 }]);
    r.seek(190);
    expect(r.markers.value.map((x) => x.kind)).toEqual(["enemy"]);
    r.seek(108);
    expect(r.markers.value).toEqual(first);
  });
  it("主线与仅有游标的分支从各自 F0 计时", () => {
    const a = actor("cursor", 2, 3);
    a.event.branch = { key: "phase", phase: 1 };
    a.event.extraRoute = true;
    const r = createReplay(
      () => [actor("enemy", 9), a],
      () => undefined,
      () => null,
    );
    r.setEnabled(true);
    r.seek(20);
    r.selectScope(r.scopes.value[1].key);
    expect(r.frame.value).toBe(0);
    r.seek(2);
    expect(r.markers.value).toHaveLength(1);
    expect(r.highlights.value.has("x:3")).toBe(true);
  });
  it("实时换速结算旧倍率，显式跳转暂停，卸载取消 RAF", async () => {
    let time = 0,
      callback: FrameRequestCallback | undefined;
    vi.stubGlobal("performance", { now: () => time });
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => {
      callback = f;
      return 1;
    });
    const cancel = vi.fn();
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const owner = effectScope();
    const r = owner.run(() =>
      createReplay(
        () => [actor("enemy", 0)],
        () => undefined,
        () => null,
      ),
    )!;
    r.setEnabled(true);
    r.togglePlay();
    time = 200;
    r.setRate(5);
    expect(r.frame.value).toBe(6);
    time = 300;
    callback!(time);
    expect(r.frame.value).toBe(21);
    r.seek(12);
    expect(r.playing.value).toBe(false);
    expect(r.rate.value).toBe(5);
    r.togglePlay();
    await nextTick();
    owner.stop();
    expect(cancel).toHaveBeenCalledWith(1);
    expect(r.playing.value).toBe(false);
  });

  it("当前分支范围消失或选中不可回放分支时，自动回退到主波次并归零", () => {
    const branchActor = actor("enemy", 5, 1);
    branchActor.event.branch = { key: "ephemeral", phase: 0 };
    const list = ref<ReplayActor[]>([actor("enemy", 0), branchActor]);
    const selected = ref<
      { branch: { key: string; phase: number } | null } | undefined
    >({ branch: { key: "unplayable", phase: 0 } });
    const owner = effectScope();
    const r = owner.run(() =>
      createReplay(
        () => list.value,
        () => selected.value as never,
        () => null,
      ),
    )!;
    // 开启回放时，选中行所属分支不在 scopes 中，应回退到主波次
    r.setEnabled(true);
    expect(r.scope.value).toBe("main");
    const branchKey = r.scopes.value[1].key;
    r.selectScope(branchKey);
    r.seek(20);
    expect(r.scope.value).toBe(branchKey);
    list.value = [actor("enemy", 0)];
    expect(r.scope.value).toBe("main");
    expect(r.frame.value).toBe(0);
    owner.stop();
  });
});
