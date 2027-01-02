<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import { HomeSharp } from "@vicons/material";
import {
  NBreadcrumb,
  NBreadcrumbItem,
  NButton,
  NCard,
  NConfigProvider,
  NDropdown,
  NIcon,
  NLayout,
  NLayoutContent,
  NSpace,
  type DropdownOption,
} from "naive-ui";

import { useTheme } from "@/hosts/wiki/legacy-naive/theme";
import { getImagePath } from "@/shared/wikiImage";

import ISEventOption from "./ISEventOption.vue";
import { floorSortStore } from "./state.ts";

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
const { theme, themeOverrides, isDark } = useTheme({
  common: { borderRadius: "0" },
  Card: {
    color: "#212121",
    textColor: "#fff",
    titleTextColor: "#fff",
    actionColor: "#343434",
    paddingSmall: "0.6em",
    lineHeight: "1.4",
  },
  Breadcrumb: { itemTextColor: "#A8AFB5" },
  Button: { textColor: "#fff" },
});
function isPrtsInfo(sceneId: number) {
  return (props.sceneData[sceneId]?.prtsinfo ?? "") !== "";
}
const isCurScenePrtsInfo = computed(() => {
  return isPrtsInfo(currentSceneId.value);
});
function encodeAnchorId(value: string) {
  return encodeURI(value).replace(/%/g, ".");
}
function scrollToAnchor(id: string) {
  if (!id) return;
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
}
function jump(id: number) {
  if (!id || !props.sceneData[id]) {
    return;
  }

  const index = sceneNav.value.indexOf(id);
  if (index === -1) sceneNav.value.push(id);
  else if (index + 1 < sceneNav.value.length) sceneNav.value.splice(index + 1);

  currentSceneId.value = id;
  scrollToAnchor(title.value);
}
function jumpToNav() {
  scrollToAnchor("ISEventNavHeader");
}
function navJump(index: number) {
  if (index === sceneNav.value.length - 1) return;

  currentSceneId.value = sceneNav.value[index];
  sceneNav.value.splice(index + 1);
}
function optionsToNavDrop(options: Array<Option>) {
  const navDrop: SceneNavDropdownOption[] = [];
  for (const o of options) {
    if (o.type === "desc") continue;

    const scd = getSubChooseData(o.subChoose || "");
    if (scd.length === 0) {
      if (o.type === "hr") {
        navDrop.push({
          label: o.title,
          key: `hr-${o.index}`,
          type: "divider",
          navData: {
            isSubChoose: false,
            destScene: 0,
          },
          children: undefined,
          disabled: true,
        });
      } else {
        navDrop.push({
          label: o.title,
          key: `m-${o.index}`,
          navData: {
            isSubChoose: false,
            destScene: o.dest,
          },
          children: undefined,
        });
      }
    } else {
      navDrop.push({
        label: o.title,
        key: `m-${o.index}-main`,
        children: scd.map((d) => {
          return {
            label: String(d[0]),
            key: `s-${o.index}-${d[1]}`,
            navData: {
              isSubChoose: true,
              destScene: Number.parseInt(d[1], 10) || 0,
            },
          };
        }),
      });
    }
  }
  return navDrop;
}

type SceneNavDropdownOption = DropdownOption & {
  navData?: {
    isSubChoose: boolean;
    destScene: number;
  };
};
function dropJump(
  _key: string,
  navIndex: number,
  ndropoption: SceneNavDropdownOption,
) {
  const dest = ndropoption.navData?.destScene || 0;
  if (!dest || !props.sceneData[dest]) return;
  navJump(navIndex);
  jump(dest);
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
  if (!title.value) return;
  floorSortStore.floorSort.eventFloorList[title.value] =
    props.sceneData[0]?.efloor || [];
});

const etype = computed(() => {
  return props.sceneData[0]?.etype || "";
});

const isVisible = computed(() => {
  return (
    floorSortStore.floorSort.curFloorTab === 0 ||
    (!!props.sceneData[0]?.efloor &&
      props.sceneData[0].efloor.includes(
        floorSortStore.floorSort.floorList[
          floorSortStore.floorSort.curFloorTab
        ],
      ))
  );
});

const title = computed(() => {
  return props.sceneData[0]?.ename || props.sceneData[0]?.name || "";
});

const encodedEtype = computed(() =>
  etype.value ? encodeAnchorId(etype.value) : "",
);

const encodedTitle = computed(() =>
  title.value ? encodeAnchorId(title.value) : "",
);
</script>

<template>
  <h2 v-if="etype">
    <span v-if="encodedEtype !== etype" :id="etype" />
    <span :id="encodedEtype" class="mw-headline">
      {{ etype }}
    </span>
  </h2>
  <div v-if="isVisible">
    <h3>
      <span v-if="title && encodedTitle !== title" :id="title" />
      <span :id="encodedTitle || undefined" class="mw-headline">
        {{ title }}
      </span>
    </h3>
    <div v-if="sceneData[0].edesc" v-html="sceneData[0].edesc"></div>
    <NConfigProvider
      preflight-style-disabled
      :theme="theme"
      :theme-overrides="themeOverrides"
      :class="['ISEventFrame', isDark && 'prts-widget-dark']"
    >
      <NSpace class="max-w-full w-140">
        <NLayout>
          <NLayoutContent>
            <NSpace
              class="from-[#2f2f2f20] to-[#2f2f2f00] bg-gradient-to-b"
              justify="space-between"
            >
              <!-- 面包屑是 ul > li：标 ak-not-prose，不吃 Arknights 皮肤正文列表的菱形项目符号（li::before） -->
              <NBreadcrumb class="ak-not-prose">
                <NBreadcrumbItem
                  v-for="(sceneId, index) in sceneNav"
                  :key="index"
                  @click="navJump(index)"
                >
                  <template #separator>
                    <div class="scale-x-50">&gt;</div>
                  </template>
                  <NDropdown
                    v-if="
                      sceneData[sceneId].options.length > 0 &&
                      index !== sceneNav.length - 1
                    "
                    placement="bottom-start"
                    :show-arrow="true"
                    :options="optionsToNavDrop(sceneData[sceneId].options)"
                    @select="(k, op) => dropJump(k, index, op)"
                  >
                    <div class="trigger">
                      <NIcon v-if="sceneId === 0">
                        <HomeSharp />
                      </NIcon>
                      <span
                        v-else
                        :class="{
                          'px-1 bg-[#00638f] b-0.5 b-[#0098dc] b-solid c-white':
                            isPrtsInfo(sceneId),
                        }"
                      >
                        <sup v-if="isPrtsInfo(sceneId)">
                          <i class="mdi mdi-rhombus-outline font-size-2"></i>
                        </sup>
                        {{ sceneData[sceneId].nav }}
                      </span>
                    </div>
                  </NDropdown>
                  <div v-else>
                    <NIcon v-if="sceneId === 0">
                      <HomeSharp />
                    </NIcon>
                    <span
                      v-else
                      :class="[
                        {
                          'px-1 bg-[#00638f] b-0.5 b-[#0098dc] b-solid c-white':
                            isPrtsInfo(sceneId),
                        },
                      ]"
                    >
                      <sup v-if="isPrtsInfo(sceneId)">
                        <i class="mdi mdi-rhombus-outline font-size-2"></i>
                      </sup>
                      {{ sceneData[sceneId].nav }}
                    </span>
                  </div>
                </NBreadcrumbItem>
              </NBreadcrumb>
              <NButton
                secondary
                color="#2f2f2f"
                size="small"
                @click="jumpToNav"
              >
                <i class="mdi mdi-arrow-u-left-top mdi-rotate-90"></i>
              </NButton>
            </NSpace>
            <NCard
              class="relative"
              :title="sceneData[currentSceneId].name || ''"
              size="small"
            >
              <template #cover>
                <a :href="`/w/File:${sceneData[currentSceneId].image}.png`">
                  <img
                    class="img w-140"
                    :src="
                      getImagePath(`${sceneData[currentSceneId].image}.png`)
                    "
                  />
                </a>
              </template>
              <div
                v-if="isCurScenePrtsInfo"
                class="pointer-events-none b-1 b-[#0098dca0] b-b-transparent b-solid bg-[#0098dc50] px-2 font-size-2.5"
              >
                <i class="mdi mdi-rhombus-outline"></i>
                PRTS info.
              </div>
              <div
                :class="[
                  {
                    'pa-1 b-1 b-[#0098dca0] b-solid': isCurScenePrtsInfo,
                  },
                ]"
                v-html="sceneData[currentSceneId].text"
              ></div>
              <template
                v-if="sceneData[currentSceneId].options.length > 0"
                #action
              >
                <NSpace vertical>
                  <ISEventOption
                    v-for="(item, index) in sceneData[currentSceneId].options"
                    :key="index"
                    :title="item.title"
                    :type="item.type"
                    :icon="item.icon"
                    :icon-id="item.iconId"
                    :desc1="item.desc1"
                    :desc2="item.desc2"
                    :is-theme="isTheme"
                    :custom-badge-text="item.customBadgeText"
                    :subchoose="getSubChooseData(item.subChoose ?? '')"
                    :method-jump="jump"
                    @click="jump(item.dest)"
                  />
                </NSpace>
              </template>
            </NCard>
          </NLayoutContent>
        </NLayout>
      </NSpace>
    </NConfigProvider>
  </div>
</template>

<style scoped>
@import "@/hosts/wiki/legacy-naive/dark-mode.scss";
@import "./dark-mode.css";
:deep(.n-breadcrumb .n-breadcrumb-item .n-breadcrumb-item__separator) {
  margin: 0 !important;
}

:deep(.n-breadcrumb ul) {
  margin: 0 !important;
  padding: 0.2em !important;
}

:deep(.n-breadcrumb li) {
  margin: 0 !important;
}
</style>
