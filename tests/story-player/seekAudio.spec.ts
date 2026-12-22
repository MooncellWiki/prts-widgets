import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStoryPlayer } from "@/widgets/StoryPlayer/engine/createStoryPlayer";
import type { LineSeekUpdate } from "@/widgets/StoryPlayer/engine/types";

import {
  flush,
  loads,
  preloaded,
  preloadSound,
  settlePlayback,
} from "./helpers/fakePixiSound";
import { FakeRenderer } from "./helpers/runtimeFakes";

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
const TARGET = 6;
const script = [
  '[playmusic(key="bgm",volume=0.8)]',
  '[playsound(key="rain",channel="amb",loop=true,volume=0.6)]',
  '[playsound(key="wind",channel="gust",loop=true)]',
  '[playsound(key="hit",channel="gust")]',
  '[name="A"]before',
  '[name="A"]target',
  '[playsound(key="after")]',
  '[name="A"]end',
];

describe("line seek audio", () => {
  let player: ReturnType<typeof createStoryPlayer>;
  let videoVolume: ReturnType<typeof vi.spyOn>;
  let frames: FakeRenderer["frames"];

  beforeEach(async () => {
    loads.length = 0;
    vi.useFakeTimers({
      toFake: ["clearTimeout", "performance", "setTimeout"],
    });
    videoVolume = vi.spyOn(FakeRenderer.prototype, "setVideoVolume");
    const mount = vi.spyOn(FakeRenderer.prototype, "mount");
    player = createStoryPlayer({ audioVariables: {}, linkMap: {}, script });
    player.setVolumes(USER_VOLUMES);
    await player.mount(document.createElement("div"));
    frames = (mount.mock.contexts[0] as FakeRenderer).frames;
    frames.manual = true;
    mount.mockRestore();
  });

  afterEach(() => {
    player.destroy();
    videoVolume.mockRestore();
    preloaded.clear();
    vi.useRealTimers();
  });

  /** 从头开始跳转，停在目标行之前，此时音频命令都已执行 */
  async function startSeek(target = TARGET) {
    const clips = {
      after: preloadSound("after"),
      bgm: preloadSound("bgm"),
      hit: preloadSound("hit"),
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
    return { cancel, clips, music, rain, updates };
  }

  async function playUntilSettled(updates: readonly LineSeekUpdate[]) {
    for (let tick = 0; tick < 100 && updates.length < 2; tick += 1)
      await frames.advance(100);
    return updates.at(-1)?.phase;
  }

  it("drops one-shots, keeps music and loops running silently, and restores them on arrival", async () => {
    const { clips, music, rain, updates } = await startSeek();
    expect(music.volume).toBe(0);
    expect(rain.volume).toBe(0);
    expect(videoVolume).toHaveBeenLastCalledWith(0);

    expect(await playUntilSettled(updates)).toBe("reached");
    expect(music.stopped).toBe(0);
    expect(music.volume).toBeCloseTo(0.4);
    expect(rain.stopped).toBe(0);
    expect(rain.volume).toBeCloseTo(0.3);
    expect(videoVolume).toHaveBeenLastCalledWith(0.5);
    // hit 没有播，但顶掉了同通道的 wind
    expect(clips.hit.playCalls).toBe(0);
    expect(clips.wind.playCalls).toBe(0);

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

  it("restores volume when the seek is cancelled, aborted or missed", async () => {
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
});
