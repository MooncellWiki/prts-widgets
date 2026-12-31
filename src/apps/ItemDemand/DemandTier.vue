<script setup lang="ts">
import { computed, nextTick, useId, useTemplateRef, watch } from "vue";

import { isClient } from "@vueuse/core";

import DemandOperator from "./DemandOperator.vue";
import DemandParts from "./DemandParts.vue";
import { describeDemand, type DemandUse, type Tier } from "./data";

// 一档超过 60 人才收（三列的手机上约一屏），先露三整行；按人数定，转屏时不会一会儿收一会儿不收。
const FOLD_THRESHOLD = 60;
const PEEK_ROWS = 3;

const props = defineProps<{
  tier: Tier;
  use: DemandUse;
  columns: number;
  keyword: string;
  open: boolean;
}>();

const emit = defineEmits<{
  "update:open": [open: boolean];
}>();

const restId = useId();
const section = useTemplateRef<HTMLElement>("section");
const restList = useTemplateRef<HTMLUListElement>("restList");
const moreButton = useTemplateRef<HTMLButtonElement>("moreButton");
// 支持 hidden="until-found" 时 Ctrl+F 仍能命中收起的干员；不支持的浏览器退回普通 hidden。
const hiddenValue =
  isClient && document.body && "onbeforematch" in document.body
    ? "until-found"
    : "";

const rows = computed(() =>
  props.tier.operators.map((operator) => ({
    operator,
    parts: describeDemand(operator, props.use),
  })),
);
// 技巧概要这类道具一档几十上百人用法全一样，只在档首写一遍。
const common = computed(() => {
  if (rows.value.length <= props.columns) return;
  const [first, ...rest] = rows.value.map(({ parts }) => parts);
  const key = JSON.stringify(first);
  return first.length && rest.every((parts) => JSON.stringify(parts) === key)
    ? first
    : undefined;
});

const peek = computed(() => props.columns * PEEK_ROWS);
// 搜索时不收：名单已经按名字缩小了，再藏一截只会让人以为没找到。
const foldable = computed(
  () =>
    !props.keyword &&
    rows.value.length > FOLD_THRESHOLD &&
    rows.value.length > peek.value,
);
const visibleRows = computed(() =>
  foldable.value ? rows.value.slice(0, peek.value) : rows.value,
);
const restRows = computed(() =>
  foldable.value ? rows.value.slice(peek.value) : [],
);

function isInViewport(el: HTMLElement) {
  const rect = el.getBoundingClientRect();
  return rect.bottom > 0 && rect.top < window.innerHeight;
}

// 列数变化导致干员在两个列表间移动时，避免当前焦点落回 body 或滑出视口。
watch([peek, foldable], async () => {
  if (!isClient) return;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !section.value?.contains(active))
    return;
  const charId = active.dataset.charId;
  if (!charId) return;
  const visibleBefore = isInViewport(active);
  await nextTick();
  const el = section.value;
  const after = document.activeElement;
  if (
    !el ||
    (after && after !== document.body && after !== document.documentElement)
  )
    return;
  const target = Array.from(
    el.querySelectorAll<HTMLElement>("a.demand-op[data-char-id]"),
  ).find((link) => link.dataset.charId === charId);
  const restored =
    target && !target.closest("[hidden]") ? target : moreButton.value;
  if (!restored) return;
  restored.focus({ preventScroll: true });
  if (!visibleBefore) return;
  const cs = getComputedStyle(restored);
  const topLimit = Number.parseFloat(cs.scrollMarginTop) || 0;
  const bottomLimit =
    window.innerHeight - (Number.parseFloat(cs.scrollMarginBottom) || 0);
  const rect = restored.getBoundingClientRect();
  if (rect.top < topLimit || rect.bottom > bottomLimit)
    restored.scrollIntoView({ block: "nearest", inline: "nearest" });
});

let keyboardActivate = false;
function onMoreKeydown(event: KeyboardEvent) {
  keyboardActivate = event.key === "Enter" || event.key === " ";
}

async function toggle() {
  const next = !props.open;
  const fromKeyboard = keyboardActivate;
  keyboardActivate = false;
  const el = section.value;
  // 在 DOM 收缩前判断是否需要回滚，避免 Firefox 滚动锚定改写档首位置。
  const shouldScrollBack =
    !next &&
    el != null &&
    el.getBoundingClientRect().top <
      (Number.parseFloat(getComputedStyle(el).scrollMarginTop) || 0);
  emit("update:open", next);
  await nextTick();
  if (next) {
    // 键盘展开时把焦点交给第一名新增干员，避免下一次 Tab 跳过整段刚展开的名单。
    if (props.open && fromKeyboard)
      restList.value?.querySelector<HTMLElement>("a.demand-op[href]")?.focus();
    return;
  }
  if (!props.open && section.value && shouldScrollBack)
    section.value.scrollIntoView({ block: "start" });
}
</script>

<template>
  <section
    ref="section"
    class="demand-tier"
    :aria-label="`每人 ${tier.count} 个，${rows.length} 名干员`"
  >
    <div class="demand-tier__head" aria-hidden="true">
      <span class="demand-tier__count"
        ><small>×</small>{{ tier.count.toLocaleString("zh-CN") }}</span
      >
      <span class="demand-tier__size">{{ rows.length }} 名</span>
    </div>
    <div class="demand-tier__body">
      <p v-if="common" class="demand-tier__common">
        <DemandParts :parts="common" />
      </p>
      <ul class="demand-tier__list">
        <li v-for="{ operator, parts } in visibleRows" :key="operator.charId">
          <DemandOperator
            :operator="operator"
            :parts="common ? [] : parts"
            :keyword="keyword"
          />
        </li>
      </ul>
      <ul
        v-if="foldable"
        :id="restId"
        ref="restList"
        class="demand-tier__list"
        :hidden.attr="open ? undefined : hiddenValue"
        @beforematch="emit('update:open', true)"
      >
        <li v-for="{ operator, parts } in restRows" :key="operator.charId">
          <DemandOperator
            :operator="operator"
            :parts="common ? [] : parts"
            :keyword="keyword"
          />
        </li>
      </ul>
      <button
        v-if="foldable"
        ref="moreButton"
        type="button"
        class="demand-tier__more"
        :aria-expanded="open"
        :aria-controls="restId"
        @pointerdown="keyboardActivate = false"
        @mousedown="keyboardActivate = false"
        @keydown="onMoreKeydown"
        @blur="keyboardActivate = false"
        @click="toggle"
      >
        {{ open ? "收起" : `展开其余 ${restRows.length} 名` }}
      </button>
    </div>
  </section>
</template>

<style scoped lang="scss">
.demand-tier {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  scroll-margin-top: 0;

  .skin-arknights & {
    scroll-margin-top: var(--ak-header-h);
  }

  + .demand-tier {
    border-top: 1px solid var(--ak-border-subtle);
  }
}

// 往下翻长档时，用量一直看得见。
.demand-tier__head {
  position: sticky;
  top: 0;
  align-self: start;
  padding: 9px 0 9px var(--ak-space-3);
  line-height: 1.2;

  .skin-arknights & {
    top: var(--ak-header-h);
  }
}

// 成列比较的数用正文字体 + 等宽数字，不用 Bender。
.demand-tier__count {
  display: block;
  font: 700 var(--ak-fs-body-lg) / 1.1 var(--ak-font-body);
  font-variant-numeric: tabular-nums;

  > small {
    margin-right: 1px;
    color: var(--ak-fg-muted);
    font-size: 0.7em;
    font-weight: 400;
  }
}

.demand-tier__size {
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-xs);
}

.demand-tier__body {
  min-width: 0;
  padding: 2px 2px 2px 0;
}

p.demand-tier__common {
  display: flex;
  flex-wrap: wrap;
  column-gap: 0.7em;
  margin: 0;
  padding: var(--ak-space-1) 6px 1px;
  color: var(--ak-fg-secondary);
  font-size: var(--ak-fs-xs);
  line-height: 1.4;
}

.demand-tier__list {
  display: grid;
  grid-template-columns: repeat(var(--demand-columns), minmax(0, 1fr));
  margin: 0;
  padding: 0;
  list-style: none;

  // 只匹配普通 hidden=""；hidden="until-found" 走 UA 的 content-visibility: hidden，Ctrl+F 才能命中。
  &[hidden=""] {
    display: none;
  }

  > li {
    margin: 0;
  }
}

// 长档收起：先露三整行，+ / − 记号同章节折叠；展开后吸在视口底部，不用翻到底才能收起。
.demand-tier__more {
  all: unset;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: var(--ak-space-2);
  width: 100%;
  min-height: 36px;
  padding: 0 6px;
  color: var(--ak-link);
  background: var(--ak-bg-surface);
  font-size: var(--ak-fs-xs);
  font-weight: 600;
  cursor: pointer;

  &::before {
    content: "";
    flex: none;
    width: 10px;
    height: 10px;
    background:
      linear-gradient(currentColor, currentColor) center / 100% 2px no-repeat,
      linear-gradient(currentColor, currentColor) center / 2px 100% no-repeat;
  }

  &[aria-expanded="true"] {
    position: sticky;
    bottom: 0;
    border-top: 1px solid var(--ak-border-subtle);

    &::before {
      background-size:
        100% 2px,
        2px 0;
    }
  }

  &:hover {
    background: var(--ak-bg-surface-2);
    text-decoration: underline;
  }

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: -2px;
  }
}

@media (forced-colors: active) {
  .demand-tier__more::before {
    forced-color-adjust: none;
    color: ButtonText;
  }
}

@media print {
  .demand-tier__head {
    position: static;
  }

  .demand-tier__list {
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  }

  .demand-tier__list[hidden] {
    display: grid;
    content-visibility: visible;
  }

  .demand-tier__more {
    display: none;
  }
}

// 窄：用量改成一条横的档首，名单用满整宽。
.demand--narrow {
  .demand-tier {
    grid-template-columns: minmax(0, 1fr);
  }

  .demand-tier__head {
    z-index: 1;
    display: flex;
    align-items: baseline;
    gap: var(--ak-space-2);
    padding: 3px var(--ak-space-2);
    background: var(--ak-bg-surface-2);
  }

  .demand-tier__count {
    font-size: var(--ak-fs-body);
  }

  .demand-tier__body {
    padding: 2px 0;
  }

  .demand-tier__more {
    min-height: 44px;
    padding: 0 var(--ak-space-2);
  }
}

.demand--three-up .demand-tier__body {
  padding-right: 2px;
}
</style>
