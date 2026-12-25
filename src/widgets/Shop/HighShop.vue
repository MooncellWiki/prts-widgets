<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";

import {
  AkMessage,
  AkPopover,
  AkScope,
  AkSpinner,
  AkTabPane,
  AkTabs,
  AkTooltip,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import { useHostTheme } from "@/utils/useHostTheme";
import { useWidgetLayout } from "@/utils/useWidgetLayout";

import ContractIcon from "./components/ContractIcon.vue";
import ItemIcon from "./components/ItemIcon.vue";
import LadderPillar from "./components/LadderPillar.vue";
import LadderSteps from "./components/LadderSteps.vue";
import PoolCountdown from "./components/PoolCountdown.vue";
import PriceTag from "./components/PriceTag.vue";
import ShopCard from "./components/ShopCard.vue";
import SkinAvatar from "./components/SkinAvatar.vue";
import {
  charInfoQuery,
  highShopQuery,
  kernelSelectCountQuery,
  skinGalleryQuery,
} from "./data";
import {
  formatCstTime,
  isKernelSelectGood,
  kernelSelectIconName,
  wikiImage,
  wikiItemName,
  wikiLink,
} from "./utils";

import type { CharInfo, HighGood } from "./types";

// 卡片图标区底色，同原 模板:高级凭证区商品一览
const STANDARD_BG = "linear-gradient(135deg, #ffc107, #0000 70%)";
const KERNEL_BG = "linear-gradient(135deg, #095c85, #0000 70%)";
const KERNEL_SELECT_BG = "linear-gradient(135deg, #019bdb, #0af9ff 70%)";

const theme = useHostTheme();
const { narrow } = useWidgetLayout(useTemplateRef("root"));

const { data: shop, error } = useQuery(highShopQuery);
const view = computed(() => shop.value?.view);
const updatedAt = computed(() => shop.value?.updatedAt ?? null);
const expanded = ref(false);

// 以下只影响头像稀有度和甄选人数，失败时保留兜底显示
const charIds = computed(() => {
  if (!view.value) return [];
  const { standard, kernel, reeditionOperators } = view.value;
  return [
    ...[...standard, ...kernel]
      .filter((good) => !isKernelSelectGood(good))
      .map((good) => good.item!.id),
    ...reeditionOperators.map((ladder) => ladder.steps[0].item.id),
  ];
});
const { data: charInfo } = useQuery(() => ({
  ...charInfoQuery(charIds.value),
  enabled: !!view.value,
}));
const chars = computed(() => charInfo.value ?? new Map<string, CharInfo>());
const { data: kernelSelectCount } = useQuery(() => ({
  ...kernelSelectCountQuery,
  enabled: !!view.value?.kernelSelect,
}));
// 往期时装的头像要查 模板:时装回廊，默认折叠，展开时再拉
const { data: gallery } = useQuery(() => ({
  ...skinGalleryQuery,
  enabled: expanded.value,
}));

function contractOf(charId: string, fallbackName: string, price: number) {
  const info = chars.value.get(charId);
  return {
    name: info?.name ?? fallbackName,
    rarity: info?.rarity ?? (price >= 100 ? 5 : 4),
  };
}

function goodContract(good: HighGood) {
  return contractOf(good.item!.id, good.displayName ?? "", good.price);
}

// 危机合约干员按最新上架优先倒序展示
const reeditionOperators = computed(() =>
  [...(view.value?.reeditionOperators ?? [])].reverse(),
);

// 每名危机合约干员的阶梯总价，全部相同时才显示「N/干员」
const reeditionPerOperator = computed(() => {
  const totals = new Set(view.value?.reeditionOperators.map((l) => l.total));
  return totals.size === 1 ? [...totals][0] : null;
});

const reeditionSkinCards = computed(() =>
  (view.value?.reeditionSkins ?? []).map((good) => ({
    good,
    entry: gallery.value?.get((good.displayName ?? "").trim()),
  })),
);

const hasReedition = computed(
  () =>
    !!view.value &&
    (view.value.reeditionOperators.length > 0 ||
      view.value.reeditionSkins.length > 0),
);
</script>

<template>
  <AkScope
    ref="root"
    :class="['high-shop', { 'high-shop--narrow': narrow }]"
    :theme="theme"
  >
    <AkMessage v-if="error" class="high-shop-error" variant="danger">
      高级凭证区数据加载失败：{{ error.message }}
    </AkMessage>
    <AkSpinner v-else-if="!view" description="正在加载高级凭证区……" />
    <template v-else>
      <table class="wikitable high-shop-table">
        <tbody>
          <tr>
            <td class="high-shop-banner" colspan="2">高级凭证区</td>
          </tr>
          <tr>
            <th colspan="2">干员合同</th>
          </tr>
          <tr v-if="view.kernelSelect">
            <td class="kernel-select-bar" colspan="2">
              <i class="mdi mdi-target" /> <b>中坚甄选</b>进行中<template
                v-if="kernelSelectCount"
                >，共 <b>{{ kernelSelectCount }}</b> 名干员可供甄选</template
              >
              <a
                class="kernel-select-link"
                :href="wikiLink('卡池一览', '常驻中坚寻访&中坚甄选')"
              >
                查看甄选范围 <i class="mdi mdi-arrow-right" />
              </a>
            </td>
          </tr>
          <tr>
            <td colspan="2">
              <div class="shop-list shop-list--compact-mobile">
                <ShopCard
                  v-for="good in view.standard"
                  :key="good.goodId"
                  :background="STANDARD_BG"
                  :stock="good.availCount"
                  :price="good.price"
                >
                  <ContractIcon v-bind="goodContract(good)" />
                </ShopCard>
                <ShopCard
                  v-for="good in view.kernel"
                  :key="good.goodId"
                  :background="
                    isKernelSelectGood(good) ? KERNEL_SELECT_BG : KERNEL_BG
                  "
                  :stock="good.availCount"
                  :price="good.price"
                >
                  <ItemIcon
                    v-if="isKernelSelectGood(good)"
                    :name="kernelSelectIconName(good)"
                  />
                  <ContractIcon v-else v-bind="goodContract(good)" />
                </ShopCard>
              </div>
            </td>
          </tr>
          <tr>
            <th colspan="2">阶梯兑换</th>
          </tr>
          <tr>
            <td colspan="2">
              <div class="shop-list shop-list--compact-mobile">
                <AkPopover
                  v-for="ladder in view.ladders"
                  :key="ladder.good.goodId"
                  class="shop-ladder-popover"
                  trigger="hover"
                  placement="top"
                  :title="`兑换阶梯（合计 ${ladder.total} 高级凭证）`"
                >
                  <template #trigger>
                    <div class="shop-ladder-trigger">
                      <ShopCard progress :price="ladder.total">
                        <ItemIcon
                          :name="
                            wikiItemName(
                              ladder.steps[0].item,
                              ladder.steps[0].displayName,
                            )
                          "
                        >
                          <i
                            class="mdi mdi-autorenew mdi-rotate-90 ladder-badge"
                          />
                        </ItemIcon>
                      </ShopCard>
                    </div>
                  </template>
                  <LadderSteps :steps="ladder.steps" :chars="chars" />
                </AkPopover>
              </div>
            </td>
          </tr>
          <tr>
            <th colspan="2">通用信物与养成材料</th>
          </tr>
          <tr>
            <td colspan="2">
              <div class="shop-list">
                <ShopCard
                  v-for="good in view.materials"
                  :key="good.goodId"
                  :stock="good.availCount"
                  :price="good.price"
                >
                  <ItemIcon
                    :name="wikiItemName(good.item!, good.displayName ?? '')"
                    :count="good.item!.count > 1 ? good.item!.count : undefined"
                  />
                </ShopCard>
              </div>
            </td>
          </tr>
          <tr>
            <th>合计</th>
            <th>
              <ItemIcon
                name="高级凭证"
                :count="`${view.total}${view.hasUnlimited ? '+' : ''}`"
              />
            </th>
          </tr>
        </tbody>
      </table>
      <ul class="high-shop-countdown">
        <PoolCountdown
          v-if="view.standard[0]"
          pool="常驻标准寻访池"
          anchor="常驻标准寻访"
          :end="view.standard[0].goodEndTime + 1"
        />
        <PoolCountdown
          v-if="view.kernel[0]"
          pool="常驻中坚寻访池"
          anchor="常驻中坚寻访"
          :end="view.kernel[0].goodEndTime + 1"
        />
      </ul>
      <table v-if="hasReedition" class="wikitable high-shop-table">
        <tbody>
          <tr>
            <th colspan="2" class="reedition-banner">
              常驻往期复刻
              <AkTooltip>
                <template #trigger>
                  <span
                    class="mdi mdi-help-circle-outline"
                    role="img"
                    aria-label="说明"
                  />
                </template>
                本部分物品为往期实装的时装和/或危机合约干员及其信物。<br />
                <span
                  class="mdi mdi-circle-small"
                />在未获得的情况下可消耗高级凭证/通用凭证兑换。<br />
                <span
                  class="mdi mdi-circle-small"
                />本部分物品的兑换状态与其它获取渠道互通，已获得时无法再兑换。
              </AkTooltip>
              <button
                type="button"
                class="reedition-toggle"
                :aria-expanded="expanded"
                @click="expanded = !expanded"
              >
                [{{ expanded ? "折叠" : "展开" }}]
              </button>
            </th>
          </tr>
          <template v-if="expanded">
            <tr>
              <td colspan="2" class="high-shop-reedition-cell">
                <AkTabs class="high-shop-reedition">
                  <AkTabPane
                    v-if="view.reeditionOperators.length > 0"
                    name="operators"
                    tab="危机合约干员及其信物"
                  >
                    <table class="wikitable high-shop-subtable">
                      <tbody>
                        <tr>
                          <td class="high-shop-cell-left">
                            于限定寻访对应的活动商店复刻上架后常驻高级凭证区/通用凭证区<br />
                            <img
                              :src="wikiImage('图标_晶体合约赏金.png')"
                              width="20"
                              alt=""
                            /><img
                              :src="wikiImage('图标_合约赏金.png')"
                              width="20"
                              alt=""
                            />
                            也可以通过<a :href="wikiLink('危机合约')"
                              >危机合约</a
                            >结晶圣所 / （原）机密圣所兑换获得。
                          </td>
                        </tr>
                        <tr>
                          <td class="high-shop-cell-left">
                            <span class="mdi mdi-account-badge" />
                            以下干员及其信物可供兑换：
                            <div class="shop-list shop-list--compact-mobile">
                              <AkPopover
                                v-for="ladder in reeditionOperators"
                                :key="ladder.good.goodId"
                                class="shop-ladder-popover"
                                trigger="hover"
                                placement="top"
                                :title="`兑换阶梯（合计 ${ladder.total} 高级凭证）`"
                              >
                                <template #trigger>
                                  <div class="shop-ladder-trigger">
                                    <ShopCard progress :price="ladder.total">
                                      <ContractIcon
                                        v-bind="
                                          contractOf(
                                            ladder.steps[0].item.id,
                                            ladder.steps[0].displayName,
                                            ladder.steps[0].price,
                                          )
                                        "
                                      />
                                    </ShopCard>
                                  </div>
                                </template>
                                <LadderSteps
                                  :steps="ladder.steps"
                                  :chars="chars"
                                />
                              </AkPopover>
                            </div>
                          </td>
                        </tr>
                        <tr>
                          <td class="high-shop-cell-left">
                            <LadderPillar />
                            兑换阶梯表
                            <PriceTag
                              v-if="reeditionPerOperator !== null"
                              currency="高级凭证"
                              :value="`${reeditionPerOperator}/干员`"
                            />
                            <LadderSteps
                              :steps="view.reeditionOperators[0].steps"
                              :chars="chars"
                              :size="50"
                            />
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </AkTabPane>
                  <AkTabPane
                    v-if="view.reeditionSkins.length > 0"
                    name="skins"
                    tab="往期时装"
                  >
                    <table class="wikitable high-shop-subtable">
                      <tbody>
                        <tr>
                          <td class="high-shop-cell-left">
                            于<b>首次开放</b>的SideStory活动<b>（联动活动除外）</b>的活动商店复刻上架后常驻高级凭证区/通用凭证区<br />
                            <img
                              :src="wikiImage('图标_晶体合约赏金.png')"
                              width="20"
                              alt=""
                            /><img
                              :src="wikiImage('图标_合约赏金.png')"
                              width="20"
                              alt=""
                            />
                            部分时装也可以通过<a :href="wikiLink('危机合约')"
                              >危机合约</a
                            >结晶圣所 / （原）机密圣所兑换获得。
                          </td>
                        </tr>
                        <tr>
                          <th class="high-shop-cell-left">
                            <b>小计</b>&nbsp;
                            <PriceTag
                              currency="高级凭证"
                              :value="view.reeditionSkinTotal"
                            />
                          </th>
                        </tr>
                        <tr>
                          <td>
                            <div class="shop-list">
                              <ShopCard
                                v-for="{ good, entry } in reeditionSkinCards"
                                :key="good.goodId"
                                :stock="good.availCount"
                                :price="good.price"
                              >
                                <SkinAvatar
                                  v-if="entry"
                                  :char-name="entry.charName"
                                  :skin-index="entry.skinIndex"
                                  :href="
                                    wikiLink(
                                      `时装回廊/${entry.series}`,
                                      entry.anchor,
                                    )
                                  "
                                  :title="`${entry.charName} · ${entry.skinName}`"
                                />
                                <span v-else class="reedition-skin-name">
                                  {{ good.displayName }}
                                </span>
                              </ShopCard>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </AkTabPane>
                </AkTabs>
              </td>
            </tr>
            <tr>
              <th>合计</th>
              <th>
                <ItemIcon
                  name="高级凭证"
                  :count="view.reeditionOperatorTotal + view.reeditionSkinTotal"
                />
              </th>
            </tr>
          </template>
        </tbody>
      </table>
      <div v-if="updatedAt" class="high-shop-updated">
        商店数据更新于 {{ formatCstTime(updatedAt.getTime() / 1000) }}
      </div>
    </template>
  </AkScope>
</template>

<style lang="scss" scoped>
/* 旧皮肤正文容器字号小于 1rem，.ak-scope 默认的 1rem 会放大表格文字；unset 交回宿主继承
   （Arknights 皮肤的 body.skin-arknights 自身已设 var(--ak-fs-body)，不受影响） */
.high-shop {
  font-size: unset;
}

/* 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；嵌在正文里不要那块底 */
.high-shop.ak-scope[data-theme] {
  background-color: transparent;
}

/* Minerva 等皮肤给 .wikitable 设了 display: block / overflow: hidden，会破坏表格宽度并裁掉弹出层 */
.high-shop-table {
  display: table !important;
  width: min(45em, 100%);
  overflow: visible !important;
  text-align: center;
  white-space: normal;
}

.high-shop-subtable {
  display: table !important;
  width: 100%;
  margin: 0 !important;
  overflow: visible !important;
  text-align: center;
  white-space: normal;
}

.high-shop-table .high-shop-reedition-cell {
  padding: 0;
}

.high-shop-reedition :deep(.ak-tabpanel) {
  padding: 0;
}

.high-shop-subtable .high-shop-cell-left {
  text-align: left;

  > .shop-list,
  > .ladder-steps {
    margin-top: var(--ak-space-1);
  }
}

/* 挂在表格类下：Arknights 皮肤的 .wikitable > tbody > tr:hover > td 悬停底色（0,2,3）
   比单个类（scoped 后 0,2,0）高，悬停时横幅底色会被换成浅灰、只剩白字 */
.high-shop-table .high-shop-banner {
  height: 30px;
  color: #fff;
  font-weight: bold;
  text-align: left;
  vertical-align: middle;
  background:
    linear-gradient(135deg, #847419 40%, #0000 40%),
    linear-gradient(45deg, #ece305 75%, #0000 75%),
    linear-gradient(135deg, #ece305 75%, #0000 75%),
    linear-gradient(
      180deg,
      #0000 20%,
      #493800 20% 25%,
      #fff14c 25% 30%,
      #4f4646 30%,
      #494949 70%,
      #fff14c 70% 75%,
      #191919 75% 80%,
      #0000 80%
    ),
    #ece305;
}

.high-shop-table .kernel-select-bar {
  position: relative;
  padding-right: 9em;
  color: #fff;
  text-align: left;
  background: linear-gradient(45deg, #0af9ff, #019bdb);

  .high-shop--narrow & {
    padding-right: var(--ak-space-3);
  }
}

.high-shop-table .reedition-banner {
  color: #fff;
  text-align: left;
  background:
    linear-gradient(135deg, #847419 10%, #ece305 25%, #0000 25%), #b7864c;
}

.kernel-select-link {
  position: absolute;
  top: 50%;
  right: var(--ak-space-2);
  padding: 2px var(--ak-space-3);
  background: var(--ak-blue-600);
  border: 1px solid rgb(255 255 255 / 60%);
  color: #fff !important;
  font-size: var(--ak-fs-sm);
  transform: translateY(-50%);

  // 手机排布：放到说明下面，不和它挤一行
  .high-shop--narrow & {
    position: static;
    display: table;
    margin-top: var(--ak-space-1);
    transform: none;
  }
}

.shop-list {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: stretch;
  gap: var(--ak-space-1);

  .high-shop--narrow & {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .high-shop--narrow &--compact-mobile {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.shop-ladder-popover {
  display: block;
  width: 100%;
  min-width: 0;
}

.shop-ladder-trigger {
  width: 100%;
  min-width: 0;
}

.shop-ladder-popover :deep(.ak-popover) {
  max-width: min(400px, calc(100vw - 16px));
}

.ladder-badge {
  color: var(--ak-blue-500);
  font-size: 1.4em;
}

.high-shop-countdown {
  margin-top: 0;
}

.reedition-toggle {
  float: right;
  padding: 0;
  background: none;
  border: none;
  color: inherit;
  font-family: inherit;
  font-size: inherit;
  font-weight: normal;
  line-height: inherit;
  cursor: pointer;
}

.reedition-skin-name {
  display: inline-block;
  width: 50px;
  font-size: var(--ak-fs-xs);
  line-height: 1.2;
  word-break: break-all;
}

.high-shop-error {
  margin: 0;
}

.high-shop-updated {
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-sm);
}
</style>
