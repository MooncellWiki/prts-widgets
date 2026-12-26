<script setup lang="ts">
import { computed, ref } from "vue";

import { AkIcon } from "@mooncellwiki/prts-design-vue";

import RichText from "./RichText.vue";
import { color, duration, type Note } from "./source";

const props = defineProps<{
  note: Note;
  emojis: Record<string, string>;
  detail?: boolean;
}>();
const failed = ref(false);
const style = computed(() => {
  const c = props.note.coverParams;
  return {
    aspectRatio: String(props.note.ratio),
    "--ink": color(c?.textColor) || "white",
    "--tint": color(c?.gradientColor) || "#34528e",
    "--hue": String(Number(c?.fluid?.hue ?? 174)),
    "--mask": `${Math.min(100, Math.max(0, c?.maskOpacity ?? 87))}%`,
    "--range": `${Math.min(100, Math.max(0, c?.maskRange ?? 96))}%`,
    "--blur": `${Math.min(40, Math.max(0, c?.backgroundBlur ?? 8)) / 7.41}cqw`,
    "--size": `${Math.min(96, Math.max(12, c?.fontSize ?? 38)) / 7.41}cqw`,
  };
});
</script>

<template>
  <div class="cover" :class="note.type" :style="style">
    <img
      v-if="note.cover && !failed"
      :key="note.cover"
      :src="note.cover"
      alt=""
      class="art"
      loading="lazy"
      @error="failed = true"
    />
    <span v-else-if="note.type === 'pic'" class="missing"
      >图片暂时无法显示</span
    >
    <div v-if="note.type === 'text'" class="headline">
      <svg
        viewBox="0 0 80 72"
        fill="none"
        stroke="currentColor"
        stroke-width="3"
        aria-hidden="true"
      >
        <path d="M5 8h70v48H38L23 66V56H5z" />
        <path
          d="M15 33h9m5-10v20m8-26v32m8-28v24m8-18v12m5-6h8"
          stroke-width="4"
        />
      </svg>
      <RichText :text="note.title || note.content" :emojis="emojis" />
    </div>
    <template v-if="note.type === 'music'">
      <div class="wave" aria-hidden="true">
        <i
          v-for="n in 69"
          :key="n"
          :style="{
            height: `${12 + Math.sin(n * 1.2) ** 2 * 70 * Math.sin(n / 22)}%`,
          }"
        />
      </div>
      <span v-if="!detail" class="play"
        ><AkIcon :name="note.audio ? 'play' : 'mic'" :size="30"
      /></span>
      <span v-if="note.music?.durationSec" class="time">{{
        duration(note.music.durationSec)
      }}</span>
    </template>
    <div
      v-if="!detail"
      class="byline"
      :style="{ color: color(note.displayParams?.authorNameColor) }"
    >
      <img
        v-if="note.author.avatar"
        :src="note.author.avatar"
        alt=""
        loading="lazy"
      />
      <b v-else>{{ note.author.name[0] }}</b>
      <span>{{ note.author.name }}</span>
    </div>
    <span v-if="!detail && note.pictures.length > 1" class="stack">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="6" y="3" width="15" height="15" rx="3" />
        <path d="M16 21H6q-3 0-3-3V8" />
      </svg>
      {{ note.pictures.length }}
    </span>
  </div>
</template>

<style scoped>
.cover {
  position: relative;
  isolation: isolate;
  container-type: inline-size;
  display: grid;
  place-items: center;
  width: 100%;
  overflow: hidden;
  color: #fff;
  background: #556478;
}
.art,
.cover::after {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  z-index: -2;
  display: block;
}
.cover::after {
  content: "";
  z-index: -1;
  background: linear-gradient(180deg, #10172266, transparent 43%);
}
.text {
  background: var(--tint);
}
.text .art {
  filter: blur(var(--blur));
  transform: scale(1.15);
}
.text::after {
  background:
    linear-gradient(
      30deg,
      color-mix(in srgb, var(--tint) var(--mask), transparent) 12%,
      transparent var(--range)
    ),
    linear-gradient(#1113, transparent);
}
.headline {
  display: flex;
  align-items: center;
  gap: 5cqw;
  width: 84%;
  color: var(--ink);
  font-size: clamp(14px, var(--size), 42px);
  line-height: 1.35;
  letter-spacing: 0.015em;
  font-weight: 650;
  text-shadow: 0 1px 12px #0002;
}
.headline svg {
  flex: 0 0 22%;
  width: 22%;
}
.headline .markup {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  overflow: hidden;
}
.byline,
.stack,
.time {
  position: absolute;
  display: flex;
  align-items: center;
  gap: var(--ak-space-2);
  top: var(--ak-space-3);
  left: var(--ak-space-4);
  font-weight: 650;
  color: white;
  text-shadow: 0 1px 4px #000a;
  max-width: 75%;
}
.byline span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.byline img,
.byline b {
  display: grid;
  place-items: center;
  flex: none;
  width: clamp(28px, 8cqw, 48px);
  aspect-ratio: 1;
  object-fit: cover;
  border-radius: 50%;
  background: #233948;
  border: 1px solid #fff9;
  color: white;
}
.stack,
.time {
  left: auto;
  right: var(--ak-space-3);
  padding: 3px var(--ak-space-2);
  background: #10243780;
  border-radius: 20px;
  font: var(--ak-fs-xs) var(--ak-font-mono);
  gap: var(--ak-space-1);
}
.stack svg {
  width: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
}
.time {
  top: auto;
  bottom: var(--ak-space-3);
}
.music {
  background:
    radial-gradient(
      ellipse at 100% 80%,
      hsl(calc(var(--hue) + 38) 91% 72%),
      transparent 46%
    ),
    radial-gradient(
      ellipse at 12% 18%,
      hsl(calc(var(--hue) - 32) 65% 60%),
      transparent 58%
    ),
    linear-gradient(
      142deg,
      hsl(var(--hue) 80% 16%),
      hsl(var(--hue) 60% 44%) 50%,
      #132848
    );
}
.music .art {
  opacity: 0.52;
  mix-blend-mode: luminosity;
}
.wave {
  display: flex;
  align-items: center;
  gap: 0.65cqw;
  transform: rotate(-8deg);
  width: 110%;
  height: 63%;
  position: absolute;
  justify-content: center;
}
.wave i {
  background: linear-gradient(transparent, #fffd, transparent);
  width: 1cqw;
}
.play {
  display: grid;
  place-items: center;
  width: 16cqw;
  aspect-ratio: 1;
  border-radius: 50%;
  background: #14263c50;
  backdrop-filter: blur(8px);
  border: 1px solid #fffd;
  color: white;
}
.missing {
  font-size: var(--ak-fs-sm);
}
</style>
