<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from "vue";

import {
  AkBreadcrumb,
  AkBreadcrumbItem,
  AkButton,
  AkDropdown,
  AkMessage,
  AkScope,
  type DropdownKey,
  type DropdownMixedOption,
} from "@mooncellwiki/prts-design-vue";
import { usePreferredReducedMotion } from "@vueuse/core";

import { useWidgetLayout } from "@/utils/useWidgetLayout";
import { getImagePath } from "@/utils/utils";

import ISEventOption from "./ISEventOption.vue";
import { floorSortStore } from "./store.ts";

/**
 * 一个事件：面包屑（走过的场景）+ 当前场景（场景图、正文）+ 选项，点选项走到下一个场景。
 * 卡片固定用暗色：场景正文和选项说明是 wiki 里写好的 HTML，里面的强调色（#28bfe5、orange…）按游戏内的深色底挑的，放在白底上看不清。
 */
interface Option {
  title: string;
  type: string;
  icon: string;
  iconId?: string;
  desc1: string;
  desc2: string;
  dest: number;
  index: number;
  customBadgeText?: string;
  subChoose?: string;
}

const props = withDefaults(
  defineProps<{
    sceneData?: {
      etype?: string;
      efloor?: string[];
      edesc?: string;
      name?: string;
      ename?: string;
      nav?: string;
      index?: number;
      image?: string;
      text?: string;
      options: Array<Option>;
      prtsinfo?: string;
    }[];
    isTheme: string;
  }>(),
  {
    sceneData: () => [],
  },
);

const sceneNav = ref<Array<number>>([0]);
const currentSceneId = ref(0);
const reducedMotion = usePreferredReducedMotion();
const { narrow } = useWidgetLayout(useTemplateRef<HTMLElement>("root"));
function isPrtsInfo(sceneId: number) {
  return props.sceneData[sceneId].prtsinfo !== "";
}
const isCurScenePrtsInfo = computed(() => {
  return isPrtsInfo(currentSceneId.value);
});
/** 平滑滚到锚点；系统开了「减弱动效」时直接跳过去 */
function scrollToAnchor(id: string) {
  document.getElementById(id)?.scrollIntoView({
    behavior: reducedMotion.value === "reduce" ? "auto" : "smooth",
  });
}
function jump(id: number) {
  if (!id) {
    return;
  }

  const index = sceneNav.value.indexOf(id);
  if (index === -1) sceneNav.value.push(id);
  else if (index + 1 < sceneNav.value.length) sceneNav.value.splice(index + 1);

  currentSceneId.value = id;

  const name = props.sceneData[0].ename || props.sceneData[0].name || "";
  scrollToAnchor(name);
}
function jumpToNav() {
  scrollToAnchor("ISEventNavHeader");
}
function navJump(index: number) {
  if (index === sceneNav.value.length - 1) return;

  currentSceneId.value = sceneNav.value[index];
  sceneNav.value.splice(index + 1);
}
/** 面包屑里某个场景的其他选项。key 的最后一段是目标场景；有子项的选项成一组 */
function optionsToNavDrop(options: Array<Option>): DropdownMixedOption[] {
  return options
    .filter((o) => o.type !== "desc")
    .map((o) => {
      const scd = getSubChooseData(o.subChoose || "");
      if (scd.length > 0) {
        return {
          type: "group",
          key: `m-${o.index}`,
          label: o.title,
          children: scd.map(([label, dest]) => ({
            label,
            key: `s-${o.index}-${dest}`,
          })),
        };
      }
      if (o.type === "hr") return { type: "divider", key: `hr-${o.index}` };
      return { label: o.title, key: `m-${o.index}-${o.dest}` };
    });
}
function dropJump(key: DropdownKey, navIndex: number) {
  navJump(navIndex);
  jump(Number.parseInt(String(key).split("-").at(-1) ?? "0"));
}
function getSubChooseData(scStr: string) {
  if (scStr === "") {
    return [];
  }
  return scStr.split(";;").map((i) => {
    return i.split(";");
  });
}
onMounted(() => {
  const ename = props.sceneData[0].ename || props.sceneData[0].name || "";
  floorSortStore.floorSort.eventFloorList[ename] =
    props.sceneData[0].efloor || [];
});

const etype = computed(() => {
  return props.sceneData[0].etype || "";
});

const isVisible = computed(() => {
  return (
    floorSortStore.floorSort.curFloorTab === 0 ||
    (!!props.sceneData[0].efloor &&
      props.sceneData[0].efloor.includes(
        floorSortStore.floorSort.floorList[
          floorSortStore.floorSort.curFloorTab
        ],
      ))
  );
});

const title = computed(() => {
  return props.sceneData[0].ename || props.sceneData[0].name || "";
});
</script>

<template>
  <h2 v-if="etype">
    <span :id="etype" />
    <span :id="encodeURI(etype).replace(/%/g, '.')" class="mw-headline">
      {{ etype }}
    </span>
  </h2>
  <div v-if="isVisible">
    <h3>
      <span :id="title" />
      <span :id="encodeURI(title!).replace(/%/g, '.')" class="mw-headline">
        {{ title }}
      </span>
    </h3>
    <div v-if="sceneData[0].edesc" v-html="sceneData[0].edesc"></div>
    <AkScope class="is-event ak-not-prose" theme="dark" data-no-toggle>
      <div ref="root" :class="['is-card', { 'is-card--narrow': narrow }]">
        <div class="is-card__bar">
          <AkBreadcrumb class="is-crumbs" label="走过的场景">
            <AkBreadcrumbItem
              v-for="(sceneId, index) in sceneNav"
              :key="index"
              :current="index === sceneNav.length - 1"
            >
              <span class="is-crumb">
                <button
                  type="button"
                  :class="[
                    'is-crumb__name',
                    { 'is-crumb__name--info': sceneId && isPrtsInfo(sceneId) },
                  ]"
                  :disabled="index === sceneNav.length - 1"
                  @click="navJump(index)"
                >
                  {{ sceneData[sceneId].nav || (sceneId ? "" : "开始") }}
                </button>
                <AkDropdown
                  v-if="
                    sceneData[sceneId].options.length > 0 &&
                    index !== sceneNav.length - 1
                  "
                  :options="optionsToNavDrop(sceneData[sceneId].options)"
                  @select="(key) => dropJump(key, index)"
                >
                  <button
                    type="button"
                    class="is-crumb__more"
                    aria-label="改选其他选项"
                  ></button>
                </AkDropdown>
              </span>
            </AkBreadcrumbItem>
          </AkBreadcrumb>
          <AkButton
            :size="narrow ? 'md' : 'sm'"
            variant="ghost"
            icon="up"
            label="回到事件导航"
            @click="jumpToNav"
          />
        </div>

        <div class="is-card__scene">
          <a
            class="is-card__cover"
            :href="`/w/File:${sceneData[currentSceneId].image}.png`"
          >
            <img
              :src="getImagePath(`${sceneData[currentSceneId].image}.png`)"
              :alt="sceneData[currentSceneId].name"
            />
          </a>
          <div class="is-card__body">
            <div class="is-card__name">
              {{ sceneData[currentSceneId].name }}
            </div>
            <AkMessage v-if="isCurScenePrtsInfo" title="PRTS info.">
              <div v-html="sceneData[currentSceneId].text"></div>
            </AkMessage>
            <div v-else v-html="sceneData[currentSceneId].text"></div>
          </div>
        </div>

        <div
          v-if="sceneData[currentSceneId].options.length > 0"
          class="is-card__options"
        >
          <ISEventOption
            v-for="(item, index) in sceneData[currentSceneId].options"
            :key="`${currentSceneId}-${index}`"
            :title="item.title"
            :type="item.type"
            :icon="item.icon"
            :icon-id="item.iconId"
            :desc1="item.desc1"
            :desc2="item.desc2"
            :is-theme="isTheme"
            :custom-badge-text="item.customBadgeText"
            :dest="item.dest"
            :subchoose="getSubChooseData(item.subChoose ?? '')"
            @jump="jump"
          />
        </div>
      </div>
    </AkScope>
  </div>
</template>

<style scoped lang="scss">
.is-event.ak-scope {
  margin-top: var(--ak-space-2);
}

.is-card {
  border: 1px solid var(--ak-border);
  background: var(--ak-bg-surface);
  color: var(--ak-fg);
  font-size: var(--ak-fs-sm);
  line-height: var(--ak-lh-body);

  &__bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--ak-space-2);
    padding: var(--ak-space-1) var(--ak-space-1) var(--ak-space-1)
      var(--ak-space-3);
    border-bottom: 1px solid var(--ak-border);
    background: var(--ak-bg-surface-2);
  }

  // 场景图在左、正文在右；手机排布上下叠
  &__scene {
    display: grid;
    grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
    align-items: start;

    .is-card--narrow & {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  // Minerva 给正文链接加了圆角
  &__cover {
    border-radius: 0;
  }

  &__cover > img {
    display: block;
    width: 100%;
    height: auto;
  }

  &__body {
    padding: var(--ak-space-4);

    .is-card--narrow & {
      padding: var(--ak-space-3);
    }
  }

  &__name {
    margin-bottom: var(--ak-space-2);
    font-size: var(--ak-fs-body-lg);
    font-weight: 700;
    line-height: var(--ak-lh-tight);
  }

  // 选项按宽度自动排成一到三列
  &__options {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
    gap: var(--ak-space-2);
    padding: var(--ak-space-4);
    border-top: 1px solid var(--ak-border);

    .is-card--narrow & {
      padding: var(--ak-space-3);
    }
  }
}

.is-crumbs {
  min-width: 0;

  // Minerva 给正文里的 ol 加了 2.25em 的左内边距
  :deep(.ak-breadcrumb) {
    margin: 0;
    padding: 0;
  }

  // 面包屑给每个 li 画的斜角分隔符会漏进里面的下拉菜单
  :deep(.ak-menu li::before) {
    display: none !important;
  }
}

.is-crumb {
  display: inline-flex;
  align-items: center;

  &__name,
  &__more {
    all: unset;
    box-sizing: border-box;
    min-height: 24px;
    line-height: 24px;
    cursor: pointer;

    &:hover {
      color: var(--ak-accent);
    }

    &:focus-visible {
      outline: 2px solid var(--ak-focus);
      outline-offset: 1px;
    }
  }

  &__name:disabled {
    color: inherit;
    cursor: default;
  }

  // PRTS 编者补的场景（不是游戏内原文）：前面一枚菱形，同正文里的 PRTS info. 提示条一个颜色
  &__name--info {
    color: var(--ak-info);

    &::before {
      content: "";
      display: inline-block;
      width: 6px;
      height: 6px;
      margin: 0 var(--ak-space-2) 1px 2px;
      border: 1px solid currentcolor;
      transform: rotate(45deg);
    }
  }

  // ▾：展开这一步的其他选项
  &__more {
    display: grid;
    place-items: center;
    width: 24px;

    &::before {
      content: "";
      width: 5px;
      height: 5px;
      margin-top: -3px;
      border: solid currentcolor;
      border-width: 0 1px 1px 0;
      transform: rotate(45deg);
    }
  }
}
</style>
