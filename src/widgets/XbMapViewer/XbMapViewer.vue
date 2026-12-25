<script setup lang="ts">
import { computed, onBeforeMount, ref } from "vue";

import {
  AkButton,
  AkDialog,
  AkScope,
  AkSkeleton,
} from "@mooncellwiki/prts-design-vue";

import { useHostTheme } from "@/utils/useHostTheme";

import Map, { type Props } from "./Map.vue";
import { getConstData, type XbConstData } from "./consts";

const xbMapConst = ref<XbConstData>();
onBeforeMount(async () => {
  xbMapConst.value = await getConstData();
});
const scopeTheme = useHostTheme();

const props = defineProps<Pick<Props, "map">>();

const width = computed(() => {
  const mapData = props.map.mapData;
  return mapData.width ?? mapData.map[0].length;
});
const showModal = ref(false);
</script>

<template>
  <AkScope class="xb ak-not-prose" :theme="scopeTheme">
    <template v-if="xbMapConst">
      <Map :map="map" :xb-map-const="xbMapConst"></Map>
      <template v-if="width >= 25">
        <div class="xb-actions">
          <AkButton variant="ghost" @click="showModal = true">
            <i class="mdi mdi-magnify-plus-outline"></i> 放大查看
          </AkButton>
        </div>
        <AkDialog v-model="showModal" class="xb-dialog" title="地图">
          <Map
            v-if="showModal"
            :map="map"
            embed
            :xb-map-const="xbMapConst"
          ></Map>
        </AkDialog>
      </template>
    </template>
    <div v-else aria-busy="true">
      <AkSkeleton
        height="auto"
        :style="{ aspectRatio: `${width} / ${map.mapData.map.length}` }"
      />
    </div>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.xb.ak-scope[data-theme] {
  background-color: transparent;
}

.xb-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: var(--ak-space-2);
}

// 地图越大越好认：对话框尽量铺满视口。手机上格子保底 28px（见 Map.vue），放不下时在对话框里横向滑动。
// AkDialog 的根是多节点，类名带不上本文件的作用域标记，所以要用 :deep
.xb :deep(.xb-dialog) {
  max-width: min(1200px, calc(100vw - 16px));

  .ak-dialog__body {
    max-height: calc(92vh - 60px);
  }
}
</style>
