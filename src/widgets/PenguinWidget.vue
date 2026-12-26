<script setup lang="ts">
import { ref, useTemplateRef } from "vue";

import {
  AkRadioButton,
  AkRadioGroup,
  AkScope,
} from "@mooncellwiki/prts-design-vue";

import { useHostTheme } from "@/utils/useHostTheme";
import { useWidgetLayout } from "@/utils/useWidgetLayout";

defineProps<{
  type?: string;
  id?: string;
  isAct?: boolean;
  language?: string;
}>();
const scopeTheme = useHostTheme();

const root = useTemplateRef<HTMLElement>("root");
const { narrow } = useWidgetLayout(root);

const servers = [
  {
    value: "CN",
    label: "国服(CN)",
  },
  {
    value: "JP",
    label: "日服(JP)",
  },
  {
    value: "US",
    label: "美服(US)",
  },
  {
    value: "KR",
    label: "韩服(KR)",
  },
];
const stages = [
  { value: "", label: "活动" },
  { value: "_perm", label: "常驻" },
  { value: "_rep", label: "复刻" },
];

const selectedServer = ref(servers[0].value);
const selectedStage = ref(stages[0].value);
</script>

<template>
  <AkScope class="pw ak-not-prose" :theme="scopeTheme">
    <div ref="root" :class="{ 'pw--narrow': narrow }">
      <AkRadioGroup
        v-model="selectedServer"
        class="pw-options pw-servers"
        label="服务器"
      >
        <AkRadioButton
          v-for="server in servers"
          :key="server.value"
          :value="server.value"
        >
          {{ server.label }}
        </AkRadioButton>
      </AkRadioGroup>
      <AkRadioGroup
        v-if="isAct"
        v-model="selectedStage"
        class="pw-options pw-stages"
        label="关卡类型"
      >
        <AkRadioButton
          v-for="stage in stages"
          :key="stage.value"
          :value="stage.value"
        >
          {{ stage.label }}
        </AkRadioButton>
      </AkRadioGroup>
      <!-- 类名 penguin-widget 不要改：DisplayController 靠它在森空岛里隐藏 -->
      <iframe
        class="penguin-widget"
        :src="`https://widget.penguin-stats.cn/result/${selectedServer}/${type}/${id}${
          isAct ? selectedStage : ''
        }?lang=${language}`"
        title="Penguin Statistics Widget"
        frameborder="0"
        loading="lazy"
      />
    </div>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.pw.ak-scope[data-theme] {
  background-color: transparent;
}

// 换行只是兜底：阅读字号调大后，320px 手机上一行放不下四个服务器
.pw-options {
  display: flex;
  flex-wrap: wrap;
}

.pw-servers {
  margin-bottom: var(--ak-space-2);
}

.pw-stages {
  margin-bottom: var(--ak-space-1);
}

// 按默认内边距四个服务器连起来约 370px，手机上放不下：窄了铺满一行，内边距收小
.pw--narrow :deep(.ak-btn) {
  flex: 1 1 auto;
  padding-inline: var(--ak-space-1);
}

/* 移动端不一定是 Minerva 皮肤（Arknights 皮肤是响应式的），宽高按可用宽度走，不按皮肤判断 */
.penguin-widget {
  box-sizing: border-box;
  width: 100%;
  max-width: 1000px;
  height: 600px;
  margin: 8px 0;
  border: 2px solid #ccc;
  border-radius: 8px;
  box-shadow: 0 0 10px rgba(0, 0, 0, 0.18);
}

@media screen and (max-width: 640px) {
  .penguin-widget {
    height: 800px;
  }
}
</style>
