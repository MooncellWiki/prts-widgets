<script setup lang="ts">
import { ref } from "vue";

import { AkCard, AkTag, AkTooltip } from "@mooncellwiki/prts-design-vue";

import { TORAPPU_ENDPOINT } from "@/utils/consts";
import { getImagePath } from "@/utils/utils";

import MedalImage from "./MedalImage.vue";
import MiniMedalComponent from "./MiniMedal.vue";
import { useMedalMobile } from "./utils";

import type { Medal, MiniMedal } from "./types";

const isMobile = useMedalMobile();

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
  <AkCard :horizontal="!isMobile">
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
        <MedalImage
          :width="rarityImgStyleSet[medalData.rarity]?.[1] ?? '80'"
          :src="`${TORAPPU_ENDPOINT}/assets/medal_icon/${showTrimed && medalData.isTrim ? medalData.trimId : medalData.id}.png`"
          :alt="medalData.name"
          class="min-w-0 flex flex-1 justify-center"
        />
      </div>
    </template>
    <template #header>
      <div
        :class="[
          'flex flex-row justify-between',
          'bg-gradient-to-r color-white px-1 py-1.5 text-shadow-[0_0_5px_#0007,0_0_5px_#0007]',
          rarityGradient[medalData.rarity],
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
      <div
        class="ak-fs-sm ak-fg-2 whitespace-pre-wrap line-height-relaxed italic my-1!"
        v-html="medalData.desc"
      />
      <div class="ak-fs-xs flex flex-col gap-0.5">
        <div
          v-if="!medalData.decrypt"
          :class="[medalData.method ? '' : 'flex items-center']"
        >
          <div class="medal-label">获得方式</div>
          <span
            v-if="medalData.method"
            class="pl-0.25"
            v-html="medalData.method"
          />
          <div v-else class="flex items-center pl-1">
            <div class="pr-1">获得</div>
            <MiniMedalComponent
              v-for="miniMedal in medalData.preMedalList"
              :key="miniMedal.id"
              :medal-data="
                miniMedalData?.[miniMedal.id] ?? {
                  name: '',
                  picId: '',
                  method: '',
                  isTrim: false,
                }
              "
            />
          </div>
        </div>
        <div v-else class="pb-1">
          <AkTooltip>
            <template #trigger>
              <button
                type="button"
                :class="['medal-label', { 'medal-label--decrypt': isDecrypt }]"
                @click="isDecrypt = !isDecrypt"
              >
                {{ isDecrypt ? "破译结果" : "获得方式" }}
              </button>
            </template>
            点击<b>{{ isDecrypt ? "加密" : "破译" }}</b
            >蚀刻章获得方式
          </AkTooltip>
          <span v-if="!isDecrypt" class="pl-0.25" v-html="medalData.method" />
          <span v-if="!!medalData.decrypt && isDecrypt" class="pl-0.25">
            {{ medalData.decrypt }}
          </span>
        </div>
        <div v-if="medalData.isTrim">
          <AkTooltip>
            <template #trigger>
              <button
                type="button"
                class="medal-label medal-label--trim"
                :aria-pressed="showTrimed"
                @click="showTrimed = !showTrimed"
              >
                镀层方式
              </button>
            </template>
            点击切换显示<b>{{ showTrimed ? "未镀层" : "镀层" }}</b
            >章
          </AkTooltip>
          <span class="pl-0.25" v-html="medalData.trimMethod" />
        </div>
        <div v-if="medalData.reward" class="flex items-start">
          <div class="medal-label medal-label--reward">随章奖励</div>
          <div v-for="reward in medalData.reward" :key="reward[0]">
            <a :href="`/w/${reward[2]}`" class="medal-reward-link">
              <img
                :src="getImagePath(reward[0])"
                :alt="reward[2]"
                loading="lazy"
                class="block w-3.5em"
              />
              <span
                v-if="reward[1] && reward[1] !== '0'"
                class="medal-reward-badge"
              >
                {{ reward[1] }}
              </span>
            </a>
          </div>
        </div>
      </div>
    </div>
  </AkCard>
</template>

<style scoped lang="scss">
:deep(.ak-card__body) {
  padding: 0;
}

// 行首的小标签；能点的那两种是 button，别的皮肤给 button 的外观这里全部重写
.medal-label {
  box-sizing: border-box;
  display: inline-block;
  flex: none;
  min-height: 0;
  padding: 0 var(--ak-space-2);
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 0;
  background: #4c4c4c;
  color: #fff;
  font: inherit;
  font-weight: 700;

  &--decrypt {
    background: #1976d2;
  }

  &--trim {
    border-color: #fff;
    background: linear-gradient(#b2ebf2, #d1c4e9);
    color: #000;
  }

  // 橙底配白字对比度不够，用黑字
  &--reward {
    background: #ff7f27;
    color: #000;
  }
}

button.medal-label {
  cursor: pointer;

  &:hover {
    filter: brightness(1.2);
  }

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 2px;
  }
}

.medal-reward-link {
  position: relative;
  display: inline-block;
  line-height: 0;
}

.medal-reward-badge {
  position: absolute;
  right: 0.15em;
  bottom: 0.15em;
  min-width: 1.4em;
  height: 1.4em;
  padding: 0 0.35em;
  border-radius: 999px;
  background: #2f2f2f;
  color: #fff;
  font-size: var(--ak-fs-xs);
  line-height: 1.4em;
  text-align: center;
  box-sizing: border-box;
}
</style>
