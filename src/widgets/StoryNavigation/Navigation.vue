<script setup lang="ts">
import {
  computed,
  h,
  nextTick,
  ref,
  useId,
  useTemplateRef,
  watch,
  onMounted,
} from "vue";

import { AkButton, AkIcon } from "@mooncellwiki/prts-design-vue";
import { useMediaQuery } from "@vueuse/core";

import { categories, type Category, type Chapter } from "./source";

const props = defineProps<{ chapters: Chapter[]; page: string }>();
const id = useId();
const mobile = useMediaQuery("(max-width: 767px)");
const rail = useTemplateRef<HTMLElement>("rail");
const pane = useTemplateRef<HTMLElement>("pane");
const search = useTemplateRef<HTMLInputElement>("search");
const category = ref<Category>("all");
const input = ref("");
const query = computed(() => input.value.trim().toLowerCase());

const current =
  props.chapters.find((chapter) =>
    chapter.items.some((item) =>
      item.parts.some((part) => part.page === props.page),
    ),
  ) ?? props.chapters[0];
const selectedId = ref(current.id);

// 章名、代号或分类命中时保留整章。只命中关卡时，仍把它的各个分支放在一起。
const results = computed(() => {
  const q = query.value;
  const matches = (value: string) => value.toLowerCase().includes(q);
  return props.chapters.flatMap((chapter) => {
    if (category.value !== "all" && category.value !== chapter.category)
      return [];
    if (
      !q ||
      [chapter.name, chapter.code, categories[chapter.category]].some(matches)
    )
      return [chapter];
    const items = chapter.items.filter(
      (item) =>
        matches(`${item.code} ${item.name}`) ||
        item.parts.some((part) => matches(part.label) || matches(part.page)),
    );
    return items.length ? [{ ...chapter, items }] : [];
  });
});

watch(results, (list) => {
  if (list.length && !list.some((chapter) => chapter.id === selectedId.value))
    selectedId.value = list[0].id;
});
const selected = computed(() =>
  results.value.find((chapter) => chapter.id === selectedId.value),
);
const rows = computed(() =>
  selected.value?.items.map((item) => {
    const first = item.parts[0];
    const single = item.parts.length === 1 && first.label === "剧情";
    const active = item.parts.some((part) => part.page === props.page);
    return {
      ...item,
      single,
      active,
      link: single && !active ? first.page : undefined,
    };
  }),
);

function Highlight({ text }: { text: string }) {
  const q = query.value;
  const start = text.toLowerCase().indexOf(q);
  if (!q || start < 0) return text;
  const end = start + q.length;
  return [
    text.slice(0, start),
    h("mark", text.slice(start, end)),
    text.slice(end),
  ];
}

function pageHref(page: string) {
  return `/w/${encodeURIComponent(page.replaceAll(" ", "_")).replaceAll("%2F", "/")}`;
}

function activeTab() {
  return rail.value?.querySelector<HTMLElement>('[aria-selected="true"]');
}

// 只滚动导航内部，避免挂载时把上面的剧情播放器滚出视口。
function positionSelection() {
  if (!selected.value || !rail.value || !pane.value) return;
  const tab = activeTab();
  if (!tab) return;
  if (mobile.value) {
    rail.value.scrollLeft = tab.offsetLeft;
  } else {
    const { scrollTop, clientHeight } = rail.value;
    if (
      tab.offsetTop < scrollTop ||
      tab.offsetTop + tab.offsetHeight > scrollTop + clientHeight
    ) {
      rail.value.scrollTop = tab.offsetTop;
    }
    const row = pane.value.querySelector<HTMLElement>(".is-current");
    pane.value.scrollTop = row
      ? Math.max(0, row.offsetTop + row.offsetHeight - pane.value.clientHeight)
      : 0;
  }
}
onMounted(positionSelection);
watch([results, selectedId, mobile], positionSelection, { flush: "post" });

async function select(id: string) {
  selectedId.value = id;
  await nextTick();
  activeTab()?.focus({ preventScroll: true });
}

function onKey(event: KeyboardEvent, index: number) {
  const list = results.value;
  switch (event.key) {
    case "Home":
      index = 0;
      break;
    case "End":
      index = list.length - 1;
      break;
    case mobile.value ? "ArrowRight" : "ArrowDown":
      index = (index + 1) % list.length;
      break;
    case mobile.value ? "ArrowLeft" : "ArrowUp":
      index = (index + list.length - 1) % list.length;
      break;
    default:
      return;
  }
  event.preventDefault();
  select(list[index].id);
}

function clearSearch() {
  input.value = "";
  search.value?.focus();
}

function locate() {
  input.value = "";
  category.value = "all";
  select(current.id);
}
</script>

<template>
  <nav class="sn ak-panel" aria-label="剧情导航">
    <div class="sn-head ak-panel__head">
      <div class="sn-cats" role="region" aria-label="剧情分类">
        <div class="ak-seg">
          <button
            v-for="(label, key) in categories"
            :key="key"
            type="button"
            :aria-pressed="category === key"
            :class="{ 'is-active': category === key }"
            @click="category = key"
          >
            {{ label }}
          </button>
        </div>
      </div>
      <div class="ak-search sn-search">
        <AkIcon name="search" class="ak-search__icon" />
        <input
          ref="search"
          v-model="input"
          type="text"
          class="ak-input ak-input--sm"
          placeholder="章节或关卡"
          aria-label="筛选章节或关卡"
          autocomplete="off"
        />
        <button
          v-if="input"
          type="button"
          class="sn-search__clear"
          aria-label="清空筛选"
          @click="clearSearch"
        >
          ✕
        </button>
      </div>
    </div>

    <div v-if="selected" class="sn-grid">
      <div
        ref="rail"
        class="sn-rail"
        role="tablist"
        aria-label="章节列表"
        :aria-orientation="mobile ? 'horizontal' : 'vertical'"
      >
        <button
          v-for="(chapter, index) in results"
          :id="`${id}-${chapter.id}`"
          :key="chapter.id"
          type="button"
          class="sn-chap"
          role="tab"
          :aria-controls="id"
          :aria-selected="chapter === selected"
          :tabindex="chapter === selected ? 0 : -1"
          @click="select(chapter.id)"
          @keydown="onKey($event, index)"
        >
          <span class="sn-chap__meta">
            <span v-if="chapter.code" class="sn-code"
              ><Highlight :text="chapter.code"
            /></span>
            <span><Highlight :text="categories[chapter.category]" /></span>
          </span>
          <span><Highlight :text="chapter.name" /></span>
        </button>
      </div>
      <div
        :id="id"
        ref="pane"
        class="sn-pane"
        role="tabpanel"
        :aria-labelledby="`${id}-${selected.id}`"
        aria-live="polite"
      >
        <component
          :is="row.link ? 'a' : 'div'"
          v-for="row in rows"
          :key="row.parts[0].page"
          class="sn-ep"
          :class="{ 'is-current ak-corner': row.active }"
          :aria-current="row.single && row.active ? 'page' : undefined"
          v-bind="
            row.link
              ? { href: pageHref(row.link), target: '_blank', rel: 'noopener' }
              : {}
          "
        >
          <span class="sn-ep__info">
            <span v-if="row.code" class="sn-code"
              ><Highlight :text="row.code"
            /></span>
            <span><Highlight :text="row.name" /></span>
          </span>
          <AkIcon v-if="row.link" class="ak-btn__icon" name="chevron-right" />
          <div v-else-if="!row.single" class="sn-ep__parts">
            <template v-for="part in row.parts" :key="part.page">
              <span
                v-if="part.page === page"
                class="ak-btn ak-btn--xs ak-btn--contrast"
                aria-current="page"
                >{{ part.label }}</span
              >
              <a
                v-else
                class="ak-btn ak-btn--xs ak-btn--link"
                :href="pageHref(part.page)"
                target="_blank"
                rel="noopener"
                :aria-label="`${row.code} ${row.name} ${part.label}`.trim()"
                >{{ part.label }}</a
              >
            </template>
          </div>
        </component>
      </div>
    </div>
    <div v-else class="sn-empty" role="status">
      未找到匹配的剧情
      <AkButton variant="ghost" size="sm" @click="locate">回到当前</AkButton>
    </div>
  </nav>
</template>

<style scoped>
.sn {
  container-type: inline-size;
}
.sn *,
.sn *::before,
.sn *::after {
  box-sizing: border-box;
}
.sn-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(160px, 220px);
  gap: var(--ak-space-2) var(--ak-space-3);
  padding-block: var(--ak-space-2);
}
.sn :deep(mark) {
  background: var(--ak-mark-bg);
  color: inherit;
}

/* 分类分段条：极窄容器或大字号下允许框内横滚 */
.sn-cats {
  display: block;
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
.sn-cats::-webkit-scrollbar {
  display: none;
}
.sn-cats .ak-seg {
  max-width: none;
  width: max-content;
  background: var(--ak-bg-surface);
}
@container (max-width: 860px) {
  .sn-head {
    grid-template-columns: minmax(0, 1fr) 170px;
  }
  .sn-cats .ak-seg > button {
    padding-inline: 6px;
  }
}
@container (max-width: 670px) {
  .sn-head {
    grid-template-columns: minmax(0, 1fr);
  }
  .sn-cats .ak-seg {
    display: flex;
    width: 100%;
  }
  .sn-cats .ak-seg > button {
    flex: 1 0 auto;
  }
}
@container (max-width: 520px) {
  .sn-cats .ak-seg {
    display: grid;
    grid-template-columns: repeat(4, minmax(max-content, 1fr));
    width: 100%;
    min-width: min-content;
  }
  .sn-cats .ak-seg > button {
    height: 36px;
    padding: 0 var(--ak-space-1);
  }
  .sn-cats .ak-seg > button:nth-child(5) {
    border-left: 0;
  }
  .sn-cats .ak-seg > button:nth-child(n + 5) {
    border-top: 1px solid var(--ak-border);
  }
}

/* 搜索框 */
.sn-search {
  min-width: 0;
}
.sn-search .ak-input:not(:placeholder-shown) {
  padding-right: 28px;
}
@container (max-width: 340px) {
  .sn-head {
    padding-inline: var(--ak-space-2);
  }
}
.sn-search__clear {
  all: unset;
  box-sizing: border-box;
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  cursor: pointer;
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-xs);
}
.sn-search__clear:hover {
  color: var(--ak-fg);
  background: var(--ak-bg-hover);
}
.sn-search__clear:focus-visible {
  outline: 2px solid var(--ak-focus);
  outline-offset: -2px;
}

/* 章节与关卡 */
.sn-grid {
  display: grid;
  grid-template-columns: minmax(212px, 25%) minmax(0, 1fr);
}
.sn-rail,
.sn-pane {
  position: relative;
  height: 504px;
  overflow-y: auto;
  scrollbar-color: var(--ak-scrollbar) transparent;
  scrollbar-width: thin;
}
.sn-rail {
  background: var(--ak-bg-surface-2);
  border-right: 1px solid var(--ak-border);
}
.sn-chap {
  all: unset;
  box-sizing: border-box;
  width: 100%;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: var(--ak-space-2) var(--ak-space-3);
  border-bottom: 1px solid var(--ak-border-subtle);
  border-left: 3px solid transparent;
  font-size: var(--ak-fs-sm);
  line-height: 1.4;
  color: var(--ak-fg-secondary);
}
.sn-chap__meta {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: var(--ak-fs-xs);
  font-weight: 400;
  color: var(--ak-fg-muted);
}
.sn-chap:hover {
  background: var(--ak-bg-hover);
  color: var(--ak-fg);
}
.sn-chap:focus-visible,
.sn-ep:focus-visible {
  outline: 2px solid var(--ak-focus);
  outline-offset: -2px;
}
.sn-chap[aria-selected="true"] {
  background: var(--ak-bg-surface);
  border-left-color: var(--ak-accent);
  font-weight: 700;
  color: var(--ak-fg);
}
.sn-code {
  flex: none;
  font-family: var(--ak-font-label);
  font-variant-numeric: tabular-nums;
  font-size: var(--ak-fs-xs);
  font-weight: 700;
  letter-spacing: 0.03em;
  color: var(--ak-fg-muted);
}
.sn-chap[aria-selected="true"] .sn-code,
.sn-ep.is-current .sn-code {
  color: var(--ak-accent);
}

.sn-ep {
  display: flex;
  align-items: center;
  border-radius: 0; /* Minerva 给正文链接加了 2px 圆角 */
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0 var(--ak-space-2);
  min-height: 42px;
  padding: 3px var(--ak-space-4);
  font-size: var(--ak-fs-sm);
  line-height: 1.4;
  font-weight: 600;
}
.sn-ep + .sn-ep {
  border-top: 1px solid var(--ak-border-subtle);
}
.sn-ep:hover {
  background: var(--ak-bg-hover);
}
.sn-ep.is-current {
  background: var(--ak-accent-subtle);
  font-weight: 800;
}
.sn-ep__info {
  display: flex;
  align-items: baseline;
  flex: 1 1 120px;
  min-width: 0;
  gap: var(--ak-space-2);
  overflow-wrap: anywhere;
}
.sn-ep .sn-code {
  width: 5.5em;
}
.sn-ep__parts {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  margin-left: auto;
}
.sn-ep__parts > * + *::before {
  content: "";
  position: absolute;
  left: 0;
  height: 1em;
  border-left: 1px solid var(--ak-border);
}
.sn-ep__parts .ak-btn--link {
  min-height: 34px;
  padding: 0 var(--ak-space-3);
}
a.sn-ep,
a.sn-ep:visited {
  color: var(--ak-link);
  text-decoration: none;
}
a.sn-ep:hover .sn-ep__info {
  text-decoration: underline;
}

.sn-empty {
  display: grid;
  justify-items: center;
  align-content: center;
  min-height: 180px;
  color: var(--ak-fg-muted);
}

/* 手机端切成横向章节条，关卡随页面滚动 */
@media (max-width: 767px) {
  .sn-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .sn-rail {
    display: flex;
    height: auto;
    overflow-x: auto;
    overflow-y: hidden;
    border-right: 0;
    border-bottom: 1px solid var(--ak-border);
    scroll-snap-type: x proximity;
  }
  .sn-chap {
    flex: none;
    width: auto;
    border: 0;
    border-top: 3px solid transparent;
    scroll-snap-align: start;
  }
  .sn-chap[aria-selected="true"] {
    border-top-color: var(--ak-accent);
  }
  .sn-pane {
    height: auto;
    overflow: visible;
  }
  .sn-ep {
    min-height: 44px;
    padding-inline: var(--ak-space-3);
  }
  .sn-ep .sn-code {
    min-width: 4.5em;
    width: max-content;
  }
  .sn-ep__parts .ak-btn--link {
    min-height: 38px;
    padding-inline: var(--ak-space-2);
  }
  @container (max-width: 340px) {
    .sn-ep {
      padding-inline: var(--ak-space-2);
      column-gap: var(--ak-space-1);
    }
    .sn-ep__parts .ak-btn--link {
      padding-inline: 6px;
    }
  }
}
</style>
