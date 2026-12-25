<script setup lang="ts">
import { AkScope, AkToastProvider } from "@mooncellwiki/prts-design-vue";

import { useHostTheme } from "@/utils/useHostTheme";

import arksignInner from "./index.vue";

const scopeTheme = useHostTheme();
</script>

<template>
  <AkScope class="as ak-not-prose" :theme="scopeTheme">
    <AkToastProvider>
      <arksignInner />
    </AkToastProvider>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.as.ak-scope[data-theme] {
  background-color: transparent;
}
</style>
