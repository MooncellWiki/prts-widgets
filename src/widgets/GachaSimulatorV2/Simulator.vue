<script setup lang="ts">
import { computed, ref, toRaw } from "vue";

import {
  AkButton,
  AkCollapse,
  AkCollapseItem,
  AkPanel,
  AkStat,
  AkStatRow,
} from "@mooncellwiki/prts-design-vue";

import { TORAPPU_ENDPOINT } from "@/utils/consts";
import { getImagePath } from "@/utils/utils";

import ImageLoading from "./components/ImageLoading.vue";
import {
  FESCLASSIC_GACHA_PERCENT_DICT,
  SPECIAL_GACHA_PERCENT_DICT,
} from "./consts";
import { GachaExecutor } from "./gacha-utils/base";
import { NewbeeGachaExecutor } from "./gacha-utils/newbee";
import {
  GachaRuleType,
  type GachaPoolClientData as GachaClientPool,
  type NewbeeGachaPoolClientData,
} from "./gamedata-types";
import { getPortraitURL, rarityStringToNumber } from "./utils";

import type {
  GachaPoolClientData as GachaServerPool,
  GachaUpChar,
} from "./types";

const props = defineProps<{
  gachaPoolId: string;
  gachaBannerFile: string;
  gachaClientPool?: GachaClientPool;
  gachaServerPool: GachaServerPool;
  newbeeClientPool?: NewbeeGachaPoolClientData;
}>();

const displayStars = [5, 4, 3, 2];
const showOperatorSelector = ref(false);

const rarityPickCharDict = props.gachaClientPool?.dynMeta?.rarityPickCharDict;

const gachaExecutor: GachaExecutor | NewbeeGachaExecutor =
  props.newbeeClientPool
    ? new NewbeeGachaExecutor(props.gachaServerPool, props.newbeeClientPool)
    : new GachaExecutor(props.gachaServerPool, props.gachaClientPool);

const hasRarityPickCharDict = Object.keys(rarityPickCharDict || {}).length > 0;
const counter = ref(0);
const non6StarCount = ref(0);
const results = ref<
  Record<
    string,
    { charId: string; avatarURL: string; rarity: number; count: number }
  >
>({});

const defaultExpandedNames = computed(() =>
  Array.from(
    new Set(Object.values(results.value).map((result) => result.rarity)),
  ),
);
const overrideExpandedNames = ref<Record<number, boolean>>({});
const expandedNames = computed(() => {
  const final = Array.from(defaultExpandedNames.value);

  for (const [name, expanded] of Object.entries(overrideExpandedNames.value)) {
    const index = final.indexOf(Number.parseInt(name));
    if (expanded) {
      if (index === -1) final.push(Number.parseInt(name));
    } else if (index !== -1) final.splice(index, 1);
  }

  return final;
});

const portraitResult = ref<
  { charId: string; rarity: number; portraitURL: string }[]
>([]);
const showPortaits = computed(() => portraitResult.value.length > 0);
const buttonDisabled = ref(false);
const pricePerTime = props.newbeeClientPool
  ? props.newbeeClientPool.gachaPrice
  : 600;
const guarantee5Avail = ref(gachaExecutor.state.guarantee5Avail);

const doGachaOne = () => {
  const gachaResult = gachaExecutor.doGachaOnce();
  if (gachaResult === null) {
    console.error("[doGachaOne]", "池子剩余抽取次数已耗尽");
    buttonDisabled.value = true;
    return;
  }
  const { charId, rarity } = gachaResult;
  counter.value = gachaExecutor.state.counter;
  non6StarCount.value = gachaExecutor.state.non6StarCount;
  guarantee5Avail.value = gachaExecutor.state.guarantee5Avail;

  if (!charId) throw new Error("charId is null");

  if (results.value[charId]) results.value[charId].count++;
  else
    results.value[charId] = {
      charId,
      rarity,
      avatarURL: new URL(`/assets/char_avatar/${charId}.png`, TORAPPU_ENDPOINT)
        .href,
      count: 1,
    };

  portraitResult.value.push({
    charId,
    rarity,
    portraitURL: getPortraitURL(charId).toString(),
  });
};

const doGachaTen = () => {
  for (let i = 0; i < 10; i++) {
    doGachaOne();
  }
};

const clearResults = () => {
  results.value = {};
  counter.value = 0;
  buttonDisabled.value = false;
  gachaExecutor.resetState();
  non6StarCount.value = gachaExecutor.state.non6StarCount;
  guarantee5Avail.value = gachaExecutor.state.guarantee5Avail;
  portraitResult.value = [];
  overrideExpandedNames.value = {};
};

const selectedUpInfo = ref<Record<number, string[]>>({});
const getSelectedUpCharInfo = () => {
  const upCharInfo: GachaUpChar = { perCharList: [] };
  for (const [rarity, charIdList] of Object.entries(
    toRaw(selectedUpInfo.value),
  )) {
    if (charIdList.length === 0) continue;

    let percentSum = 0.5;
    const rarityNum = Number.parseInt(rarity);
    if (props.gachaClientPool?.gachaRuleType === GachaRuleType.FESCLASSIC) {
      percentSum = FESCLASSIC_GACHA_PERCENT_DICT[rarityNum];
    } else if (props.gachaClientPool?.gachaRuleType === GachaRuleType.SPECIAL) {
      percentSum = SPECIAL_GACHA_PERCENT_DICT[rarityNum];
    }

    upCharInfo.perCharList.push({
      rarityRank: rarityNum,
      charIdList,
      count: charIdList.length,
      percent: percentSum / charIdList.length,
    });
  }
  return upCharInfo;
};

const onImageClicked = (rarity: number, charId: string) => {
  if (!selectedUpInfo.value[rarity]) selectedUpInfo.value[rarity] = [];
  if (selectedUpInfo.value[rarity].includes(charId)) {
    selectedUpInfo.value[rarity] = selectedUpInfo.value[rarity].filter(
      (id) => id !== charId,
    );
  } else {
    selectedUpInfo.value[rarity].push(charId);
  }
  gachaExecutor.upCharInfo = getSelectedUpCharInfo();
};

/** 用户手动开合过的星级记进 overrideExpandedNames，之后不再跟着寻访结果自动展开 / 收起 */
const onExpandedChange = (names: (string | number)[]) => {
  for (const star of displayStars) {
    const expanded = names.includes(star);
    if (expanded !== expandedNames.value.includes(star))
      overrideExpandedNames.value[star] = expanded;
  }
};

const isCharIdSelected = (rarity: number, charId: string) => {
  return (
    selectedUpInfo.value[rarity] &&
    selectedUpInfo.value[rarity].includes(charId)
  );
};

const formatNumber = (value: number) => value.toLocaleString("en-US");

const bannerImageURL = props.gachaBannerFile
  ? getImagePath(props.gachaBannerFile)
  : "";
</script>

<template>
  <div class="gacha-sim">
    <img
      v-if="bannerImageURL"
      class="gacha-banner"
      :src="bannerImageURL"
      alt="卡池横幅"
    />
    <div v-show="showPortaits" class="gacha-strip">
      <ImageLoading
        v-for="(char, i) in portraitResult"
        :key="i"
        class="gacha-strip__char ak-r-avatar"
        :data-rarity="char.rarity + 1"
        :src="char.portraitURL"
        :alt="char.charId"
      />
    </div>

    <div class="gacha-actions">
      <AkButton
        :disabled="buttonDisabled"
        @click="
          () => {
            portraitResult = [];
            doGachaOne();
          }
        "
      >
        寻访1次
      </AkButton>
      <AkButton
        variant="primary"
        :disabled="buttonDisabled"
        @click="
          () => {
            portraitResult = [];
            doGachaTen();
          }
        "
      >
        寻访10次
      </AkButton>
      <AkButton variant="danger" icon="trash" @click="clearResults()">
        清空结果
      </AkButton>
      <AkButton
        v-if="hasRarityPickCharDict"
        variant="outline"
        :aria-expanded="showOperatorSelector"
        @click="showOperatorSelector = !showOperatorSelector"
      >
        {{ showOperatorSelector ? "关闭干员 UP 选择" : "展开干员 UP 选择" }}
      </AkButton>
    </div>

    <div v-show="showOperatorSelector" class="gacha-up">
      <AkPanel
        v-for="(charIds, rarity) in rarityPickCharDict"
        :key="rarity"
        :title="`${rarityStringToNumber(rarity) + 1}星角色 UP 选择`"
      >
        <div
          class="gacha-up__list"
          role="group"
          :aria-label="`${rarityStringToNumber(rarity) + 1}星角色`"
        >
          <button
            v-for="(charId, i) in charIds"
            :key="i"
            type="button"
            class="gacha-up__char"
            :aria-pressed="
              !!isCharIdSelected(rarityStringToNumber(rarity), charId)
            "
            @click="onImageClicked(rarityStringToNumber(rarity), charId)"
          >
            <img :src="getPortraitURL(charId).toString()" :alt="charId" />
          </button>
        </div>
      </AkPanel>
    </div>

    <div>
      <AkStatRow>
        <AkStat label="累计寻访次数" :value="formatNumber(counter)" />
        <AkStat
          label="使用的合成玉"
          :value="formatNumber(counter * pricePerTime)"
        />
        <AkStat
          label="折合源石"
          :value="formatNumber(Math.ceil((counter * pricePerTime) / 180))"
        />
        <AkStat label="连续未寻访出 6★" :value="non6StarCount" />
      </AkStatRow>
      <p v-if="guarantee5Avail !== 0" class="gacha-note">
        前 10 次寻访内必得 5★ 以上干员
      </p>
    </div>

    <!-- 还没寻访过时没有结果可看，不让展开 -->
    <div
      :class="['gacha-results', { 'is-disabled': counter === 0 }]"
      :inert="counter === 0 || undefined"
    >
      <AkCollapse
        :model-value="expandedNames"
        @update:model-value="onExpandedChange"
      >
        <AkCollapseItem
          v-for="star in displayStars"
          :key="star"
          :title="`获得的${star + 1}★干员`"
          :name="star"
        >
          <div class="gacha-got">
            <div
              v-for="result in Object.values(results).filter(
                (result) => result.rarity === star,
              )"
              :key="result.charId"
              class="gacha-got__char ak-r-avatar"
              :data-rarity="result.rarity + 1"
            >
              <img :src="result.avatarURL" :alt="result.charId" />
              <span v-if="result.count > 1" class="gacha-got__count">
                {{ result.count }}
              </span>
            </div>
          </div>
        </AkCollapseItem>
      </AkCollapse>
    </div>
  </div>
</template>

<style scoped lang="scss">
// 卡池横幅与寻访结果同宽，左右边对齐
$stage: 800px;

.gacha-sim {
  display: flex;
  flex-direction: column;
  gap: var(--ak-space-4);
}

.gacha-banner {
  display: block;
  max-width: min(100%, $stage);
  height: auto;
}

// 一次寻访的半身像：一排十位、居中；手机排布折成两排五位
.gacha-strip {
  --cols: 10;
  box-sizing: border-box;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--ak-space-1);
  width: 100%;
  max-width: $stage;
  padding: var(--ak-space-1);
  border: 1px solid var(--ak-border);
  background: var(--ak-bg-inset);
  user-select: none;

  .gacha--narrow & {
    --cols: 5;
  }

  &__char {
    flex: 0 0 calc((100% - (var(--cols) - 1) * var(--ak-space-1)) / var(--cols));
    min-width: 0;
  }
}

.gacha-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ak-space-2);

  .gacha--narrow & > * {
    flex: 1 1 calc(50% - var(--ak-space-2));
  }
}

.gacha-up {
  > :last-child {
    margin-bottom: 0;
  }

  &__list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(60px, 72px));
    gap: var(--ak-space-2);
  }

  &__char {
    all: unset;
    display: block;
    position: relative;
    aspect-ratio: 1 / 2;
    background: var(--ak-bg-inset);
    cursor: pointer;

    > img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    &:hover {
      background: var(--ak-bg-surface-3);
    }

    &:focus-visible {
      outline: 2px solid var(--ak-focus);
      outline-offset: 2px;
    }

    // 选中：主色内描边 + 左上角三角角标，同设计系统的卡片
    &[aria-pressed="true"]::after {
      content: "";
      position: absolute;
      inset: 0;
      border: 2px solid var(--ak-accent);
      background: linear-gradient(135deg, var(--ak-accent) 10px, transparent 0);
    }
  }
}

.gacha-note {
  margin: var(--ak-space-2) 0 0;
  padding: 0;
  font-size: var(--ak-fs-sm);
  color: var(--ak-fg-muted);
}

.gacha-results {
  user-select: none;

  &.is-disabled {
    opacity: 0.45;
  }

  :deep(.ak-details:last-child) {
    margin-bottom: 0;
  }
}

.gacha-got {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(60px, 72px));
  gap: var(--ak-space-2);

  &__char {
    position: relative;
    aspect-ratio: 1;

    > img {
      display: block;
      width: 100%;
      height: 100%;
    }
  }

  // 重复获得的次数：垫半透明黑底贴右下角，同设计系统干员卡的角标
  &__count {
    position: absolute;
    right: 0;
    bottom: 0;
    padding: 2px var(--ak-space-1);
    background: rgb(0 0 0 / 60%);
    color: var(--ak-gray-0);
    font-size: var(--ak-fs-sm);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }
}
</style>
