<script setup lang="ts">
import { computed, ref } from "vue";

import {
  AkButton,
  AkCard,
  AkEmpty,
  AkScope,
  AkTooltip,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import { EMPTY_MEDAL_META, medalMetaQuery } from "@/domains/medal/data";
import type { Medal, MiniMedal, PreMedalItem } from "@/domains/medal/model";
import MedalComponent from "@/domains/medal/ui/Medal.vue";
import MedalGroupComponent from "@/domains/medal/ui/MedalGroup.vue";
import { useHostTheme } from "@/shared/composables/useHostTheme";
import { getImagePath } from "@/shared/utils/utils";

const props = withDefaults(
  defineProps<{
    medalList?: string[];
    medalGroupList?: string[];
    spoiler?: boolean;
  }>(),
  {
    medalList: () => [],
    medalGroupList: () => [],
    spoiler: false,
  },
);

const { data } = useQuery(medalMetaQuery);
const medalMetaData = computed(() => data.value ?? EMPTY_MEDAL_META);

const filteredMedalData = computed(() => {
  const medalGroup = Object.fromEntries(
    Object.entries(medalMetaData.value.medalGroup).filter(([gid]) => {
      return props.medalGroupList.includes(gid);
    }),
  );

  const medal = Object.fromEntries(
    Object.entries(medalMetaData.value.medal).filter(([id]) => {
      return props.medalList.includes(id);
    }),
  );

  const preMedals: Record<string, Record<string, MiniMedal>> = {};
  for (const parentMedalId of props.medalList) {
    const entry: PreMedalItem = {
      [parentMedalId]: {},
    };

    const medal = Object.entries(medalMetaData.value.medal).find(([id]) => {
      return id === parentMedalId;
    });
    if (!medal) continue;

    for (const preMedalDefine of medal[1].preMedalList) {
      const currMedalData = medalMetaData.value.medal[preMedalDefine.id];
      if (!currMedalData) continue;

      entry[parentMedalId][preMedalDefine.id] = {
        name: currMedalData.name,
        isTrim: preMedalDefine.isTrim,
        picId: preMedalDefine.isTrim ? currMedalData.trimId : currMedalData.id,
        method: preMedalDefine.isTrim
          ? currMedalData.trimMethod
          : currMedalData.method,
      };
    }

    Object.assign(preMedals, entry);
  }

  const groupMedals: Record<string, Medal[]> = {};
  for (const [groupId, group] of Object.entries(medalGroup)) {
    groupMedals[groupId] = group.medal
      .map((id) => medalMetaData.value.medal[id])
      .filter((item): item is Medal => Boolean(item));
  }

  return {
    medal,
    medalGroup,
    preMedals,
    groupMedals,
  };
});

const spoilerManualUnlocked = ref(!props.spoiler);

//prts-design
const theme = useHostTheme();
</script>

<template>
  <AkScope class="ak-not-prose medal-showcase-root" :theme="theme">
    <AkCard class="medal-showcase max-w-200">
      <template #header>
        <div
          class="flex flex-row items-center justify-between bg-gradient-to-r px-1 py-1.5"
        >
          <div class="flex flex-row items-center">
            <img
              :src="getImagePath('图标_光荣之路.svg')"
              class="pog-icon mr-1 transition-all"
              width="25"
            />
            <AkTooltip>
              <template #trigger>
                <AkButton
                  variant="ghost"
                  size="lg"
                  class="pog-btn min-h-30px gap-1 p-0 px-2"
                  href="/w/光荣之路"
                >
                  光荣之路
                  <span class="mdi mdi-chevron-right mx--1 font-size-1.5rem" />
                </AkButton>
              </template>
              点击前往【光荣之路】主页面
            </AkTooltip>
          </div>
          <div v-if="spoiler && spoilerManualUnlocked">
            <AkButton size="sm" @click="spoilerManualUnlocked = false"
              ><span class="mdi mdi-lock-open-variant"
            /></AkButton>
          </div>
        </div>
      </template>
      <AkEmpty
        v-if="medalList.length === 0 && medalGroupList.length === 0"
        title="没有可展示的蚀刻章"
      >
        <template #icon>
          <span
            class="ak-empty__icon mdi mdi-tooltip-question-outline font-size-3rem"
          />
        </template>
        使用 medalgroup 与 medal 来配置要显示的蚀刻章套组与单章<br />使用半角分号（;）分隔
        ID
      </AkEmpty>
      <AkEmpty
        v-else-if="!spoilerManualUnlocked"
        title="以下内容需要验证权限后查阅"
      >
        <template #icon>
          <span class="ak-empty__icon mdi mdi-lock font-size-3rem" />
        </template>
        <span
          class="mdi mdi-information-variant-circle"
        />&nbsp;本活动关联蚀刻章已加密，请自行决定是否查看。
        <template #extra>
          <AkButton
            size="sm"
            variant="primary"
            @click="spoilerManualUnlocked = true"
            ><span class="mdi mdi-key-variant" />&nbsp;移除加密</AkButton
          >
        </template>
      </AkEmpty>
      <div v-else class="grid cols-1 gap-y-1">
        <div v-for="medalId in medalList" :key="medalId">
          <MedalComponent
            v-if="filteredMedalData.medal[medalId]"
            :medal-data="filteredMedalData.medal[medalId]"
            :mini-medal-data="filteredMedalData.preMedals[medalId]"
          />
        </div>
        <div v-for="medalGroupId in medalGroupList" :key="medalGroupId">
          <MedalGroupComponent
            v-if="filteredMedalData.medalGroup[medalGroupId]"
            :group-data="filteredMedalData.medalGroup[medalGroupId]"
            :medal-data-list="filteredMedalData.groupMedals[medalGroupId]"
            :deprecate-text="
              filteredMedalData.medalGroup[medalGroupId].deprecateType
                ? medalMetaData.groupDeprecateType[
                    filteredMedalData.medalGroup[medalGroupId].deprecateType
                  ]
                : ''
            "
          />
        </div>
      </div>
    </AkCard>
  </AkScope>
</template>

<style lang="scss" scoped>
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.medal-showcase-root.ak-scope[data-theme] {
  background-color: transparent;
}

a {
  color: unset;
}

.pog-icon {
  filter: brightness(0);
}

.pog-btn .mdi {
  opacity: 0.5;
}

.pog-btn:hover .mdi {
  opacity: 1;
}

.medal-showcase :deep(> .ak-card__body) {
  padding-top: 7px;
}

@media screen and (max-width: 640px) {
  .medal-showcase :deep(> .ak-card__body) {
    padding: 3px;
  }
}

html.skin-theme-clientpref-night {
  .pog-icon {
    filter: brightness(100);
  }
}

@media (prefers-color-scheme: dark) {
  html.skin-theme-clientpref-os {
    .pog-icon {
      filter: brightness(100);
    }
  }
}
</style>
