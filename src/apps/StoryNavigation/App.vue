<script setup lang="ts">
import {
  AkButton,
  AkEmpty,
  AkScope,
  AkSpinner,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import { wikiPageName } from "@/hosts/wiki/skin";
import { useHostTheme } from "@/hosts/wiki/useHostTheme";

import Navigation from "./Navigation.vue";
import { storyNavigationQuery } from "./data";

const props = defineProps<{ page?: string }>();
const page: string = props.page || wikiPageName();
const theme = useHostTheme();
const { data, status, isLoading, refetch } = useQuery(storyNavigationQuery);
</script>

<template>
  <AkScope class="ak-not-prose" :theme="theme" data-no-toggle>
    <Navigation
      v-if="data"
      :chapters="data"
      :page="page.replaceAll('_', ' ')"
    />
    <AkEmpty
      v-else-if="status === 'error' && !isLoading"
      title="剧情导航读取失败"
    >
      <AkButton variant="link" @click="refetch()">重新读取</AkButton>
      <a href="/w/剧情一览">剧情一览</a>
    </AkEmpty>
    <AkSpinner v-else description="正在读取剧情导航…" />
  </AkScope>
</template>
