<script setup lang="ts">
import { computed } from "vue";

import { AkButton, AkMessage, AkSpinner } from "@mooncellwiki/prts-design-vue";
import { useAsyncState, useTitle } from "@vueuse/core";

import StageMap from "@/widgets/StageMap/index.vue";

import { usePageTheme } from "../shared/usePageTheme";

import {
  EXAMPLE_STAGE_QUERY,
  fetchStageMapExtras,
  loadStageMapLevel,
  parseStageMapParams,
} from "./stage";

const params = parseStageMapParams(new URLSearchParams(window.location.search));
if (params.theme) document.documentElement.dataset.theme = params.theme;
usePageTheme();

const titleLabel = params.stageId || params.levelId;
if (titleLabel) useTitle(`${titleLabel} · 关卡地图 · PRTS`);

const hasTarget = Boolean(params.levelId || params.stageId);
const extras = params.levelId ? fetchStageMapExtras() : undefined;

const {
  state: levelResult,
  error,
  isLoading,
} = useAsyncState(() => loadStageMapLevel(params.levelId), null, {
  immediate: Boolean(params.levelId),
});

const errorMessage = computed(() =>
  error.value instanceof Error ? error.value.message : String(error.value),
);
</script>

<template>
  <main class="stage-map-page ak-not-prose">
    <div v-if="!hasTarget" class="page-status">
      <AkMessage variant="danger" title="缺少关卡参数">
        请在 URL 中提供 <code>levelId</code> 或 <code>stageId</code> 参数，例如
        <code>{{ EXAMPLE_STAGE_QUERY }}</code>
      </AkMessage>
      <AkButton :href="EXAMPLE_STAGE_QUERY" size="sm">
        查看示例关卡（1-7）
      </AkButton>
    </div>
    <AkSpinner
      v-else-if="isLoading"
      class="page-status"
      description="正在加载关卡地图…"
    />
    <div v-else-if="error" class="page-status">
      <AkMessage variant="danger" title="关卡地图加载失败">
        {{ errorMessage }}
      </AkMessage>
      <AkButton :href="EXAMPLE_STAGE_QUERY" size="sm">
        查看示例关卡（1-7）
      </AkButton>
    </div>
    <StageMap
      v-else
      :level="levelResult?.level ?? null"
      :level-id="params.levelId"
      :stage-id="params.stageId"
      :map-preview-id="levelResult?.mapPreviewId"
      :enemy-db="extras?.enemyDb"
      :enemy-prefabs="extras?.enemyPrefabs"
      :tile-info="extras?.tileInfo"
      :trap-info="extras?.trapInfo"
    />
  </main>
</template>

<style scoped>
.stage-map-page {
  box-sizing: border-box;
  padding: clamp(var(--ak-space-2), 2vw, var(--ak-space-6));
}

.stage-map-page :deep(.sm-root) {
  margin: 0 auto;
}

.page-status .ak-btn {
  margin-top: var(--ak-space-3);
}
</style>
