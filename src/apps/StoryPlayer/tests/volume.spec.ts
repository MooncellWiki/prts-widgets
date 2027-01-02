import { effectScope, nextTick, reactive } from "vue";

import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { useVolumeSettings } from "@/apps/StoryPlayer/state/volume";

const STORAGE_KEY = "prts.storyPlayer.volume";

function openSettings() {
  const scope = effectScope();
  onTestFinished(() => scope.stop());
  return reactive(scope.run(useVolumeSettings)!);
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem(STORAGE_KEY);
});

describe("StoryPlayer volume preferences", () => {
  it("shares changes between open players without overwriting another channel", async () => {
    const first = openSettings();
    const second = openSettings();
    await nextTick();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();

    first.settings.music.enabled = false;
    await nextTick();
    expect(second.volumes.music).toBe(0);

    second.settings.sound.volume = 15;
    await nextTick();
    expect(first.volumes.sound).toBe(0.15);
    expect(openSettings().volumes).toEqual({ music: 0, sound: 0.15, video: 1 });
  });

  it("validates each saved field independently", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        music: { enabled: false, volume: 101 },
        sound: { enabled: "false", volume: 25 },
      }),
    );
    expect(openSettings().settings).toEqual({
      music: { enabled: false, volume: 100 },
      sound: { enabled: true, volume: 25 },
      video: { enabled: true, volume: 100 },
    });
  });

  it("applies valid changes from another tab and ignores broken JSON", async () => {
    const player = openSettings();
    await nextTick();
    const update = (newValue: string) =>
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: STORAGE_KEY,
          storageArea: localStorage,
          newValue,
        }),
      );

    update(JSON.stringify({ video: { volume: 40 }, sound: { volume: -1 } }));
    expect(player.volumes).toEqual({ music: 1, sound: 1, video: 0.4 });
    update("{");
    expect(player.volumes.video).toBe(0.4);
  });

  it("keeps volume controls usable when access to localStorage is blocked", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("Storage blocked", "SecurityError");
    });
    const player = openSettings();
    player.settings.video.volume = 30;
    expect(player.volumes.video).toBe(0.3);
  });
});
