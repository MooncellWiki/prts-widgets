<script setup lang="ts">
import { ref } from "vue";

import { AkDialog, AkPanel, AkTag } from "@mooncellwiki/prts-design-vue";

import MedalComponent from "./Medal.vue";
import MedalGroupCard from "./MedalGroupCard.vue";

import type { Medal, MedalGroup } from "./types";

withDefaults(
  defineProps<{
    groupData: MedalGroup;
    medalDataList: Medal[];
    showDeprecateBadge?: boolean;
    deprecateText?: string;
    openAsDialog?: boolean;
  }>(),
  {
    showDeprecateBadge: true,
    deprecateText: "",
    openAsDialog: false,
  },
);

const showTrimed = ref(false);
const panelExpanded = ref(false);
const openDialog = ref(false);
</script>

<template>
  <div class="medal-group">
    <MedalGroupCard
      v-model:show-trimed="showTrimed"
      :group-data="groupData"
      :show-deprecate-badge="showDeprecateBadge"
      :deprecate-text="deprecateText"
      card-class="shadow-md"
    >
      <!--独立窗口分歧-->
      <AkPanel
        v-if="!openAsDialog"
        v-model="panelExpanded"
        collapsible
        title-tag="h3"
      >
        <template #header>
          <div class="flex items-center gap-1">
            查看套组
            <AkTag size="sm" variant="outline"
              >{{ groupData.medal.length }} 枚</AkTag
            >
          </div>
        </template>
        <template #header-extra>
          <AkTag
            v-if="groupData.hasChangedInRetro"
            size="sm"
            variant="accent-soft"
            ><span class="mdi mdi-information-outline" />
            复刻时获取条件调整</AkTag
          >
        </template>
        <div v-if="panelExpanded" class="flex flex-col gap-1">
          <MedalComponent
            v-for="medal in medalDataList"
            :key="medal.id"
            :medal-data="medal"
            :show-deprecate-badge="showDeprecateBadge"
          />
        </div>
      </AkPanel>
      <div v-else class="ak-panel">
        <div
          class="ak-panel__head cursor-pointer"
          data-no-toggle
          @click="openDialog = true"
        >
          <h3 class="ak-panel__title">
            <button
              type="button"
              class="medal-group-trigger"
              aria-haspopup="dialog"
              @click.stop="openDialog = true"
            >
              查看套组
              <AkTag size="sm" variant="outline"
                >{{ groupData.medal.length }} 枚</AkTag
              >
              <AkTag
                v-if="groupData.hasChangedInRetro"
                size="sm"
                variant="accent-soft"
                ><span class="mdi mdi-information-outline" />
                复刻时获取条件调整</AkTag
              >
            </button>
          </h3>
          <span class="mdi mdi-plus-box-multiple-outline" aria-hidden="true" />
        </div>
      </div>
    </MedalGroupCard>
    <!--独立窗口，用于大表内，避免大平铺；仅在启用弹窗且打开时挂载正文-->
    <AkDialog v-if="openAsDialog" v-model="openDialog" title="套组详情">
      <MedalGroupCard
        v-if="openDialog"
        v-model:show-trimed="showTrimed"
        :group-data="groupData"
        :show-deprecate-badge="showDeprecateBadge"
        :deprecate-text="deprecateText"
      >
        <AkPanel title-tag="h3">
          <template #header>
            <div class="flex items-center gap-1">
              共
              <AkTag size="sm" variant="outline">{{
                groupData.medal.length
              }}</AkTag>
              枚蚀刻章
            </div>
          </template>
          <template #header-extra>
            <AkTag
              v-if="groupData.hasChangedInRetro"
              size="sm"
              variant="accent-soft"
              ><span class="mdi mdi-information-outline" />
              复刻时获取条件调整</AkTag
            >
          </template>
          <div class="flex flex-col gap-1">
            <MedalComponent
              v-for="medal in medalDataList"
              :key="medal.id"
              :medal-data="medal"
              :show-deprecate-badge="showDeprecateBadge"
            />
          </div>
        </AkPanel>
      </MedalGroupCard>
    </AkDialog>
  </div>
</template>

<style scoped>
.medal-group-trigger {
  all: unset;
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ak-space-1);
  cursor: pointer;
}

.medal-group-trigger:focus-visible {
  outline: 2px solid var(--ak-focus);
  outline-offset: 2px;
}
</style>
