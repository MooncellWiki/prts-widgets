<script setup lang="ts">
import { ref, watch } from "vue";

import { color, type Note, ui } from "../data";

import RichText from "./RichText.vue";

const props = defineProps<{
  note: Note;
  emojis: Record<string, string>;
  detail?: boolean;
  /** 只画作者、渐变和角标，用于详情转场时叠加在飞行的封面上。 */
  bare?: boolean;
}>();
const status = ref<"loading" | "loaded" | "failed">("loading");
watch(
  () => props.note.cover,
  (cover) => {
    status.value = cover ? "loading" : "failed";
  },
  { immediate: true },
);
</script>

<template>
  <div
    class="cover"
    :class="[note.type, { inset: detail }]"
    :style="{ aspectRatio: String(note.ratio) }"
  >
    <div v-if="!bare" class="frame">
      <div class="lens">
        <img
          v-if="status === 'failed' && note.type !== 'text'"
          class="broken"
          :src="ui('image-error')"
          alt="图片暂时无法显示"
        />
        <img
          v-if="note.cover && status !== 'failed'"
          class="art"
          :class="{ loaded: status === 'loaded' }"
          :src="note.cover"
          alt=""
          loading="lazy"
          @load="status = 'loaded'"
          @error="status = 'failed'"
        />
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
    </div>
    <template v-if="!detail">
      <i class="fade" />
      <img
        v-if="note.type === 'music'"
        class="play"
        :src="ui('play')"
        alt="音乐帖"
      />
      <div
        class="byline"
        :style="{ color: color(note.displayParams?.authorNameColor) }"
      >
        <span class="avatar">
          <img :src="ui('avatar_default')" alt="" />
          <img
            v-if="note.author.avatar"
            :src="note.author.avatar"
            alt=""
            loading="lazy"
          />
        </span>
        <span class="name">{{ note.author.name }}</span>
      </div>
      <svg
        v-if="note.type === 'pic' && note.pictures.length > 1"
        class="stack"
        viewBox="0 0 20 20"
        aria-label="多图"
        role="img"
      >
        <path
          d="M13 6h1.5A1.5 1.5 0 0 1 16 7.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 6 14.5V13"
        />
        <rect x="3" y="3" width="10" height="10" rx="1.5" />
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
}
.lens {
  position: absolute;
  inset: 0;
  background: #c8c8c8;
}
.cover:not(.inset) .lens {
  transform: scale(1.01);
  transition: transform 0.3s;
}
@media (hover: hover) and (pointer: fine) {
  article:hover .cover:not(.inset) .lens {
    transform: scale(1.03);
  }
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
.art {
  opacity: 0;
  transition: opacity 0.28s;
}
.loaded {
  opacity: 1;
}
.text .art {
  object-fit: fill;
}
.broken {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 15.625em;
  max-width: 66%;
  height: auto;
  transform: translate(-50%, -50%);
}
.headline {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px 48px;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  color: white;
  overflow: hidden;
}
.headline img {
  flex: none;
  width: 176px;
  height: auto;
  max-width: none;
}
.headline .title {
  font-family: var(--mono);
  font-weight: 500;
  min-width: 0;
  max-width: 420px;
  max-height: 180px;
  margin-left: 24px;
  overflow: hidden;
  line-height: 1.3;
}
.fade {
  position: absolute;
  inset: 0 0 -1em;
  pointer-events: none;
  background: url("../assets/cover-gradient.png") 50% calc(100% + 0.75em) /
    calc(100% + 0.25em) 8em no-repeat;
  box-shadow: inset 0 -0.125em #fff;
}
.byline {
  position: absolute;
  display: flex;
  align-items: center;
  top: 1em;
  left: 1.5em;
  padding: 0.375em 1em 0.375em 0.375em;
  max-width: calc(100% - 4.8125em);
  color: white;
}
.avatar {
  position: relative;
  flex: none;
  width: 4em;
  height: 4em;
  border-radius: 50%;
  overflow: hidden;
  background: #656565;
}
.avatar img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.name {
  min-width: 0;
  margin-left: calc(0.625 * var(--u));
  font: 1.5em/1.45 var(--bold);
  overflow-wrap: anywhere;
}
.stack {
  position: absolute;
  top: calc(1em + 0.09375em);
  right: calc(1em + 0.09375em);
  width: 2.625em;
  height: 2.625em;
  fill: none;
  stroke: #fff;
  opacity: 0.5;
}
.play {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 5.5625em;
  height: 5.5em;
  transform: translate(-50%, -50%);
}
@media (prefers-reduced-motion: reduce) {
  .art,
  .cover:not(.inset) .lens {
    transition: none;
  }
}
</style>
