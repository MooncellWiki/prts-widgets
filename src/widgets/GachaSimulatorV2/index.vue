<script setup lang="ts">
import { computed, useTemplateRef } from "vue";

import {
  AkButton,
  AkEmpty,
  AkScope,
  AkSpinner,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import { useHostTheme } from "@/utils/useHostTheme";
import { useWidgetLayout } from "@/utils/useWidgetLayout";

import Simulator from "./Simulator.vue";
import { EMPTY_POOLS, gachaPoolQuery } from "./data";

/**
 * 抽卡模拟器：这一层取卡池数据、管读取中与失败，模拟本身在 Simulator.vue。
 * 读取中（含外壳预渲染）用常驻池的初始状态画出模拟器、盖一层转圈，点不动；失败时给重试。
 */
const props = defineProps<{
  gachaPoolId: string;
  gachaBannerFile: string;
}>();

const theme = useHostTheme();
const { narrow } = useWidgetLayout(useTemplateRef<HTMLElement>("root"));
const {
  data: pools,
  status,
  isLoading,
  refetch,
} = useQuery(() => gachaPoolQuery(props.gachaPoolId));
const failed = computed(() => status.value === "error" && !isLoading.value);
</script>

<template>
  <AkScope class="gacha ak-not-prose" :theme="theme" data-no-toggle>
    <div ref="root" :class="{ 'gacha--narrow': narrow }">
      <Simulator
        v-if="pools"
        v-bind="pools"
        :gacha-pool-id="gachaPoolId"
        :gacha-banner-file="gachaBannerFile"
      />
      <AkEmpty v-else-if="failed" title="卡池数据读取失败" icon="warn">
        <template #extra>
          <AkButton @click="refetch()">重新读取</AkButton>
        </template>
      </AkEmpty>
      <AkSpinner v-else description="正在读取卡池数据…">
        <div inert>
          <Simulator
            v-bind="EMPTY_POOLS"
            :gacha-pool-id="gachaPoolId"
            :gacha-banner-file="gachaBannerFile"
          />
        </div>
      </AkSpinner>
    </div>
  </AkScope>
</template>

<style scoped>
/* 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底 */
.gacha.ak-scope[data-theme] {
  background-color: transparent;
}
</style>
