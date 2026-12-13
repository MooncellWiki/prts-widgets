import { computed, reactive, watch } from "vue";

import type { StoryVolumes } from "./engine/types";

const STORAGE_KEY = "prts.storyPlayer.volume";

export const volumeLabels = {
  music: "背景音乐",
  sound: "剧情音效",
  video: "视频原声",
} satisfies Record<keyof StoryVolumes, string>;

function loadSettings() {
  const settings = {
    music: { enabled: true, volume: 100 },
    sound: { enabled: true, volume: 100 },
    video: { enabled: true, volume: 100 },
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    for (const [key, channel] of Object.entries(settings)) {
      const value = saved?.[key];
      if (typeof value?.enabled === "boolean") channel.enabled = value.enabled;
      if (
        Number.isInteger(value?.volume) &&
        value.volume >= 0 &&
        value.volume <= 100
      )
        channel.volume = value.volume;
    }
  } catch {
    // 存储不可用或内容损坏时沿用默认音量。
  }
  return settings;
}

export function useVolumeSettings() {
  const settings = reactive(loadSettings());
  watch(settings, () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // 无法保存时，本次播放仍可调节。
    }
  });

  const gain = (key: keyof StoryVolumes) => {
    const { enabled, volume } = settings[key];
    return enabled ? volume / 100 : 0;
  };
  const volumes = computed<StoryVolumes>(() => ({
    music: gain("music"),
    sound: gain("sound"),
    video: gain("video"),
  }));
  return { settings, volumes };
}
