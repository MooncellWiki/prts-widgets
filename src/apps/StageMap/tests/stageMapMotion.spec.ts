import { describe, expect, it } from "vitest";

import {
  Board,
  type CheckpointData,
  type RouteData,
} from "@/apps/StageMap/model/level";
import {
  buildMotionTrack,
  MAX_MOTION_FRAMES,
  type MotionOptions,
} from "@/apps/StageMap/model/motionPreview";
import { MapSpawnRandom } from "@/apps/StageMap/model/movement";
import { PathGrid } from "@/apps/StageMap/model/pathfinding";
import { RoutePlanner } from "@/apps/StageMap/model/routes";

const dt = 69905 / 2 ** 21;
const planner = (rows = ["......."]) =>
  new RoutePlanner(
    new PathGrid(
      new Board({
        map: rows.map((row) => [...row].map((c) => Number(c === "#"))),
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
      }),
    ),
  );
const tile = (col: number, row = 0) => ({ col, row });
const cp = (
  type: CheckpointData["type"],
  col = 0,
  time = 0,
): CheckpointData => ({
  type,
  position: tile(col),
  time,
  reachOffset: { x: 0, y: 0 },
});
const route = (over: Partial<RouteData> = {}): RouteData => ({
  startPosition: tile(0),
  endPosition: tile(6),
  checkpoints: null,
  allowDiagonalMove: true,
  motionMode: "WALK",
  ...over,
});
const options = (
  kind: MotionOptions["kind"],
  over: Partial<MotionOptions> = {},
): MotionOptions => ({
  kind,
  startFrame: 0,
  waveStartFrame: 0,
  fragmentStartFrame: 0,
  ...over,
});
const still = { speed: 0, factor: 8, maxForce: 10 };

describe("独立路线游标", () => {
  it("从格心以 8 格/秒出发，吸附当帧舍弃余量，跳过所有等待和出生延时", () => {
    const r = route({
      spawnOffset: { x: 0.4, y: 0.2 },
      checkpoints: [
        cp("MOVE", 1),
        cp("WAIT_FOR_SECONDS", 0, 100),
        cp("WAIT_FOR_PLAY_TIME", 0, 100),
        cp("WAIT_CURRENT_WAVE_TIME", 0, 100),
        cp("WAIT_CURRENT_FRAGMENT_TIME", 0, 100),
        cp("WAIT_BOSSRUSH_WAVE", 0, 100),
      ],
    });
    const p = planner();
    const track = buildMotionTrack(
      p,
      r,
      options("cursor", { steering: still, bornDelay: 200 }),
    );
    expect(track.sample(0)).toEqual({ pos: { x: 0, y: 0 }, part: 0 });
    expect(track.sample(1)?.pos.x).toBeCloseTo(8 * dt, 10);
    expect(track.sample(4)?.pos.x).toBe(1);
    expect(track.sample(5)?.pos.x).toBeCloseTo(1 + 8 * dt, 10);
    expect(track.duration).toBe(23);
    expect(track.sample(23)?.pos.x).toBe(6);
    expect(track.sample(24)).toBeNull();
    expect(
      buildMotionTrack(p, r, options("enemy", { steering: still })).sample(5)
        ?.pos.x,
    ).toBe(Math.fround(0.4));
  });

  it("按地空查表；逐格吸附时不能改写已拉直的共用表", () => {
    const p = planner([".....", ".###."]);
    const r = route({ endPosition: tile(4) });
    const ground = buildMotionTrack(p, r, options("cursor"));
    const fly = buildMotionTrack(
      p,
      { ...r, motionMode: "FLY" },
      options("cursor"),
    );
    const raw = buildMotionTrack(
      p,
      { ...r, motionMode: "FLY", visitEveryTileCenter: true },
      options("cursor"),
    );
    expect(ground.sample(4)?.pos).toEqual({ x: 0, y: 1 });
    expect(fly.sample(4)?.pos.y).toBe(0);
    expect(raw.sample(4)?.pos).toEqual({ x: 1, y: 0 });
    expect(fly.sample(4)?.pos.x).toBeCloseTo(32 * dt, 10);
    expect(p.nextMap(tile(4), "FLY", true)[0][0].next).toEqual(tile(4));
  });

  it("隐身期间返回 null；APPEAR 的当帧即使回到同一点也开始新 part", () => {
    const track = buildMotionTrack(
      planner(),
      route({
        checkpoints: [
          cp("MOVE", 1),
          cp("DISAPPEAR"),
          cp("MOVE", 2),
          cp("APPEAR_AT_POS", 1),
        ],
      }),
      options("cursor"),
    );
    expect(track.sample(3)?.part).toBe(0);
    expect(track.sample(4)).toBeNull();
    expect(track.sample(7)).toBeNull();
    expect(track.sample(8)).toEqual({ pos: { x: 1, y: 0 }, part: 1 });
    expect(track.sample(3)?.part).toBe(0);
  });

  it("巡逻只预览闭合的一圈，敌人则继续巡逻", () => {
    const p = planner(),
      r = route({ checkpoints: [cp("PATROL_MOVE", 1), cp("PATROL_MOVE", 3)] });
    const cursor = buildMotionTrack(p, r, options("cursor"));
    expect(cursor.duration).toBe(20);
    expect(cursor.sample(12)?.pos.x).toBe(3);
    expect(cursor.sample(20)?.pos.x).toBe(1);
    const enemy = buildMotionTrack(p, r, options("enemy"));
    expect(enemy.duration).toBe(MAX_MOTION_FRAMES);
    expect(enemy.sample(1200)!.pos.x).toBeLessThan(3.1);
    expect(enemy.sample(1200)?.pos.x).not.toBe(enemy.sample(1220)?.pos.x);
  });
});

describe("无战斗敌人逐帧预估", () => {
  it("出生于 spawnOffset，BORN 结束后按给定转向加速；退场后一律返回 null", () => {
    const r = route({ spawnOffset: { x: 0.25, y: 0.2 } });
    const track = buildMotionTrack(
      planner(),
      r,
      options("enemy", {
        steering: { speed: 0.5, factor: 8, maxForce: 10 },
        bornDelay: 0.1,
      }),
    );
    const spawn = { x: 0.25, y: Math.fround(0.2) };
    expect(track.sample(0)?.pos).toEqual(spawn);
    expect(track.sample(4)?.pos).toEqual(spawn);
    // engine.simulate 的单精度结果，逐次取整，不能只在输出时取整。
    expect(track.sample(5)?.pos).toEqual({ x: 0.2544444501399994, y: spawn.y });
    expect(track.sample(track.duration)!.pos.x).toBe(6.204129219055176);
    expect(track.sample(track.duration + 1)).toBeNull();
    expect(track.sample(-1)).toBeNull();
    expect(track.sample(2.5)).toBeNull();
    expect(track.sample(NaN)).toBeNull();
  });

  it("驻留不被换成默认速度，千只相同静止单位共享轨迹，不会在十分钟后继续外推", () => {
    const p = planner(),
      r = route({
        checkpoints: [
          cp("WAIT_FOR_SECONDS", 0, 90),
          cp("MOVE", 2),
          cp("APPEAR_AT_POS", 4),
        ],
      });
    const tracks = new Set(
      Array.from({ length: 1000 }, (_, startFrame) =>
        buildMotionTrack(
          p,
          r,
          options("enemy", { startFrame, steering: still }),
        ),
      ),
    );
    expect(tracks.size).toBe(1);
    const [track] = tracks;
    expect(track.duration).toBe(MAX_MOTION_FRAMES);
    expect(track.sample(MAX_MOTION_FRAMES)).toEqual(track.sample(0));
    expect(track.sample(MAX_MOTION_FRAMES + 1)).toBeNull();
  });

  it.each([
    ["WAIT_FOR_SECONDS", 61],
    ["WAIT_FOR_PLAY_TIME", 21],
    ["WAIT_CURRENT_WAVE_TIME", 41],
    ["WAIT_CURRENT_FRAGMENT_TIME", 56],
  ] as const)("%s 含完成帧：时间源不是统一的出生时钟", (type, lastWait) => {
    const track = buildMotionTrack(
      planner(),
      route({ checkpoints: [cp(type, 5, 2)] }),
      options("enemy", {
        startFrame: 40,
        waveStartFrame: 20,
        fragmentStartFrame: 35,
      }),
    );
    expect(track.sample(1)?.wait).toEqual({
      remaining: lastWait - 1,
      total: lastWait - 1,
    });
    expect(track.sample(lastWait - 1)?.wait?.remaining).toBe(1);
    expect(track.sample(lastWait)?.wait).toBeUndefined();
    expect(track.sample(lastWait)?.pos.x).toBe(0);
    expect(track.sample(lastWait + 1)!.pos.x).toBeGreaterThan(0);
  });

  it("同一路线在不同分支片段出发时按各自的零点计时；已过期的 WAIT 不重复等满", () => {
    const p = planner(),
      r = route({ checkpoints: [cp("WAIT_CURRENT_FRAGMENT_TIME", 4, 2)] });
    const start = (startFrame: number, fragmentStartFrame: number) =>
      buildMotionTrack(
        p,
        r,
        options("enemy", {
          startFrame,
          waveStartFrame: 100,
          fragmentStartFrame,
        }),
      );
    const a = start(150, 140),
      b = start(150, 110),
      expired = start(250, 110);
    expect(a.sample(22)?.pos.x).toBe(0);
    expect(b.sample(22)!.pos.x).toBeGreaterThan(0);
    expect(expired.sample(1)?.wait).toBeUndefined();
    expect(expired.sample(2)!.pos.x).toBeGreaterThan(0);
    expect(a.sample(22)?.pos.x).toBe(0);
  });

  it("长等待使用真实截止帧，倒拖与超过预览上限时也不提前归零", () => {
    const track = buildMotionTrack(
      planner(),
      route({ checkpoints: [cp("WAIT_FOR_PLAY_TIME", 0, 900)] }),
      options("enemy"),
    );
    expect(track.sample(MAX_MOTION_FRAMES)?.wait?.remaining).toBe(9001);
    expect(track.sample(101)?.wait).toEqual({ remaining: 26900, total: 27000 });
    expect(track.sample(0)?.wait).toBeUndefined();
  });

  it("BORN 与开头的相对等待并行计时，等待不是关闭所有速度积分", () => {
    const r = route({
      checkpoints: [
        cp("WAIT_FOR_SECONDS", 0, 0.2),
        cp("MOVE", 1),
        cp("WAIT_FOR_SECONDS", 0, 2),
      ],
    });
    const track = buildMotionTrack(
      planner(),
      r,
      options("enemy", { bornDelay: 0.1 }),
    );
    expect(track.sample(7)?.pos.x).toBe(0);
    expect(track.sample(8)!.pos.x).toBeGreaterThan(0);
    const arrive = Array.from(
      { length: 70 },
      (_, i) => track.sample(i)!.pos.x,
    ).findIndex((x) => x >= 0.95);
    expect(arrive).toBeGreaterThan(8);
    const x = (f: number) => track.sample(arrive + f)!.pos.x;
    expect(x(1)).toBeGreaterThan(x(0));
    expect(x(2) - x(1)).toBeLessThan(x(1) - x(0));
  });

  it("传送保留两帧停顿，隐身不阻塞时钟；长距离往返 seek 与顺播逐帧一致", () => {
    const p = planner(),
      r = route({
        checkpoints: [
          cp("WAIT_FOR_SECONDS", 0, 0.1),
          cp("DISAPPEAR"),
          cp("WAIT_FOR_SECONDS", 0, 4),
          cp("APPEAR_AT_POS", 3),
        ],
      });
    const track = buildMotionTrack(p, r, options("enemy"));
    const linear = Array.from({ length: track.duration + 1 }, (_, f) =>
      track.sample(f),
    );
    expect(linear[4]?.part).toBe(0);
    expect(linear[5]).toBeNull();
    expect(linear[125]).toBeNull();
    expect(linear[126]).toEqual({ pos: { x: 3, y: 0 }, part: 1 });
    expect(linear[127]).toEqual(linear[126]);
    expect(linear[128]!.pos.x).toBeGreaterThan(3);
    for (const f of [
      track.duration,
      4,
      126,
      64,
      128,
      0,
      track.duration - 1,
      5,
      127,
      1,
    ])
      expect(track.sample(f)).toEqual(linear[f]);
  });

  it("与计算器一致，DISAPPEAR 后冻结位移，不能越过未完成的 MOVE 提前现身", () => {
    const r = route({
      checkpoints: [cp("DISAPPEAR"), cp("MOVE", 1), cp("APPEAR_AT_POS", 3)],
    });
    const track = buildMotionTrack(planner(), r, options("enemy"));
    expect(track.sample(2)).toBeNull();
    expect(track.duration).toBe(MAX_MOTION_FRAMES);
    expect(track.sample(MAX_MOTION_FRAMES)).toBeNull();
  });

  it("地图外的实体和 E_NUM 均不产生标记", () => {
    const p = planner();
    const r = route({
      checkpoints: [cp("APPEAR_AT_POS", -2), cp("WAIT_FOR_SECONDS", 0, 2)],
    });
    const track = buildMotionTrack(p, r, options("enemy"));
    expect(track.sample(0)?.pos.x).toBe(0);
    expect(track.sample(1)).toBeNull();
    expect(track.sample(2)).toBeNull();
    expect(
      buildMotionTrack(
        p,
        { ...r, motionMode: "E_NUM" },
        options("cursor"),
      ).sample(0),
    ).toBeNull();
  });
});

describe("与计算器单精度寻路对照", () => {
  it("0-1 零范围占第一对随机数，同一路线后两只不共用轨迹", () => {
    const random = new MapSpawnRandom(1055433261);
    expect(random.offset(route())).toEqual({ x: 0, y: 0 });
    const p = planner([".........", ".........", "........."]);
    const r = route({
      startPosition: tile(8, 2),
      spawnRandomRange: { x: 0.3, y: 0.3 },
    });
    const tracks = [490, 551].map((startFrame) =>
      buildMotionTrack(
        p,
        r,
        options("enemy", { startFrame, spawnRandomOffset: random.offset(r) }),
      ),
    );
    expect(tracks.map((t) => t.sample(0)?.pos)).toEqual([
      { x: 8.293586730957031, y: 1.897113561630249 },
      { x: 8.020875930786133, y: 1.7961269617080688 },
    ]);
  });
  it("变更障碍后重算，已生效的诱导仍使用生效时的场；倒拖不受后续事件影响", () => {
    const p = planner([".....", ".....", "....."]);
    const r = route({ startPosition: tile(0, 1), endPosition: tile(4, 1) });
    const steering = { speed: 3, factor: 8, maxForce: 10 };
    const obstacles = [{ tile: tile(2, 1), deployFrame: 10, retreatFrame: 50 }];
    const normal = buildMotionTrack(
      p,
      r,
      options("enemy", { steering, obstacles }),
    );
    const attracted = buildMotionTrack(
      p,
      r,
      options("enemy", {
        steering,
        obstacles,
        attractions: [{ tile: tile(4, 1), startFrame: 1, endFrame: 100 }],
      }),
    );
    expect(normal.duration).toBe(62);
    expect(attracted.duration).toBe(101);
    expect(attracted.sample(100)?.pos).toEqual({ x: 4, y: 1 });
    const mid = normal.sample(24);
    expect(mid?.pos.y).not.toBe(1);
    normal.sample(60);
    expect(normal.sample(24)).toEqual(mid);
  });
  it("诱导暂停原路检查点，期间相对等待仍然计时", () => {
    const p = planner([".....", ".....", "....."]);
    const t = buildMotionTrack(
      p,
      route({
        startPosition: tile(0, 1),
        endPosition: tile(4, 1),
        checkpoints: [cp("WAIT_FOR_SECONDS", 0, 1)],
      }),
      options("enemy", {
        steering: { speed: 3, factor: 8, maxForce: 10 },
        attractions: [{ tile: tile(0, 2), startFrame: 5, endFrame: 60 }],
      }),
    );
    expect(t.sample(15)?.wait?.remaining).toBe(16);
    expect(t.sample(60)?.wait).toBeUndefined();
    expect(t.duration).toBe(111);
  });
  it("地面掉坑当帧终止，飞行继续通过", () => {
    const p = new RoutePlanner(
      new PathGrid(
        new Board({
          map: [[0, 1, 0]],
          tiles: ["tile_road", "tile_hole"].map((tileKey) => ({
            tileKey,
            passableMask: "ALL",
            heightType: "LOWLAND",
            buildableType: "MELEE",
          })),
        }),
      ),
    );
    const r = route({ endPosition: tile(2) });
    const ground = buildMotionTrack(p, r, options("enemy"));
    const air = buildMotionTrack(
      p,
      { ...r, motionMode: "FLY" },
      options("enemy"),
    );
    expect(ground.sample(ground.duration)!.pos.x).toBeLessThan(0.55);
    expect(air.sample(air.duration)!.pos.x).toBeGreaterThan(1.94);
  });
});
