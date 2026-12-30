<script setup lang="ts">
import { AkSwitch } from "@mooncellwiki/prts-design-vue";

import ListFilterRow from "@/features/list/FilterRow.vue";

import { useCharListStore } from "../../state/store";

import FilterChips from "./FilterChips.vue";
import ForceTools from "./ForceTools.vue";

import type { FilterState } from "../../model/filter";

/**
 * 一行筛选。「同时满足」只有标签行、势力行有，
 * 势力行另有档案 / 作战、隐藏势力，在选项上面的工具条里（ForceTools.vue）。
 */
defineProps<{
  filter: FilterState;
  find?: string;
}>();

defineSlots<{
  /** 选项后面并排的内容（职业行的提示、稀有度行里的「位置」） */
  default?: () => unknown;
}>();

const store = useCharListStore();
</script>

<template>
  <ListFilterRow
    class="ol-row"
    :title="filter.def.title"
    :active="filter.selection.selected.size > 0"
    @clear="store.clear(filter)"
  >
    <template v-if="filter.def.canAnd" #label>
      <AkSwitch
        :model-value="filter.selection.and"
        size="sm"
        @update:model-value="store.setAnd(filter, $event)"
      >
        同时满足
      </AkSwitch>
    </template>
    <ForceTools v-if="filter.def.combat" :filter="filter" />
    <FilterChips :filter="filter" :find="find" />
    <slot />
  </ListFilterRow>
</template>
