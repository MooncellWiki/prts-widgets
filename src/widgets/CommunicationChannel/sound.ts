import { onScopeDispose, ref, watch, type Ref } from "vue";

import { useEventListener } from "@vueuse/core";

import bgmUrl from "./assets/bgm.mp3?url";

import type { Note } from "./source";

const RESUME_DELAY = 300;
const FADE = 1000;

// 每个媒体元素只允许一个音量过渡。新操作会取消陈旧的暂停回调。
function voice(src: string) {
  const el = new Audio();
  el.preload = "none";
  el.src = src;
  let frame = 0;
  let generation = 0;
  let fadingOut = false;
  function ramp(target: number, ms: number) {
    cancelAnimationFrame(frame);
    const first = performance.now();
    const from = el.volume;
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - first) / ms));
      el.volume = from + (target - from) * t;
      if (t < 1) frame = requestAnimationFrame(tick);
      else if (!target) el.pause();
    };
    frame = requestAnimationFrame(tick);
  }
  return {
    el,
    get fadingOut() {
      return fadingOut;
    },
    async play(ms: number) {
      fadingOut = false;
      const id = ++generation;
      cancelAnimationFrame(frame);
      if (el.paused) el.volume = 0;
      try {
        await el.play();
      } catch {
        return false;
      }
      if (id !== generation) return false;
      ramp(1, ms);
      return true;
    },
    pause(immediate = false) {
      fadingOut = true;
      generation++;
      cancelAnimationFrame(frame);
      if (immediate || el.paused) el.pause();
      else ramp(0, FADE);
    },
    dispose() {
      generation++;
      cancelAnimationFrame(frame);
      el.onerror = el.onended = el.ontimeupdate = null;
      el.pause();
      el.removeAttribute("src");
      el.load();
    },
  };
}
type Voice = ReturnType<typeof voice>;

export function useChannelSound(
  selected: Ref<Note | undefined>,
  enabled: Ref<boolean>,
  standalone: boolean,
) {
  const muted = ref(!standalone);
  const playing = ref(false);
  const progress = ref(0);
  const failed = ref(false);
  let bgm: Voice | undefined, post: Voice | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false,
    starting = false,
    suspended = document.hidden,
    holding = false;
  let revision = 0;
  function cancelResume() {
    clearTimeout(timer);
    timer = undefined;
  }
  async function start() {
    if (
      !enabled.value ||
      muted.value ||
      playing.value ||
      holding ||
      suspended ||
      starting ||
      timer !== undefined ||
      (bgm && !bgm.el.paused && !bgm.fadingOut)
    )
      return;
    if (!bgm) {
      bgm = voice(bgmUrl);
      bgm.el.loop = true;
    }
    const current = bgm;
    starting = true;
    const played = await current.play(started ? FADE : 2000);
    if (current === bgm) {
      starting = false;
      if (played) started = true;
    }
  }
  function toggleBgm() {
    muted.value = !muted.value;
    if (muted.value) bgm?.pause();
    else start();
  }
  function resumeSoon() {
    holding = false;
    playing.value = false;
    cancelResume();
    timer = setTimeout(() => {
      timer = undefined;
      start();
    }, RESUME_DELAY);
  }
  function failPost() {
    failed.value = true;
    resumeSoon();
  }
  async function togglePost() {
    if (!post || failed.value || suspended) return;
    const op = ++revision;
    cancelResume();
    if (playing.value) {
      post.pause();
      playing.value = false;
      holding = true;
      timer = setTimeout(resumeSoon, FADE);
      return;
    }
    holding = true;
    playing.value = true;
    starting = false;
    bgm?.pause();
    const ok = await post.play(FADE);
    if (op !== revision) return;
    if (!ok) {
      if (post.el.error) failPost();
      else resumeSoon();
    }
  }
  function release() {
    revision++;
    cancelResume();
    post?.dispose();
    post = undefined;
    progress.value = 0;
    holding = playing.value = failed.value = false;
  }
  watch(selected, (note) => {
    release();
    if (note?.type === "music" && note.audio) {
      post = voice(note.audio);
      const el = post.el;
      el.ontimeupdate = () => {
        progress.value =
          el.duration > 0 ? Math.min(1, el.currentTime / el.duration) : 0;
      };
      post.el.onended = resumeSoon;
      post.el.onerror = failPost;
      togglePost();
    } else start();
  });
  function suspend() {
    suspended = true;
    revision++;
    cancelResume();
    playing.value = holding = false;
    post?.pause(true);
    bgm?.pause(true);
    starting = false;
  }
  function resume() {
    suspended = document.hidden;
    start();
  }
  watch(enabled, (active) => {
    if (active) resume();
    else suspend();
  });
  useEventListener(document, "visibilitychange", () =>
    document.hidden ? suspend() : resume(),
  );
  useEventListener(window, ["blur", "pagehide"], suspend);
  useEventListener(window, ["focus", "pageshow"], resume);
  useEventListener(window, ["pointerdown", "keydown", "touchend"], start);
  onScopeDispose(() => {
    release();
    bgm?.dispose();
    bgm = undefined;
  });
  return { muted, playing, progress, failed, toggleBgm, togglePost };
}
