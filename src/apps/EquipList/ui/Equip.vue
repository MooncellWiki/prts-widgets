<script setup lang="ts">
import { onBeforeMount, onBeforeUpdate, onMounted, ref, watch } from "vue";

import { AkSpinner } from "@mooncellwiki/prts-design-vue";

import { useWikiDark } from "@/hosts/wiki/useHostTheme";
import { TORAPPU_ENDPOINT } from "@/shared/endpoints";
import { getImagePath } from "@/shared/wikiImage";

import { fixAtkRange, processLink } from "../data/wikitext";
import { colorMap, customLabel, statsStyleMap } from "../model/consts";
import { useEquipListStore } from "../state";

import ETag from "./ETag.vue";
import Materials from "./Materials.vue";

function getStatColor(type: string, stat: string): string {
  return Number(stat) * (statsStyleMap[type] ?? 1) >= 0 ? "#00B0FF" : "#FF6237";
}
const props = withDefaults(
  defineProps<{
    name: string;
    data: Record<string, string>[];
    simple?: boolean;
    simplemode?: string;
    narrow?: boolean;
  }>(),
  {
    simple: false,
    simplemode: "stats",
    narrow: false,
  },
);

const content = ref<Record<string, string>[]>([]);
const loading = ref(false);
const store = useEquipListStore();
const isDark = useWikiDark();
const handleDark = () => {
  const seps = document.querySelectorAll(
    ".majorsep,.minorsep,.term,.iconfilter",
  );
  for (const ele of Array.from(seps)) {
    ele.classList.toggle("dark", isDark.value);
  }
};
watch(isDark, handleDark);
onBeforeMount(async () => {
  loading.value = true;
  store.processing += 1;
  content.value = props.data;
  for (const e of content.value) {
    for (const v in e) {
      e[v] = e[v]
        ?.replaceAll(/....UNIQ.*?QINU..../g, "")
        .replaceAll("[[分类:对原文有修正的页面]]", "");
      if (!v.match("mat")) {
        e[v] = processLink(e[v] ?? "");
      }
    }
    if (e.trait?.match(/.START_WIDGET.*?END_WIDGET/g))
      e.trait = await fixAtkRange(
        e.trait ?? "",
        props.name,
        e.name ?? "",
        "特性",
      );
    if (e.talent2?.match(/.START_WIDGET.*?END_WIDGET/g)) {
      e.talent2 = await fixAtkRange(
        e.talent2 ?? "",
        props.name,
        e.name ?? "",
        "天赋2",
      );
    }
    if (e.talent3?.match(/.START_WIDGET.*?END_WIDGET/g)) {
      e.talent3 = await fixAtkRange(
        e.talent3 ?? "",
        props.name,
        e.name ?? "",
        "天赋3",
      );
    }
  }
  const seps = document.querySelectorAll(
    ".majorsep,.minorsep,.term,.iconfilter",
  );
  for (const ele of Array.from(seps)) {
    ele.classList.toggle("dark", isDark.value);
  }
  loading.value = false;
  store.processing -= 1;
});
onMounted(handleDark);
onBeforeUpdate(handleDark);
const isLatest = (e: string | undefined) => e && e === "yes";
const modeStats = () => props.simplemode === "stats";
const modeMission = () => props.simplemode === "mission";
</script>

<template>
  <AkSpinner :show="loading">
    <div
      v-for="e in content"
      :key="e.name"
      class="modbody"
      :class="{ simple, 'mod-narrow': narrow, 'mod-dark': isDark }"
    >
      <div
        class="linebox modbody-latest"
        :class="{ nosimple: !simple || !isLatest(e.latest) }"
      >
        <span class="modbody-latest__title">
          {{ customLabel.equipString.latest }}
        </span>
      </div>
      <div class="basicbox" :class="{ nosimple: simple }">
        <div
          class="modtype"
          :style="{
            background: colorMap[e.color] ?? colorMap.grey,
          }"
        >
          <div class="modtype__icon">
            <img
              :src="`${TORAPPU_ENDPOINT}/assets/uniequip_type/${e.typeIcon?.toLowerCase()}.png`"
              height="30"
              class="typepic"
            />
          </div>
          <div class="modtype__name">
            {{ e.type }}
          </div>
        </div>
        <div class="modname">
          <a :href="`/w/${name}#${e.name}`" class="modname__link">{{
            e.name
          }}</a>
        </div>
      </div>
      <div class="majorsep" :class="{ nosimple: simple }"></div>
      <div class="rankbox">
        <div class="singlerank" :class="{ nosimple: simple && !modeStats() }">
          <div class="rankicon iconfilter" :class="{ nosimple: simple }">
            <img
              :src="getImagePath(`模组等级_1.png`)"
              height="40"
              class="rankpic"
            />
          </div>
          <div class="rankinfo">
            <div class="ranktext">
              <span v-for="stats in customLabel.statsMap" :key="stats[0]">
                <span v-if="e[stats[0]] !== '0'" class="rankstat">
                  {{ stats[1] }}&nbsp;
                  <span
                    :style="{
                      color: getStatColor(stats[0], e[stats[0]] ?? '0'),
                    }"
                  >
                    {{ (Number(e[stats[0]]) >= 0 ? "+" : "") + e[stats[0]] }}
                  </span>
                </span>
                <span v-if="e['其他']" v-html="e['其他']"></span>
              </span>
            </div>
            <div class="talent">
              <span v-if="e.add">
                <span>
                  <span class="mdi mdi-plus-circle"></span>
                  <span class="talent__label">&nbsp;特性追加：</span>
                  <span v-html="e.trait"></span>
                </span>
              </span>
              <span v-else>
                <span>
                  <span class="mdi mdi-arrow-up-drop-circle"></span>
                  <span class="talent__label">&nbsp;特性更新：</span>
                  <span v-html="e.trait"></span>
                </span>
              </span>
            </div>
          </div>
        </div>
        <div
          class="minorsep"
          :class="{ simple, nosimple: simple && !modeStats() }"
        ></div>
        <div class="singlerank" :class="{ nosimple: simple && !modeStats() }">
          <div class="rankicon iconfilter" :class="{ nosimple: simple }">
            <img
              :src="getImagePath(`模组等级_2.png`)"
              height="40"
              class="rankpic"
            />
          </div>
          <div class="rankinfo">
            <div class="ranktext">
              <span v-for="stats in customLabel.statsMap" :key="stats[0]">
                <span v-if="e[`${stats[0]}2`] !== '0'" class="rankstat">
                  {{ stats[1] }}&nbsp;
                  <span
                    :style="{
                      color: getStatColor(stats[0], e[`${stats[0]}2`] ?? '0'),
                    }"
                  >
                    {{
                      (Number(e[stats[0]]) >= 0 ? "+" : "") + e[`${stats[0]}2`]
                    }}
                  </span>
                </span>
                <span v-if="e['其他2']" v-html="e['其他2']"></span>
              </span>
            </div>
            <div class="talent">
              <span>
                <span class="mdi mdi-asterisk"></span>&nbsp;
                <span v-html="e.talent2"></span>
              </span>
            </div>
          </div>
        </div>
        <div
          class="minorsep"
          :class="{ simple, nosimple: simple && !modeStats() }"
        ></div>
        <div class="singlerank" :class="{ nosimple: simple && !modeStats() }">
          <div class="rankicon iconfilter" :class="{ nosimple: simple }">
            <img
              :src="getImagePath(`模组等级_3.png`)"
              height="40"
              class="rankpic"
            />
          </div>
          <div class="rankinfo">
            <div class="ranktext">
              <span v-for="stats in customLabel.statsMap" :key="stats[0]">
                <span v-if="e[`${stats[0]}3`] !== '0'" class="rankstat">
                  {{ stats[1] }}&nbsp;
                  <span
                    :style="{
                      color: getStatColor(stats[0], e[`${stats[0]}3`] ?? '0'),
                    }"
                  >
                    {{
                      (Number(e[stats[0]]) >= 0 ? "+" : "") + e[stats[0] + 3]
                    }}
                  </span>
                </span>
                <span v-if="e['其他3']" v-html="e['其他3']"></span>
              </span>
            </div>
            <div class="talent">
              <span>
                <span class="mdi mdi-asterisk"></span>&nbsp;
                <span v-html="e.talent3"></span>
              </span>
            </div>
          </div>
        </div>
        <div class="majorsep" :class="{ nosimple: simple }"></div>
        <div class="linebox" :class="{ nosimple: simple && !modeMission() }">
          <div class="descr" :class="{ nosimple: simple }">
            {{ customLabel.equipString.mission }}
          </div>
          <div class="lineparta lineparta--col">
            <span v-if="!!e.mission1">
              <span class="mdi mdi-chevron-right"></span>
              &nbsp;
              <span v-html="e.mission1"></span>
            </span>
            <span v-if="!!e.mission2">
              <span class="mdi mdi-chevron-right"></span>
              &nbsp;
              <span v-html="e.mission2"></span>
            </span>
            <span v-if="!e.mission1 && !e.mission2">
              <span class="mdi mdi-clipboard-off-outline"></span>
              {{ customLabel.equipString.nomission }}
            </span>
          </div>
        </div>
        <div class="majorsep" :class="{ nosimple: simple }"></div>
        <div class="linebox" :class="{ nosimple: simple }">
          <div class="descr" :class="{ nosimple: simple }">
            {{ customLabel.equipString.condition }}
          </div>
          <div class="lineparta lineparta--wrap">
            <div class="linebox linebox--col">
              <div class="consume">
                <span class="consume__row">
                  <div
                    class="iconfilter rankicon"
                    :class="{ nosimple: simple }"
                  >
                    <img
                      :src="getImagePath('模组等级_1.png')"
                      height="30"
                      class="rankpic consume__rankpic"
                    />
                  </div>
                  <span v-if="!e.cond" class="consume__items">
                    <ETag type="favor" value="0"></ETag>
                    <ETag type="lv" :value="e.lv ?? '???'"></ETag>
                    <ETag
                      v-if="!!e.mission1 && !!e.mission2"
                      type="mission"
                      value=""
                    ></ETag>
                    <Materials :html="e.mat ?? ''" />
                  </span>
                  <span v-else class="consume__items" v-html="e.cond"></span>
                </span>
              </div>
              <div class="minorsep" :class="{ simple }"></div>
              <div class="consume">
                <span class="consume__row">
                  <div
                    class="iconfilter rankicon"
                    :class="{ nosimple: simple }"
                  >
                    <img
                      :src="getImagePath('模组等级_2.png')"
                      height="30"
                      class="rankpic consume__rankpic"
                    />
                  </div>
                  <span v-if="!e.cond2" class="consume__items">
                    <ETag type="favor" value="50" />
                    <Materials :html="e.mat2 ?? ''" />
                  </span>
                  <span v-else class="consume__items" v-html="e.cond2"></span>
                </span>
              </div>
              <div class="minorsep" :class="{ simple }"></div>
              <div class="consume">
                <span class="consume__row">
                  <div
                    class="iconfilter rankicon"
                    :class="{ nosimple: simple }"
                  >
                    <img
                      :src="getImagePath('模组等级_3.png')"
                      height="30"
                      class="rankpic consume__rankpic"
                    />
                  </div>
                  <span v-if="!e.cond3" class="consume__items">
                    <ETag type="favor" value="100" />
                    <Materials :html="e.mat3 ?? ''" />
                  </span>
                  <span v-else class="consume__items" v-html="e.cond3"></span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <template #description> {{ customLabel.loading }} </template>
  </AkSpinner>
</template>

<style scoped>
/* 外层容器 */
:deep(.modbody) {
  display: flex;
  width: 100%;
  max-width: min(800px, calc(100% - 10px));
  margin: 5px;
  padding: 5px;
  border: 0;
  font-size: var(--ak-fs-sm);
  box-shadow:
    0 1px 3px rgba(0, 0, 0, 0.12),
    0 1px 2px rgba(0, 0, 0, 0.24);
  box-sizing: border-box;
  flex-flow: column;
}
:deep(.modbody.mod-dark:not(.simple)) {
  border: 1px solid #54595d;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.55);
}
:deep(.modbody.mod-narrow) {
  font-size: min(95%, var(--ak-fs-sm));
}
:deep(.modbody.simple) {
  display: flex;
  width: 100%;
  max-width: 100%;
  margin: 2px 0;
  padding: 2px;
  box-shadow: none;
  box-sizing: border-box;
  flex-flow: column;
}
:deep(.modbody-latest) {
  margin: 0 !important;
  text-align: center;
  background: var(--ak-orange-500);
}
:deep(.modbody-latest__title) {
  width: 100%;
  color: #fff;
  font-weight: 700;
}
/* 类型与名称 */
:deep(.modtype) {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  flex: 25 25 25%;
  min-width: 60px;
  justify-items: center;
  align-items: center;
  height: 60px;
  padding: 2px 0;
}
:deep(.modtype__icon) {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  line-height: 0;
}
:deep(.modtype__name) {
  align-self: end;
  flex: none;
  color: #fff;
  font-weight: 700;
  line-height: 1.6;
  text-align: center;
}
:deep(.modname) {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 75 75 75%;
  min-width: 0;
  min-height: 60px;
  overflow-wrap: anywhere;
}
:deep(.modname__link) {
  font-weight: 700;
}
/* 等级 / 行布局 */
:deep(.rankicon) {
  flex: 10 10 10%;
  display: flex;
  justify-content: center;
  align-items: center;
  min-width: 55px;
}
:deep(.rankpic) {
  height: 40px;
}
:deep(.typepic) {
  height: 30px;
}
:deep(.mod-narrow .rankpic) {
  height: 36px;
}
:deep(.mod-narrow .typepic) {
  height: 27px;
}
:deep(.ranktext) {
  flex: 16.5 16.5 16.5%;
  display: flex;
  align-items: center;
  min-width: 100px;
  white-space: nowrap;
  flex-wrap: wrap;
  align-content: center;
}
:deep(.rankstat) {
  margin-inline: 0.5em;
  white-space: nowrap;
}
:deep(.linebox) {
  display: flex;
  width: 100%;
  min-width: 0;
  flex-wrap: wrap;
  margin: 5px 0;
}
:deep(.linebox--col) {
  flex-direction: column;
}
:deep(.lineparta) {
  flex: 75 75 75%;
  display: flex;
  min-width: 0;
  overflow-wrap: anywhere;
}
:deep(.lineparta--col) {
  flex-direction: column;
}
:deep(.lineparta--wrap) {
  flex-wrap: wrap;
}
:deep(.linepartb) {
  flex: 50 50 50%;
  display: flex;
  flex-flow: column;
}
:deep(.descr) {
  flex: 25 25 25%;
  display: flex;
  justify-content: center;
  align-items: center;
  min-width: 140px;
  text-align: center;
  font-weight: 700;
}
/* 消耗 */
:deep(.consume) {
  display: flex;
  align-items: center;
  min-width: 0;
  margin: 5px;
}
.consume__row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  min-width: 0;
  overflow-wrap: anywhere;
}
.consume__items {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
  gap: 2px;
}
:deep(.consume__rankpic) {
  margin: var(--ak-space-1);
}
:deep(.basicbox) {
  display: flex;
  width: 100%;
  flex-wrap: wrap;
  margin: 5px 0;
}
:deep(.rankbox) {
  display: flex;
  width: 100%;
  flex-flow: column;
  margin: 5px 0;
}
:deep(.singlerank) {
  display: flex;
  width: 100%;
  flex-wrap: wrap;
  margin: 5px 0;
}
:deep(.rankinfo) {
  flex: 90 90 90%;
  display: flex;
  flex-wrap: wrap;
  min-width: 0;
  overflow-wrap: anywhere;
}
:deep(.talent) {
  flex: 83.5 83.5 83.5%;
  display: flex;
  align-items: center;
  min-width: 0;
  overflow-wrap: anywhere;
}
:deep(.talent__label) {
  font-weight: 700;
}
/* 分隔线与深色 */
:deep(.majorsep) {
  height: 1px;
  background-color: black;
}
:deep(.minorsep) {
  height: 1px;
  background-color: rgb(190, 190, 190);
}
:deep(.minorsep.simple) {
  height: 1px;
  background-color: black;
}
:deep(.dark.majorsep) {
  background-color: whitesmoke;
}
:deep(.dark.minorsep) {
  background-color: rgb(85, 85, 85);
}
:deep(.dark.minorsep.simple) {
  height: 1px;
  background-color: whitesmoke;
}
:deep(.dark.term) {
  text-shadow: black 0 0 1px !important;
  text-decoration: underline whitesmoke !important;
  color: whitesmoke !important;
}
:deep(.dark.iconfilter) {
  filter: invert(100%);
}
:deep(.nosimple) {
  display: none;
}

/* 道具数量角标。mat / cond 字段是 cargo 返回的 wikitext，其 TemplateStyles 占位符
   在 onBeforeMount 里被剥掉了，角标样式取不到，这里按上游 TemplateStyles 补回。 */
:deep([class*="prts-item-quantity-label"]) {
  position: absolute;
  white-space: nowrap;
  color: #000 !important;
  font-weight: bold;
  line-height: 1.1 !important;
  text-shadow:
    -1px -1px 0 #fff,
    1px -1px 0 #fff,
    -1px 1px 0 #fff,
    1px 1px 0 #fff,
    -2px -2px 4px #fff,
    2px -2px 4px #fff,
    -2px 2px 4px #fff,
    2px 2px 4px #fff;
}
:deep(.prts-item-quantity-label) {
  bottom: 2px;
  right: 2px;
  font-size: 10pt;
}
:deep(.prts-item-quantity-label-small) {
  bottom: 2px;
  right: 0;
  font-size: smaller;
}
:deep(.prts-item-quantity-label-center) {
  bottom: 2px;
  right: 50%;
  transform: translateX(50%);
  font-size: smaller;
}
:deep(.prts-item-quantity-label-furniture) {
  bottom: 12%;
  right: 10%;
}
.mod-dark :deep([class*="prts-item-quantity-label"]) {
  color: #f1f3f5 !important;
  text-shadow:
    -1px -1px 0 #111418,
    1px -1px 0 #111418,
    -1px 1px 0 #111418,
    1px 1px 0 #111418,
    -2px -2px 4px rgba(0, 0, 0, 0.9),
    2px -2px 4px rgba(0, 0, 0, 0.9),
    -2px 2px 4px rgba(0, 0, 0, 0.9),
    2px 2px 4px rgba(0, 0, 0, 0.9) !important;
}
</style>
