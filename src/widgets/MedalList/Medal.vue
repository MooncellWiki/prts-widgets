<script setup lang="ts">
import { ref } from "vue";

import {
  AkCard,
  AkScope,
  AkTag,
  AkTooltip,
} from "@mooncellwiki/prts-design-vue";
import { useMediaQuery } from "@vueuse/core";
import { NBadge, NConfigProvider, NEl, NImage } from "naive-ui";

import { TORAPPU_ENDPOINT } from "@/utils/consts";
import { getNaiveUILocale } from "@/utils/i18n";
import { useTheme } from "@/utils/theme";
import { useHostTheme } from "@/utils/useHostTheme";
import { getImagePath } from "@/utils/utils";

import MiniMedalComponent from "./MiniMedal.vue";

const i18nConfig = getNaiveUILocale();
const { theme, themeOverrides } = useTheme({
  Image: { toolbarColor: "#000000B3", toolbarBorderRadius: "0px" },
});

//prts-design
const prtstheme = useHostTheme();
const isMobile = useMediaQuery("(max-width: 640px)"); // 与 PRTS CSS 断点对齐

import type { Medal, MiniMedal } from "./types";

withDefaults(
  defineProps<{
    medalData: Medal;
    showDeprecateBadge?: boolean;
    miniMedalData?: Record<string, MiniMedal>;
  }>(),
  {
    showDeprecateBadge: true,
  },
);

const rarityGradient: Record<number, string> = {
  1: "from-[#75655daa] to-[#decaa2aa]",
  2: "from-[#83898baa] to-[#7bb7b7aa]",
  3: "from-[#a56e37aa] to-[#edad6daa]",
};

const rarityStarColor: Record<number, string> = {
  1: "color-white",
  2: "color-[#d7ffff]",
  3: "color-[#ffeebe]",
};

const rarityImgStyleSet: Record<number, string[]> = {
  1: ["p-8", "80"],
  2: ["p-6", "80"],
  3: ["p-4", "80"],
};

const isDecrypt = ref(false);
const showTrimed = ref(false);
</script>

<template>
  <AkScope class="ak-not-prose" :theme="prtstheme">
    <AkCard :horizontal="!isMobile" class="shadow-md">
      <template #cover>
        <div
          :class="[
            'ak-card__media flex items-start justify-center py-2',
            {
              'bg-[#2f2f2f]/86': !(showTrimed && medalData.isTrim),
              'bg-[#2f2f2f]/86 bg-[linear-gradient(-135deg,#b2ebf2a0,#d1c4e9a0,transparent_13%)]':
                showTrimed && medalData.isTrim,
              'w-15%!': !isMobile,
              'aspect-ratio-unset': isMobile,
            },
          ]"
        >
          <NConfigProvider
            preflight-style-disabled
            :theme="theme"
            :theme-overrides="themeOverrides"
            :locale="i18nConfig.locale"
            :date-locale="i18nConfig.dateLocale"
          >
            <NImage
              :width="rarityImgStyleSet[medalData.rarity][1]"
              :src="`${TORAPPU_ENDPOINT}/assets/medal_icon/${showTrimed && medalData.isTrim ? medalData.trimId : medalData.id}.png`"
              show-toolbar-tooltip
              :previewed-img-props="{
                style: {
                  padding: '20px',
                  background: '#2f2f2fdb',
                  borderRadius: '5px',
                  justifyContent: 'center',
                },
              }"
              :img-props="{
                style: {
                  flexShrink: '0',
                },
              }"
              class="min-w-0 flex flex-1 justify-center"
              object-fit="contain"
            />
          </NConfigProvider>
        </div>
      </template>
      <template #header>
        <div
          :class="[
            'flex flex-row justify-between',
            'bg-gradient-to-r color-white px-1 py-1.5',
            rarityGradient[medalData.rarity],
            medalData.deprecate && showDeprecateBadge
              ? 'color-gray-6! text-shadow-[0_0_3px_#fff,0_0_4px_#fff,0_0_3px_#fff] deprecated'
              : 'color-white text-shadow-[0_0_5px_#0007,0_0_5px_#0007]',
          ]"
        >
          <div class="flex items-center gap-1">
            <AkTag
              v-if="medalData.deprecate && showDeprecateBadge"
              size="sm"
              variant="danger-solid"
              class="text-shadow-none"
              >绝版</AkTag
            >
            {{ medalData.name }}
          </div>
          <div>
            <span
              v-for="i of medalData.rarity"
              :key="i"
              :class="[
                'text-xl mdi mdi-star mdi-rotate-45 text-shadow-[2px_2px_5px_#0007,2px_2px_3px_#0002] ml--1',
                rarityStarColor[medalData.rarity],
              ]"
            />
          </div>
        </div>
      </template>
      <div class="px-2 py-1 pb-2">
        <p
          class="ak-fs-sm ak-fg-2 whitespace-pre-wrap line-height-relaxed italic my-1!"
        >
          {{ medalData.desc }}
        </p>
        <div class="ak-fs-xs">
          <div
            v-if="!medalData.decrypt"
            :class="[medalData.method ? '' : 'flex items-center']"
          >
            <div
              class="inline-block border border-light border-opacity-25 border-rounded-full border-solid bg-[#4c4c4c] px-2 color-white font-bold"
            >
              获得方式
            </div>
            <span
              v-if="medalData.method"
              class="pl-0.25"
              v-html="medalData.method"
            ></span>
            <div v-else class="flex items-center pl-1">
              <div class="pr-1">获得</div>
              <MiniMedalComponent
                v-for="miniMedal in medalData.preMedalList"
                :key="miniMedal.id"
                :medal-data="
                  miniMedalData
                    ? miniMedalData[miniMedal.id]
                    : { name: '', picId: '', method: '', isTrim: false }
                "
              />
            </div>
          </div>
          <div v-else class="pb-1">
            <AkTooltip>
              <template #trigger>
                <div
                  :class="[
                    'inline-block border border-light border-opacity-25 border-rounded-full border-solid color-white font-bold px-2 transition-duration-100',
                    {
                      'bg-[#4c4c4c] hover:bg-[#777] cursor-pointer': !isDecrypt,
                      'bg-[#1976d2] hover:bg-[#1976d2]/60 cursor-pointer':
                        isDecrypt,
                    },
                  ]"
                  @click="isDecrypt = !isDecrypt"
                >
                  {{ isDecrypt ? "破译结果" : "获得方式" }}
                </div>
              </template>
              点击<b>{{ isDecrypt ? "加密" : "破译" }}</b
              >蚀刻章获得方式
            </AkTooltip>
            <span
              v-if="!isDecrypt"
              class="pl-0.25"
              v-html="medalData.method"
            ></span>
            <span
              v-if="!!medalData.decrypt && isDecrypt"
              class="pl-0.25"
              v-html="medalData.decrypt"
            ></span>
          </div>
          <div v-if="medalData.isTrim">
            <AkTooltip>
              <template #trigger>
                <div
                  class="inline-block cursor-pointer border border-white border-rounded-full border-solid from-[#b2ebf2] to-[#d1c4e9] bg-gradient-to-b px-2 color-black font-bold"
                  @click="showTrimed = !showTrimed"
                >
                  镀层方式
                </div>
              </template>
              点击切换显示<b>{{ showTrimed ? "未镀层" : "镀层" }}</b
              >章
            </AkTooltip>
            <span class="pl-0.25" v-html="medalData.trimMethod"></span>
          </div>
          <div v-if="medalData.reward" class="flex items-start">
            <div
              class="inline-block border border-light border-opacity-25 border-rounded-full border-solid bg-#ff7f27 px-2 color-white font-bold"
            >
              随章奖励
            </div>
            <div v-for="reward in medalData.reward" :key="reward[0]">
              <NBadge
                :value="reward[1]"
                color="#2f2f2f"
                :offset="['-1em', '3em']"
                :show="!(reward[1] === '0' || reward[1] === '')"
              >
                <NEl tag="a" :href="`/w/${reward[2]}`">
                  <img :src="getImagePath(reward[0])" class="inline w-3.5em" />
                </NEl>
              </NBadge>
            </div>
          </div>
        </div>
      </div>
    </AkCard>
  </AkScope>
</template>

<style scoped>
:deep(.ak-card__body) {
  padding: 0;
}
</style>
