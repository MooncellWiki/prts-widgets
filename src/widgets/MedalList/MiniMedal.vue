<script setup lang="ts">
import { AkScope, AkTooltip } from "@mooncellwiki/prts-design-vue";

import { TORAPPU_ENDPOINT } from "@/utils/consts";
import { useHostTheme } from "@/utils/useHostTheme";

import type { MiniMedal } from "./types";
const prtstheme = useHostTheme();

defineProps<{
  medalData: MiniMedal;
}>();
</script>

<template>
  <AkScope class="ak-not-prose mr-0.5" :theme="prtstheme">
    <AkTooltip>
      <template #trigger>
        <img
          :class="[
            'h-30px border-rounded-2px bg-[#2f2f2f]/86 px-0.5',
            { 'mini-trim': !!medalData.isTrim },
          ]"
          :src="`${TORAPPU_ENDPOINT}/assets/medal_icon/${medalData.picId}.png`"
        />
      </template>
      <div class="text-center">
        <b v-if="!medalData.isTrim">{{ medalData.name }}</b>
        <span v-else class="mini-trim-text font-bold">
          <b>{{ medalData.name }}&nbsp;[ 镀层 ]</b>
        </span>
        <br />{{ medalData.method }}
      </div>
    </AkTooltip>
  </AkScope>
</template>

<style lang="scss" scoped>
.ak-scope {
  line-height: 0;
}

.ak-scope * {
  line-height: var(--ak-lh-body);
}

.mini-trim {
  box-shadow:
    0 0 5px #2f6c74,
    0 0 5px #bbf7ff;
}
.mini-trim-text {
  background-clip: text;
  color: transparent;
  background-image: linear-gradient(180deg, #bbf7ff, #e2d7ff);
}

html.skin-theme-clientpref-night {
  .mini-trim {
    box-shadow: 0 0 5px #e2d7ff;
  }
  .mini-trim-text {
    background-image: linear-gradient(180deg, #338c97, #49377a);
  }
}

@media (prefers-color-scheme: dark) {
  html.skin-theme-clientpref-os {
    .mini-trim {
      box-shadow: 0 0 5px #e2d7ff;
    }
    .mini-trim-text {
      background-image: linear-gradient(180deg, #338c97, #49377a);
    }
  }
}
</style>
