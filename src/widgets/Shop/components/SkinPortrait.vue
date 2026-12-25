<script setup lang="ts">
import { computed } from "vue";

import { wikiImage, wikiLink } from "../utils";

import type { SkinGalleryEntry } from "../types";

// Widget:SkinGallery（模板:时装回廊/半身像）的简化版：半身像 + 系列 logo + 时装名
const props = defineProps<{
  skinName: string;
  /** 模板:时装回廊 里还没收录的新时装为空，退化成占位图 */
  entry?: SkinGalleryEntry;
}>();

const href = computed(() =>
  props.entry
    ? wikiLink(`时装回廊/${props.entry.series}`, props.entry.anchor)
    : wikiLink("时装回廊"),
);
</script>

<template>
  <a class="skin-portrait" :href="href" :title="skinName">
    <span class="skin-portrait-stage">
      <img
        v-if="entry?.series"
        class="skin-portrait-logo"
        :src="wikiImage(`Skin brand ${entry.series}.png`)"
        alt=""
        loading="lazy"
      />
      <img
        class="skin-portrait-image"
        :src="
          wikiImage(
            entry
              ? `半身像_${entry.charName}_skin${entry.skinIndex}.png`
              : '无图片占位符.png',
          )
        "
        :alt="skinName"
        loading="lazy"
      />
      <span v-if="entry?.tag" class="skin-portrait-tag">{{ entry.tag }}</span>
    </span>
    <span class="skin-portrait-footer">
      <span class="skin-portrait-name">{{ skinName }}</span>
      <template v-if="entry">
        <span class="skin-portrait-meta">{{ entry.charName }}</span>
        <span class="skin-portrait-meta">{{ entry.series }}</span>
      </template>
      <span v-else class="skin-portrait-meta">未收录时装</span>
    </span>
  </a>
</template>

<style scoped lang="scss">
// 宽度跟着格子走，半身像原图 180 × 360，按 1 : 2 占位
.skin-portrait {
  display: block;
  box-sizing: border-box;
  width: 100%;
  overflow: hidden;
  border: 1px solid var(--ak-border);
  border-radius: 0; // Minerva 给正文链接加了圆角
  background: var(--ak-bg-surface);
  color: var(--ak-fg);
  text-decoration: none;
  transition:
    transform var(--ak-dur-normal) var(--ak-ease),
    border-color var(--ak-dur-normal);

  &:hover {
    border-color: var(--ak-accent);
    transform: translateY(-3px);
  }
}

.skin-portrait-stage {
  position: relative;
  display: block;
  aspect-ratio: 1 / 2;
  overflow: hidden;
}

.skin-portrait-logo {
  position: absolute;
  top: 4%;
  left: -13%;
  width: 83%;
  opacity: 0.15;
  filter: var(--ak-glyph-filter);
}

.skin-portrait-image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: bottom;
}

.skin-portrait-tag {
  position: absolute;
  top: 0;
  right: 0;
  padding: 0 var(--ak-space-2);
  background: var(--ak-accent);
  color: var(--ak-accent-fg);
  font-size: var(--ak-fs-xs);
  line-height: 20px;
}

.skin-portrait-footer {
  display: block;
  padding: var(--ak-space-1) var(--ak-space-2);
  border-top: 1px solid var(--ak-border);
}

.skin-portrait-name,
.skin-portrait-meta {
  display: block;
  overflow: hidden;
  line-height: 1.4;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.skin-portrait-name {
  font-size: var(--ak-fs-sm);
  font-weight: 700;
}

.skin-portrait-meta {
  color: var(--ak-fg-muted);
  font-size: max(10px, var(--ak-fs-cjk-min));
}
</style>
