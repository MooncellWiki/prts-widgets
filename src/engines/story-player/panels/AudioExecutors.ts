import { resolveStoryAudioByKey } from "../asset";
import {
  skipNullArgs,
  boxedParamString,
  exactArg,
  readBooleanParam,
  readTimingParam,
} from "../commandParams";

import type { CommandRegistry, CommandResult } from "../commandRegistry";
import type { ParsedCommandLine, StoryAudio, StoryCommandArgs } from "../types";

function stringArg(args: StoryCommandArgs, key: string): string {
  return boxedParamString(exactArg(args, key));
}

function soundChannel(args: StoryCommandArgs, key = ""): string {
  // _GenAVGSoundChannelName (2791 @ 0x1841C5C60) receives the substituted
  // channel or key. Only a missing channel takes the default.
  const channel = exactArg(args, "channel");
  return channel === undefined ? key : boxedParamString(channel);
}

function durationMs(
  line: ParsedCommandLine,
  key: string,
  fallback = 0,
): number {
  return (readTimingParam(line, key) ?? fallback) * 1000;
}

/**
 * Torappu.AVG.CommonExecutors.GetCommandExecutors (2791 @ 0x1841C2DB0).
 * Each audio executor submits its literal durations to AudioManager and
 * finishes synchronously. StoryAudio manages Web playback and channel fades.
 */
export class AudioExecutors {
  constructor(
    private readonly audio: Omit<StoryAudio, "destroy">,
    private readonly warn: (
      type: "parse" | "missing_asset" | "invalid_parameter",
      detail: string,
      line?: ParsedCommandLine,
    ) => void,
  ) {}

  register(registry: CommandRegistry<CommandResult>): void {
    // 2801 CommonExecutors reads every argument before calling AudioManager.
    // Prepare first so only conversion errors are recoverable on the Web.
    const prepare: Record<string, (line: ParsedCommandLine) => () => void> = {
      // _ExecutePlayMusicCommand (0x184288540)
      playmusic: (line) => {
        const key = stringArg(line.args, "key");
        const volume = readTimingParam(line, "volume") ?? 1;
        const delayMs = durationMs(line, "delay");
        const intro = stringArg(line.args, "intro") || undefined;
        const crossfadeMs = durationMs(line, "crossfade", 0.4);
        return () => {
          this.checkKey(key, "music");
          if (intro && !resolveStoryAudioByKey(intro))
            this.warn("missing_asset", `music intro: ${intro}`);
          // Submit unresolved keys too so the backend can retire the old track.
          void this.audio.playMusic(
            { crossfadeMs, delayMs, intro, key, volume },
            "command",
          );
        };
      },
      // _ExecuteStopMusicCommand (0x1842891D0)
      stopmusic: (line) => {
        const fade = durationMs(line, "fadetime");
        return () => {
          void this.audio.stopMusic(fade);
        };
      },
      // _ExecuteMusicVolumeCommand (0x1842883E0)
      musicvolume: (line) => {
        const fade = durationMs(line, "fadetime");
        const volume = readTimingParam(line, "volume") ?? 1;
        return () => {
          void this.audio.setMusicVolume(volume, fade);
        };
      },
      // _ExecutePlaySoundCommand (0x1842888A0)
      playsound: (line) => {
        const key = stringArg(line.args, "key");
        const channel = soundChannel(line.args, key);
        const volume = readTimingParam(line, "volume") ?? 1;
        const delayMs = durationMs(line, "delay");
        const loop = readBooleanParam(line, "loop") ?? false;
        return () => {
          this.checkKey(key, "sound");
          void this.audio.playSound(
            { channel, delayMs, key, loop, volume },
            "command",
          );
        };
      },
      // _ExecuteStopSoundCommand (0x1842892E0)
      stopsound: (line) => {
        const channel = soundChannel(line.args, stringArg(line.args, "key"));
        const fade = durationMs(line, "fadetime");
        return () => {
          void this.audio.stopSound(channel, fade);
        };
      },
      // _ExecuteSoundVolumeCommand (0x184288C80)
      soundvolume: (line) => {
        const channel = soundChannel(line.args);
        const fade = durationMs(line, "fadetime");
        const volume = readTimingParam(line, "volume") ?? 1;
        return () => {
          void this.audio.setSoundVolume(channel, volume, fade);
        };
      },
    };
    for (const [name, parse] of Object.entries(prepare)) {
      registry.register(name, (line) => {
        // DotNetExtensionMethods.GetFloat/GetBool/GetString require a dictionary.
        if (
          skipNullArgs(line, (detail, source) =>
            this.warn("invalid_parameter", detail, source),
          )
        )
          return "continue";
        let execute: () => void;
        try {
          execute = parse(line);
        } catch (error) {
          if (!(error instanceof TypeError || error instanceof RangeError))
            throw error;
          this.warn("invalid_parameter", error.message, line);
          return "continue";
        }
        execute();
        return "continue";
      });
    }
  }

  /**
   * CommonExecutors.OnReset (2791 @ 0x1841C3920) calls _ResetAudio to fade
   * tracked SOUND channels at story end. ShouldResetOnSkip defaults to false.
   */
  reset(): void {
    this.audio.resetAudio();
  }

  private checkKey(key: string, kind: "music" | "sound"): void {
    if (!key) this.warn("parse", `play${kind} key is empty`);
    else if (!resolveStoryAudioByKey(key))
      this.warn("missing_asset", `${kind}: ${key}`);
  }
}
