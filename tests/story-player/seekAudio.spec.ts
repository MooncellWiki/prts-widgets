import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStoryPlayer } from "@/widgets/StoryPlayer/engine/createStoryPlayer";
import { parseStory } from "@/widgets/StoryPlayer/engine/parser";
import { TweenRunner } from "@/widgets/StoryPlayer/engine/rendering/core/TweenRunner";
import { VideoPanel } from "@/widgets/StoryPlayer/engine/rendering/panels/VideoPanel";
import { StoryRuntime } from "@/widgets/StoryPlayer/engine/runtime";
import type { LineSeekUpdate } from "@/widgets/StoryPlayer/engine/types";

import {
  flush,
  loads,
  preloaded,
  preloadSound,
  settlePlayback,
} from "./helpers/fakePixiSound";
import { createContext, FakeAudio, FakeRenderer } from "./helpers/runtimeFakes";

// 实际的 StoryRuntime 和 HtmlStoryAudio，只替换图形与 PIXI 音频。
vi.mock("pixi.js", async () => ({
  Assets: (await import("./helpers/fakePixiSound")).fakeAssets,
}));
vi.mock("@pixi/sound", () => ({ sound: { disableAutoPause: false } }));
vi.mock("@/widgets/StoryPlayer/engine/renderer", async () => {
  const { FakeRenderer } = await import("./helpers/runtimeFakes");
  return { PixiStoryRenderer: FakeRenderer };
});

const USER_VOLUMES = { music: 0.5, sound: 0.5, video: 0.5 };
const TARGET = 8;
const script = [
  '[playmusic(key="bgm",volume=0.8)]',
  '[playsound(key="rain",channel="amb",loop=true,volume=0.6)]',
  '[playsound(key="wind",channel="gust",loop=true)]',
  '[name="A"]before',
  '[playsound(key="hit",channel="gust")]',
  '[playsound(key="pending_loop",channel="gust2",loop=true)]',
  '[playsound(key="hit2",channel="gust2")]',
  '[name="A"]target',
  '[playsound(key="after")]',
  '[name="A"]end',
];

describe("line seek audio", () => {
  let player: ReturnType<typeof createStoryPlayer>;
  let videoVolume: ReturnType<typeof vi.spyOn>;
  let frames: FakeRenderer["frames"];

  async function createMountedPlayer(
    lines: readonly string[] = script,
    metadata?: { isVideoOnly?: boolean },
  ) {
    const mount = vi.spyOn(FakeRenderer.prototype, "mount");
    const created = createStoryPlayer({
      audioVariables: {},
      linkMap: {},
      script: [...lines],
      ...(metadata
        ? {
            storyMetadata: {
              ...parseStory("").metadata,
              isVideoOnly: Boolean(metadata.isVideoOnly),
            },
          }
        : {}),
    });
    created.setVolumes(USER_VOLUMES);
    await created.mount(document.createElement("div"));
    const createdFrames = (mount.mock.contexts[0] as FakeRenderer).frames;
    createdFrames.manual = true;
    mount.mockRestore();
    return { frames: createdFrames, player: created };
  }

  beforeEach(async () => {
    loads.length = 0;
    vi.useFakeTimers({
      toFake: ["clearTimeout", "performance", "setTimeout"],
    });
    videoVolume = vi.spyOn(FakeRenderer.prototype, "setVideoVolume");
    const mounted = await createMountedPlayer();
    player = mounted.player;
    frames = mounted.frames;
  });

  afterEach(() => {
    player.destroy();
    videoVolume.mockRestore();
    preloaded.clear();
    vi.useRealTimers();
  });

  /** 从头开始跳转，停在第一句对白处，此时开头的 BGM 与循环音效均已建立实例 */
  async function startSeek(target = TARGET) {
    const clips = {
      after: preloadSound("after"),
      bgm: preloadSound("bgm"),
      hit: preloadSound("hit"),
      hit2: preloadSound("hit2"),
      pendingLoop: preloadSound("pending_loop"),
      rain: preloadSound("rain"),
      wind: preloadSound("wind"),
    };
    const updates: LineSeekUpdate[] = [];
    const cancel = player.seekToLine(target, new Map(), (update) =>
      updates.push(update),
    );
    void player.start();
    const { instance: music } = await settlePlayback(clips.bgm);
    const { instance: rain } = await settlePlayback(clips.rain);
    const { instance: wind } = await settlePlayback(clips.wind);
    return { cancel, clips, music, rain, updates, wind };
  }

  async function playUntilSettled(
    updates: readonly LineSeekUpdate[],
    targetFrames = frames,
  ) {
    for (let tick = 0; tick < 100 && updates.length < 2; tick += 1) {
      await targetFrames.advance(100);
      await vi.advanceTimersByTimeAsync(100);
    }
    return updates.at(-1)?.phase;
  }

  it("drops one-shots, stops replaced playing and pending loops, and restores remaining audio on arrival", async () => {
    const { clips, music, rain, updates, wind } = await startSeek();
    expect(music.volume).toBe(0);
    expect(rain.volume).toBe(0);
    expect(wind.volume).toBe(0);
    expect(wind.stopped).toBe(0);
    expect(videoVolume).toHaveBeenLastCalledWith(0);

    expect(await playUntilSettled(updates)).toBe("reached");
    expect(music.stopped).toBe(0);
    expect(music.volume).toBeCloseTo(0.4);
    expect(rain.stopped).toBe(0);
    expect(rain.volume).toBeCloseTo(0.3);
    expect(videoVolume).toHaveBeenLastCalledWith(0.5);
    // hit 没有播，但停掉了已建立实例的同通道循环音效 wind
    expect(clips.hit.playCalls).toBe(0);
    expect(wind.stopped).toBe(1);
    // 同批命令里尚未启动的 pending_loop 同样被同通道 hit2 顶掉
    expect(clips.hit2.playCalls).toBe(0);
    expect(clips.pendingLoop.playCalls).toBe(0);

    // 到达后一次性音效恢复正常
    void player.advance(); // 目标行还在打字，第一次点击只显示全文
    await frames.advance(100);
    void player.advance();
    await frames.advance(100, 100);
    await flush();
    expect(clips.after.playCalls).toBe(1);
    expect(clips.after.volume).toBe(0.5);
  });

  it("applies a volume change made during the seek only after it ends", async () => {
    const { music, rain, updates } = await startSeek();
    player.setVolumes({ music: 1, sound: 0, video: 0.25 });
    expect(music.volume).toBe(0);
    expect(videoVolume).toHaveBeenLastCalledWith(0);

    expect(await playUntilSettled(updates)).toBe("reached");
    expect(music.volume).toBeCloseTo(0.8);
    expect(rain.volume).toBe(0);
    expect(videoVolume).toHaveBeenLastCalledWith(0.25);
  });

  it("restores volume and one-shots when the seek is cancelled, aborted or missed", async () => {
    const cancelled = await startSeek();
    cancelled.cancel();
    expect(cancelled.music.volume).toBeCloseTo(0.4);
    expect(videoVolume).toHaveBeenLastCalledWith(0.5);

    const updates: LineSeekUpdate[] = [];
    player.seekToLine(TARGET, new Map(), (update) => updates.push(update));
    expect(cancelled.music.volume).toBe(0);
    player.setAutoPlayMode("default");
    expect(updates.at(-1)?.phase).toBe("aborted");
    expect(cancelled.music.volume).toBeCloseTo(0.4);

    // 中止后推进到第 5 行，一次性音效 hit 恢复正常播放
    void player.advance();
    await frames.advance(100);
    void player.advance();
    await frames.advance(100, 100);
    await flush();
    expect(cancelled.clips.hit.playCalls).toBe(1);
    expect(cancelled.clips.hit.volume).toBe(0.5);

    updates.length = 0;
    player.seekToLine(999, new Map(), (update) => updates.push(update));
    expect(cancelled.music.volume).toBe(0);
    expect(await playUntilSettled(updates)).toBe("missed");
    expect(cancelled.music.volume).toBeCloseTo(0.4);
    expect(videoVolume).toHaveBeenLastCalledWith(0.5);
  });

  it("starts the next playthrough unmuted after being destroyed mid-seek", async () => {
    await startSeek();
    player.destroy();
    expect(videoVolume).toHaveBeenLastCalledWith(0);

    await player.mount(document.createElement("div"));
    expect(videoVolume).toHaveBeenLastCalledWith(0.5);
    const bgm = preloadSound("bgm");
    void player.start();
    const { instance } = await settlePlayback(bgm);
    expect(instance.volume).toBeCloseTo(0.4);
  });

  it("keeps a replacement seek continuously muted and ignores stale cancel handles", async () => {
    const { cancel: cancelFirst, clips, music, rain } = await startSeek(TARGET);
    videoVolume.mockClear();

    const secondUpdates: LineSeekUpdate[] = [];
    player.seekToLine(10, new Map(), (update) => secondUpdates.push(update));
    // 替换进行中的跳转不能出现 0 -> userVolume -> 0 的瞬态恢复
    expect(videoVolume).not.toHaveBeenCalled();
    expect(music.volume).toBe(0);
    expect(rain.volume).toBe(0);

    // 旧取消句柄不得关闭新的跳转或提前解除静音
    cancelFirst();
    expect(videoVolume).not.toHaveBeenCalled();
    expect(music.volume).toBe(0);
    expect(rain.volume).toBe(0);

    expect(await playUntilSettled(secondUpdates)).toBe("reached");
    expect(player.getDisplayedLineIndex()).toBe(10);
    expect(clips.hit.playCalls).toBe(0);
    expect(clips.after.playCalls).toBe(0);
    expect(music.volume).toBeCloseTo(0.4);
    expect(videoVolume).toHaveBeenLastCalledWith(0.5);
  });

  it("keeps a second seek running in quick_play when started synchronously inside aborted or missed", async () => {
    const secondUpdates: LineSeekUpdate[] = [];
    const bgm = preloadSound("bgm");
    const rain = preloadSound("rain");
    const wind = preloadSound("wind");
    preloadSound("hit");
    preloadSound("pending_loop");
    preloadSound("hit2");
    const after = preloadSound("after");

    player.seekToLine(TARGET, new Map(), (update) => {
      if (update.phase === "aborted") {
        player.seekToLine(10, new Map(), (next) => secondUpdates.push(next));
      }
    });
    void player.start();
    const { instance: music } = await settlePlayback(bgm);
    await settlePlayback(rain);
    await settlePlayback(wind);

    player.setAutoPlayMode("default");
    expect(player.getAutoPlayState().mode).toBe("quick_play");
    expect(music.volume).toBe(0);
    expect(await playUntilSettled(secondUpdates)).toBe("reached");
    expect(player.getDisplayedLineIndex()).toBe(10);
    expect(after.playCalls).toBe(0);
    expect(music.volume).toBeCloseTo(0.4);

    // endtip 触发 missed 回调时同步重入 seekToLine，同样不被外层切回 default
    const reenteredUpdates: LineSeekUpdate[] = [];
    const missedScript = ['[playmusic(key="bgm")]', '[name="A"]only'];
    const second = await createMountedPlayer(missedScript);
    try {
      const bgm2 = preloadSound("bgm");
      second.player.seekToLine(999, new Map(), (update) => {
        if (update.phase === "missed") {
          second.player.seekToLine(998, new Map(), (next) =>
            reenteredUpdates.push(next),
          );
        }
      });
      void second.player.start();
      const { instance: music2 } = await settlePlayback(bgm2);
      for (let tick = 0; tick < 50 && reenteredUpdates.length === 0; tick += 1)
        await second.frames.advance(100);
      expect(reenteredUpdates[0]?.phase).toBe("seeking");
      expect(second.player.getAutoPlayState().mode).toBe("quick_play");
      expect(music2.volume).toBe(0);
      expect(await playUntilSettled(reenteredUpdates, second.frames)).toBe(
        "missed",
      );
      expect(music2.volume).toBeCloseTo(0.5);
    } finally {
      second.player.destroy();
    }
  });

  it("destroys audio instead of unmuting when playback fails mid-seek", async () => {
    const errorScript = [
      '[playmusic(key="bgm")]',
      '[playsound(key="loop",loop=true,delay=0.8)]',
      '[name="A"]before',
      '[theater(mode="bad")]',
      '[name="A"]target',
    ];
    const mounted = await createMountedPlayer(errorScript);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const bgm = preloadSound("bgm");
      const loop = preloadSound("loop");
      const updates: LineSeekUpdate[] = [];
      mounted.player.seekToLine(5, new Map(), (update) => updates.push(update));
      void mounted.player.start();
      const { instance: music } = await settlePlayback(bgm);
      expect(music.volume).toBe(0);

      expect(await playUntilSettled(updates, mounted.frames)).toBe("missed");
      expect(updates.at(-1)).toEqual({
        phase: "missed",
        reason: "error",
        target: 5,
      });
      expect(mounted.player.getState()).toBe("error");
      expect(music.stopped).toBe(1);
      expect(vi.getTimerCount()).toBe(0);

      await vi.advanceTimersByTimeAsync(2_000);
      expect(loop.playCalls).toBe(0);
    } finally {
      warn.mockRestore();
      mounted.player.destroy();
    }
  });

  it("restores volume when an isVideoOnly story finishes without endtip", async () => {
    const mounted = await createMountedPlayer(
      ['[playmusic(key="bgm",volume=0.8)]', '[name="A"]only'],
      { isVideoOnly: true },
    );
    try {
      const bgm = preloadSound("bgm");
      const updates: LineSeekUpdate[] = [];
      mounted.player.seekToLine(999, new Map(), (update) =>
        updates.push(update),
      );
      void mounted.player.start();
      const { instance: music } = await settlePlayback(bgm);
      expect(music.volume).toBe(0);

      expect(await playUntilSettled(updates, mounted.frames)).toBe("missed");
      expect(mounted.player.getState()).toBe("finished");
      expect(music.volume).toBeCloseTo(0.4);
      expect(videoVolume).toHaveBeenLastCalledWith(0.5);
    } finally {
      mounted.player.destroy();
    }
  });

  it("advances volume fades and delayed loop sounds across seek arrival", async () => {
    const fadeScript = [
      '[playmusic(key="bgm",volume=1)]',
      "[musicvolume(volume=0.2,fadetime=1)]",
      '[playsound(key="delayed_loop",channel="env",loop=true,delay=0.6,volume=0.8)]',
      '[name="A"]before',
      '[name="A"]target',
    ];
    const mounted = await createMountedPlayer(fadeScript);
    try {
      const bgm = preloadSound("bgm");
      const delayedLoop = preloadSound("delayed_loop");
      const updates: LineSeekUpdate[] = [];
      mounted.player.seekToLine(5, new Map(), (update) => updates.push(update));
      void mounted.player.start();
      const { instance: music } = await settlePlayback(bgm);
      expect(music.volume).toBe(0);

      // 到达目标行时淡变和延迟循环仍在进行
      expect(await playUntilSettled(updates, mounted.frames)).toBe("reached");
      expect(music.volume).toBeGreaterThan(0.1);
      expect(music.volume).toBeLessThan(0.5);

      // 继续推进时钟，淡变走到目标 0.2 * 0.5 = 0.1，延迟循环音效也按用户音量启动
      for (let i = 0; i < 12; i += 1) {
        await mounted.frames.advance(100);
        await vi.advanceTimersByTimeAsync(100);
      }
      expect(music.volume).toBeCloseTo(0.1);
      expect(delayedLoop.playCalls).toBe(1);
      const { instance: loopInstance } = await settlePlayback(delayedLoop);
      expect(loopInstance.volume).toBeCloseTo(0.4);
    } finally {
      mounted.player.destroy();
    }
  });

  it("keeps audio audible during manual quick_play at the highest speed", async () => {
    const mounted = await createMountedPlayer([
      '[playmusic(key="bgm",volume=0.8)]',
      '[playsound(key="hit",volume=0.6)]',
      '[name="A"]first',
      '[name="A"]second',
    ]);
    try {
      const bgm = preloadSound("bgm");
      const hit = preloadSound("hit");
      mounted.player.setAutoPlayMode("quick_play");
      mounted.player.setAutoPlaySpeedLevel(3);
      void mounted.player.start();
      const { instance: music } = await settlePlayback(bgm);
      const { instance: shot } = await settlePlayback(hit);

      expect(music.volume).toBeCloseTo(0.4);
      expect(shot.volume).toBeCloseTo(0.3);
      expect(hit.playCalls).toBe(1);
      expect(videoVolume).toHaveBeenLastCalledWith(0.5);
    } finally {
      mounted.player.destroy();
    }
  });

  it("mutes a real HTMLVideoElement during seek and restores user volume on cancel", async () => {
    const host = document.createElement("div");
    const tweens = new TweenRunner(() => true);
    const videoPanel = new VideoPanel(tweens, vi.fn());
    videoPanel.mount(host);
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue(undefined);
    const setVideoVolumeSpy = vi
      .spyOn(FakeRenderer.prototype, "setVideoVolume")
      .mockImplementation((volume) => videoPanel.setVolume(volume));
    const playVideoSpy = vi
      .spyOn(FakeRenderer.prototype, "playVideo")
      .mockImplementation((url, onEnd) => videoPanel.play(url, onEnd));
    const stopVideoSpy = vi
      .spyOn(FakeRenderer.prototype, "stopVideo")
      .mockImplementation((delay) => videoPanel.stop(delay));

    const mounted = await createMountedPlayer([
      '[video(url="https://example.com/clip.mp4")]',
      '[name="A"]target',
    ]);
    try {
      const cancel = mounted.player.seekToLine(2, new Map(), vi.fn());
      void mounted.player.start();
      await flush();

      const video = host.querySelector("video")!;
      expect(video).not.toBeNull();
      expect(video.muted).toBe(true);
      expect(video.volume).toBe(0);

      mounted.player.setVolumes({ music: 0.5, sound: 0.5, video: 0.75 });
      expect(video.muted).toBe(true);
      expect(video.volume).toBe(0);

      cancel();
      expect(video.muted).toBe(false);
      expect(video.volume).toBeCloseTo(0.75);
    } finally {
      mounted.player.destroy();
      videoPanel.destroy();
      playSpy.mockRestore();
      setVideoVolumeSpy.mockRestore();
      playVideoSpy.mockRestore();
      stopVideoSpy.mockRestore();
    }
  });

  it("isolates errors thrown by onLineSeekActiveChange without breaking seek", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const onWarning = vi.fn();
    const runtime = new StoryRuntime(
      createContext(['[name="A"]one', '[name="A"]two']),
      renderer,
      new FakeAudio(),
      {
        onLineSeekActiveChange: () => {
          throw new Error("audio hook boom");
        },
        onWarning,
      },
    );
    const updates: LineSeekUpdate[] = [];
    const cancel = runtime.seekToLine(2, new Map(), (update) =>
      updates.push(update),
    );
    expect(typeof cancel).toBe("function");
    expect(onWarning).toHaveBeenCalledTimes(1);

    void runtime.start();
    expect(await playUntilSettled(updates, renderer.frames)).toBe("reached");
    expect(runtime.getDisplayedLineIndex()).toBe(2);
    expect(runtime.getState()).toBe("waiting_input");
    expect(onWarning).toHaveBeenCalledTimes(2);
    runtime.destroy();
  });
});
