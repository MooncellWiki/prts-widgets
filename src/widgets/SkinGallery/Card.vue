<script setup lang="ts">
import { computed, ref } from "vue";

import { halfPortrait, media, onImageError } from "@/utils/charImage";

import { galleryLink } from "./model";

import type { GalleryCard } from "./types";

const props = defineProps<{ card: GalleryCard }>();
const transform = ref("");
const portrait = computed(() =>
  halfPortrait({
    zh: props.card.charName,
    portraitId: props.card.portraitId,
    skinIndex: props.card.skinIndex,
  }),
);
function tilt(event: PointerEvent) {
  if (
    event.pointerType !== "mouse" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width - 0.5;
  const y = (event.clientY - rect.top) / rect.height - 0.5;
  transform.value = `perspective(700px) rotateX(${-y * 10}deg) rotateY(${x * 10}deg) scale(1.06)`;
}
</script>

<template>
  <a
    class="sg-card ak-not-prose"
    :href="galleryLink(card.series, card.anchor)"
    :title="`${card.charName} · ${card.skinName}`"
    :style="{ transform }"
    @pointermove="tilt"
    @pointerleave="transform = ''"
    @error.capture="onImageError"
  >
    <span class="sg-card__portrait">
      <img
        class="sg-card__logo ak-glyph"
        :src="media(`Skin_brand_${card.series}.png`)"
        alt=""
        loading="lazy"
      />
      <img
        class="sg-card__img"
        :src="portrait"
        :alt="`${card.charName} · ${card.skinName}`"
        loading="lazy"
      />
      <span v-if="card.tag" class="sg-card__tag ak-tag ak-tag--sm">{{
        card.tag
      }}</span>
    </span>
    <span class="sg-card__footer">
      <strong>{{ card.skinName }}</strong>
      <span>{{ card.charName }}</span>
      <small>{{ card.charNameEn || card.brandCapitalName }}</small>
    </span>
  </a>
</template>

<style scoped lang="scss">
.sg-card {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  color: var(--ak-fg);
  background: var(--ak-bg-surface);
  border: 1px solid var(--ak-border);
  text-decoration: none;
  transition:
    transform var(--ak-dur-normal) var(--ak-ease),
    border-color var(--ak-dur-normal),
    box-shadow var(--ak-dur-normal);

  // 整张卡是链接：宿主的 a:visited / a:hover (0,1,1) 会把字染成链接色，这里压回来
  &:is(:visited, :hover, :active) {
    color: var(--ak-fg);
    text-decoration: none;
  }

  &:hover,
  &:focus-visible {
    z-index: 1;
    border-color: var(--ak-accent);
    box-shadow: var(--ak-shadow-md);
    transform: scale(1.04);
  }

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 2px;
  }
}

// 半身像原图是 1:2
.sg-card__portrait {
  position: relative;
  display: block;
  aspect-ratio: 1 / 2;
  background: var(--ak-bg-surface-2);
  overflow: hidden;
}

.sg-card__logo {
  position: absolute;
  top: var(--ak-space-3);
  left: var(--ak-space-1);
  width: 80%;
  height: auto;
  opacity: 0.2;
}

.sg-card__img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: bottom;
}

.sg-card__tag {
  position: absolute;
  top: 0;
  right: 0;
  --_bg: var(--ak-bg-inverse);
  --_fg: var(--ak-fg-inverse);
}

.sg-card__footer {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--ak-space-2);
  border-top: 1px solid var(--ak-border);
  line-height: var(--ak-lh-tight);
  overflow-wrap: anywhere;

  strong {
    font-size: var(--ak-fs-sm);
  }

  span {
    color: var(--ak-fg-secondary);
    font-size: var(--ak-fs-xs);
  }

  small {
    color: var(--ak-fg-muted);
    font: 600 max(10px, var(--ak-fs-cjk-min)) / var(--ak-lh-tight)
      var(--ak-font-label);
  }
}

@media (prefers-reduced-motion: reduce) {
  .sg-card {
    transition: none;

    &:hover,
    &:focus-visible {
      transform: none;
    }
  }
}
</style>
