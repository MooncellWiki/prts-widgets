<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  AkButton,
  AkDataTable,
  AkDialog,
  AkIcon,
  AkMessage,
  AkTag,
  type DataTableColumn,
} from "@mooncellwiki/prts-design-vue";
import {
  TransitionPresets,
  usePreferredReducedMotion,
  useTransition,
} from "@vueuse/core";

import ElitePicker from "./ElitePicker.vue";
import LevelInput from "./LevelInput.vue";
import SOECButton from "./SOECButton.vue";

const props = defineProps<{
  expMap: number[][];
}>();

onMounted(() => {
  eliteChange();
});

const showSOECModal = ref(false);
const selectedElite = ref(0);
const selectLevel = ref({
  maxLevel: 1,
  start: {
    level: 1,
    exp: 50,
  },
  target: {
    level: 1,
    exp: 0,
  },
});
const calcExp = computed(() => {
  const start = selectLevel.value.start;
  const target = selectLevel.value.target;
  if (start.level > target.level) {
    return -1;
  }
  if (start.level === target.level) {
    return target.exp - start.exp;
  }
  let totalExp = props.expMap[selectedElite.value][start.level - 1] - start.exp;
  for (let i = start.level + 1; i < target.level; i++) {
    totalExp += props.expMap[selectedElite.value][i - 1];
  }
  return totalExp + target.exp;
});
const isInvalid = computed(() => {
  return (
    Number.isNaN(calcExp.value) ||
    selectLevel.value.start.level == null ||
    selectLevel.value.target.level == null ||
    selectLevel.value.start.exp == null ||
    selectLevel.value.target.exp == null
  );
});
const isStartMax = computed(
  () => selectLevel.value.start.level === selectLevel.value.maxLevel,
);
/** 结果数字滚到新值；系统开了「减弱动效」时直接跳过去 */
const reducedMotion = usePreferredReducedMotion();
const shownExp = useTransition(
  () => (isInvalid.value ? 0 : Math.max(calcExp.value, 0)),
  {
    duration: 500,
    transition: TransitionPresets.easeOutCubic,
    disabled: computed(() => reducedMotion.value === "reduce"),
  },
);
//---
const showSOETModal = ref(false);
type ExpRow = { level: number; exp: string; totalexp: number };
const SOETColumns: DataTableColumn<ExpRow>[] = [
  { key: "level", title: "Lv.", num: true, sorter: true },
  {
    key: "exp",
    title: "升级所需经验",
    num: true,
    render: (row) => (row.exp === "-1" ? "——" : row.exp),
  },
  { key: "totalexp", title: "累计经验", num: true },
];

const eliteChange = () => {
  selectLevel.value.maxLevel = getMaxLevel();
  selectLevel.value.start.level = 1;
  selectLevel.value.target.level = selectLevel.value.maxLevel;
  levelChange("start");
  levelChange("target");
};

const getMaxLevel = () => {
  return props.expMap[selectedElite.value].indexOf(-1) + 1;
};

const getLevelMaxExp = (level: number) => {
  return props.expMap[selectedElite.value][level - 1] || 0;
};

const levelChange = (role: "start" | "target") => {
  selectLevel.value[role].exp = 0;
};

const expInputChange = (role: "start" | "target") => {
  //uplvl
  if (
    selectLevel.value[role].exp < getLevelMaxExp(selectLevel.value[role].level)
  ) {
    return;
  }

  selectLevel.value[role].level = Math.min(
    selectLevel.value[role].level + 1,
    selectLevel.value.maxLevel,
  );
  selectLevel.value[role].exp = 0;
  levelChange(role);
};

const tableData = computed(() =>
  props.expMap[selectedElite.value]
    .map((exp, index) => ({
      level: index + 1,
      exp: String(exp),
      totalexp: props.expMap[selectedElite.value]
        .slice(0, index)
        .reduce((a, b) => a + b, 0),
    }))
    .filter(
      (item) =>
        item.exp !== "-1" ||
        props.expMap[selectedElite.value].indexOf(-1) === item.level - 1,
    ),
);
</script>

<template>
  <SOECButton @click="showSOECModal = true" />

  <AkDialog v-model="showSOECModal" title="特勤经验计算" size="lg">
    <div class="soec">
      <div class="soec__elite">
        <span class="soec__label">选择精英化等级</span>
        <ElitePicker
          v-model="selectedElite"
          @update:model-value="eliteChange"
        />
        <AkButton
          class="soec__table"
          size="sm"
          icon="table"
          @click="showSOETModal = true"
        >
          查看完整升级表
        </AkButton>
      </div>

      <div>
        <div class="soec__label">设置起始及目标等级·经验</div>
        <div class="soec__levels">
          <LevelInput
            v-model:level="selectLevel.start.level"
            v-model:exp="selectLevel.start.exp"
            title="起始"
            :level-max-exp="getLevelMaxExp(selectLevel.start.level)"
            :max-level="selectLevel.maxLevel"
            @update:level="levelChange('start')"
            @update:exp="() => expInputChange('start')"
          >
            <AkButton
              v-if="selectedElite !== 2"
              size="sm"
              variant="outline"
              icon="up"
              block
              @click="
                () => {
                  selectedElite++;
                  eliteChange();
                }
              "
            >
              晋升
            </AkButton>
          </LevelInput>
          <AkIcon class="soec__arrow" name="chevron-right" />
          <LevelInput
            v-model:level="selectLevel.target.level"
            v-model:exp="selectLevel.target.exp"
            title="目标"
            :max-level="selectLevel.maxLevel"
            :level-max-exp="getLevelMaxExp(selectLevel.target.level)"
            @update:level="levelChange('target')"
            @update:exp="() => expInputChange('target')"
          />
        </div>
        <p class="soec__hint">可以使用键盘的上下键来调整等级和经验值。</p>
      </div>

      <div class="soec__result" aria-live="polite">
        <div v-if="isInvalid" class="soec__verdict">等级或经验值还没填完</div>
        <template v-else>
          <div>
            从 Lv.{{ selectLevel.start.level }} [
            {{
              isStartMax
                ? "MAX"
                : `${selectLevel.start.exp} / ${getLevelMaxExp(selectLevel.start.level)}`
            }}
            ] 升级到 Lv.{{ selectLevel.target.level }} [
            {{
              selectLevel.target.level === selectLevel.maxLevel
                ? "MAX"
                : `${selectLevel.target.exp} / ${getLevelMaxExp(selectLevel.target.level)}`
            }}
            ]，需要经验值
          </div>
          <template v-if="isStartMax">
            <div class="soec__verdict">等级已满</div>
            <AkMessage
              v-if="selectedElite !== 2"
              class="soec__warn"
              variant="danger"
            >
              继续获得的经验将被丢弃！请尽快完成干员晋升。
            </AkMessage>
            <AkTag v-else variant="yellow" caps>LEVEL MAX</AkTag>
          </template>
          <div v-else-if="calcExp >= 0">
            <span class="soec__number">
              {{ Math.round(shownExp).toLocaleString("en-US") }}
            </span>
            点
          </div>
          <div v-else class="soec__verdict">已经不用升级了……</div>
        </template>
      </div>
    </div>
  </AkDialog>

  <AkDialog v-model="showSOETModal" title="特勤经验全表" size="lg">
    <AkMessage variant="warning" title="特勤干员经验阶梯与普通干员不同">
      请勿将特勤干员的经验阶梯与普通干员的经验阶梯混淆。
    </AkMessage>
    <ElitePicker v-model="selectedElite" @update:model-value="eliteChange" />
    <AkDataTable
      class="soec-table"
      :columns="SOETColumns"
      :data="tableData"
      :row-key="(row) => row.level"
      striped
      compact
      label="特勤经验全表"
    />
  </AkDialog>
</template>

<style scoped lang="scss">
.soec {
  display: flex;
  flex-direction: column;
  gap: var(--ak-space-5);
  font-size: var(--ak-fs-sm);

  &__label {
    font-weight: 700;
  }

  &__elite {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--ak-space-2) var(--ak-space-3);
  }

  &__table {
    margin-left: auto;
  }

  &__levels {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: var(--ak-space-3);
    margin-top: var(--ak-space-2);

    > .soec-level {
      align-self: stretch;
    }
  }

  &__arrow {
    width: var(--ak-icon-md);
    height: var(--ak-icon-md);
    color: var(--ak-fg-muted);
  }

  &__hint {
    margin: var(--ak-space-2) 0 0;
    padding: 0;
    color: var(--ak-fg-muted);
    font-size: var(--ak-fs-xs);
  }

  &__result {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--ak-space-1);
    min-height: 88px;
    padding: var(--ak-space-3) var(--ak-space-4);
    border-top: 2px solid var(--ak-accent-2);
    background: var(--ak-bg-surface-2);
    text-align: center;
  }

  &__number {
    font: 700 var(--ak-fs-h1) / 1.2 var(--ak-font-label);
    font-variant-numeric: tabular-nums;
  }

  &__verdict {
    font-size: var(--ak-fs-body-lg);
    font-weight: 700;
  }

  &__warn {
    margin: var(--ak-space-1) 0 0;
    text-align: left;
  }

  // 对话框按视口走，不看小部件自己的宽度：手机上起始、目标上下叠
  @media (max-width: 639px) {
    gap: var(--ak-space-4);

    &__elite > :not(.soec__label) {
      width: 100%;
    }

    &__levels {
      grid-template-columns: minmax(0, 1fr);
      gap: var(--ak-space-2);
    }

    &__arrow {
      justify-self: center;
      transform: rotate(90deg);
    }

    // 表单比一屏长：结果贴在对话框底边，改数字时一直看得到
    &__result {
      position: sticky;
      bottom: calc(-1 * var(--ak-space-4));
      margin: 0 calc(-1 * var(--ak-space-4)) calc(-1 * var(--ak-space-4));
    }
  }
}

// Vector、Minerva 在手机宽度把正文里的表格改成 display: block，列就撑不满对话框；Minerva 还加了下外边距
.soec-table {
  display: table;
  margin: var(--ak-space-3) 0 0;
}
</style>
