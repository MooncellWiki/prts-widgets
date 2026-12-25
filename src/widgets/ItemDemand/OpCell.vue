<script setup lang="ts">
import { computed } from "vue";

import { AkRarity } from "@mooncellwiki/prts-design-vue";

import { avatar, media, onImageError } from "@/utils/charImage";

import UseParts from "./UseParts.vue";
import { STAR_NAMES, type Operator, type UsePart } from "./demand";

/**
 * 一名干员：头像 48 + 名字 + 至多两行用途，正好和头像等高，行高因此整齐；整格链到干员页。
 * 头像顶端对齐、文字在头像高度内居中：谁的用途多出一行，同排的头像也不会错位。
 */
const props = defineProps<{
  op: Operator;
  parts: UsePart[];
  /** 用途只写在页签上时（「技能 1→7」），阿米娅还要注明三种形态共用 */
  note?: boolean;
  /** 搜索词，在名字里标出来 */
  q: string;
}>();

const name = computed(() => {
  const { name } = props.op;
  const q = props.q.trim();
  const at = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at === -1) return { before: name, hit: "", after: "" };
  return {
    before: name.slice(0, at),
    hit: name.slice(at, at + q.length),
    after: name.slice(at + q.length),
  };
});
</script>

<template>
  <a class="dm-op" :href="`/w/${encodeURIComponent(op.name)}`">
    <span
      class="dm-op__avatar ak-r-avatar"
      :data-rarity="op.rarity"
      @error.capture="onImageError"
    >
      <img
        :src="avatar({ zh: op.name, charId: op.id })"
        alt=""
        width="48"
        height="48"
        loading="lazy"
        decoding="async"
      />
      <img
        v-if="op.profession"
        class="dm-op__prof"
        :src="media(`图标_职业_${op.profession}.png`)"
        alt=""
        width="16"
        height="16"
        loading="lazy"
        decoding="async"
      />
      <AkRarity class="dm-op__stars" :value="op.rarity" aria-hidden="true" />
    </span>
    <span class="dm-op__text">
      <span class="dm-op__name"
        >{{ name.before }}<mark v-if="name.hit">{{ name.hit }}</mark
        >{{ name.after }}</span
      >
      <span class="ak-sr-only"
        >{{ STAR_NAMES[op.rarity] }}星{{ op.profession }}</span
      >
      <span v-if="parts.length > 0 || note" class="dm-op__use">
        <UseParts :parts="parts" />
        <span v-if="note">三种形态共用</span>
      </span>
    </span>
  </a>
</template>

<style scoped lang="scss">
.dm-op {
  --_a: 48px;

  box-sizing: border-box;
  display: flex;
  align-items: flex-start;
  gap: var(--ak-space-2);
  height: 100%;
  padding: 3px 2px 3px 6px;
  border-radius: 0; // Minerva 给正文链接加了 2px 圆角

  &,
  &:visited,
  &:hover,
  &:active {
    color: var(--ak-fg);
    text-decoration: none;
  }

  &:hover {
    background: var(--ak-bg-hover);
  }

  &:hover &__name {
    color: var(--ak-link);
  }

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: -2px;
  }

  &__avatar {
    position: relative;
    flex: none;
    width: var(--_a);
    height: var(--_a);
    // 底色来自 .ak-r-avatar（稀有度色渐变）
    overflow: hidden;

    > img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    // 角标排法同干员卡：职业左上、星级右下，都贴角，大小跟着头像走
    > .dm-op__prof {
      position: absolute;
      left: 0;
      top: 0;
      width: calc(var(--_a) / 3);
      height: calc(var(--_a) / 3);
    }
  }

  // 垫半透明黑底：黄星压在五星的金底上也看得清
  &__stars {
    position: absolute;
    right: 0;
    bottom: 0;
    padding: 1px;
    background: rgba(0, 0, 0, 0.6);
    font-size: calc(var(--_a) * 0.135);
  }

  &__text {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
    min-height: var(--_a);
    line-height: 1.25;
  }

  &__name {
    font-size: var(--ak-fs-sm);
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  &__use {
    display: flex;
    flex-wrap: wrap;
    column-gap: 0.6em;
    font-size: var(--ak-fs-xs);
    color: var(--ak-fg-muted);
  }

  mark {
    background: var(--ak-mark-bg);
    color: inherit;
  }

  .dm--narrow & {
    padding: 3px 2px 3px var(--ak-space-2);
  }

  // 手机上每行三人：头像 40，字小一档
  .dm--tight & {
    --_a: 40px;

    gap: var(--ak-space-1);
    padding: 3px 0 3px var(--ak-space-1);
  }

  .dm--tight &__name {
    font-size: 13px;
  }

  .dm--tight &__use {
    font-size: max(11px, var(--ak-fs-cjk-min));
  }
}
</style>
