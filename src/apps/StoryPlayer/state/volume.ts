import { computed } from "vue";

import { useStorage } from "@vueuse/core";

import type { StoryVolumes } from "@/engines/story-player/types";

const STORAGE_KEY = "prts.storyPlayer.volume";

export const volumeLabels = {
  music: "背景音乐",
  sound: "剧情音效",
  video: "视频原声",
} satisfies Record<keyof StoryVolumes, string>;

function createSettings(raw?: string) {
  const settings = {
    music: { enabled: true, volume: 100 },
    sound: { enabled: true, volume: 100 },
    video: { enabled: true, volume: 100 },
  };
  if (!raw) return settings;

  const saved = JSON.parse(raw);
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
  return settings;
}

export function useVolumeSettings() {
  // 让 useStorage 读取默认存储，浏览器禁用 localStorage 时仍可在内存中调节。
  const settings = useStorage(STORAGE_KEY, createSettings(), undefined, {
    writeDefaults: false,
    serializer: { read: createSettings, write: JSON.stringify },
    onError() {
      // 存储不可用或内容损坏时保留当前设置。
    },
  });

  const gain = (key: keyof StoryVolumes) => {
    const { enabled, volume } = settings.value[key];
    return enabled ? volume / 100 : 0;
  };
  const volumes = computed<StoryVolumes>(() => ({
    music: gain("music"),
    sound: gain("sound"),
    video: gain("video"),
  }));
  return { settings, volumes };
}
