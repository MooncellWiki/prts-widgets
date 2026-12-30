<script setup lang="ts">
import { AkScope, AkToastProvider } from "@mooncellwiki/prts-design-vue";

import { useHostTheme } from "@/shared/composables/useHostTheme";

import ArkSignWorkspace from "./ui/ArkSignWorkspace.vue";

/**
 * 签名生成（PRTS Design 视觉，对应设计稿 /patterns/ark-sign）：
 * 横幅本体照搬现网不改，外围的导入、导出、设置与选人改用 PRTS Design。
 * 根节点标 ak-not-prose 避开皮肤正文排版，data-no-toggle 避免皮肤脚本替芯片翻状态。
 */
const theme = useHostTheme();
</script>

<template>
  <AkScope class="as-scope ak-not-prose" :theme="theme" data-no-toggle>
    <AkToastProvider>
      <ArkSignWorkspace />
    </AkToastProvider>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.as-scope.ak-scope[data-theme] {
  background-color: transparent;
}
</style>
