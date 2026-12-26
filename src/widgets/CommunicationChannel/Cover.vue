<script setup lang="ts">
import { ref, watch } from "vue";

import RichText from "./RichText.vue";
import { color, type Note, ui } from "./source";

const props = defineProps<{
  note: Note;
  emojis: Record<string, string>;
  detail?: boolean;
}>();
const failed = ref(false);
watch(
  () => props.note.cover,
  () => {
    failed.value = false;
  },
);
</script>

<template>
  <div
    class="cover"
    :class="[note.type, { detail }]"
    :style="{ aspectRatio: String(note.ratio) }"
  >
    <div class="frame">
      <img
        v-if="note.cover && !failed"
        class="art"
        :src="note.cover"
        alt=""
        loading="lazy"
        @error="failed = true"
      />
      <span v-else-if="note.type === 'pic'" class="missing"
        >图片暂时无法显示</span
      >
      <!-- 文字封面与底图使用不同的缩放规则。文字固定在 741 × 509 的排版坐标内。 -->
      <svg
        v-if="note.type === 'text'"
        class="graphic"
        viewBox="0 0 741 509"
        aria-hidden="true"
      >
        <foreignObject x="0" y="0" width="741" height="509">
          <div class="headline">
            <img :src="ui('post-cover-logo')" alt="" />
            <RichText
              class="title"
              :text="note.title"
              :emojis="emojis"
              :style="{
                color: color(note.coverParams?.textColor),
                fontSize: `${Math.min(
                  96,
                  Math.max(12, note.coverParams?.fontSize ?? 38),
                )}px`,
              }"
            />
          </div>
        </foreignObject>
      </svg>
    </div>
    <img
      v-if="note.type === 'music' && note.audio && !detail"
      class="play"
      :src="ui('play')"
      alt="音乐帖"
    />
    <template v-if="!detail">
      <img class="fade" :src="ui('cover-gradient')" alt="" />
      <div
        class="byline"
        :style="{ color: color(note.displayParams?.authorNameColor) }"
      >
        <img
          :src="note.author.avatar || ui('avatar_default')"
          alt=""
          loading="lazy"
        />
        <span>{{ note.author.name }}</span>
      </div>
      <svg
        v-if="note.pictures.length > 1"
        class="stack"
        viewBox="0 0 24 24"
        aria-label="多图"
        role="img"
      >
        <rect x="4" y="5" width="14" height="12" rx="1.5" />
        <path d="M19 8h1q1 0 1 1v10q0 1-1 1H8q-1 0-1-1v-1" />
      </svg>
    </template>
  </div>
</template>

<style scoped>
.cover {
  position: relative;
  width: 100%;
}
.frame {
  position: absolute;
  inset: 0;
  overflow: hidden;
  display: grid;
  place-items: center;
  background: #d9d9d9;
  color: #fff;
}
.art,
.graphic {
  display: block;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  object-fit: cover;
}
.text .art {
  object-fit: fill;
}
.cover:not(.detail) :is(.art, .graphic) {
  transform: scale(1.01);
  transition: transform 0.3s;
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  article:hover .cover:not(.detail) :is(.art, .graphic) {
    transform: scale(1.05);
  }
}
.headline {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 24px;
  padding: 32px 48px;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  color: white;
}
.headline img {
  flex: none;
  width: 176px;
  height: auto;
}
.headline .title {
  font-family: var(--mono);
  max-width: 420px;
  max-height: 180px;
  overflow: hidden;
  line-height: 1.3;
}
.fade {
  position: absolute;
  bottom: -1em;
  left: -0.125em;
  width: calc(100% + 0.25em);
  height: 8em;
  max-width: none;
  pointer-events: none;
  transform: translateY(0.75em);
  display: block;
}
.byline {
  position: absolute;
  display: flex;
  align-items: center;
  top: 1em;
  left: 1.5em;
  gap: 0.625em;
  padding: 0.375em 1em 0.375em 0.375em;
  max-width: calc(100% - 4.8125em);
  color: white;
}
.byline img {
  display: block;
  width: 4em;
  height: 4em;
  flex: none;
  object-fit: cover;
  background: #656565;
  border-radius: 50%;
}
.byline span {
  font: 1.5em/1.45 var(--bold);
  overflow-wrap: anywhere;
}
.stack {
  position: absolute;
  top: 1em;
  right: 1em;
  width: 2.8125em;
  height: 2.8125em;
  fill: none;
  stroke: white;
  stroke-width: 1.25;
  opacity: 0.7;
}
.play {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 5.5625em;
  height: 5.5em;
  transform: translate(-50%, -50%);
}
.missing {
  font-size: 1.5em;
}
</style>
