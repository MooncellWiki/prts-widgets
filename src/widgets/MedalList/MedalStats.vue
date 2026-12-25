<script setup lang="ts">
import { computed, ref } from "vue";

import {
  AkButton,
  AkCard,
  AkStat,
  AkTooltip,
} from "@mooncellwiki/prts-design-vue";

import type { MedalMetaDataCore } from "./types";
const props = defineProps<{
  medalMetaData: MedalMetaDataCore;
}>();

const showSecret = ref(false);
const statsData = computed(() => {
  const result = {
    star3: { data: [0, 0], name: "3★蚀刻章", indieEncrypt: true },
    star2: { data: [0, 0], name: "2★蚀刻章", indieEncrypt: true },
    star1: { data: [0, 0], name: "1★蚀刻章", indieEncrypt: true },
    trim: { data: [0, 0], name: "镀层蚀刻章", indieEncrypt: false },
    all: { data: [0, 0], name: "已有蚀刻章", indieEncrypt: false },
  };
  for (const medal of Object.values(props.medalMetaData.medal)) {
    result.all.data[Number(medal.isHidden)]++;
    result[`star${medal.rarity as 1 | 2 | 3}`].data[Number(medal.isHidden)]++;
    result.trim.data[Number(medal.isHidden)] += Number(medal.isTrim);
  }
  return result;
});

/** 总数和镀层数在点开后并入加密的；各星级的加密蚀刻章点开后单独列在后面 */
const stats = computed(() => {
  const all = Object.values(statsData.value);
  const shown = all.map(({ name, data, indieEncrypt }) => ({
    label: name,
    value: data[0] + (showSecret.value && !indieEncrypt ? data[1] : 0),
  }));
  if (!showSecret.value) return shown;
  return [
    ...shown,
    ...all
      .filter(({ indieEncrypt }) => indieEncrypt)
      .map(({ name, data }) => ({ label: `加密${name}`, value: data[1] })),
  ];
});
</script>

<template>
  <AkCard>
    <template #header>
      <div class="flex items-center justify-between">
        蚀刻章统计
        <AkTooltip>
          <template #trigger>
            <AkButton
              size="sm"
              variant="ghost"
              class="px-1"
              aria-label="把加密蚀刻章算进来"
              :aria-pressed="showSecret"
              @click="showSecret = !showSecret"
            >
              <span v-if="showSecret" class="mdi mdi-eye text-2xl" />
              <span v-else class="mdi mdi-eye-off text-2xl" />
            </AkButton>
          </template>
          ？？？
        </AkTooltip>
      </div>
    </template>
    <div class="mdl-stats">
      <AkStat
        v-for="{ label, value } in stats"
        :key="label"
        class="mdl-stat"
        :label="label"
        :value="value.toLocaleString('zh-CN')"
      >
        <template #suffix>枚</template>
      </AkStat>
    </div>
    <template #footer>
      <div>
        <span class="mdi mdi-information-variant-circle" />
        可能包含暂未实装进入游戏的蚀刻章
      </div>
    </template>
  </AkCard>
</template>

<style scoped lang="scss">
.mdl-stats {
  display: grid;
  grid-template-columns: repeat(4, max-content);
  gap: var(--ak-space-4);
  margin-top: var(--ak-space-3);

  @media (max-width: 639px) {
    grid-template-columns: repeat(2, max-content);
  }
}

// 已经在弹出卡片里，数字不再各套一层框
.mdl-stat {
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
}
</style>
