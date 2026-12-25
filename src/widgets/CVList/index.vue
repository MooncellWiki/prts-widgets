<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";

import {
  AkButton,
  AkEmpty,
  AkScope,
  AkSkeleton,
  AkTabPane,
  AkTabs,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import { useHostTheme } from "@/utils/useHostTheme";
import { useWidgetLayout } from "@/utils/useWidgetLayout";

import VoiceLangTab from "./VoiceLangTab.vue";
import { cvListQuery } from "./data";

const scopeTheme = useHostTheme();
const root = useTemplateRef<HTMLElement>("root");
const { narrow } = useWidgetLayout(root);

const { data: cvData, status, isLoading, refetch } = useQuery(cvListQuery);
const langTypes = computed(() => Object.entries(cvData.value?.langTypes ?? {}));
const tabs = computed(() => langTypes.value.map(([, value]) => value.name));
const nameToKey = computed(() =>
  Object.fromEntries(langTypes.value.map(([key, value]) => [value.name, key])),
);
const valueRef = ref("");

// 取到数据时选第一个页签；地址栏 #语言：声优 跳到那个页签、滚到那位声优。
// 数据可能在挂载前就取到（入口里 prefetch 了），所以要 immediate
watch(
  cvData,
  (data) => {
    if (!data || valueRef.value) return;
    valueRef.value = tabs.value[0];
    if (window.location.hash) {
      const [lang, name] = decodeURIComponent(window.location.hash).split("：");
      if (tabs.value.includes(lang.slice(1))) valueRef.value = lang.slice(1);
      nextTick(() => {
        if (name) document.getElementById(name)?.scrollIntoView();
      });
    }
  },
  { immediate: true },
);
</script>

<template>
  <AkScope class="cv ak-not-prose" :theme="scopeTheme">
    <div ref="root" :class="['cv-root', { 'cv--narrow': narrow }]">
      <AkTabs
        v-if="cvData"
        label="配音语言"
        :model-value="valueRef"
        @update:model-value="valueRef = String($event)"
      >
        <AkTabPane v-for="tab in tabs" :key="tab" :name="tab" :tab="tab">
          <VoiceLangTab
            :voice-data="cvData.data[nameToKey[tab]]"
            :mapping="cvData.mapping"
            :avatar-mapping="cvData.avatarMapping"
            :char-mapping="cvData.charMapping"
          />
        </AkTabPane>
      </AkTabs>
      <AkEmpty
        v-else-if="status === 'error' && !isLoading"
        title="配音数据读取失败"
      >
        <template #extra>
          <AkButton @click="refetch()">重新读取</AkButton>
        </template>
      </AkEmpty>
      <div v-else class="cv-loading" aria-busy="true">
        <AkSkeleton width="40%" :height="36" />
        <AkSkeleton width="25%" :height="20" />
        <div class="cv-loading__avatars">
          <AkSkeleton v-for="i in 18" :key="i" square :width="80" />
        </div>
      </div>
    </div>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.cv.ak-scope[data-theme] {
  background-color: transparent;
}

.cv-loading {
  display: grid;
  gap: var(--ak-space-4);
}

.cv-loading__avatars {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ak-space-2);
}
</style>
