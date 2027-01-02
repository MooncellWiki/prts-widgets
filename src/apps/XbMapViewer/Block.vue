<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref } from "vue";

import { getImagePath } from "@/shared/wikiImage";

import { mapDarkKey } from "./state";

import type { BlockDefine } from "./data";

const props = withDefaults(
  defineProps<{
    tile: string;
    tileHeightType: string;
    tokens?: string[];
    black?: string;
    blockmap: Record<string, BlockDefine>;
  }>(),
  {
    black: "",
  },
);

const self = ref<HTMLElement>();
const isDark = inject(mapDarkKey)!;
let tippyInstance: { destroy: () => void } | undefined;

const style = computed(() => {
  const result: Record<string, string> = {};

  if (props.blockmap[props.tile!]?.img) {
    result.backgroundImage = `url(${getImagePath(props.blockmap[props.tile!].img!)})`;
  }

  const tokens = props.tokens || [];
  for (const token of tokens) {
    if (props.blockmap[token]?.img)
      result.backgroundImage = `url(${getImagePath(props.blockmap[token].img)})`;
  }

  if (
    props.tile === "grass" &&
    (props.tileHeightType === "1" || props.tileHeightType === "HIGHLAND")
  ) {
    result.boxShadow = "5px 5px 8px black";
    result.filter = "brightness(1.15)";
    result.zIndex = "2";
  }

  return result;
});

onMounted(() => {
  let content = "";
  if (props.tile && props.blockmap[props.tile]?.desc)
    content += props.blockmap[props.tile].desc;

  const tokens = props.tokens || [];
  for (const token of tokens) {
    if (token && props.blockmap[token]?.desc)
      content += content
        ? `<br/> ${props.blockmap[token].desc}`
        : ` ${props.blockmap[token].desc}`;
  }

  // 这里的内容不是 .mc-tooltips 结构，仍要自己挂；tippy6 由 src/site/Tooltip/index.ts 注入
  if (content.length > 0 && self.value) {
    const created = window.tippy6?.(self.value, {
      allowHTML: true,
      content,
      arrow: true,
      theme: isDark.value ? "dark-border" : "light-border",
      maxWidth: 250,
    });
    tippyInstance = Array.isArray(created) ? created[0] : created;
  }
});

onBeforeUnmount(() => {
  tippyInstance?.destroy();
  tippyInstance = undefined;
});
</script>

<template>
  <div
    ref="self"
    :class="[
      'block',
      tile,
      tokens ? `token ${tokens.toString().replace(/,/g, ' ')}` : '',
      black,
    ]"
    :style="style"
  >
    <template v-if="tokens">
      <template v-for="(token, i) in tokens" :key="i">
        <span v-if="blockmap[token!]?.icon">
          <i :class="blockmap[token!].icon" />
        </span>
      </template>
    </template>
    <template v-else>
      <span v-if="blockmap[tile!]?.icon">
        <i :class="blockmap[tile!].icon" />
      </span>
    </template>
  </div>
</template>

<style scoped>
.block {
  display: inline-block;
  position: relative;
  background-color: gray;
}

.block:before {
  content: "";
  display: block;
  padding-top: 100%;
}

.block span {
  position: absolute;
  /*font-weight: bold;*/
  font-family: initial;
  color: white;
  pointer-events: none;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
}

.token {
  background-position: center;
  background-size: contain;
  background-repeat: no-repeat;
}

.rect {
  filter: opacity(0.75);
}

.empty {
  background-color: transparent;
}
</style>
