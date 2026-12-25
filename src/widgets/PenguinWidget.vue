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
    <div ref="root" :class="['pw-root', { 'pw--narrow': narrow }]">
      <div class="pw-options">
        <AkRadioGroup
          class="pw-group"
          label="服务器"
          :model-value="selectedServer"
          @update:model-value="selectedServer = String($event)"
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
          class="pw-group"
          label="关卡类型"
          :model-value="selectedStage"
          @update:model-value="selectedStage = String($event)"
        >
          <AkRadioButton
            v-for="stage in stages"
            :key="stage.value"
            :value="stage.value"
          >
            {{ stage.label }}
          </AkRadioButton>
        </AkRadioGroup>
      </div>
      <!-- .penguin-widget 这个类名别改：DisplayController 按它在森空岛里隐藏 -->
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

// 两组放得下就并排，放不下整组换行
.pw-options {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ak-space-2) var(--ak-space-4);
  margin-bottom: var(--ak-space-2);
}

// 移动端不一定是 Minerva 皮肤（Arknights 皮肤是响应式的），宽高按可用宽度走，不按皮肤判断
.penguin-widget {
  display: block;
  box-sizing: border-box;
  width: 100%;
  max-width: 1000px;
  height: 600px;
  border: 1px solid var(--ak-border);
}

.pw--narrow {
  // 每组占满一行，按钮按文字长短分宽度，320px 宽也放得下四个服务器
  .pw-group {
    flex: 1 0 100%;

    :deep(.ak-btn) {
      flex: 1 1 auto;
      padding-inline: 2px;
    }
  }

  .penguin-widget {
    height: 800px;
  }
}
</style>
