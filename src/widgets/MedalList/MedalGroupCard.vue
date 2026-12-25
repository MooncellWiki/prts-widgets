<script setup lang="ts">
import { computed } from "vue";

import {
  AkButton,
  AkCard,
  AkDropdown,
  AkTooltip,
} from "@mooncellwiki/prts-design-vue";

import { TORAPPU_ENDPOINT } from "@/utils/consts";

import MedalImage from "./MedalImage.vue";

import type { MedalGroup } from "./types";

const props = withDefaults(
  defineProps<{
    groupData: MedalGroup;
    showDeprecateBadge?: boolean;
    deprecateText?: string;
  }>(),
  {
    showDeprecateBadge: true,
    deprecateText: "",
  },
);

const showTrimed = defineModel<boolean>("showTrimed", { default: false });

const eventLinkList = computed(() =>
  props.groupData.bindEvent.slice(1).map((value, index) => ({
    label: props.groupData.bindEvent[0] + (index > 0 ? " 复刻" : ""),
    key: value,
  })),
);

function goToLink(link: string) {
  window.open(`https://prts.wiki/w/${link}`, "_blank");
}
</script>

<template>
  <AkCard>
    <template #header>
      <div
        class="flex items-center justify-between m-0! <sm:flex-row p-2.5! <sm:p-1!"
        :style="{
          background: groupData.background || 'black',
        }"
      >
        <h3
          class="m-0 p-0 px-1 pr-2 color-white mt-0! <sm:text-size-sm <sm:p-0! <sm:px-1!"
        >
          <span :style="groupData.textStyle || { color: 'white' }">
            <span v-if="groupData.customText" v-html="groupData.customText" />
            <span v-else>{{ groupData.name }}</span>
          </span>
        </h3>
        <div class="flex flex-row">
          <div v-if="groupData.isTrim">
            <AkButton
              variant="contrast"
              size="sm"
              aria-label="切换镀层"
              :aria-pressed="showTrimed"
              :class="[
                'gap-1',
                {
                  'from-[#b2ebf2] to-[#d1c4e9] bg-gradient-to-b color-black hover:color-[#2f2f2f]':
                    showTrimed,
                },
              ]"
              @click="showTrimed = !showTrimed"
            >
              <span
                :class="[
                  'mdi',
                  `mdi-chevron-up-circle${showTrimed ? '' : '-outline'}`,
                ]"
              />
              <span class="<sm:hidden"> 切换镀层</span>
            </AkButton>
          </div>
          <div v-if="groupData.bindEvent.length <= 2" class="ml-1 inline-block">
            <AkTooltip placement="left">
              <template #trigger>
                <AkButton
                  variant="contrast"
                  size="sm"
                  class="gap-1"
                  aria-label="前往活动"
                  @click="goToLink(groupData.bindEvent[1])"
                >
                  <span class="mdi mdi-flag-variant" />
                  <span class="<sm:hidden"> 前往活动</span>
                </AkButton>
              </template>
              <b>前往活动页：</b>{{ groupData.bindEvent[0] }}
            </AkTooltip>
          </div>
          <div v-else class="ml-1 inline-block">
            <AkDropdown
              :options="eventLinkList"
              label="前往该活动的具体分期页面"
              placement="bottom-end"
              @select="(k) => goToLink(k.toString())"
            >
              <AkButton
                variant="contrast"
                size="sm"
                class="gap-1"
                aria-label="前往活动"
              >
                <span class="mdi mdi-flag-variant" />
                <span class="<sm:hidden"> 前往活动</span>
              </AkButton>
            </AkDropdown>
          </div>
        </div>
      </div>
    </template>
    <div
      v-if="groupData.deprecateType && showDeprecateBadge"
      :class="[
        'hidden <sm:block!',
        'w-100% px-2 py-0.5 color-white font-bold text-size-xs!',
        'bg-orange-5',
        '<sm:p-0',
      ]"
    >
      <span class="mdi mdi-vanish" />
      {{ deprecateText }}
    </div>
    <div class="pos-relative max-w-full flex">
      <div
        v-if="groupData.deprecateType && showDeprecateBadge"
        :class="[
          'pos-absolute z-1 <sm:hidden',
          'w-[calc(100%-1rem)] px-2 py-0.5 color-white font-bold ak-fs-sm',
          'bg-orange-5 bg-opacity-80',
        ]"
      >
        <span class="mdi mdi-vanish" />
        {{ deprecateText }}
      </div>
      <MedalImage
        :src="`${TORAPPU_ENDPOINT}/assets/medal_diy/${(showTrimed && groupData.isTrim ? 'trim/' : '') + groupData.id}.png`"
        :alt="groupData.name"
        full-width
      />
    </div>
    <div
      class="ak-fs-sm whitespace-pre-wrap p-1 text-center line-height-1.4em italic <sm:text-xs"
      :style="{
        background: `linear-gradient(180deg, ${groupData.color}5c, transparent)`,
      }"
      v-html="groupData.desc"
    />
    <slot />
  </AkCard>
</template>

<style scoped>
:deep(.ak-card__body) {
  padding: 0;
}

:deep(.ak-panel__body) {
  padding: 2px;
}

:deep(.ak-menu__item) {
  font-weight: normal;
}
</style>
