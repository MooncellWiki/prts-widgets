<script setup lang="ts">
import { computed } from "vue";

import { splitHighlight } from "./data";

const props = defineProps<{
  text: string;
  query: string;
}>();

const parts = computed(() => splitHighlight(props.text, props.query));
</script>

<template>
  {{ parts.before }}<mark v-if="parts.hit">{{ parts.hit }}</mark
  >{{ parts.after }}
</template>

<style scoped>
mark {
  background: var(--ak-mark-bg);
  color: inherit;
}
</style>
