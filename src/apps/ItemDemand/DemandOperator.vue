<script setup lang="ts">
import { computed } from "vue";

import { AkAvatar, AkRarity } from "@mooncellwiki/prts-design-vue";

import { avatar } from "@/domains/operator/images";
import { media } from "@/shared/wikiImage";

import DemandParts from "./DemandParts.vue";

import type { DemandPart, Operator } from "./data";

const props = defineProps<{
  operator: Operator;
  parts: DemandPart[];
  /** 搜索词，名字里命中的一段标出来 */
  keyword: string;
}>();

const name = computed(() => {
  const { name } = props.operator;
  const start = props.keyword ? name.toLowerCase().indexOf(props.keyword) : -1;
  if (start < 0) return { before: name, hit: "", after: "" };
  const end = start + props.keyword.length;
  return {
    before: name.slice(0, start),
    hit: name.slice(start, end),
    after: name.slice(end),
  };
});
</script>

<template>
  <a class="demand-op" :href="operator.href" :data-char-id="operator.charId">
    <!-- 图片的 error 由根组件统一回退，所以走默认插槽，不用 AkAvatar 的 src -->
    <AkAvatar
      class="demand-op__avatar ak-r-avatar"
      :data-rarity="operator.rarity"
    >
      <img
        :src="avatar({ zh: operator.name, charId: operator.charId })"
        alt=""
        width="48"
        height="48"
        loading="lazy"
        decoding="async"
      />
      <img
        v-if="operator.profession"
        class="demand-op__profession"
        :src="media(`图标_职业_${operator.profession}.png`)"
        :alt="operator.profession"
        width="16"
        height="16"
        loading="lazy"
        decoding="async"
      />
      <AkRarity class="demand-op__stars" :value="operator.rarity" />
    </AkAvatar>
    <span class="demand-op__text">
      <span class="demand-op__name"
        >{{ name.before }}<mark v-if="name.hit">{{ name.hit }}</mark
        >{{ name.after }}</span
      >
      <span v-if="parts.length" class="demand-op__uses">
        <DemandParts :parts="parts" />
      </span>
    </span>
  </a>
</template>

<style scoped lang="scss">
// 头像 48，右边最多三行字（名字 + 两行用途）正好和头像等高，行高因此整齐。
// 头像顶端对齐、文字在头像高度内居中：谁的用途多出一行，同排的头像也不会错位。
.demand-op {
  --_avatar: 48px;

  box-sizing: border-box;
  display: flex;
  align-items: flex-start;
  gap: var(--ak-space-2);
  height: 100%;
  padding: 3px 2px 3px 6px;
  color: var(--ak-fg);
  text-decoration: none;
  // 键盘逐个走时，别停在吸顶的档首或吸底的按钮后面。
  scroll-margin-block: 32px 48px;

  .skin-arknights & {
    scroll-margin-block: calc(var(--ak-header-h) + 32px) 48px;
  }

  &:visited,
  &:hover,
  &:active {
    color: var(--ak-fg);
    text-decoration: none;
  }

  &[href]:hover {
    background: var(--ak-bg-hover);

    .demand-op__name {
      color: var(--ak-link);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: -2px;
  }
}

// 角标排法同干员卡：职业左上、星级右下，大小跟着头像走。
.demand-op__avatar.ak-avatar {
  --_s: var(--_avatar);

  border: 0;

  > .demand-op__profession {
    position: absolute;
    left: 0;
    top: 0;
    width: calc(var(--_avatar) / 3);
    height: calc(var(--_avatar) / 3);
  }

  > .demand-op__stars {
    position: absolute;
    right: 0;
    bottom: 0;
    box-sizing: content-box;
    padding: 1px;
    background: rgba(0, 0, 0, 0.6);
    font-size: calc(var(--_avatar) * 0.135);
  }
}

.demand-op__text {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  min-height: var(--_avatar);
  line-height: 1.25;
}

.demand-op__name {
  font-size: var(--ak-fs-sm);
  font-weight: 600;
  overflow-wrap: anywhere;

  > mark {
    background: var(--ak-mark-bg);
    color: inherit;
  }
}

.demand-op__uses {
  display: flex;
  flex-wrap: wrap;
  column-gap: 0.6em;
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-xs);
}

.demand--narrow .demand-op {
  padding-left: var(--ak-space-2);
}

// 手机上排三列：头像 40，字小一档；更窄时放不下的用量落到下一行。
.demand--three-up {
  .demand-op {
    --_avatar: 40px;

    gap: var(--ak-space-1);
    padding: 3px 0 3px var(--ak-space-1);
  }

  .demand-op__name {
    font-size: 13px;
  }

  .demand-op__uses {
    font-size: max(11px, var(--ak-fs-cjk-min));
  }
}
</style>
