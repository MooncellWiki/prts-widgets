<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";

import { AkButton, AkDialog } from "@mooncellwiki/prts-design-vue";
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

const copied = ref(false);
const copyWarning = ref("");
const copyStatus = ref("");
let copiedTimer = 0;
let copySeq = 0;
let unmounted = false;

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
    copySeq++;
    copied.value = false;
    copyWarning.value = "";
    copyStatus.value = "";
    window.clearTimeout(copiedTimer);
  },
);

async function copyImage() {
  if (!props.imageBlob) return;
  const seq = ++copySeq;
  copied.value = false;
  copyWarning.value = "";
  copyStatus.value = "";
  window.clearTimeout(copiedTimer);

  const manualHint = isCoarsePointer.value ? "长按图片" : "右键图片";
  if (
    !navigator.clipboard?.write ||
    typeof window.ClipboardItem === "undefined"
  ) {
    copyWarning.value = `当前浏览器不支持复制图片，请点击下载或${manualHint}保存。`;
    return;
  }
  try {
    await navigator.clipboard.write([
      new window.ClipboardItem({ "image/png": props.imageBlob }),
    ]);
    if (unmounted || seq !== copySeq) return;
    copied.value = true;
    copyStatus.value = "图片已复制";
    copiedTimer = window.setTimeout(() => {
      if (seq !== copySeq) return;
      copied.value = false;
      copyStatus.value = "";
    }, 2000);
  } catch {
    if (unmounted || seq !== copySeq) return;
    copyWarning.value = `没能复制图片，请点击下载或${manualHint}保存。`;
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
  unmounted = true;
  copySeq++;
  window.clearTimeout(copiedTimer);
});
</script>

<template>
  <AkDialog
    v-model="open"
    size="lg"
    title="图片已生成"
    class="as-dialog as-result-dialog"
  >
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
    <span class="ak-sr-only" role="status">{{ copyStatus }}</span>
    <template #footer>
      <p
        v-if="copyWarning"
        class="ak-help ak-help--error as-result__warn"
        role="alert"
      >
        {{ copyWarning }}
      </p>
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

p.as-result__warn {
  flex: 1 1 200px;
  margin: 0 auto 0 0;
  font-size: var(--ak-fs-xs);
  line-height: 1.5;
}
</style>
