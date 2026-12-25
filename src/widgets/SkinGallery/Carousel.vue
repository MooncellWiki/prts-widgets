<script setup lang="ts">
import { computed, ref, watch } from "vue";

import { AkButton, AkSelect } from "@mooncellwiki/prts-design-vue";

import { brandSlides } from "./model";

import type { Brand, GalleryCard } from "./types";

const props = defineProps<{ brand: Brand; cards: GalleryCard[] }>();
const slides = computed(() => brandSlides(props.brand, props.cards));
const index = ref(0);
const failed = ref(false);
const current = computed(() => slides.value[index.value]);
const slideOptions = computed(() =>
  slides.value.map((slide, n) => ({
    value: n,
    label: `${n + 1} / ${slides.value.length} · ${slide.label}`,
  })),
);
watch(
  () => props.brand.brandId,
  () => {
    index.value = 0;
  },
);
watch(
  () => current.value?.src,
  () => {
    failed.value = false;
  },
);
function move(delta: number) {
  index.value =
    (index.value + delta + slides.value.length) % slides.value.length;
}
</script>

<template>
  <section
    class="sg-carousel"
    aria-label="品牌宣传图"
    aria-roledescription="轮播"
  >
    <div class="sg-carousel__image">
      <img
        v-if="current && !failed"
        :key="current.src"
        :src="current.src"
        :alt="current.label"
        width="874"
        height="510"
        @error="failed = true"
      />
      <p v-else role="status">宣传图暂时无法加载，请稍后重试。</p>
    </div>
    <div class="sg-carousel__controls">
      <AkButton icon="chevron-left" label="上一张宣传图" @click="move(-1)" />
      <AkSelect
        label="宣传图"
        :model-value="index"
        :options="slideOptions"
        @update:model-value="index = Number($event)"
      />
      <AkButton icon="chevron-right" label="下一张宣传图" @click="move(1)" />
    </div>
    <div class="sg-carousel__caption" aria-live="polite">
      <a v-for="link in current?.linked" :key="link.href" :href="link.href">{{
        link.name
      }}</a>
      <span v-if="!current?.linked.length">{{ current?.label }}</span>
    </div>
  </section>
</template>

<style scoped lang="scss">
.sg-carousel {
  max-width: 900px;
  margin-bottom: var(--ak-space-6);
}

// 宣传图都是 874×510，<img> 上写了宽高，换图时先按这个比例占位，下面的内容不会跳
.sg-carousel__image {
  display: grid;
  place-items: center;
  min-height: 180px;
  background: var(--ak-bg-inset);
  border: 1px solid var(--ak-border);
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-sm);

  img {
    display: block;
    width: 100%;
    height: auto;
    max-height: 560px;
    object-fit: contain;
  }
}

// 上一张 · 选择 · 下一张 贴在一起，任何宽度都是一行
.sg-carousel__controls {
  display: flex;
  margin-top: var(--ak-space-2);

  .ak-btn {
    flex: none;
  }

  .ak-select {
    flex: 1 1 0;
    min-width: 0;
    margin: 0 -1px;
  }
}

.sg-carousel__caption {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ak-space-1) var(--ak-space-4);
  margin-top: var(--ak-space-2);
  font-size: var(--ak-fs-sm);

  a {
    color: var(--ak-link);

    &:hover {
      color: var(--ak-link-hover);
      text-decoration: underline;
    }
  }
}
</style>
