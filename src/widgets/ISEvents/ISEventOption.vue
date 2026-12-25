<script setup lang="ts">
import { computed, ref } from "vue";

import { AkButton, AkIcon } from "@mooncellwiki/prts-design-vue";

import { TORAPPU_ENDPOINT } from "@/utils/consts";
import { getImagePath } from "@/utils/utils";

/** 场景里的一个选项。能走到别的场景（dest）时整张卡可点；结果不止一种时（subchoose）展开后各选各的 */
const props = defineProps<{
  title?: string;
  /** simple / item / collection / collection2 / custom 是带图标的选项，guide 是编者补的分支入口，desc 是说明，hr 是分隔线 */
  type?: string;
  icon?: string;
  iconId?: string;
  desc1?: string;
  desc2?: string;
  isTheme?: string;
  customBadgeText?: string;
  dest?: number;
  subchoose: string[][];
}>();
const emit = defineEmits<{ jump: [dest: number] }>();
const showSubChoose = ref(false);

const iconSrc = computed(() => {
  const { type, icon, iconId, isTheme } = props;
  if (!icon) return "";
  switch (type) {
    case "simple":
      return getImagePath(`集成战略_选项_${icon}.png`);
    case "item":
      return getImagePath(`集成战略_道具_${icon}.png`);
    case "collection":
      return getImagePath(
        isTheme ? `收藏品_${isTheme}_${icon}.png` : `收藏品_${icon}.png`,
      );
    case "collection2":
      return `${TORAPPU_ENDPOINT}/assets/roguelike_topic_itempic/${iconId}.png`;
    case "custom":
      return getImagePath(`${icon}.png`);
    default:
      return "";
  }
});
</script>

<template>
  <hr v-if="type === 'hr'" class="is-option-hr" />
  <div
    v-else-if="title || desc1 || desc2"
    :class="[
      'is-option',
      { 'is-option--desc': type === 'desc', 'is-option--link': dest },
    ]"
  >
    <div class="is-option__main">
      <div v-if="iconSrc" class="is-option__icon">
        <img :src="iconSrc" alt="" />
        <!-- 收藏品的编号；自定义选项的角标是 wiki 里写的 HTML -->
        <span v-if="type === 'collection' || type === 'collection2'">
          {{ icon }}
        </span>
        <span
          v-else-if="type === 'custom' && customBadgeText"
          v-html="customBadgeText"
        ></span>
      </div>
      <div class="is-option__text">
        <!-- 按钮的点击区铺满整张卡；说明里的链接浮在它上面 -->
        <button
          v-if="dest"
          type="button"
          class="is-option__title is-option__hit"
          @click="emit('jump', dest)"
        >
          <span v-if="type === 'guide'" v-html="desc1"></span>
          <template v-else>{{ title || "继续" }}</template>
        </button>
        <div v-else-if="title && type !== 'guide'" class="is-option__title">
          {{ title }}
        </div>
        <div v-if="desc1 && !(dest && type === 'guide')" v-html="desc1"></div>
      </div>
      <AkIcon v-if="dest" class="is-option__arrow" name="chevron-right" />
    </div>
    <div v-if="desc2" class="is-option__note" v-html="desc2"></div>
    <div v-if="subchoose.length > 0" class="is-option__sub">
      <AkButton
        size="sm"
        block
        :aria-expanded="showSubChoose"
        @click="showSubChoose = !showSubChoose"
      >
        {{ showSubChoose ? "收起" : "展开" }}子项
      </AkButton>
      <button
        v-for="(data, index) in subchoose"
        v-show="showSubChoose"
        :key="index"
        type="button"
        class="is-option__subitem"
        @click="
          () => {
            showSubChoose = false;
            emit('jump', Number.parseInt(data[1]));
          }
        "
      >
        <span v-html="data[0]"></span>
        <AkIcon class="is-option__arrow" name="chevron-right" />
      </button>
    </div>
  </div>
</template>

<style scoped lang="scss">
.is-option-hr {
  grid-column: 1 / -1;
  width: 100%;
  height: 1px;
  margin: var(--ak-space-1) 0;
  border: 0;
  background: var(--ak-border-strong);
}

.is-option {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--ak-space-2);
  padding: var(--ak-space-3);
  border: 1px solid var(--ak-border-strong);
  background: var(--ak-bg-surface-2);

  // 说明不是选项：不画框，独占一行
  &--desc {
    grid-column: 1 / -1;
    padding: var(--ak-space-1) 0;
    border: 0;
    background: none;
  }

  &--link:hover {
    border-color: var(--ak-accent);
    background: var(--ak-bg-surface-3);
  }

  &__main {
    display: flex;
    align-items: flex-start;
    gap: var(--ak-space-3);
  }

  &__icon {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    max-width: 88px;
    color: var(--ak-fg-secondary);
    font-size: var(--ak-fs-xs);
    line-height: 1.5;
    text-align: center;

    > img {
      width: 40px;
      height: 40px;
      background: var(--ak-bg-inset);
      object-fit: scale-down;
    }
  }

  &__text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  &__title {
    font-size: var(--ak-fs-body);
    font-weight: 700;
    line-height: 1.5;
  }

  &__hit {
    all: unset;
    font-size: var(--ak-fs-body);
    font-weight: 700;
    line-height: 1.5;
    cursor: pointer;

    &::after {
      content: "";
      position: absolute;
      inset: 0;
    }

    &:focus-visible::after {
      outline: 2px solid var(--ak-focus);
      outline-offset: 2px;
    }
  }

  &__arrow {
    flex: none;
    width: var(--ak-icon-xs);
    height: var(--ak-icon-xs);
    align-self: center;
    color: var(--ak-fg-muted);
  }

  &__note {
    padding-top: var(--ak-space-2);
    border-top: 1px solid var(--ak-border);
    color: var(--ak-fg-secondary);
    font-size: var(--ak-fs-xs);
  }

  &__sub {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--ak-space-1);
  }

  &__subitem {
    all: unset;
    display: flex;
    justify-content: space-between;
    gap: var(--ak-space-2);
    padding: var(--ak-space-2) var(--ak-space-3);
    border: 1px solid var(--ak-border-strong);
    background: var(--ak-bg-surface);
    cursor: pointer;

    &:hover {
      border-color: var(--ak-accent);
    }

    &:focus-visible {
      outline: 2px solid var(--ak-focus);
      outline-offset: 2px;
    }
  }

  &__text :deep(a),
  &__note :deep(a) {
    position: relative;
    z-index: 1;
  }
}
</style>
