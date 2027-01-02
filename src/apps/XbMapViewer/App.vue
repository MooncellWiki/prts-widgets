<script setup lang="ts">
import { computed, onBeforeMount, provide, ref } from "vue";

import { NButton, NConfigProvider, NModal, NSkeleton } from "naive-ui";

import { getNaiveUILocale } from "@/hosts/wiki/legacy-naive/naiveLocale";
import { useTheme } from "@/hosts/wiki/legacy-naive/theme";

import Map, { type Props } from "./Map.vue";
import { getConstData, type XbConstData } from "./data";
import { getMapColumnCount } from "./model";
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

const columnCount = computed(() => getMapColumnCount(props.map?.mapData));
const showModal = ref(false);
const modalContentStyle = {
  minWidth: 0,
  minHeight: 0,
  overflow: "auto",
  overscrollBehavior: "contain",
};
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
      <div v-if="columnCount >= 25">
        <div class="mt-1 flex justify-end">
          <NButton quaternary class="h-2em" @click="showModal = true">
            <i class="mdi mdi-magnify-plus-outline"></i> 放大查看
          </NButton>
        </div>
        <NModal
          v-model:show="showModal"
          class="custom-card xb-map-modal"
          preset="card"
          size="small"
          :bordered="false"
          :content-style="modalContentStyle"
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

/* NModal 经 Teleport 挂载到 body，组合 .n-modal 保证特指度高于 .n-card { width: 100% } */
:global(.n-modal.xb-map-modal) {
  width: calc(100% - 16px);
  max-width: 1200px;
  max-height: calc(100vh - 16px);
  max-height: calc(100dvh - 16px);
  min-width: 0;
}
</style>
