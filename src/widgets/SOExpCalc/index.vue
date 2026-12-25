<script setup lang="ts">
import { computed } from "vue";

import { AkScope } from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import { useHostTheme } from "@/utils/useHostTheme";

import SOECButton from "./SOECButton.vue";
import SOExpCalc from "./SOExpCalc.vue";
import { soExpMapQuery } from "./data";

/** 特勤经验计算：这一层取经验表、管读取中与失败，计算器本身在 SOExpCalc.vue */
const props = defineProps<{
  /** 干员的游戏内 ID */
  opid: string;
}>();

const theme = useHostTheme();
const {
  data: expMap,
  status,
  isLoading,
  refetch,
} = useQuery(() => soExpMapQuery(props.opid));
const failed = computed(() => status.value === "error" && !isLoading.value);
</script>

<template>
  <!-- 不是特勤干员（expMap 为 null）时什么都不出 -->
  <AkScope
    v-if="expMap !== null"
    class="soec-scope ak-not-prose"
    :theme="theme"
    data-no-toggle
  >
    <SOExpCalc v-if="expMap" :exp-map="expMap" />
    <SOECButton v-else-if="failed" @click="refetch()">
      特勤经验计算（读取失败，点此重试）
    </SOECButton>
    <SOECButton v-else disabled>特勤经验计算（读取中…）</SOECButton>
  </AkScope>
</template>

<style scoped>
/* 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底 */
.soec-scope.ak-scope[data-theme] {
  background-color: transparent;
}

/* 手机上对话框撑满屏幕，边框要算在宽度里，不然右边框会落到屏幕外 */
.soec-scope :deep(.ak-dialog) {
  box-sizing: border-box;
}

/* Vector、Minerva 给正文里的 h2 指定了衬线体，会盖过对话框标题自己的字体和行高 */
.soec-scope :deep(.ak-dialog__title) {
  font-family: var(--ak-font-body);
  line-height: var(--ak-lh-body);
}
</style>
