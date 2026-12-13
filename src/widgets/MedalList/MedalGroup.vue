<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";

import {
  AkButton,
  AkCard,
  AkDialog,
  AkDropdown,
  AkPanel,
  AkScope,
  AkTag,
  AkTooltip,
} from "@mooncellwiki/prts-design-vue";
import { NConfigProvider, NImage } from "naive-ui";

import { TORAPPU_ENDPOINT } from "@/utils/consts";
import { getNaiveUILocale } from "@/utils/i18n";
import { useTheme } from "@/utils/theme";
import { useHostTheme } from "@/utils/useHostTheme";

import MedalComponent from "./Medal.vue";

import type { Medal, MedalGroup } from "./types";

function goToLink(link: string) {
  window.open(`https://prts.wiki/w/${link}`, "_blank");
}
const props = withDefaults(
  defineProps<{
    groupData: MedalGroup;
    medalDataList: Medal[];
    showDeprecateBadge?: boolean;
    deprecateText?: string;
    openAsDialog?: boolean;
  }>(),
  {
    showDeprecateBadge: true,
    openAsDialog: false,
  },
);

const eventLinkList = computed(() => {
  return props.groupData.bindEvent.slice(1).map((value, index) => {
    return {
      label: props.groupData.bindEvent[0] + (index > 0 ? " 复刻" : ""),
      key: value,
    };
  });
});

const showTrimed = ref(false);
const openDialog = ref(false);

/* ── 让 NImage 的预览层盖在 AkDialog 上面 ──────────────────────────────
 * NImage 的预览层是 naive-ui 用 Teleport 挂到 <body> 下的，靠 z-index 比大小；而 AkDialog
 * 用的是原生 <dialog> + showModal()，整个对话框在浏览器的 top layer 里 —— body 下 z-index
 * 再高也盖不过它，预览就落到了对话框后面（默认插槽里直接的 NImage、MedalComponent 里的
 * NImage 都一样）。
 * 做法：预览层一插进 body 就把它挪进这个对话框。作为模态对话框的后代，它和对话框一起待在
 * top layer，遮罩、缩放 / 下载工具栏也仍然点得动（dialog 之外的元素会被模态判定成 inert）。
 * 只在对话框打开期间监听，关掉就断开，免得一页上上百个套组各挂一个 MutationObserver。
 * ─────────────────────────────────────────────────────────────────── */
/** 对话框里的那张卡：借它 closest("dialog") 找回本套组的 <dialog> */
const dialogHost = ref<InstanceType<typeof AkCard> | null>(null);
let previewObserver: MutationObserver | undefined;

function adoptImagePreview(records: MutationRecord[]) {
  const host = dialogHost.value?.$el as HTMLElement | undefined;
  const dialog = host?.closest("dialog");
  if (!dialog?.hasAttribute("open")) return;
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (!(node instanceof HTMLElement)) continue;
      // naive-ui 的预览层容器（n-image-preview-container）
      if (node.classList.contains("n-image-preview-container"))
        dialog.append(node);
    }
  }
}

watch(openDialog, (open) => {
  previewObserver?.disconnect();
  previewObserver = undefined;
  if (!open) return;
  previewObserver = new MutationObserver(adoptImagePreview);
  previewObserver.observe(document.body, { childList: true });
});

onBeforeUnmount(() => previewObserver?.disconnect());

const { theme, themeOverrides } = useTheme({
  Image: { toolbarColor: "#000000B3", toolbarBorderRadius: "5px" },
  Collapse: { itemMargin: "0", titlePadding: "0.5em" },
});
const i18nConfig = getNaiveUILocale();

//prts-design
const prtstheme = useHostTheme();
</script>

<template>
  <AkScope class="ak-not-prose" :theme="prtstheme">
    <AkCard class="shadow-md">
      <template #header>
        <div
          class="flex items-center justify-between m-0! <lg:flex-row p-2.5! <lg:p-1!"
          :style="{
            background: groupData.background || 'black',
          }"
        >
          <h3
            class="m-0 p-0 px-1 pr-2 color-white mt-0! <lg:text-size-sm <lg:p-0! <lg:px-1!"
          >
            <span :style="groupData.textStyle || { color: 'white' }">
              <span
                v-if="groupData.customText"
                v-html="groupData.customText"
              ></span>
              <span v-else>{{ groupData.name }}</span>
            </span>
          </h3>
          <div class="flex flex-row">
            <div v-if="groupData.isTrim">
              <AkButton
                variant="contrast"
                size="sm"
                :class="[
                  'gap-1',
                  {
                    'from-[#b2ebf2] to-[#d1c4e9] bg-gradient-to-b color-black hover:color-[#2f2f2f]':
                      showTrimed,
                  },
                ]"
                @click="showTrimed = !showTrimed"
              >
                <span
                  :class="[
                    'mdi',
                    `mdi-chevron-up-circle${showTrimed ? '' : '-outline'}`,
                  ]"
                />
                <span class="<lg:hidden"> 切换镀层</span>
              </AkButton>
            </div>
            <div
              v-if="groupData.bindEvent.length <= 2"
              class="ml-1 inline-block"
            >
              <AkTooltip placement="left">
                <template #trigger>
                  <AkButton
                    variant="contrast"
                    size="sm"
                    :class="['gap-1']"
                    @click="goToLink(groupData.bindEvent[1])"
                  >
                    <span class="mdi mdi-flag-variant" />
                    <span class="<lg:hidden"> 前往活动</span>
                  </AkButton>
                </template>
                <b>前往活动页：</b>{{ groupData.bindEvent[0] }}
              </AkTooltip>
            </div>
            <div v-else class="ml-1 inline-block">
              <AkDropdown
                :options="eventLinkList"
                label="前往该活动的具体分期页面"
                placement="bottom-end"
                @select="(k) => goToLink(k.toString())"
              >
                <AkButton variant="contrast" size="sm" :class="['gap-1']">
                  <span class="mdi mdi-flag-variant" />
                  <span class="<lg:hidden"> 前往活动</span>
                </AkButton>
              </AkDropdown>
            </div>
          </div>
        </div>
      </template>
      <div
        v-if="groupData.deprecateType && showDeprecateBadge"
        :class="[
          'hidden <lg:block!',
          'w-100% px-2 py-0.5 color-white font-bold text-size-xs!',
          'bg-orange-5',
          '<lg:p-0',
        ]"
      >
        <span class="mdi mdi-vanish" />
        {{ deprecateText }}
      </div>
      <div class="pos-relative max-w-full flex">
        <div
          v-if="groupData.deprecateType && showDeprecateBadge"
          :class="[
            'pos-absolute <lg:hidden',
            'w-[calc(100%-1rem)] px-2 py-0.5 color-white font-bold ak-fs-sm',
            'bg-orange-5 bg-opacity-80',
          ]"
        >
          <span class="mdi mdi-vanish" />
          {{ deprecateText }}
        </div>
        <NConfigProvider
          preflight-style-disabled
          :theme="theme"
          :theme-overrides="themeOverrides"
          :locale="i18nConfig.locale"
          :date-locale="i18nConfig.dateLocale"
          class="h-fit line-height-0"
        >
          <NImage
            :src="`${TORAPPU_ENDPOINT}/assets/medal_diy/${(showTrimed && groupData.isTrim ? 'trim/' : '') + groupData.id}.png`"
            :img-props="{
              style: {
                width: '100%',
              },
            }"
            show-toolbar-tooltip
            :previewed-img-props="{
              style: {
                padding: '20px',
                background: '#2f2f2fdb',
                borderRadius: '5px',
                justifyContent: 'center',
              },
            }"
          />
        </NConfigProvider>
      </div>
      <div
        class="ak-fs-sm whitespace-pre-wrap p-1 text-center line-height-1.4em italic <lg:text-xs"
        :style="{
          background: `linear-gradient(180deg, ${groupData.color}5c, transparent)`,
        }"
        v-html="groupData.desc"
      />
      <!--独立窗口分歧-->
      <AkPanel
        v-if="!openAsDialog"
        collapsible
        :model-value="false"
        title-tag="h3"
      >
        <template #header>
          <div class="flex items-center gap-1">
            查看套组
            <AkTag size="sm" variant="outline"
              >{{ groupData.medal.length }} 枚</AkTag
            >
          </div>
        </template>
        <template #header-extra>
          <AkTag
            v-if="groupData.hasChangedInRetro"
            size="sm"
            variant="accent-soft"
            ><span class="mdi mdi-information-outline" />
            复刻时获取条件调整</AkTag
          >
        </template>
        <div class="flex flex-col gap-1">
          <div v-for="(medal, i) in medalDataList" :key="i">
            <MedalComponent
              :medal-data="medal"
              :show-deprecate-badge="showDeprecateBadge"
            />
          </div>
        </div>
      </AkPanel>
      <div v-else class="ak-panel cursor-pointer" @click="openDialog = true">
        <div class="ak-panel__head" data-no-toggle>
          <h3 class="ak-panel__title flex items-center gap-1">
            查看套组
            <AkTag size="sm" variant="outline"
              >{{ groupData.medal.length }} 枚</AkTag
            >
            <AkTag
              v-if="groupData.hasChangedInRetro"
              size="sm"
              variant="accent-soft"
              ><span class="mdi mdi-information-outline" />
              复刻时获取条件调整</AkTag
            >
          </h3>
          <span class="mdi mdi-plus-box-multiple-outline" />
        </div>
      </div>
    </AkCard>
    <!--独立窗口，用于大表内，避免大平铺-->
    <AkDialog v-model="openDialog" title="套组详情">
      <AkCard ref="dialogHost">
        <template #header>
          <div
            class="flex items-center justify-between m-0! <lg:flex-row p-2.5! <lg:p-1!"
            :style="{
              background: groupData.background || 'black',
            }"
          >
            <h3
              class="m-0 p-0 px-1 pr-2 color-white mt-0! <lg:text-size-sm <lg:p-0! <lg:px-1!"
            >
              <span :style="groupData.textStyle || { color: 'white' }">
                <span
                  v-if="groupData.customText"
                  v-html="groupData.customText"
                ></span>
                <span v-else>{{ groupData.name }}</span>
              </span>
            </h3>
            <div class="flex flex-row">
              <div v-if="groupData.isTrim">
                <AkButton
                  variant="contrast"
                  size="sm"
                  :class="[
                    'gap-1',
                    {
                      'from-[#b2ebf2] to-[#d1c4e9] bg-gradient-to-b color-black hover:color-[#2f2f2f]':
                        showTrimed,
                    },
                  ]"
                  @click="showTrimed = !showTrimed"
                >
                  <span
                    :class="[
                      'mdi',
                      `mdi-chevron-up-circle${showTrimed ? '' : '-outline'}`,
                    ]"
                  />
                  <span class="<lg:hidden"> 切换镀层</span>
                </AkButton>
              </div>
              <div
                v-if="groupData.bindEvent.length <= 2"
                class="ml-1 inline-block"
              >
                <AkTooltip placement="left">
                  <template #trigger>
                    <AkButton
                      variant="contrast"
                      size="sm"
                      :class="['gap-1']"
                      @click="goToLink(groupData.bindEvent[1])"
                    >
                      <span class="mdi mdi-flag-variant" />
                      <span class="<lg:hidden"> 前往活动</span>
                    </AkButton>
                  </template>
                  <b>前往活动页：</b>{{ groupData.bindEvent[0] }}
                </AkTooltip>
              </div>
              <div v-else class="ml-1 inline-block">
                <AkDropdown
                  :options="eventLinkList"
                  label="前往该活动的具体分期页面"
                  placement="bottom-end"
                  @select="(k) => goToLink(k.toString())"
                >
                  <AkButton variant="contrast" size="sm" :class="['gap-1']">
                    <span class="mdi mdi-flag-variant" />
                    <span class="<lg:hidden"> 前往活动</span>
                  </AkButton>
                </AkDropdown>
              </div>
            </div>
          </div>
        </template>
        <div
          v-if="groupData.deprecateType && showDeprecateBadge"
          :class="[
            'hidden <lg:block!',
            'w-100% px-2 py-0.5 color-white font-bold text-size-xs!',
            'bg-orange-5',
            '<lg:p-0',
          ]"
        >
          <span class="mdi mdi-vanish" />
          {{ deprecateText }}
        </div>
        <div class="pos-relative max-w-full flex">
          <div
            v-if="groupData.deprecateType && showDeprecateBadge"
            :class="[
              'pos-absolute <lg:hidden',
              'w-[calc(100%-1rem)] px-2 py-0.5 color-white font-bold ak-fs-sm',
              'bg-orange-5 bg-opacity-80',
            ]"
          >
            <span class="mdi mdi-vanish" />
            {{ deprecateText }}
          </div>
          <NConfigProvider
            preflight-style-disabled
            :theme="theme"
            :theme-overrides="themeOverrides"
            :locale="i18nConfig.locale"
            :date-locale="i18nConfig.dateLocale"
            class="h-fit line-height-0"
          >
            <NImage
              :src="`${TORAPPU_ENDPOINT}/assets/medal_diy/${(showTrimed && groupData.isTrim ? 'trim/' : '') + groupData.id}.png`"
              :img-props="{
                style: {
                  width: '100%',
                },
              }"
              show-toolbar-tooltip
              :previewed-img-props="{
                style: {
                  padding: '20px',
                  background: '#2f2f2fdb',
                  borderRadius: '5px',
                  justifyContent: 'center',
                },
              }"
            />
          </NConfigProvider>
        </div>
        <div
          class="ak-fs-sm whitespace-pre-wrap p-1 text-center line-height-1.4em italic <lg:text-xs"
          :style="{
            background: `linear-gradient(180deg, ${groupData.color}5c, transparent)`,
          }"
          v-html="groupData.desc"
        />
        <AkPanel :model-value="false" title-tag="h3">
          <template #header>
            <div class="flex items-center gap-1">
              共
              <AkTag size="sm" variant="outline">{{
                groupData.medal.length
              }}</AkTag>
              枚蚀刻章
            </div>
          </template>
          <template #header-extra>
            <AkTag
              v-if="groupData.hasChangedInRetro"
              size="sm"
              variant="accent-soft"
              ><span class="mdi mdi-information-outline" />
              复刻时获取条件调整</AkTag
            >
          </template>
          <div class="flex flex-col gap-1">
            <div v-for="(medal, i) in medalDataList" :key="i">
              <MedalComponent
                :medal-data="medal"
                :show-deprecate-badge="showDeprecateBadge"
              />
            </div>
          </div>
        </AkPanel>
      </AkCard>
    </AkDialog>
  </AkScope>
</template>

<style scoped>
:deep(.ak-card__body) {
  padding: 0;
}

:deep(.ak-panel__body) {
  padding: 2px;
}

:deep(.ak-menu__item) {
  font-weight: normal;
}
</style>
