<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  useId,
  useTemplateRef,
  type ComponentPublicInstance,
} from "vue";

import {
  AkAvatar,
  AkButton,
  AkEmpty,
  AkIcon,
  AkRarity,
  AkSearch,
  AkSelect,
  type Rarity,
} from "@mooncellwiki/prts-design-vue";
import { isClient } from "@vueuse/core";
import { VueDraggable, type SortableEvent } from "vue-draggable-plus";

import {
  charAvatar,
  charAvatarFallback,
  professionBadge,
  professionLine,
} from "../model/getUrl";
import {
  DEFAULT_SORT_KEY,
  ELITE_LABELS,
  formatGainDate,
  isProfessionKey,
  isValidGainTime,
  PROFESSION_LABELS,
  PROFESSIONS,
  RARITY_OPTIONS,
  SORT_OPTIONS,
  STAR_LABELS,
} from "../model/option";

import type { Char, CharInfo, ProfessionKey, SortKey } from "../model/types";

const props = withDefaults(
  defineProps<{
    chars: Char[];
    charData: Record<string, Char>;
    charInfoMap: Record<string, CharInfo>;
    selected: string[];
    liveMessage: string;
    disabled?: boolean;
  }>(),
  { disabled: false },
);

const emit = defineEmits<{
  toggle: [charId: string];
  move: [payload: { charId: string; toIndex: number }];
  reorder: [nextSelected: string[]];
  clear: [];
  announce: [message: string];
}>();

const selectedModel = computed({
  get: () => props.selected,
  set: (next: string[]) => emit("reorder", next),
});

const id = useId();
const keysId = `${id}-keys`;

const trayListRef = useTemplateRef<ComponentPublicInstance>("trayListRef");
const searchRef = useTemplateRef<ComponentPublicInstance>("searchRef");

const prof = ref<"" | ProfessionKey>("");
const rarity = ref<string>("");
const sortKey = ref<SortKey>(DEFAULT_SORT_KEY);
const desc = ref(true);
const search = ref("");

const prefersReducedMotion = computed(
  () =>
    isClient &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
);

function setDocDragging(active: boolean) {
  if (isClient) {
    document.documentElement.classList.toggle("as-is-dragging", active);
  }
}

onBeforeUnmount(() => {
  setDocDragging(false);
});

const pickedOrder = computed(() => {
  const map = new Map<string, number>();
  props.selected.forEach((charId, idx) => map.set(charId, idx + 1));
  return map;
});

const keyword = computed(() => search.value.trim().toLowerCase());

const filteredChars = computed(() => {
  const q = keyword.value;
  const sign = desc.value ? -1 : 1;
  const by = (a: Char, b: Char) =>
    sortKey.value === "level"
      ? a.evolvePhase - b.evolvePhase || a.level - b.level
      : a[sortKey.value] - b[sortKey.value];

  return props.chars
    .filter((c) => {
      const info = props.charInfoMap[c.charId];
      if (!info) return false;
      if (prof.value && info.profession !== prof.value) return false;
      if (rarity.value !== "") {
        if (rarity.value === "0") {
          if (info.rarity >= 3) return false;
        } else if (info.rarity !== Number(rarity.value)) {
          return false;
        }
      }
      if (q && !info.name.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => {
      const ra = props.charInfoMap[a.charId]?.rarity ?? 0;
      const rb = props.charInfoMap[b.charId]?.rarity ?? 0;
      if (sortKey.value === "gainTime") {
        const va = isValidGainTime(a.gainTime);
        const vb = isValidGainTime(b.gainTime);
        if (va !== vb) return va ? -1 : 1;
        if (!va && !vb) return sign * (ra - rb);
      }
      return sign * (by(a, b) || ra - rb);
    });
});

function nameOf(charId: string) {
  return props.charInfoMap[charId]?.name ?? charId;
}

function asRarity(rarityZeroBased: number): Rarity {
  const clamped = Math.min(6, Math.max(1, rarityZeroBased + 1));
  return clamped as Rarity;
}

function splitMatch(name: string) {
  const q = keyword.value;
  const at = q ? name.toLowerCase().indexOf(q) : -1;
  if (at < 0) return { before: name, hit: "", after: "" };
  return {
    before: name.slice(0, at),
    hit: name.slice(at, at + q.length),
    after: name.slice(at + q.length),
  };
}

function professionLabel(pro: string) {
  return isProfessionKey(pro) ? PROFESSION_LABELS[pro] : "";
}

function formatReading(c: Char) {
  switch (sortKey.value) {
    case "level":
      return `${ELITE_LABELS[c.evolvePhase] ?? "精零"} ${c.level} 级`;
    case "gainTime":
      return formatGainDate(c.gainTime);
    case "potentialRank":
      return `潜能 ${c.potentialRank + 1}`;
    case "favorPercent":
      return `信赖 ${c.favorPercent}%`;
  }
}

function trayEl(): HTMLElement | null {
  return (trayListRef.value?.$el as HTMLElement | undefined) ?? null;
}

function focusSearch() {
  const root = searchRef.value?.$el as HTMLElement | undefined;
  root?.querySelector<HTMLInputElement>("input")?.focus();
}

function toggleChar(charId: string) {
  if (props.disabled) return;
  const adding = !props.selected.includes(charId);
  emit("toggle", charId);
  if (adding) {
    nextTick(() => {
      const el = trayEl();
      if (el) el.scrollLeft = el.scrollWidth;
    });
  }
}

function onTrayKeydown(e: KeyboardEvent, charId: string, index: number) {
  if (props.disabled) return;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    const nextIdx = index + (e.key === "ArrowLeft" ? -1 : 1);
    if (nextIdx >= 0 && nextIdx < props.selected.length) {
      emit("move", { charId, toIndex: nextIdx });
      nextTick(() => {
        const buttons =
          trayEl()?.querySelectorAll<HTMLButtonElement>(".as-tray__op");
        const target = buttons?.[nextIdx];
        if (target) {
          target.focus();
          target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        }
      });
    }
  } else if (e.key === "Delete" || e.key === "Backspace") {
    e.preventDefault();
    emit("toggle", charId);
    nextTick(() => {
      const buttons =
        trayEl()?.querySelectorAll<HTMLButtonElement>(".as-tray__op");
      const target =
        buttons?.[Math.min(index, (buttons?.length ?? 0) - 1)] ?? null;
      if (target) {
        target.focus();
        target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      } else {
        focusSearch();
      }
    });
  }
}

function onTrayDragStart() {
  setDocDragging(true);
}

function onTrayDragEnd(event: SortableEvent) {
  setDocDragging(false);
  const { oldIndex, newIndex } = event;
  const draggedId = (event.item as HTMLElement | undefined)?.dataset.id;
  if (
    typeof oldIndex === "number" &&
    typeof newIndex === "number" &&
    oldIndex !== newIndex
  ) {
    nextTick(() => {
      const charId = draggedId ?? props.selected[newIndex];
      if (charId)
        emit("announce", `${nameOf(charId)}移到第 ${newIndex + 1} 位`);
    });
  }
}

function clearAll() {
  if (props.disabled) return;
  emit("clear");
}

function resetFilters() {
  prof.value = "";
  rarity.value = "";
  search.value = "";
  nextTick(focusSearch);
}

const trayHint = computed(() => {
  if (props.selected.length > 1) return "拖动调整顺序";
  if (props.selected.length === 1) return "";
  return "点下面的干员，加进横幅";
});
</script>

<template>
  <section class="as-pick" aria-label="选择干员">
    <div class="as-tray" :class="{ 'is-empty': !selected.length }">
      <span class="as-tray__n">已选 {{ selected.length }}</span>
      <VueDraggable
        ref="trayListRef"
        v-model="selectedModel"
        tag="ol"
        class="as-tray__list"
        aria-label="已选干员，按横幅上的顺序"
        :disabled="disabled"
        :animation="prefersReducedMotion ? 0 : 200"
        :delay="250"
        :delay-on-touch-only="true"
        :touch-start-threshold="4"
        ghost-class="is-drag"
        filter=".as-tray__x"
        :prevent-on-filter="false"
        easing="cubic-bezier(0.55, 0, 0.1, 1)"
        @start="onTrayDragStart"
        @end="onTrayDragEnd"
      >
        <li
          v-for="(charId, i) in selected"
          :key="charId"
          class="as-tray__item"
          :data-id="charId"
          :data-rarity="asRarity(charInfoMap[charId]?.rarity ?? 0)"
        >
          <button
            type="button"
            class="as-tray__op"
            :disabled="disabled"
            :aria-describedby="keysId"
            :title="nameOf(charId)"
            :aria-label="`${nameOf(charId)}，第 ${i + 1} 位，共 ${selected.length} 位`"
            @keydown="onTrayKeydown($event, charId, i)"
          >
            <img
              v-if="charData[charId]"
              :src="charAvatar(charData[charId].skinId)"
              :data-fallback="
                charAvatarFallback(
                  charData[charId].skinId,
                  charInfoMap[charId]?.name,
                )
              "
              alt=""
              draggable="false"
            />
          </button>
          <button
            type="button"
            class="as-tray__x"
            tabindex="-1"
            :disabled="disabled"
            :aria-label="`移除${nameOf(charId)}`"
            @click="toggleChar(charId)"
          >
            <AkIcon name="x" :size="10" />
          </button>
        </li>
      </VueDraggable>
      <AkButton
        v-if="selected.length"
        size="sm"
        :disabled="disabled"
        @click="clearAll"
        >清空</AkButton
      >
      <span v-if="trayHint" class="as-tray__hint">{{ trayHint }}</span>
      <span :id="keysId" class="ak-sr-only"
        >按左右方向键调整顺序，按 Delete 移除</span
      >
      <span class="ak-sr-only" role="status">{{ liveMessage }}</span>
    </div>

    <div class="as-filter">
      <div class="as-profs" role="group" aria-label="职业">
        <button type="button" :aria-pressed="prof === ''" @click="prof = ''">
          全部
        </button>
        <button
          v-for="p in PROFESSIONS"
          :key="p.id"
          type="button"
          :aria-pressed="prof === p.id"
          :aria-label="p.label"
          :title="p.label"
          @click="prof = p.id"
        >
          <span
            class="as-ico"
            :style="{ '--_i': `url(&quot;${professionLine(p.id)}&quot;)` }"
            aria-hidden="true"
          />
        </button>
      </div>
      <AkSelect
        v-model="rarity"
        class="as-rarity"
        label="星级"
        :options="RARITY_OPTIONS"
      />
      <div class="as-sort">
        <AkSelect v-model="sortKey" label="排序" :options="SORT_OPTIONS" />
        <AkButton @click="desc = !desc">{{ desc ? "降序" : "升序" }}</AkButton>
      </div>
      <AkSearch
        ref="searchRef"
        v-model="search"
        class="as-search"
        label="搜索干员"
        placeholder="搜索干员"
        autocomplete="off"
      />
    </div>

    <ul v-if="filteredChars.length" class="as-list">
      <li v-for="c in filteredChars" :key="c.charId" :data-id="c.charId">
        <button
          type="button"
          class="as-op"
          :disabled="disabled"
          :aria-pressed="pickedOrder.has(c.charId)"
          @click="toggleChar(c.charId)"
        >
          <AkAvatar
            class="as-op__avatar ak-r-avatar"
            :data-rarity="asRarity(charInfoMap[c.charId].rarity)"
          >
            <img
              :src="charAvatar(c.skinId)"
              :data-fallback="
                charAvatarFallback(c.skinId, charInfoMap[c.charId].name)
              "
              alt=""
              width="48"
              height="48"
              loading="lazy"
              decoding="async"
            />
            <img
              v-if="professionBadge(charInfoMap[c.charId].profession)"
              class="as-op__prof"
              :src="professionBadge(charInfoMap[c.charId].profession)"
              alt=""
              width="16"
              height="16"
              loading="lazy"
              decoding="async"
            />
            <AkRarity
              class="as-op__stars"
              :value="asRarity(charInfoMap[c.charId].rarity)"
              aria-hidden="true"
            />
            <span class="as-op__no">{{ pickedOrder.get(c.charId) ?? "" }}</span>
          </AkAvatar>
          <span class="as-op__text">
            <span class="as-op__name">
              <template v-if="splitMatch(charInfoMap[c.charId].name).hit">
                {{ splitMatch(charInfoMap[c.charId].name).before
                }}<mark>{{ splitMatch(charInfoMap[c.charId].name).hit }}</mark
                >{{ splitMatch(charInfoMap[c.charId].name).after }}
              </template>
              <template v-else>{{ charInfoMap[c.charId].name }}</template>
            </span>
            <span class="ak-sr-only"
              >{{ STAR_LABELS[charInfoMap[c.charId].rarity] ?? "" }}星{{
                professionLabel(charInfoMap[c.charId].profession)
              }}</span
            >
            <span class="as-op__val">{{ formatReading(c) }}</span>
          </span>
        </button>
      </li>
    </ul>

    <AkEmpty v-else :icon="false" title="没有匹配的干员">
      <template #extra>
        <AkButton variant="link" @click="resetFilters">清除筛选和搜索</AkButton>
      </template>
    </AkEmpty>
  </section>
</template>

<style scoped lang="scss">
.as-pick {
  border: 1px solid var(--ak-border);
  background: var(--ak-bg-surface);

  ol,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  :deep(.ak-empty) {
    border: 0;
    font-size: var(--ak-fs-sm);
  }
}

/* 已选条吸顶：Arknights 皮肤吸在页眉下，其它皮肤吸在视口顶 */
.as-tray {
  position: sticky;
  top: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: var(--ak-space-3);
  min-height: 60px;
  padding: 0 var(--ak-space-4);
  border-bottom: 1px solid var(--ak-border);
  background: var(--ak-bg-surface-2);
  font-size: var(--ak-fs-sm);

  .skin-arknights & {
    top: var(--ak-header-h);
  }

  > :deep(.ak-btn) {
    flex: none;
  }
}

.as-tray__n {
  flex: none;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.as-pick .as-tray__list {
  display: flex;
  flex: 0 1 auto;
  gap: 6px;
  min-width: 0;
  padding: 8px 2px;
  overflow-x: auto;
  scrollbar-width: thin;
}

.as-tray__item {
  position: relative;
  flex: none;
  width: 44px;
  height: 44px;

  &.is-drag {
    opacity: 0.5;
  }
}

.as-tray__op {
  all: unset;
  display: block;
  width: 44px;
  height: 44px;
  overflow: hidden;
  background: var(--ak-r) var(--ak-r-fade);
  cursor: grab;
  touch-action: pan-x pan-y;

  > img {
    display: block;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  &:focus {
    outline: 2px solid var(--ak-focus);
    outline-offset: 1px;
  }

  &:focus:not(:focus-visible) {
    outline: none;
  }

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 1px;
  }
}

.as-tray__x {
  all: unset;
  box-sizing: border-box;
  position: absolute;
  right: 0;
  top: 0;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  background: rgba(0, 0, 0, 0.78);
  color: #fff;
  cursor: pointer;

  > :deep(.ak-icon) {
    width: 10px;
    height: 10px;
  }

  &:hover {
    background: var(--ak-red-600);
  }

  @media (hover: hover) {
    opacity: 0;

    .as-tray__item:hover > & {
      opacity: 1;
    }
  }
}

.as-tray__hint {
  flex: none;
  font-size: var(--ak-fs-xs);
  color: var(--ak-fg-muted);
}

.as-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ak-space-2) var(--ak-space-3);
  padding: 10px var(--ak-space-4);
  border-bottom: 1px solid var(--ak-border);

  :deep(.ak-select) {
    width: auto;
  }

  > :deep(.ak-search) {
    flex: 1 1 160px;
    min-width: 0;
  }
}

.as-profs {
  display: flex;

  > button {
    all: unset;
    box-sizing: border-box;
    display: grid;
    place-items: center;
    width: 36px;
    height: 34px;
    border: 1px solid var(--ak-border-strong);
    background: var(--ak-bg-surface);
    color: var(--ak-fg-muted);
    font-size: var(--ak-fs-xs);
    cursor: pointer;

    + button {
      margin-left: -1px;
    }

    &:first-child {
      width: 48px;
    }

    &:hover {
      color: var(--ak-fg);
      background: var(--ak-bg-hover);
    }

    &[aria-pressed="true"] {
      position: relative;
      border-color: var(--ak-accent);
      background: var(--ak-accent);
      color: var(--ak-accent-fg);
    }

    &:focus {
      z-index: 1;
      outline: 2px solid var(--ak-focus);
      outline-offset: 2px;
    }

    &:focus:not(:focus-visible) {
      outline: none;
    }

    &:focus-visible {
      z-index: 1;
      outline: 2px solid var(--ak-focus);
      outline-offset: 2px;
    }
  }
}

/* 职业白线稿当遮罩，颜色跟文字走 */
.as-ico {
  width: 20px;
  height: 20px;
  background: currentColor;
  -webkit-mask: var(--_i) center / contain no-repeat;
  mask: var(--_i) center / contain no-repeat;
}

.as-sort {
  display: flex;

  > :deep(.ak-btn) {
    margin-left: -1px;
    padding: 0 var(--ak-space-3);
    font-weight: 500;
  }
}

.as-pick .as-list {
  display: grid;
  grid-template-columns: repeat(var(--as-cols, 6), minmax(0, 1fr));
  gap: 2px;
  padding: 6px;
}

.as-op {
  all: unset;
  box-sizing: border-box;
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--ak-space-2);
  width: 100%;
  min-height: 56px;
  padding: 4px 4px 4px 6px;
  cursor: pointer;
  scroll-margin-top: 68px;

  .skin-arknights & {
    scroll-margin-top: calc(var(--ak-header-h) + 68px);
  }

  &:hover {
    background: var(--ak-bg-hover);
  }

  &:focus {
    outline: 2px solid var(--ak-focus);
    outline-offset: -2px;
  }

  &:focus:not(:focus-visible) {
    outline: none;
  }

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: -2px;
  }

  &[aria-pressed="true"] {
    background: var(--ak-accent-subtle);
    box-shadow: inset 0 0 0 2px var(--ak-accent);
  }

  :deep(mark) {
    background: var(--ak-mark-bg);
    color: inherit;
  }
}

.as-op__avatar.ak-avatar {
  --_s: 48px;
  border: 0;
}

.as-op__prof {
  position: absolute;
  left: 0;
  top: 0;
  width: 16px !important;
  height: 16px !important;
}

.as-op__stars {
  position: absolute;
  right: 0;
  bottom: 0;
  box-sizing: content-box !important;
  padding: 1px;
  background: rgba(0, 0, 0, 0.6);
  font-size: 6.5px;
}

.as-op__no {
  position: absolute;
  right: 0;
  top: 0;
  min-width: 18px;
  height: 18px;
  padding: 0 4px;
  background: var(--ak-accent);
  color: var(--ak-accent-fg);
  font: 700 12px / 18px var(--ak-font-body);
  font-variant-numeric: tabular-nums;
  text-align: center;

  &:empty {
    display: none;
  }
}

.as-op__text {
  min-width: 0;
  line-height: 1.3;
}

.as-op__name {
  display: block;
  font-size: var(--ak-fs-sm);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.as-op__val {
  display: block;
  font-size: var(--ak-fs-xs);
  font-variant-numeric: tabular-nums;
  color: var(--ak-fg-muted);
  white-space: nowrap;
}

.as--narrow {
  .as-tray {
    gap: var(--ak-space-2);
    padding: 0 var(--ak-space-3);
  }

  .as-tray__hint {
    display: none;
  }

  .as-tray.is-empty .as-tray__hint {
    display: block;
  }

  .as-filter {
    padding: var(--ak-space-2) var(--ak-space-3);
    gap: var(--ak-space-2);

    > :deep(.ak-select),
    > .as-sort {
      flex: 1 1 0;
      min-width: 0;
    }

    > :deep(.ak-search) {
      flex: 1 1 100%;

      .ak-input {
        font-size: 16px;
      }
    }
  }

  .as-profs {
    flex: 1 1 100%;

    > button {
      flex: 1 1 0;
      width: auto;
      height: 38px;
    }
  }

  .as-sort > :deep(.ak-select) {
    flex: 1;
    min-width: 0;
  }

  .as-pick .as-list {
    padding: 4px;
  }
}
</style>
