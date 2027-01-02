<script setup lang="ts">
import ListFilterRow from "@/features/list/FilterRow.vue";

import { useEnemyList } from "../../state/store";

import FilterChips from "./FilterChips.vue";

import type { FilterState } from "../../model/filter";

defineProps<{ filter: FilterState }>();

defineSlots<{
  /** 选项后面并排的内容（地位行里的「行动方式」、攻击方式行里的「伤害类型」） */
  default?: () => unknown;
}>();

const store = useEnemyList();
</script>

<template>
  <ListFilterRow
    :title="filter.def.title"
    :active="filter.selected.size > 0"
    @clear="store.clear(filter)"
  >
    <FilterChips :filter="filter" />
    <slot />
  </ListFilterRow>
</template>
