<script setup lang="ts">
import { computed, onBeforeMount, provide, ref } from "vue";

import { NButton, NConfigProvider, NModal, NSkeleton } from "naive-ui";

import { getNaiveUILocale } from "@/hosts/wiki/legacy-naive/naiveLocale";
import { useTheme } from "@/hosts/wiki/legacy-naive/theme";

import Map, { type Props } from "./Map.vue";
import { getConstData, type XbConstData } from "./data";
import { mapDarkKey } from "./state";

const xbMapConst = ref<XbConstData>();
onBeforeMount(async () => {
  xbMapConst.value = await getConstData();
});
const { theme, themeOverrides, isDark } = useTheme();
// 普通地图和放大弹窗共用同一份主题，避免每个格子单独监听宿主配色。
provide(mapDarkKey, isDark);
const i18nConfig = getNaiveUILocale();

const props = defineProps<Pick<Props, "map">>();

const width = computed(() => {
  const mapData = props.map.mapData;
  return mapData.width ?? mapData.map[0].length;
});
const showModal = ref(false);
</script>

<template>
  <NConfigProvider
    preflight-style-disabled
    :theme="theme"
    :theme-overrides="themeOverrides"
    :locale="i18nConfig.locale"
    :date-locale="i18nConfig.dateLocale"
  >
    <div v-if="xbMapConst" :class="[isDark && 'prts-widget-dark']">
      <Map :map="map" :xb-map-const="xbMapConst"></Map>
      <div v-if="width >= 25">
        <NButton
          quaternary
          class="float-right mt-1 h-2em justify-end lt-sm:hidden"
          @click="showModal = true"
        >
          <i class="mdi mdi-magnify-plus-outline"></i> 放大查看
        </NButton>
        <NModal
          v-model:show="showModal"
          class="custom-card h-full max-w-[1200px] w-full"
          preset="card"
          size="small"
          :bordered="false"
          :block-scroll="false"
        >
          <template #header>
            <i class="mdi mdi-map"></i>
          </template>
          <Map :map="map" embed :xb-map-const="xbMapConst"></Map>
        </NModal>
      </div>
    </div>
    <NSkeleton v-else class="h-xs"></NSkeleton>
  </NConfigProvider>
</template>

<style scoped>
@import "@/hosts/wiki/legacy-naive/dark-mode.scss";
</style>
