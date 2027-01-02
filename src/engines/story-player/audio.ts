import { Assets } from "pixi.js";

import { resolveStoryAudioByKey } from "./asset";

import type { Context } from "./context";
import type {
  PlayMusicInput,
  PlaySoundInput,
  StoryAudio,
  StoryRenderer,
  StoryVolumes,
} from "./types";
import type { IMediaInstance, Sound } from "@pixi/sound";

function nowMs(): number {
  if (typeof performance !== "undefined") return performance.now();
  return Date.now();
}

// AudioChannel.Stop takes the immediate branch within ±0.01 seconds.
const INSTANT_STOP_MS = 10;
const VOLUME_UPDATE_MS = 16;

function sourceDelayMs(delayMs: number): number {
  // UnityAudioPlayback._PlayAudioImpl (2791 @ 0x18427C470) treats delays
  // below 0.01s as immediate. AudioSource.PlayDelayed clamps negatives to 0.
  return delayMs >= 10 ? delayMs : 0;
}

interface Playback {
  kind: "music" | "sound";
  cancelDelay?: () => void;
  fade?: { volumeAt: (time: number) => number; cancel: () => void };
  volume: number;
  instance: IMediaInstance | null;
}

interface MusicPlayback extends Playback {
  introUrl: string | null;
  loopUrl: string;
  cancelRecycle?: () => void;
}

interface SoundPlayback extends Playback {
  loop: boolean;
  stopFade?: Promise<void>;
}

/**
 * Native provenance: the music and sound commands in
 * `Torappu.AVG.CommonExecutors` use `AudioManager` and `AudioChannel`.
 * A logical channel carries the base volume independently of its PIXI instance.
 */
export class HtmlStoryAudio implements StoryAudio {
  private readonly context: Context;
  private destroyed = false;
  private closing = false;
  private volumes: Pick<StoryVolumes, "music" | "sound"> = {
    music: 1,
    sound: 1,
  };
  private musicAudio: MusicPlayback | null = null;
  private dropOneShots = false;
  private readonly soundCache = new Map<string, Sound>();
  private readonly soundChannels = new Map<string, SoundPlayback>();
  /**
   * Native provenance: `CommonExecutors.m_allSoundChannels`. playsound adds its
   * channel as the command executes (before any delay), stopsound removes it,
   * and `_ResetAudio` sweeps only what is left. A channel the script already
   * stopped keeps its own fade instead of being cut to the reset fade.
   */
  private readonly avgSoundChannels = new Set<string>();

  // Renamed/outgoing channels still belong to the player until their fade ends.
  private readonly retiring = new Set<MusicPlayback>();

  constructor(
    context: Context,
    private readonly frames?: Pick<
      StoryRenderer,
      "currentFrameTimeMs" | "onFrameUpdate"
    >,
  ) {
    this.context = context;
  }

  destroy(): void {
    this.destroyed = true;
    this.stopAllMusic();

    for (const sound of this.soundChannels.values()) this.stopPlayback(sound);
    this.soundChannels.clear();
    this.avgSoundChannels.clear();
  }

  async finishSoundFades(): Promise<void> {
    // Web adaptation: the lobby releases music immediately. The audio object
    // stays alive for the SOUND stops already submitted by the finished story.
    this.closing = true;
    this.stopAllMusic();
    const fades: Promise<void>[] = [];
    for (const [channel, sound] of this.soundChannels) {
      if (sound.stopFade) {
        fades.push(sound.stopFade);
      } else {
        this.soundChannels.delete(channel);
        this.stopPlayback(sound);
      }
    }
    await Promise.all(fades);
    this.destroy();
  }

  // Web 音量只作用于实例。保留脚本基准音量、淡变和播放位置，静音期间也照常推进。
  setVolumes(volumes: Pick<StoryVolumes, "music" | "sound">): void {
    this.volumes = volumes;
    if (this.musicAudio) this.applyVolume(this.musicAudio);
    for (const music of this.retiring) this.applyVolume(music);
    for (const sound of this.soundChannels.values()) this.applyVolume(sound);
  }

  /**
   * Web 适配：行号跳转期间不播一次性音效。只静音的话，快进攒下的音效会在恢复
   * 音量时一起露出尾音。原生 Reader / Pure 模式同样丢弃非循环的 playsound
   * （_ExecutePlaySoundCommand，2801 @ 0x1842888A0）。
   */
  setDropOneShots(drop: boolean): void {
    this.dropOneShots = drop;
    if (!drop) return;
    for (const [channel, sound] of this.soundChannels) {
      if (sound.loop) continue;
      this.soundChannels.delete(channel);
      this.stopPlayback(sound);
    }
  }

  async playMusic(input: PlayMusicInput, source?: "command"): Promise<void> {
    if (this.destroyed) return;

    // AssetMusicInfo.IsSameAudio (2791 @ 0x1869FC010) compares substituted
    // intro and loop paths. Resolve the Web URLs before comparing them.
    const mainUrl = this.resolveAudioUrl(input.key, source);
    const introUrl = input.intro
      ? this.resolveAudioUrl(input.intro, source)
      : null;
    const hasUrls = mainUrl !== null && (!input.intro || introUrl !== null);
    const previous = this.musicAudio;
    if (
      hasUrls &&
      previous?.introUrl === introUrl &&
      previous.loopUrl === mainUrl
    ) {
      // Same music uses AudioChannel.set_volume (2791 @ 0x184253E20).
      previous.fade?.cancel();
      this.setVolume(previous, input.volume);
      return;
    }

    // AudioManager._PlayAudio<MusicParam> renames and stops the outgoing
    // channel before loading its successor. The successor owns MUSIC while
    // its playback is scheduled (2791 VA 0x184675C8E).
    if (previous) {
      this.musicAudio = null;
      if (previous.cancelRecycle) {
        previous.cancelRecycle();
      } else {
        this.retiring.add(previous);
        void this.fadeOutMusic(previous, input.crossfadeMs);
      }
    }

    // AudioClipManager.LoadMusic (2791 @ 0x1842708A0) rejects the whole
    // request when an explicitly named intro or loop fails to load.
    if (!hasUrls) return;
    const crossfade = previous !== null && input.crossfadeMs > INSTANT_STOP_MS;
    const next: MusicPlayback = {
      kind: "music",
      introUrl,
      loopUrl: mainUrl,
      instance: null,
      volume: crossfade ? 0 : input.volume,
    };
    this.musicAudio = next;

    // _PlayAudio<MusicParam> (2791 @ 0x184675C80) adds the signed script
    // delay to the fade-in's start time, before the source's delay threshold.
    const commandTime = nowMs();
    const delayMs = input.delayMs + (crossfade ? input.crossfadeMs : 0);
    if (crossfade)
      void this.fadeVolume(next, input.volume, input.crossfadeMs, {
        startTime: this.tweenNowMs() + delayMs,
      });
    await this.playMusicClip(
      next,
      introUrl ?? mainUrl,
      introUrl ? mainUrl : undefined,
      commandTime + sourceDelayMs(delayMs),
    );
  }

  async stopMusic(fadeMs: number): Promise<void> {
    const music = this.musicAudio;
    if (!music || music.cancelRecycle) return;
    if (Math.abs(fadeMs) > INSTANT_STOP_MS) {
      await this.fadeOutMusic(music, fadeMs);
      return;
    }

    // AudioChannel._Stop (2791 @ 0x184253530) halts playback immediately.
    // AudioManager.Update (0x1819C4650) still owns recycling. An identical
    // playmusic in this command batch hits the old channel's same-track branch.
    this.setVolume(music, 0);
    music.cancelRecycle = this.onNextAudioUpdate(() => {
      music.cancelRecycle?.();
      if (this.musicAudio === music) this.musicAudio = null;
    });
    this.stopPlayback(music);
  }

  async playSound(input: PlaySoundInput, source?: "command"): Promise<void> {
    if (this.destroyed) return;

    const url = this.resolveAudioUrl(input.key, source);

    // _PlayAudio<SoundParam> (2791 VA 0x1846765C0) stops the old sound and
    // then loads the requested clip, including keys with no Web URL.
    const channel = this.soundChannelName(input.channel);
    const previous = this.soundChannels.get(channel);
    this.avgSoundChannels.add(channel);
    // 丢弃的一次性音效仍要顶掉同通道的旧声音，跳转结束时哪些循环音效仍在播才和正常播放一致。
    if (!url || (this.dropOneShots && !input.loop)) {
      this.soundChannels.delete(channel);
      this.stopPlayback(previous ?? null);
      return;
    }

    // The waiting replacement can receive a volume tween or a scheduled stop.
    const sound: SoundPlayback = {
      kind: "sound",
      loop: input.loop,
      instance: null,
      volume: input.volume,
    };
    this.soundChannels.set(channel, sound);
    this.stopPlayback(previous ?? null);

    const ownsChannel = () => this.soundChannels.get(channel) === sound;
    const startTime = nowMs() + sourceDelayMs(input.delayMs);
    const clip = await this.getSound(url);
    if (!ownsChannel()) return;
    if (!clip) {
      this.soundChannels.delete(channel);
      this.stopPlayback(sound);
      return;
    }

    await this.waitForStart(sound, startTime);
    // AudioChannel.Update (2791 @ 0x184252F30) or its fallback releases the
    // channel. A source can start between the deadline and that update.
    if (!ownsChannel()) return;

    const instance = await this.playPlayback(clip, {
      complete: input.loop
        ? undefined
        : () => {
            // PIXI recycles completed instances. Retire any tween still writing to it.
            sound.fade?.cancel();
            sound.instance = null;
            if (ownsChannel()) this.soundChannels.delete(channel);
          },
      loop: input.loop,
      volume: this.currentVolume(sound) * this.volumes.sound,
    });

    this.claimPlayback(sound, instance, ownsChannel());
    if (!instance && ownsChannel()) {
      this.soundChannels.delete(channel);
      this.stopPlayback(sound);
    }
  }

  async stopSound(channel: string, fadeMs: number): Promise<void> {
    const channelName = this.soundChannelName(channel);
    this.avgSoundChannels.delete(channelName);

    const sound = this.soundChannels.get(channelName);
    if (sound) await this.fadeOutSound(channelName, sound, fadeMs);
  }

  /**
   * Native `_ResetAudio` fades every channel it stops with the serialized
   * `_soundDefaultFadeTime` = 0.5s, measured off the AVGController prefab's
   * `panel_common_executors` node — identical on Android 2.7.61 APK
   * (sharedassets1.assets, MonoBehaviour path_id 4091) and the live PC 2.7.91
   * client (sharedassets1.assets, path_id 4283, file MD5 matches the CDN
   * manifest).
   */
  resetAudio(): void {
    // Native provenance: `CommonExecutors.OnReset -> _ResetAudio` (2791 VA
    // 0x1841C6200): StopChannel(name, 0.5) for each name in
    // m_allSoundChannels -> AudioChannel.Stop 0.5s linear fade-out, then the
    // set is cleared. MUSIC is global and untouched.
    //
    // A scheduled sound can start while its channel is still fading.
    for (const channelName of this.avgSoundChannels) {
      const sound = this.soundChannels.get(channelName);
      if (sound) void this.fadeOutSound(channelName, sound, 500);
    }
    this.avgSoundChannels.clear();
  }

  async setSoundVolume(
    channel: string,
    volume: number,
    fadeMs: number,
  ): Promise<void> {
    const sound = this.soundChannels.get(this.soundChannelName(channel));
    if (!sound) return;

    sound.stopFade = undefined;
    await this.fadeVolume(sound, volume, fadeMs);
  }

  async setMusicVolume(volume: number, fadeMs: number): Promise<void> {
    // Native provenance: `CommonExecutors._ExecuteMusicVolumeCommand` and
    // `AudioChannel.TweenVolume`. The new tween replaces a scheduled fade-in
    // and starts now, including while the clip is still waiting to play.
    if (!this.musicAudio || this.musicAudio.cancelRecycle) return;

    await this.fadeVolume(this.musicAudio, volume, fadeMs);
  }

  private fadeVolume(
    playback: Playback,
    targetVolume: number,
    durationMs: number,
    {
      startTime = this.tweenNowMs(),
      onComplete,
    }: { startTime?: number; onComplete?: () => void } = {},
  ): Promise<void> {
    // Native AudioChannel.TweenVolume takes over at the current volume and
    // replaces the whole tween, including m_stopWhenTweenEnd.
    const startVolume = this.currentVolume(playback);
    playback.fade?.cancel();
    if (targetVolume < 0) {
      // AudioChannel.Update (2791 @ 0x184252F30) skips negative targets.
      return Promise.resolve();
    }

    const endTime = startTime + durationMs;
    const volumeAt = (time: number) => {
      if (durationMs <= 0) return startVolume;
      const elapsed = time - startTime;
      const progress = Math.max(0, Math.min(1, elapsed / durationMs));
      return startVolume + (targetVolume - startVolume) * progress;
    };

    // AudioManager.Update (2791 @ 0x1819C4650) advances the channels before
    // the command coroutine, using the same unscaled timestamp for the frame.
    return new Promise<void>((resolve) => {
      let cancelFallback: (() => void) | undefined;
      let stopUpdating: (() => void) | undefined;
      const settle = () => {
        cancelFallback?.();
        stopUpdating?.();
        playback.fade = undefined;
        resolve();
      };
      playback.fade = { volumeAt, cancel: settle };

      const complete = () => {
        this.setVolume(playback, targetVolume);
        settle();
        onComplete?.();
      };
      const tick = (time: number) => {
        // AudioChannel.Update (2791 @ 0x184252F30) checks start time first,
        // even for a negative duration. At a positive fade's deadline the
        // channel is silent and commands can still take over.
        if (time > startTime && time > endTime) {
          complete();
          return;
        }

        this.setVolume(playback, volumeAt(time));
        scheduleTick(time);
      };
      const scheduleTick = (time: number) => {
        const delay =
          durationMs <= 0
            ? VOLUME_UPDATE_MS
            : Math.min(VOLUME_UPDATE_MS, endTime - time);
        cancelFallback?.();
        cancelFallback = this.scheduleUpdateFallback(
          () => tick(nowMs()),
          Math.max(1, Math.ceil(delay)),
        );
      };

      stopUpdating = this.frames?.onFrameUpdate(({ nowMs }) => tick(nowMs));
      scheduleTick(nowMs());
    });
  }

  private async playMusicClip(
    music: MusicPlayback,
    url: string,
    loopUrl?: string,
    startTime = nowMs(),
  ): Promise<void> {
    // Load during the wait. A slow load can delay the browser's start, while
    // the volume tween still runs on the channel's command-time clock.
    const clip = await this.getSound(url);
    if (!this.ownsMusic(music)) return;
    if (!clip) {
      await this.fadeOutMusic(music, 0);
      return;
    }

    if (startTime > nowMs()) {
      await this.waitForStart(music, startTime);
      if (!this.ownsMusic(music)) return;
    }

    // UnityAudioSchedule plays the loop on the same logical channel. Renaming
    // the channel for fade-out leaves that transition scheduled.
    const instance = await this.playPlayback(clip, {
      complete: loopUrl
        ? () => {
            music.instance = null;
            if (this.ownsMusic(music)) void this.playMusicClip(music, loopUrl);
          }
        : undefined,
      loop: !loopUrl,
      volume: this.currentVolume(music) * this.volumes.music,
    });
    this.claimPlayback(music, instance, this.ownsMusic(music));
    if (!instance && this.ownsMusic(music)) await this.fadeOutMusic(music, 0);
  }

  private ownsMusic(playback: MusicPlayback): boolean {
    return (
      !this.destroyed &&
      !playback.cancelRecycle &&
      (this.musicAudio === playback || this.retiring.has(playback))
    );
  }

  private onNextAudioUpdate(advance: () => void): () => void {
    const stopUpdating = this.frames?.onFrameUpdate(advance);
    const cancelFallback = this.scheduleUpdateFallback(
      advance,
      VOLUME_UPDATE_MS,
    );
    return () => {
      stopUpdating?.();
      cancelFallback();
    };
  }

  private usesFrameUpdates(): boolean {
    return (
      this.frames !== undefined &&
      !this.closing &&
      (typeof document === "undefined" || !document.hidden)
    );
  }

  private scheduleUpdateFallback(
    advance: () => void,
    delayMs: number,
  ): () => void {
    // Web audio stays active while the page is hidden or the canvas is detached.
    // While frames are available, leave channel state to their update phase.
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (this.usesFrameUpdates()) timer = setTimeout(tick, VOLUME_UPDATE_MS);
      else advance();
    };
    timer = setTimeout(tick, delayMs);
    return () => clearTimeout(timer);
  }

  private fadeAndStop(
    playback: Playback,
    durationMs: number,
    release?: () => void,
  ): Promise<void> {
    // AudioChannel.Stop keeps the channel addressable until an uninterrupted
    // fade reaches zero. A later TweenVolume replaces its stop callback.
    const stop = () => {
      release?.();
      this.stopPlayback(playback);
    };
    if (Math.abs(durationMs) <= INSTANT_STOP_MS) {
      this.setVolume(playback, 0);
      stop();
      return Promise.resolve();
    }
    return this.fadeVolume(playback, 0, durationMs, {
      onComplete: stop,
    });
  }

  private fadeOutSound(
    channel: string,
    playback: SoundPlayback,
    fadeMs: number,
  ): Promise<void> {
    playback.stopFade = this.fadeAndStop(playback, fadeMs, () => {
      if (this.soundChannels.get(channel) === playback)
        this.soundChannels.delete(channel);
    });
    return playback.stopFade;
  }

  private fadeOutMusic(playback: MusicPlayback, fadeMs: number): Promise<void> {
    return this.fadeAndStop(playback, fadeMs, () => {
      if (this.musicAudio === playback) this.musicAudio = null;
      this.retiring.delete(playback);
    });
  }

  private stopAllMusic(): void {
    this.musicAudio?.cancelRecycle?.();
    this.stopPlayback(this.musicAudio);
    this.musicAudio = null;
    for (const music of this.retiring) this.stopPlayback(music);
    this.retiring.clear();
  }

  private soundChannelName(channel: string): string {
    return `avgsound_${channel}`;
  }

  private tweenNowMs(): number {
    // AudioChannel.TweenVolume uses Time.unscaledTime, which is fixed for the
    // frame even when the command coroutine dispatches late in its update.
    return this.frames?.currentFrameTimeMs ?? nowMs();
  }

  private currentVolume(playback: Playback): number {
    // Native commands and clip starts use the base volume left by the last
    // AudioChannel.Update. Without a frame clock, sample the Web timer tween.
    if (this.frames) return playback.volume;
    return playback.fade?.volumeAt(nowMs()) ?? playback.volume;
  }

  private setVolume(playback: Playback, volume: number): void {
    playback.volume = volume;
    this.applyVolume(playback);
  }

  private applyVolume(playback: Playback): void {
    if (playback.instance)
      playback.instance.volume = playback.volume * this.volumes[playback.kind];
  }

  /**
   * Hand `instance` to `playback` only while it still owns its channel.
   * Otherwise stop it right here: an instance that was never written back is
   * unreachable from `stopPlayback`, which reads `playback.instance`.
   */
  private claimPlayback(
    playback: Playback,
    instance: IMediaInstance | null,
    stillOwned: boolean,
  ): void {
    if (this.destroyed || !stillOwned) {
      instance?.stop();
      return;
    }

    playback.instance = instance;
    if (instance) this.setVolume(playback, this.currentVolume(playback));
  }

  private waitForStart(playback: Playback, startTime: number): Promise<void> {
    const remainingMs = startTime - nowMs();
    if (remainingMs <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        if (playback.cancelDelay === done) playback.cancelDelay = undefined;
        resolve();
      };
      const timer = setTimeout(done, remainingMs);
      playback.cancelDelay = done;
    });
  }

  private stopPlayback(playback: Playback | null): void {
    if (!playback) return;

    playback.cancelDelay?.();
    playback.fade?.cancel();
    playback.instance?.stop();
    playback.instance = null;
  }

  private async getSound(url: string): Promise<Sound | null> {
    const existing = this.soundCache.get(url);
    if (existing) return existing;

    const cached = Assets.get<Sound>(url);
    if (cached) {
      this.soundCache.set(url, cached);
      return cached;
    }

    try {
      const loaded = await Assets.load<Sound>(url);
      this.soundCache.set(url, loaded);
      return loaded;
    } catch {
      return null;
    }
  }

  private async playPlayback(
    clip: Sound,
    options: Parameters<Sound["play"]>[0],
  ): Promise<IMediaInstance | null> {
    try {
      const result = clip.play(options);
      if (result instanceof Promise) return await result.catch(() => null);
      return result;
    } catch {
      return null;
    }
  }

  private resolveAudioUrl(key: string, source?: "command"): string | null {
    // Direct Web calls can pass aliases. Parser output (including a literal
    // "$name" obtained from a $values wrapper) must never go through a second lookup.
    const raw = resolveStoryAudioByKey(
      key,
      source === "command" ? undefined : this.context.audioVariables,
    );
    return raw ?? null;
  }
}
