<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";

import { AkButton, AkDialog, useToast } from "@mooncellwiki/prts-design-vue";
import { isClient } from "@vueuse/core";

const props = defineProps<{
  imageUrl: string;
  imageBlob: Blob | null;
  pixelWidth: number;
  pixelHeight: number;
  displayWidth: number;
  filename: string;
  alt: string;
}>();

const open = defineModel<boolean>({ default: false });

const toast = useToast();
const copied = ref(false);
const copyWarning = ref("");
let copiedTimer = 0;

const isCoarsePointer = computed(
  () => isClient && Boolean(window.matchMedia?.("(pointer: coarse)").matches),
);

const noteText = computed(
  () =>
    `尺寸：${props.pixelWidth} × ${props.pixelHeight}${
      isCoarsePointer.value ? "，长按图片也可以保存" : ""
    }`,
);

watch(
  () => [open.value, props.imageUrl],
  () => {
    copied.value = false;
    copyWarning.value = "";
    window.clearTimeout(copiedTimer);
  },
);

async function copyImage() {
  if (!props.imageBlob) return;
  copyWarning.value = "";
  if (
    !navigator.clipboard?.write ||
    typeof window.ClipboardItem === "undefined"
  ) {
    copyWarning.value = "当前浏览器不支持复制图片，请点击下载或右键保存。";
    toast.warning("当前浏览器不支持复制图片，请下载或右键保存");
    return;
  }
  try {
    await navigator.clipboard.write([
      new window.ClipboardItem({ "image/png": props.imageBlob }),
    ]);
    copied.value = true;
    window.clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => {
      copied.value = false;
    }, 2000);
    toast.success("图片已复制");
  } catch {
    copyWarning.value = "没能复制图片，请点击下载或长按图片保存。";
    toast.warning("没能复制图片，请下载或长按保存");
  }
}

function downloadImage() {
  if (!props.imageUrl) return;
  const link = document.createElement("a");
  link.href = props.imageUrl;
  link.download = props.filename;
  document.body.append(link);
  link.click();
  link.remove();
}

onBeforeUnmount(() => {
  window.clearTimeout(copiedTimer);
});
</script>

<template>
  <AkDialog v-model="open" size="lg" title="图片已生成" class="as-dialog">
    <div class="as-result">
      <img
        v-if="imageUrl"
        class="as-result__img"
        :src="imageUrl"
        :alt="alt"
        :style="{ width: `${displayWidth}px` }"
      />
    </div>
    <p class="as-result__note">{{ noteText }}</p>
    <p
      v-if="copyWarning"
      class="ak-help ak-help--error as-result__warn"
      role="alert"
    >
      {{ copyWarning }}
    </p>
    <template #footer>
      <AkButton :disabled="!imageBlob" @click="copyImage">{{
        copied ? "已复制" : "复制图片"
      }}</AkButton>
      <AkButton
        variant="primary"
        icon="download"
        :disabled="!imageBlob"
        @click="downloadImage"
      >
        下载 PNG
      </AkButton>
    </template>
  </AkDialog>
</template>

<style scoped lang="scss">
.as-result {
  overflow-x: auto;
  background: var(--ak-bg-inset);
}

.as-result__img {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
}

// 标签限定 p.xxx（scoped 编译后 0,2,1）：压过 Minerva MobileFrontend 的 .mf-font-size-clientpref-* .content p (0,2,1)
p.as-result__note {
  margin: var(--ak-space-3) 0 0;
  font-size: var(--ak-fs-sm);
  color: var(--ak-fg-muted);
}

.as-result__warn {
  margin: var(--ak-space-2) 0 0;
}
</style>
