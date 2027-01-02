<script setup lang="ts">
import { computed } from "vue";

import { AkEmpty } from "@mooncellwiki/prts-design-vue";

import { customLabel } from "../model/consts";

import SubContainer from "./SubContainer.vue";

import type { CharEquips } from "../model/types";

const props = withDefaults(
  defineProps<{
    group: string;
    data: CharEquips[];
    narrow?: boolean;
  }>(),
  { narrow: false },
);
const groupedEquipData = computed<Record<string, CharEquips[]>>(() => {
  const result: Record<string, CharEquips[]> = {};
  const term = props.group;
  switch (term) {
    case "time": {
      for (const charEquip of props.data) {
        for (const equip of charEquip.equips) {
          const { addtime } = equip;
          if (!addtime) continue;

          if (!result[addtime]) {
            result[addtime] = [];
          }
          const index = result[addtime].findIndex((e) => {
            return e.char.id === charEquip.char.id;
          });

          if (index === -1) {
            result[addtime].push({
              char: charEquip.char,
              equips: [equip],
            });
          } else {
            result[addtime][index].equips.push(equip);
          }
        }
      }
      break;
    }
    case "opt": {
      for (const charEquip of props.data) {
        for (const equip of charEquip.equips) {
          const { mission2opt = "unknown" } = equip;

          if (!result[mission2opt]) {
            result[mission2opt] = [];
          }
          const index = result[mission2opt].findIndex((e) => {
            return e.char.id === charEquip.char.id;
          });
          if (index === -1) {
            result[mission2opt].push({
              char: charEquip.char,
              equips: [equip],
            });
          } else {
            result[mission2opt][index].equips.push(equip);
          }
        }
      }
      break;
    }
    default: {
      for (const charEquip of props.data) {
        if (!result[charEquip.char.subtype]) {
          result[charEquip.char.subtype] = [];
        }
        result[charEquip.char.subtype].push(charEquip);
      }
    }
  }
  for (const value of Object.values(result)) {
    value.sort((a, b) => {
      return a.char.rarity === b.char.rarity
        ? b.char.id - a.char.id
        : Number.parseInt(b.char.rarity as string) -
            Number.parseInt(a.char.rarity as string);
    });
  }
  return result;
});
</script>

<template>
  <div class="equip-groups">
    <SubContainer
      v-for="(chars, subtype) in groupedEquipData"
      :key="subtype"
      :chars="chars"
      :title="subtype"
      :groupby="group"
      :narrow="narrow"
    />
  </div>
  <AkEmpty
    v-if="Object.keys(groupedEquipData).length === 0"
    :description="customLabel.emptyDesc"
  >
    <template #icon>
      <span class="ak-empty__icon mdi mdi-account-filter-outline" />
    </template>
  </AkEmpty>
</template>

<style scoped>
.equip-groups {
  display: flex;
  flex-direction: column;
  flex-wrap: wrap;
  width: 100%;
  font-size: var(--ak-fs-sm);
}
</style>
