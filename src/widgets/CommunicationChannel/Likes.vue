<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";

import { useResizeObserver } from "@vueuse/core";

const props = defineProps<{ names: string[] }>();
const root = useTemplateRef("root");
const probe = useTemplateRef("probe");
const count = ref(Infinity);

function format(limit: number) {
  const { names } = props;
  const text = names.slice(0, limit).join("、");
  return limit < names.length ? `${text}等${names.length}人点赞` : text;
}
// 名单最多两行，放不下时逐个减少名字。
useResizeObserver(root, () => {
  const el = probe.value;
  if (!el || !root.value?.clientWidth) return;
  const line = Number.parseFloat(getComputedStyle(root.value).lineHeight);
  if (!Number.isFinite(line)) return;
  let next = props.names.length;
  for (; next > 1; next--) {
    el.textContent = format(next);
    if (el.scrollHeight <= 2 * line + 1) break;
  }
  el.textContent = "";
  count.value = next;
});
const text = computed(() => format(count.value));
</script>

<template>
  <span ref="root" class="names">
    {{ names.length ? text : "点赞" }}
    <span ref="probe" class="probe" aria-hidden="true" />
  </span>
</template>

<style scoped>
.names {
  display: block;
  position: relative;
  overflow-wrap: anywhere;
}
.probe {
  position: absolute;
  inset: 0 0 auto;
  visibility: hidden;
  pointer-events: none;
}
</style>
