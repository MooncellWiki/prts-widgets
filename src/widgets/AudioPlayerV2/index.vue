<script setup lang="ts">
import { computed, ref } from "vue";

import {
  AkButton,
  AkRadioButton,
  AkRadioGroup,
  AkScope,
  AkSlider,
} from "@mooncellwiki/prts-design-vue";

import { useHostTheme } from "@/utils/useHostTheme";

import Volume from "./Volume.vue";
import { useAudio } from "./hooks/useAudio";
import { sec2str } from "./utils/time";

type Quality = "wav" | "mp3";

const props = defineProps({
  name: String,
  title: String,
  lowSource: String,
  highSource: String,
  p: Number,
});

const quality = ref<Quality>("wav");
const scopeTheme = useHostTheme();

const low = useAudio(props.lowSource || "", props.p || 0);
const high = useAudio(props.highSource || "", props.p || 0);

const qualityOptions: Quality[] = ["wav", "mp3"];

const currentAudio = computed(() => {
  return quality.value === "mp3" ? low : high;
});

const playAble = computed(() => {
  return (
    currentAudio.value.state.value !== "idle" &&
    currentAudio.value.state.value !== "loading"
  );
});

/** 已播放的比例，给进度条填色 */
const progress = computed(() => {
  const { process, len } = currentAudio.value;
  return len.value > 0 ? Math.min(process.value / len.value, 1) : 0;
});

const loopLabel = computed(() =>
  currentAudio.value.loop.value ? "循环播放" : "顺序播放",
);

const playIconToolTip = computed(() => {
  switch (currentAudio.value.state.value) {
    case "idle": {
      return "开始加载";
    }
    case "loading": {
      return "加载中...";
    }
    case "loaded": {
      return "播放";
    }
    case "playing": {
      return "暂停";
    }
    case "paused": {
      return "继续播放";
    }
    default: {
      return "";
    }
  }
});

function playIconHandler() {
  console.log("playIconHandler", currentAudio.value.state);
  switch (currentAudio.value.state.value) {
    case "idle": {
      currentAudio.value.load();
      break;
    }

    case "loaded": {
      currentAudio.value.play();
      break;
    }

    case "playing": {
      currentAudio.value.pause();
      break;
    }

    case "paused": {
      currentAudio.value.play();
      break;
    }
  }
}

function handleSeek(value: number) {
  currentAudio.value.seek(value);
}

function handleQualityChange(value: Quality) {
  low.stopped.value = value === "wav";
  high.stopped.value = value === "mp3";

  quality.value = value;
}
</script>

<template>
  <AkScope class="ap ak-not-prose" :theme="scopeTheme">
    <div class="ap-root">
      <AkButton
        class="ap-play"
        variant="contrast"
        size="lg"
        :icon="currentAudio.state.value === 'playing' ? 'pause' : 'play'"
        :label="playIconToolTip"
        :loading="currentAudio.state.value === 'loading'"
        @click="playIconHandler"
      />

      <div class="ap-main">
        <div class="ap-head">
          <div v-if="title" class="ap-title" v-html="title"></div>
          <div v-else class="ap-title">{{ name }}</div>
          <div class="ap-time">
            {{ sec2str(currentAudio.process.value) }} /
            {{ sec2str(currentAudio.len.value) }}
          </div>
        </div>
        <AkSlider
          label="播放进度"
          :disabled="!playAble"
          :model-value="currentAudio.process.value"
          :min="0"
          :max="currentAudio.len.value"
          :format-value="sec2str"
          :style="{ '--ap-fill': progress }"
          @update:model-value="handleSeek(Number($event))"
        />
      </div>

      <div class="ap-tools">
        <AkButton
          variant="ghost"
          class="ak-btn--icon"
          label="循环播放"
          :title="loopLabel"
          :aria-pressed="currentAudio.loop.value"
          :disabled="!playAble"
          @click="currentAudio.changeLoop()"
        >
          <span
            :class="[
              'ap-loop mdi',
              currentAudio.loop.value ? 'mdi-autorenew' : 'mdi-autorenew-off',
            ]"
          />
        </AkButton>

        <Volume
          v-model:vol="currentAudio.vol.value"
          v-model:mute="currentAudio.mute.value"
        />

        <AkRadioGroup
          class="ap-quality"
          label="音质"
          :model-value="quality"
          @update:model-value="handleQualityChange($event as Quality)"
        >
          <AkRadioButton
            v-for="item in qualityOptions"
            :key="item"
            :value="item"
          >
            {{ item }}
          </AkRadioButton>
        </AkRadioGroup>

        <AkButton
          variant="ghost"
          icon="download"
          label="下载"
          @click="currentAudio.download()"
        />
      </div>
    </div>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.ap.ak-scope[data-theme] {
  background-color: transparent;
}

// 排布不分档：放得下时「播放 · 标题和进度 · 工具」一行，放不下时工具整组换到下一行铺满
.ap-root {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ak-space-3);
  max-width: 800px;
  margin-bottom: var(--ak-space-3);
  padding: var(--ak-space-3) var(--ak-space-4);
  background: var(--ak-bg-surface);
  border: 1px solid var(--ak-border);
}

.ap-play {
  flex: none;
}

.ap-main {
  flex: 999 1 0;
  min-width: 180px;
}

.ap-head {
  display: flex;
  align-items: baseline;
  gap: var(--ak-space-3);
  margin-bottom: var(--ak-space-2);
}

.ap-title {
  flex: 1 1 0;
  min-width: 0;
  font-weight: 700;
  line-height: var(--ak-lh-tight);
  overflow-wrap: anywhere;
}

.ap-time {
  flex: none;
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-xs);
  font-variant-numeric: tabular-nums;
}

.ap-tools {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: var(--ak-space-2);
  min-width: 0;
}

.ap-loop {
  font-size: 20px;
  line-height: 1;
}

.ap-quality {
  flex: none;
  margin-left: auto;

  :deep(.ak-btn) {
    padding: 0 var(--ak-space-2);
  }
}

// 滑块左边填主色：起止各让出半个滑块（16px），填色正好停在滑块中心
.ap :deep(.ak-slider) {
  display: block;
  margin: 0;
  background: linear-gradient(
    to right,
    var(--ak-accent) calc(8px + (100% - 16px) * var(--ap-fill, 0)),
    var(--ak-bg-surface-3) 0
  );

  // 高对比度模式下设计系统按系统色画轨道，填色让位
  @media (forced-colors: active) {
    background: CanvasText;
  }
}
</style>
