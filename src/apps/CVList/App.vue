<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  reactive,
  ref,
  useId,
  useTemplateRef,
  watch,
  type ComponentPublicInstance,
} from "vue";

import {
  AkButton,
  AkEmpty,
  AkScope,
  AkSearch,
  AkSkeleton,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";
import { isClient, useElementSize, useEventListener } from "@vueuse/core";

import { isArknightsSkin } from "@/hosts/wiki/skin";
import { useHostTheme } from "@/hosts/wiki/useHostTheme";
import { useWidgetLayout } from "@/shared/composables/useWidgetLayout";

import CvGroupSection from "./CvGroupSection.vue";
import CvIndexBar from "./CvIndexBar.vue";
import {
  countNamedCvs,
  cvListQuery,
  filterTabCvs,
  groupCvs,
  indexItems,
  ModuleLoadError,
  normalizeSearchQuery,
  resolveHash,
  UNKNOWN_CV_LABEL,
} from "./data";

import type { CvSortMode, CvTab } from "./model";

const theme = useHostTheme();
const {
  data: cvData,
  error: queryError,
  status,
  isLoading,
  refetch,
} = useQuery(cvListQuery);

const baseId = useId();
const panelId = `${baseId}-panel`;
const tabDomId = (key: string) => `${baseId}-tab-${key}`;

const activeTabKey = ref("");
const sort = ref<CvSortMode>("name");
const search = ref("");
const targetHash = ref("");
const brokenAvatars = reactive(new Set<string>());

const foldedQuery = computed(() => normalizeSearchQuery(search.value));
const loading = computed(
  () => !cvData.value && (status.value !== "error" || isLoading.value),
);
const isModuleError = computed(
  () => queryError.value instanceof ModuleLoadError,
);

const root = useTemplateRef<ComponentPublicInstance>("root");
const searchBox = useTemplateRef<ComponentPublicInstance>("searchBox");
const indexBar = useTemplateRef<ComponentPublicInstance>("indexBar");
const rootEl = () => root.value?.$el as HTMLElement | undefined;
const indexBarEl = () => indexBar.value?.$el as HTMLElement | undefined;

const { width } = useWidgetLayout(root);
const narrow = computed(() => width.value < 560);
/** 跳转条一行放不下 26 个字母时排成两行 13 个 */
const letterCols = computed(() => (width.value < 660 ? 13 : 26));
const { height: indexHeight } = useElementSize(indexBar, undefined, {
  box: "border-box",
});

/** 视口顶部被吸顶的页眉和跳转条挡到哪里 */
function topEdge(): number {
  const bar = indexBarEl();
  if (bar) return bar.getBoundingClientRect().bottom;
  if (!isArknightsSkin()) return 0;
  const headerH = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(
      "--ak-header-h",
    ),
  );
  return Number.isFinite(headerH) ? headerH : 56;
}

function isRevealed(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  return rect.top >= topEdge() && rect.bottom <= window.innerHeight;
}

// 跨过窄屏分档时整份名单会重排：正看着的焦点元素被挤出视口就滚回来
watch(narrow, async () => {
  const active = document.activeElement;
  if (
    !(active instanceof HTMLElement) ||
    !active.closest(".cv-list") ||
    !rootEl()?.contains(active) ||
    !isRevealed(active)
  ) {
    return;
  }
  await nextTick();
  if (active.isConnected && !isRevealed(active)) {
    active.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
});

const tabs = computed(() => cvData.value?.tabs ?? []);
const activeTab = computed(
  () => tabs.value.find((t) => t.key === activeTabKey.value) ?? tabs.value[0],
);

const tabEntries = computed(() =>
  tabs.value.map((tab) => {
    const matched = filterTabCvs(tab, search.value);
    return {
      tab,
      matched,
      namedCount: countNamedCvs(matched),
    };
  }),
);

const activeEntry = computed(
  () =>
    tabEntries.value.find((entry) => entry.tab === activeTab.value) ??
    tabEntries.value[0],
);

const matchedCvs = computed(() => activeEntry.value?.matched ?? []);

const groups = computed(() => {
  const tab = activeTab.value;
  if (!tab || !matchedCvs.value.length) return [];
  return groupCvs(tab, matchedCvs.value, sort.value);
});

const indexBarItems = computed(() =>
  activeTab.value ? indexItems(activeTab.value, groups.value, sort.value) : [],
);
const indexByLetter = computed(
  () => !activeTab.value?.multi && sort.value === "name",
);
const indexLabel = computed(() => {
  if (activeTab.value?.multi) return "按语言跳转";
  return sort.value === "name" ? "按首字母跳转" : "按干员数跳转";
});

const currentGroup = ref(0);
/** 刚跳到的组和当时的滚动位置：靠近页底的组滚不到顶上，不记下来会标成前一组 */
let jumped: { group: number; y: number } | null = null;

const groupEls = () =>
  Array.from(rootEl()?.querySelectorAll<HTMLElement>(".cv-group") ?? []);

/** 标出现在看到哪一组：顶边已经到跳转条下沿的最后一组 */
function trackGroup() {
  const bar = indexBarEl();
  if (!bar) return;
  if (jumped && Math.abs(window.scrollY - jumped.y) <= 2) {
    currentGroup.value = jumped.group;
    return;
  }
  jumped = null;
  const line = bar.getBoundingClientRect().bottom + 1;
  const next = groupEls().findIndex(
    (el) => el.getBoundingClientRect().top > line,
  );
  currentGroup.value =
    next < 0 ? groups.value.length - 1 : Math.max(0, next - 1);
}

function jumpToGroup(group: number) {
  const el = groupEls()[group];
  if (!el) return;
  el.scrollIntoView({ behavior: "instant", block: "start" });
  el.querySelector<HTMLElement>(".cv-group__key")?.focus({
    preventScroll: true,
  });
  jumped = { group, y: window.scrollY };
  currentGroup.value = group;
}

if (isClient) {
  let frame = 0;
  useEventListener(
    window,
    "scroll",
    () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        trackGroup();
      });
    },
    { passive: true },
  );
}
watch(
  [groups, indexHeight],
  () => {
    jumped = null;
    trackGroup();
  },
  { flush: "post" },
);

const otherTabs = computed(() =>
  tabEntries.value
    .filter((entry) => entry.tab !== activeTab.value && entry.matched.length)
    .map(({ tab, namedCount }) => ({
      tab,
      label:
        namedCount > 0
          ? `${tab.name} ${namedCount} 位`
          : `${tab.name}（${UNKNOWN_CV_LABEL}）`,
    })),
);

const statusText = computed(() => {
  const entry = activeEntry.value;
  if (!entry) return "";
  if (entry.namedCount === 0 && entry.matched.length > 0) {
    return `${entry.tab.name}，${UNKNOWN_CV_LABEL}`;
  }
  return `${entry.tab.name}，${entry.namedCount} 位配音`;
});

function writeHash(hash: string) {
  if (!isClient) return;
  const next = hash || window.location.pathname + window.location.search;
  window.history.replaceState(window.history.state, "", next);
}

function writeTabHash(tab: CvTab | undefined) {
  if (!tab) return;
  writeHash(tab === tabs.value[0] ? "" : `#${tab.name}`);
}

/**
 * 目标已经整个在视口里就不动，免得点一下名字页面乱跳。
 * 名单有十几屏长，宿主给整页开了平滑滚动时也直接到位（跳转条同）
 */
function revealTarget() {
  if (!isClient) return;
  const el = rootEl()?.querySelector<HTMLElement>(".cv-row.is-target");
  if (el && !isRevealed(el)) {
    el.scrollIntoView({ behavior: "instant", block: "center" });
  }
}

function applyHash(rawHash: string, allowEmptyReset = false): boolean {
  if (!tabs.value.length) return false;
  const trimmed = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  if (!trimmed) {
    if (!allowEmptyReset) return false;
    activeTabKey.value = tabs.value[0].key;
    targetHash.value = "";
    search.value = "";
    return true;
  }
  const resolved = resolveHash(tabs.value, rawHash);
  if (!resolved) return false;
  activeTabKey.value = resolved.tab.key;
  targetHash.value = resolved.target;
  search.value = "";
  return true;
}

async function openHash() {
  if (!cvData.value) return;
  if (!applyHash(window.location.hash, true)) return;
  await nextTick();
  revealTarget();
  rootEl()
    ?.querySelector<HTMLElement>(".cv-row.is-target .cv-name > a")
    ?.focus({ preventScroll: true });
}

if (isClient) {
  useEventListener(window, "hashchange", openHash);
}

watch(
  cvData,
  async (data) => {
    if (!data?.tabs.length) return;
    if (!applyHash(isClient ? window.location.hash : "")) {
      if (!data.tabs.some((t) => t.key === activeTabKey.value)) {
        activeTabKey.value = data.tabs[0].key;
      }
    }
    if (isClient && targetHash.value) {
      await nextTick();
      revealTarget();
    }
  },
  { immediate: true },
);

onMounted(async () => {
  if (targetHash.value) {
    await nextTick();
    revealTarget();
  }
});

function selectTab(nextKey: string) {
  const tab = tabs.value.find((t) => t.key === nextKey);
  if (!tab) return;
  activeTabKey.value = tab.key;
  targetHash.value = "";
  writeTabHash(tab);
}

function onTabKeydown(event: KeyboardEvent) {
  const list = tabs.value;
  if (!list.length) return;
  const currentIndex = list.findIndex((t) => t.key === activeTab.value?.key);
  let nextIndex = -1;
  if (event.key === "ArrowRight") {
    nextIndex = (currentIndex + 1) % list.length;
  } else if (event.key === "ArrowLeft") {
    nextIndex = (currentIndex - 1 + list.length) % list.length;
  } else if (event.key === "Home") {
    nextIndex = 0;
  } else if (event.key === "End") {
    nextIndex = list.length - 1;
  } else {
    return;
  }
  event.preventDefault();
  const nextTab = list[nextIndex];
  if (!nextTab) return;
  selectTab(nextTab.key);
  const tablist = event.currentTarget as HTMLElement;
  nextTick(() => {
    tablist
      .querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [nextIndex]?.focus();
  });
}

async function switchTabFromEmpty(tabKey: string) {
  selectTab(tabKey);
  await nextTick();
  // 空状态里的按钮点完就消失了，把焦点交到当前激活的页签上
  rootEl()?.querySelector<HTMLElement>(".cv-tabs .ak-tab.is-active")?.focus();
}

function onSearchInput(value: string | undefined) {
  search.value = value ?? "";
  if (targetHash.value) {
    targetHash.value = "";
    writeTabHash(activeTab.value);
  }
}

async function clearSearch() {
  search.value = "";
  await nextTick();
  const boxEl = searchBox.value?.$el as HTMLElement | undefined;
  boxEl?.querySelector<HTMLInputElement>("input")?.focus();
}

function onAvatarError(avatar: string) {
  brokenAvatars.add(avatar);
}

function reloadPage() {
  if (isClient) window.location.reload();
}
</script>

<template>
  <AkScope
    ref="root"
    class="cv ak-not-prose"
    :class="{ 'cv--narrow': narrow }"
    :style="{
      '--cv-az': letterCols,
      '--cv-index-h': indexBarItems.length ? `${indexHeight}px` : '0px',
    }"
    :theme="theme"
    :aria-busy="loading"
    data-no-toggle
  >
    <AkEmpty
      v-if="status === 'error' && !isLoading"
      :icon="false"
      :title="isModuleError ? '配音一览脚本加载失败' : '配音一览加载失败'"
      :description="
        isModuleError
          ? '可能是网络中断或页面版本已更新，请刷新页面重试。'
          : undefined
      "
      role="alert"
    >
      <template #extra>
        <AkButton v-if="isModuleError" size="sm" @click="reloadPage">
          刷新页面
        </AkButton>
        <AkButton v-else size="sm" @click="refetch()">重新加载</AkButton>
      </template>
    </AkEmpty>
    <template v-else-if="!cvData">
      <span class="ak-sr-only" role="status">正在读取配音一览</span>
      <div class="cv-skel" aria-hidden="true">
        <span v-for="i in 16" :key="i">
          <AkSkeleton :width="72" :height="16" />
          <AkSkeleton :width="36" :height="36" />
          <AkSkeleton :width="96" :height="16" />
        </span>
      </div>
    </template>
    <template v-else-if="activeTab">
      <div class="cv-head">
        <div
          class="ak-tabs cv-tabs"
          role="tablist"
          aria-label="语言"
          @keydown="onTabKeydown"
        >
          <button
            v-for="entry in tabEntries"
            :id="tabDomId(entry.tab.key)"
            :key="entry.tab.key"
            type="button"
            role="tab"
            class="ak-tab"
            :class="{
              'is-active': entry.tab.key === activeTab.key,
              'is-none': !entry.namedCount,
            }"
            :aria-selected="entry.tab.key === activeTab.key"
            :aria-controls="panelId"
            :tabindex="entry.tab.key === activeTab.key ? 0 : -1"
            @click="selectTab(entry.tab.key)"
          >
            <span>{{ entry.tab.name }}</span>
            <span class="cv-tab__n">{{ entry.namedCount }}</span>
          </button>
        </div>
        <div class="cv-tools">
          <div class="ak-seg" role="group" aria-label="排序">
            <button
              type="button"
              :class="{ 'is-active': sort === 'name' }"
              :aria-pressed="sort === 'name'"
              @click="sort = 'name'"
            >
              按姓名
            </button>
            <button
              type="button"
              :class="{ 'is-active': sort === 'count' }"
              :aria-pressed="sort === 'count'"
              @click="sort = 'count'"
            >
              按干员数
            </button>
          </div>
          <AkSearch
            ref="searchBox"
            :model-value="search"
            class="cv-search"
            size="sm"
            label="搜索配音或干员"
            placeholder="搜索配音或干员"
            autocomplete="off"
            @update:model-value="onSearchInput"
          />
        </div>
        <span class="ak-sr-only" role="status">{{ statusText }}</span>
      </div>
      <div
        :id="panelId"
        class="cv-list"
        role="tabpanel"
        :aria-labelledby="tabDomId(activeTab.key)"
      >
        <template v-if="groups.length">
          <CvIndexBar
            v-if="indexBarItems.length"
            ref="indexBar"
            :items="indexBarItems"
            :label="indexLabel"
            :az="indexByLetter"
            :current="currentGroup"
            @jump="jumpToGroup"
          />
          <CvGroupSection
            v-for="group in groups"
            :key="group.id"
            :group="group"
            :folded-query="foldedQuery"
            :target-hash="targetHash"
            :speaks="cvData.speaks"
            :broken-avatars="brokenAvatars"
            @avatar-error="onAvatarError"
          />
        </template>
        <AkEmpty
          v-else
          :icon="false"
          :title="
            otherTabs.length
              ? `「${activeTab.name}」里没有匹配的配音`
              : '没有匹配的配音或干员'
          "
        >
          <template #extra>
            <template v-if="otherTabs.length">
              <AkButton
                v-for="item in otherTabs"
                :key="item.tab.key"
                size="sm"
                @click="switchTabFromEmpty(item.tab.key)"
              >
                {{ item.label }}
              </AkButton>
            </template>
            <AkButton v-else variant="link" @click="clearSearch">
              清空搜索
            </AkButton>
          </template>
        </AkEmpty>
      </div>
    </template>
    <AkEmpty v-else :icon="false" title="配音一览暂无可用数据" role="alert">
      <template #extra>
        <AkButton size="sm" @click="refetch()">重新加载</AkButton>
      </template>
    </AkEmpty>
  </AkScope>
</template>

<style scoped lang="scss">
.cv.ak-scope {
  --cv-row: 36px;
  // 宿主吸顶页眉的高度；--cv-top 再加上跳转条，是吸顶的组名和各处 scroll-margin 要让开的高度
  --cv-host-top: 0px;
  --cv-top: calc(var(--cv-host-top) + var(--cv-index-h, 0px));

  box-sizing: border-box;
  border: 1px solid var(--ak-border);
  background-color: var(--ak-bg-surface);

  .skin-arknights & {
    --cv-host-top: var(--ak-header-h);
  }

  :deep(*),
  :deep(*::before),
  :deep(*::after) {
    box-sizing: border-box;
  }

  :deep(.ak-empty) {
    border: 0;
    padding-block: var(--ak-space-8);
    font-size: var(--ak-fs-sm);
  }

  :deep(.ak-empty > .ak-fs-xs) {
    font-size: inherit;
  }

  :deep(.ak-empty > .ak-mt-2) {
    margin-top: 0;
  }
}

@media print {
  .cv.ak-scope {
    --ak-fg: #000;
    --ak-fg-secondary: #333;
    --ak-fg-muted: #555;
    --ak-bg-surface: #fff;
    --ak-bg-surface-2: #f5f5f5;
    --ak-bg-hover: transparent;
    --ak-border: #d2d2d2;
    --ak-border-subtle: #e8eaeb;
    --ak-border-strong: #999;
    --ak-link: #005b85;
    --ak-accent: #005b85;
    --ak-mark-bg: #e6f4fb;
  }

  .cv-tools {
    display: none;
  }
}

// 抬头：语言页签（带配音人数）· 排序 · 搜索；页签上的人数跟着搜索变。
.cv-head {
  display: flex;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--ak-border);
  background: var(--ak-bg-surface-2);
}

.cv-tabs {
  flex: 1 0 auto;
  max-width: 100%;
  gap: 0;
  border-bottom: 0;

  > .ak-tab {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    margin: 0;
    padding: 3px var(--ak-space-3) 0;
    font-size: var(--ak-fs-xs);
    line-height: 1.3;

    &.is-active {
      background: var(--ak-bg-surface);
    }

    &:focus-visible {
      outline: 2px solid var(--ak-focus);
      outline-offset: -2px;
    }
  }
}

.cv-tab__n {
  color: var(--ak-fg);
  font: 700 var(--ak-fs-sm) / 1.2 var(--ak-font-body);
  font-variant-numeric: tabular-nums;

  .cv-tabs > .is-active > & {
    color: inherit;
  }

  .cv-tabs > .is-none:not(.is-active) > & {
    color: var(--ak-fg-subtle);
  }
}

.cv-tools {
  display: flex;
  flex: 0 1 360px;
  align-items: center;
  gap: var(--ak-space-2);
  min-width: 0;
  margin-left: auto;
  padding: 5px var(--ak-space-2);

  > .ak-seg {
    flex: none;
    background: var(--ak-bg-surface);
  }
}

.cv-search.ak-search {
  flex: 1 1 0;
  min-width: 0;
}

.cv--narrow {
  .cv-tabs {
    display: grid;
    flex: 1 1 100%;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);

    > .ak-tab {
      flex-direction: column;
      justify-content: center;
      gap: 0;
      min-height: 44px;
      padding: 5px 2px 2px;
    }
  }

  .cv-tools {
    flex: 1 1 100%;
    border-top: 1px solid var(--ak-border);
    background: var(--ak-bg-surface);
  }
}

// 状态：加载中占住同样的格局。
.cv-skel {
  display: grid;
  gap: 9px;
  padding: var(--ak-space-1) var(--ak-space-3);

  > span {
    display: grid;
    grid-template-columns: 148px var(--cv-row) minmax(0, 1fr);
    align-items: center;
    column-gap: var(--ak-space-3);
  }

  .cv--narrow & {
    padding-inline: var(--ak-space-2);

    > span {
      grid-template-columns: 72px var(--cv-row) minmax(0, 1fr);
      column-gap: var(--ak-space-2);
    }
  }
}
</style>
