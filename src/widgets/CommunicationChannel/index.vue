<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef, watch } from "vue";

import { AkButton, AkScope, AkSpinner } from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";
import {
  useElementSize,
  useResizeObserver,
  useIntersectionObserver,
  useScrollLock,
  useTimeoutFn,
} from "@vueuse/core";

import { useHostTheme } from "@/utils/useHostTheme";
import { WIDGET_LAYOUT } from "@/utils/useWidgetLayout";

import Background from "./Background.vue";
import Categories from "./Categories.vue";
import Cover from "./Cover.vue";
import Detail from "./Detail.vue";
import FirstPaint from "./FirstPaint.vue";
import RichText from "./RichText.vue";
import { useChannelSound } from "./sound";
import { channelQuery, ui, typeLabels, type Note } from "./source";

const props = defineProps<{
  source?: string;
  standalone?: boolean;
  still?: boolean;
}>();
const theme = useHostTheme();
const root = useTemplateRef("root");
const feed = useTemplateRef("feed");
const more = useTemplateRef("more");
const { width, height } = useElementSize(
  root,
  { width: 1920, height: 1080 },
  { box: "border-box" },
);
// 独立页按 WebView 1920 × 1080 等比布局，嵌入窄栏时切换为单列阅读。
const compact = computed(
  () => !props.standalone && width.value < WIDGET_LAYOUT.NARROW,
);
const unit = computed(() =>
  compact.value
    ? 12
    : Math.min((width.value || 1920) / 120, (height.value || 1080) / 67.5),
);
const cardWidth = computed(() => Math.floor(unit.value * 36.875));
const collapsed = ref(false);
const ready = ref(!props.standalone);
const origin = shallowRef<HTMLElement>();
function openPost(note: Note, event: MouseEvent) {
  origin.value =
    (event.currentTarget as HTMLElement)
      .closest("article")
      ?.querySelector<HTMLElement>(".cover") ?? undefined;
  selected.value = note;
}
function leave() {
  if (props.standalone && document.referrer && history.length > 1) {
    history.back();
    return;
  }
  collapsed.value = true;
}

const { data, status, isLoading, refetch } = useQuery(
  channelQuery(props.source || "torappu"),
);
const category = ref(0);
const selected = ref<Note>();
const playingEnabled = computed(() => !!data.value && !collapsed.value);
const { muted, playing, progress, failed, toggleBgm, togglePost } =
  useChannelSound(selected, playingEnabled, !!props.standalone);
const batch = 20;
const limit = ref(batch);
const filtered = computed(() => {
  const posts = data.value?.posts ?? [];
  return category.value
    ? posts.filter((post) => post.categories.includes(category.value))
    : posts;
});
const visible = computed(() => filtered.value.slice(0, limit.value));
const locked = useScrollLock(document.body);
watch(selected, (note) => {
  locked.value = !!note;
});
function reset() {
  limit.value = batch;
  if (feed.value) feed.value.scrollTop = 0;
}
watch(category, reset);
function loadMore() {
  limit.value += batch;
}
useIntersectionObserver(
  more,
  ([entry]) => {
    if (entry?.isIntersecting) loadMore();
  },
  { root: feed, rootMargin: "200px" },
);

// 同一条动态只测量一次当前宽度。追加下一批时不改变已排好的顺序。
const tiles = useTemplateRef<HTMLElement[]>("tiles");
const sizes = shallowRef(new Map<string, number>());
watch(cardWidth, () => {
  sizes.value = new Map();
});
useResizeObserver(tiles, (entries) => {
  const next = new Map(sizes.value);
  let changed = false;
  for (const entry of entries) {
    const id = (entry.target as HTMLElement).dataset.post;
    const measured = entry.contentRect.height;
    if (id && measured && next.get(id) !== measured) {
      next.set(id, measured);
      changed = true;
    }
  }
  if (changed) sizes.value = next;
});
const columns = computed(() => {
  if (compact.value) return [visible.value];
  const result: Note[][] = [[], []];
  const heights = [0, 0];
  for (const note of visible.value) {
    const lane = heights[0] <= heights[1] ? 0 : 1;
    result[lane].push(note);
    const estimate =
      cardWidth.value / note.ratio +
      unit.value * (note.content ? 12.94 : 8.8125);
    heights[lane] += (sizes.value.get(note.id) ?? estimate) + 3.75 * unit.value;
  }
  return result;
});
const notice = ref("");
const { start: hideNotice } = useTimeoutFn(
  () => {
    notice.value = "";
  },
  2500,
  { immediate: false },
);
async function refresh() {
  if (isLoading.value) return;
  const before = new Set(filtered.value.map((p) => p.id));
  await refetch();
  if (status.value === "error") notice.value = "刷新失败，请稍后重试";
  else {
    if (
      category.value &&
      !data.value?.categories.some((c) => c.id === category.value)
    )
      category.value = 0;
    const added = filtered.value.filter((p) => !before.has(p.id)).length;
    notice.value = added ? `新增 ${added} 条动态` : "已是最新";
    reset();
  }
  hideNotice();
}

let startY: number | undefined;
const pull = ref(0);
function touchStart(e: TouchEvent) {
  startY =
    !selected.value && feed.value?.scrollTop === 0 && e.touches.length === 1
      ? e.touches[0].clientY
      : undefined;
}
function touchMove(e: TouchEvent) {
  if (startY !== undefined && e.touches.length === 1)
    pull.value = Math.min(
      90,
      Math.max(0, (e.touches[0].clientY - startY) * 0.55),
    );
}
function touchEnd() {
  if (pull.value >= 56) refresh();
  pull.value = 0;
  startY = undefined;
}
</script>

<template>
  <AkScope class="ak-not-prose" :theme="theme" data-no-toggle>
    <AkButton v-if="collapsed" @click="collapsed = false"
      >打开罗德岛动态频道</AkButton
    >
    <section
      v-else
      ref="root"
      class="channel"
      :class="{ standalone, 'ricc-compact': compact }"
      aria-label="罗德岛动态频道"
      :style="{ '--u': `${unit}px`, '--tile': `${cardWidth}px` }"
    >
      <Background :paused="!!selected" :still="still" />
      <header class="brand">
        <button type="button" aria-label="退出频道" @click="leave">
          <img :src="ui('back')" alt="" />
        </button>
        <img :src="ui('logo')" class="logo" alt="罗德岛动态频道" />
        <span>-/</span><span>Rhodes Island Communication Channel.</span>
      </header>
      <div class="footer" aria-hidden="true">
        LINK UP AND LIVE REAL.<br />INTRODUCING THE RHODES ISLAND COMMUNICATION
        CHANNEL (RICC): THE ULTIMATE SOLUTION TO OUR OPERATORS' DEMAND FOR
        SOCIAL CONNECTION.<br />ACCESS NOW
      </div>
      <FirstPaint
        v-if="!ready && status !== 'error'"
        :notes="data?.posts"
        @ready="ready = true"
      />
      <template v-else-if="data">
        <Categories v-model="category" :categories="data.categories" />
        <button
          class="refresh"
          type="button"
          :disabled="isLoading"
          title="刷新动态"
          aria-label="刷新动态"
          @click="refresh"
        >
          <img :src="ui('circular-spinner')" alt="" />
        </button>
        <div class="sound-tools">
          <button type="button" :aria-pressed="!muted" @click="toggleBgm">
            {{ muted ? "打开背景音乐" : "关闭背景音乐" }}
          </button>
        </div>
        <div
          ref="feed"
          class="feed"
          :aria-busy="isLoading"
          @touchstart.passive="touchStart"
          @touchmove.passive="touchMove"
          @touchend="touchEnd"
          @touchcancel="pull = 0"
        >
          <div v-if="pull" class="pull" :style="{ height: `${pull}px` }">
            {{ pull >= 56 ? "松开刷新" : "下拉刷新" }}
          </div>
          <div v-if="notice || isLoading" class="notice" role="status">
            {{ isLoading ? "正在刷新…" : notice }}
          </div>
          <div v-if="!filtered.length" class="status">此分类暂时没有内容</div>
          <div v-else :key="category" class="columns">
            <div v-for="(column, i) in columns" :key="i" class="column">
              <article
                v-for="note in column"
                :key="note.id"
                ref="tiles"
                class="tile"
                :data-post="note.id"
              >
                <div class="meta">
                  <span>{{ typeLabels[note.type] }}</span>
                </div>
                <Cover :note="note" :emojis="data.emojis" />
                <div v-if="note.music" class="track">
                  <span>{{ note.title || note.music.name }}</span><span>{{
                    note.content || note.music.artist
                  }}</span>
                </div>
                <div v-else-if="note.content?.trim()" class="summary">
                  <RichText :text="note.content" :emojis="data.emojis" />
                </div>
                <div class="liked">
                  <img :src="ui('like_inactive')" alt="点赞名单" />
                  <span v-if="note.likedBy.length">{{
                    note.likedBy.map((a) => a.name).join("、")
                  }}</span>
                  <span v-else class="none">点赞</span>
                </div>
                <button
                  type="button"
                  class="open"
                  :aria-label="`查看${note.author.name}的动态 ${
                    note.title ||
                    note.music?.name ||
                    note.content?.slice(0, 32) ||
                    ''
                  }`"
                  @click="openPost(note, $event)"
                ></button>
              </article>
            </div>
          </div>
          <div v-if="filtered.length" class="end">
            <AkButton
              v-if="limit < filtered.length"
              ref="more"
              size="sm"
              @click="loadMore"
              >加载更多</AkButton
            >
            <span v-else>‒ 已经到底啦 ‒</span>
          </div>
        </div>
        <Detail
          v-if="selected"
          :note="selected"
          :origin="origin"
          :emojis="data.emojis"
          :compact="compact"
          :playing="playing"
          :progress="progress"
          :audio-error="failed"
          @toggle="togglePost"
          @close="selected = undefined"
        />
      </template>
      <div
        v-else-if="status === 'error' && !isLoading"
        class="status"
        role="alert"
      >
        暂时无法加载频道 <AkButton @click="refetch()">重试</AkButton>
      </div>
      <div v-else class="status"><AkSpinner description="正在加载动态…" /></div>
    </section>
  </AkScope>
</template>

<style scoped>
@font-face {
  font-family: RICCText;
  src: url("./assets/SourceHanSansCN-Medium.woff2") format("woff2");
  font-display: swap;
}
@font-face {
  font-family: RICCBold;
  src: url("./assets/SourceHanSansCN-Bold.woff2") format("woff2");
  font-display: swap;
}
@font-face {
  font-family: RICCMono;
  src: url("./assets/SourceCodePro-Medium.woff2") format("woff2");
  font-display: swap;
}
@font-face {
  font-family: RICCLoading;
  src: url("./assets/TeXGyreHeros-Regular.woff2") format("woff2");
  font-display: swap;
}
.channel {
  --body: RICCText, sans-serif;
  container-type: inline-size;
  --bold: RICCBold, RICCText, sans-serif;
  --mono: RICCMono, RICCText, monospace;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  height: clamp(520px, 82dvh, 1000px);
  font: var(--u)/normal var(--body);
  color: #333;
  background: #bababa;
  -webkit-font-smoothing: antialiased;
  text-size-adjust: none;
}
.standalone {
  height: 100vh;
  height: 100dvh;
}
.channel :deep(*) {
  box-sizing: border-box;
}
.channel button {
  background: none;
  cursor: pointer;
  border: none;
  padding: 0;
  margin: 0;
  font: inherit;
}

.brand,
.meta,
.liked,
.status,
.end,
.pull {
  display: flex;
  align-items: center;
}
.brand {
  position: absolute;
  top: 1em;
  left: 1.6875em;
  z-index: 2;
  gap: 0.75em;
  width: 46.25em;
  height: 7.25em;
  max-width: calc(100% - 3.375em);
  padding: 0 0.75em 0 2.75em;
  background: #fff;
  border-radius: 3.75em;
  box-shadow: 0 0.25em 1.25em #0001;
  font-family: var(--mono);
}
.brand button {
  flex: none;
  display: grid;
  place-items: center;
  height: 100%;
  position: relative;
}
.brand button::before {
  content: "";
  position: absolute;
  inset: 0 -2.75em;
}
.brand button img {
  display: block;
  width: 5.0625em;
}
.logo {
  width: 4.125em;
  height: 4.3125em;
  object-fit: contain;
  margin-left: 5em;
}
.brand span:first-of-type {
  font-size: 2em;
  line-height: 1;
  flex: none;
}
.brand span:last-of-type {
  font-size: 1.5625em;
  letter-spacing: 0.032em;
  line-height: 1.1;
  overflow: hidden;
}
.footer {
  position: absolute;
  bottom: calc(2.25 * var(--u));
  left: calc(3.25 * var(--u));
  right: calc(3.25 * var(--u));
  font: 1.125em/1.333333 var(--mono);
  letter-spacing: 0.022222em;
  opacity: 0.5;
  color: #f2f2f2;
  pointer-events: none;
}
.channel .refresh {
  position: absolute;
  z-index: 2;
  top: 1.5em;
  right: 1.5em;
  opacity: 0;
  width: 4.5em;
  height: 4.5em;
  transition: opacity 0.2s;
}
.refresh img {
  display: block;
  width: 100%;
}
.sound-tools {
  position: absolute;
  right: 7.5em;
  top: 1.5em;
  z-index: 2;
  display: flex;
  align-items: center;
  height: 4.5em;
  gap: 0.5em;
  opacity: 0;
  transition: opacity 0.2s;
}
.sound-tools:hover,
.sound-tools:focus-within,
.refresh:hover + .sound-tools {
  opacity: 1;
}
.channel .sound-tools button {
  font: 1.3em var(--body);
  padding: 0.6em 1.1em;
  background: white;
  border-radius: 3em;
  color: #333;
}
.channel .refresh:is(:hover, :focus-visible, :disabled) {
  opacity: 1;
}
.feed {
  position: relative;
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
  overflow-anchor: none;
}
.feed::-webkit-scrollbar {
  display: none;
}
.columns {
  display: flex;
  gap: 3.75em;
  width: 77.5em;
  margin: 0 auto;
  padding-top: 11.5em;
}
.column {
  display: flex;
  flex-direction: column;
  gap: 3.75em;
  width: var(--tile);
}
.tile {
  position: relative;
  background: white;
  border-radius: 1.25em;
  min-width: 0;
  isolation: isolate;
  transition: box-shadow 0.2s;
}
.tile:hover {
  box-shadow: 0 0.375em 1.1875em #0002;
}
.tile .open {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  border-radius: inherit;
}
.open:focus-visible {
  outline: 3px solid #096778;
  outline-offset: -4px;
}
.meta {
  height: 2.3125em;
  padding: 1em 1.1875em 0.625em;
  color: #8c8c8c;
}
.meta span {
  font: 1.0625em/1 var(--mono);
}
.summary,
.track {
  position: relative;
  padding: 0 1.1875em;
  color: #3c3c3c;
}
.summary .markup,
.track span {
  font-size: 1.375em;
  line-height: 1.5;
}
.summary .markup {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  max-height: 3em;
  overflow: hidden;
  mask-image: linear-gradient(#000 1.5em, transparent 3em);
}
.track span {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: #1e1e1e;
}
.track span + span {
  margin-top: calc(0.125 * var(--u));
  color: #848484;
}
.liked {
  padding: 1.75em 1.875em 1.25em;
  gap: 1em;
  color: #252525;
}
.liked img {
  display: block;
  width: 3.5625em;
  height: 3.5em;
  flex: none;
}
.liked span {
  font: 1.3125em/1.3 var(--bold);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.liked .none {
  color: #828282;
}
.status,
.end,
.pull,
.notice {
  justify-content: center;
  color: white;
  gap: 0.75em;
  font-size: 2.125em;
}
.status {
  height: 100%;
  flex-direction: column;
}
.end {
  padding: 2em 0 3em;
}
.notice {
  position: absolute;
  top: 1em;
  left: 50%;
  transform: translateX(-50%);
  background: #19252ee6;
  font-size: 1.45em;
  padding: 0.5em 1.25em;
  border-radius: 3em;
  z-index: 2;
}
.ricc-compact .columns {
  width: 100%;
  padding: 9em 1em 0;
}
.ricc-compact .column {
  width: 100%;
  gap: 1.5em;
}
.ricc-compact .brand {
  font-size: min(1.85cqw, 10px);
}
.ricc-compact .footer {
  display: none;
}
@media (prefers-reduced-motion: no-preference) {
  .tile {
    animation: entry 0.6s linear backwards;
    transform-origin: top left;
    --dx: -15%;
    --angle: 4deg;
  }
  .column:nth-child(2) .tile {
    transform-origin: top right;
    --dx: 15%;
    --angle: -4deg;
  }
  @keyframes entry {
    from {
      opacity: 0;
      transform: translateX(var(--dx)) rotate(var(--angle));
    }
    25% {
      opacity: 0.4375;
      transform: translateX(calc(0.3164 * var(--dx)))
        rotate(calc(0.381 * var(--angle)));
    }
    50% {
      opacity: 0.75;
      transform: translateX(calc(0.0625 * var(--dx)))
        rotate(calc(0.086 * var(--angle)));
    }
    75% {
      opacity: 0.9375;
      transform: translateX(calc(0.0039 * var(--dx)))
        rotate(calc(0.0058 * var(--angle)));
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }
}
</style>
