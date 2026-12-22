import { sound } from "@pixi/sound";
import mitt, { type Handler } from "mitt";

import { HtmlStoryAudio } from "./audio";
import { PixiStoryRenderer } from "./renderer";
import { StoryRuntime } from "./runtime";

import type { Context } from "../context";
import type {
  AutoPlayMode,
  DecisionPolicy,
  PlayerState,
  RuntimeLogPosition,
  StoryPlayer,
  StoryPlayerEvents,
  StoryVolumes,
} from "./types";

// Register the @pixi/sound loader with PIXI's Assets system. This is a
// side-effecting import: merely `import type` (as audio.ts does) is erased and
// leaves Assets unable to resolve audio URLs, so playMusic/playSound would
// silently no-op. The source repo did this in its main.ts entry; here the
// engine owns its own bootstrap.
sound.disableAutoPause = true;

const SILENT: StoryVolumes = { music: 0, sound: 0, video: 0 };

type DisplayedLineListener = Handler<StoryPlayerEvents["displayedLineChange"]>;

export function createStoryPlayer(context: Context): StoryPlayer {
  let runtime: StoryRuntime | null = null;
  let renderer: PixiStoryRenderer | null = null;
  let audio: HtmlStoryAudio | null = null;
  let mounted = false;
  let canvasResolutionLocked = false;
  let volumes: StoryVolumes = { music: 1, sound: 1, video: 1 };
  let lineSeekActive = false;
  // destroy() 后 mount() 会重建 runtime。事件总线挂在闭包上，每个 runtime 只往它转发
  // 一次，监听器的生死就与 runtime 无关：旧 runtime 被丢弃时它那份订阅跟着一起没了，
  // 不需要逐个注销再重挂。
  const events = mitt<StoryPlayerEvents>();

  // 行号跳转期间全部静音，用户音量照常保存在 volumes，收尾时按最新值恢复
  const applyVolumes = () => {
    const output = lineSeekActive ? SILENT : volumes;
    audio?.setVolumes(output);
    renderer?.setVideoVolume(output.video);
  };

  const ensureRuntime = () => {
    if (runtime) return runtime;

    audio?.destroy();
    renderer = new PixiStoryRenderer(context, (detail) =>
      console.warn(`[renderer] ${detail}`),
    );
    renderer.setCanvasResolutionLocked(canvasResolutionLocked);
    audio = new HtmlStoryAudio(context, renderer);
    applyVolumes();
    runtime = new StoryRuntime(context, renderer, audio, {
      onLineSeekActiveChange: (active) => {
        lineSeekActive = active;
        audio?.setDropOneShots(active);
        applyVolumes();
      },
      onWarning: (warning) =>
        console.warn(
          "[runtime]",
          warning.type,
          warning.detail ?? "",
          `@${warning.cursor}`,
        ),
      typingIntervalMs: 40,
    });
    // 订阅即补发：新 runtime 会立刻推一次自己的当前值（null），重开一局时
    // 已有监听器的高亮因此自动重置
    runtime.onDisplayedLineChange((lineIndex) =>
      events.emit("displayedLineChange", lineIndex),
    );

    return runtime;
  };

  const disposeRuntime = () => {
    runtime?.destroy();
    renderer?.destroy();
    runtime = null;
    renderer = null;
    mounted = false;
    // 跳转中途 destroy() 不会推送收尾，立即归零避免残留到下一次挂载或收尾淡出
    lineSeekActive = false;
  };

  return {
    async mount(host: HTMLElement): Promise<void> {
      ensureRuntime();
      if (mounted) return;

      const current = renderer!;
      await current.mount(host);
      // destroy() 可能在 Application.init() 等待期间丢弃这个 renderer；被取消的挂载
      // 不能把之后重建的 renderer 记为已挂载
      if (renderer === current) mounted = true;
    },

    async start(): Promise<void> {
      if (!mounted) throw new Error("StoryPlayer is not mounted yet");
      await ensureRuntime().start();
    },

    async advance(): Promise<void> {
      if (!mounted) throw new Error("StoryPlayer is not mounted yet");
      const current = ensureRuntime();
      // The native DecisionPanel owns stage presses while it is open.
      // The Web stage also forwards keyboard shortcuts through this entry.
      if (current.getState() === "waiting_decision") return;
      await current.advance();
    },

    canSkipNode(): boolean {
      return ensureRuntime().canSkipNode();
    },

    async closeAfterStory(): Promise<void> {
      const closingAudio = audio;
      disposeRuntime();
      await closingAudio?.finishSoundFades();
      if (audio === closingAudio) audio = null;
    },

    destroy(): void {
      disposeRuntime();
      audio?.destroy();
      audio = null;
    },

    getAutoPlayState() {
      return ensureRuntime().getAutoPlayState();
    },

    getDecisionSelectValue(): number {
      return runtime?.getDecisionSelectValue() ?? 0;
    },

    getDisplayedLineIndex(): number | null {
      return runtime?.getDisplayedLineIndex() ?? null;
    },

    onDisplayedLineChange(listener: DisplayedLineListener): () => void {
      events.on("displayedLineChange", listener);
      // 与 runtime 一致：订阅即补发当前值（尚未 mount 时为 null）
      listener(runtime?.getDisplayedLineIndex() ?? null);
      return () => {
        events.off("displayedLineChange", listener);
      };
    },

    getLogPosition(): RuntimeLogPosition {
      return runtime?.getLogPosition() ?? { lineIndex: null, selections: [] };
    },

    getState(): PlayerState {
      return runtime?.getState() ?? "idle";
    },

    isTheaterMode(): boolean {
      return runtime?.isTheaterMode() ?? false;
    },

    setAutoPlayMode(mode: AutoPlayMode): void {
      ensureRuntime().setAutoPlayMode(mode);
    },

    setAutoPlaySpeedLevel(level: number): void {
      ensureRuntime().setAutoPlaySpeedLevel(level);
    },

    setCanvasResolutionLocked(locked: boolean): void {
      canvasResolutionLocked = locked;
      renderer?.setCanvasResolutionLocked(locked);
    },

    setVolumes(next: StoryVolumes): void {
      volumes = next;
      applyVolumes();
    },

    setDecisionPolicy(policy: DecisionPolicy | null): void {
      ensureRuntime().setDecisionPolicy(policy);
    },

    seekToLine(target, choices, onUpdate) {
      return ensureRuntime().seekToLine(target, choices, onUpdate);
    },

    async skipNode(): Promise<void> {
      if (!mounted) throw new Error("StoryPlayer is not mounted yet");
      await ensureRuntime().skipNode();
    },
  };
}
