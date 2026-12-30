<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from "vue";

import { AkButton, AkScope, AkSpinner } from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";
import {
  useElementSize,
  useResizeObserver,
  useIntersectionObserver,
  useIntervalFn,
  useScrollLock,
  useTimeoutFn,
} from "@vueuse/core";

import { useHostTheme } from "@/hosts/wiki/useHostTheme";
import { WIDGET_LAYOUT } from "@/shared/composables/useWidgetLayout";

import { channelQuery, ui, typeLabels, type Note } from "./data";
import { useEntry } from "./state/cardEntry";
import { useDragScroll } from "./state/dragScroll";
import { useChannelSound } from "./state/sound";
import Background from "./ui/Background.vue";
import Categories from "./ui/Categories.vue";
import Cover from "./ui/Cover.vue";
import Detail from "./ui/Detail.vue";
import FirstPaint from "./ui/FirstPaint.vue";
import Likes from "./ui/Likes.vue";
import RichText from "./ui/RichText.vue";

const props = defineProps<{
  /** 占满整页：按 WebView 1920 × 1080 等比布局，带开场动画，滚轮也能下拉刷新 */
  immersive?: boolean;
  /** 进页面就放背景音乐；默认静音 */
  autoplay?: boolean;
  /** 点退出时先交给宿主，返回 true 表示已经离开；否则收起成一个按钮 */
  exit?: () => boolean;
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
// 占满整页时等比布局，嵌入窄栏时切换为单列阅读。
const compact = computed(
  () => !props.immersive && width.value < WIDGET_LAYOUT.NARROW,
);
const unit = computed(() =>
  compact.value
    ? 12
    : Math.min((width.value || 1920) / 120, (height.value || 1080) / 67.5),
);
const cardWidth = computed(() => Math.floor(unit.value * 36.875));
const collapsed = ref(false);
// 加载完成后内容与加载页交叉淡化，稍后卡片才开始飞入。
const stage = ref<"loading" | "visible" | "done">(
  props.immersive ? "loading" : "done",
);
const lit = ref(!props.immersive);
const origin = shallowRef<HTMLElement>();
function openPost(note: Note, event: MouseEvent) {
  origin.value =
    (event.currentTarget as HTMLElement)
      .closest("article")
      ?.querySelector<HTMLElement>(".cover") ?? undefined;
  selected.value = note;
}
function leave() {
  if (props.exit?.()) return;
  collapsed.value = true;
}

const { data, status, isLoading, refetch } = useQuery(channelQuery);
const category = ref(0);
// 切换分类时先淡出旧内容，再换成新内容淡入。
const shownCategory = ref(0);
const phase = ref<"idle" | "leaving" | "entering">("idle");
const selected = ref<Note>();
const playingEnabled = computed(() => !!data.value && !collapsed.value);
const { muted, playing, progress, failed, toggleBgm, togglePost } =
  useChannelSound(selected, playingEnabled, props.autoplay);
const batch = 20;
const limit = ref(batch);
const filtered = computed(() => {
  const posts = data.value?.posts ?? [];
  return shownCategory.value
    ? posts.filter((post) => post.categories.includes(shownCategory.value))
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
const tiles = useTemplateRef<HTMLElement[]>("tiles");
const entry = useEntry(feed, tiles);
const { start: enter } = useTimeoutFn(entry.start, 440, { immediate: false });
const { start: finishPaint } = useTimeoutFn(
  () => {
    stage.value = "done";
  },
  1000,
  { immediate: false },
);
function reveal() {
  stage.value = "visible";
  enter();
  finishPaint();
}
watch(
  () => !!data.value,
  async (loaded) => {
    if (!loaded || props.immersive) return;
    await nextTick();
    entry.start();
  },
  { immediate: true },
);
onMounted(() => {
  requestAnimationFrame(() => {
    lit.value = true;
  });
});
const { start: settle } = useTimeoutFn(
  () => {
    phase.value = "idle";
  },
  180,
  { immediate: false },
);
const { start: swap } = useTimeoutFn(
  () => {
    shownCategory.value = category.value;
    entry.reset();
    reset();
    phase.value = "entering";
    settle();
    nextTick(() => requestAnimationFrame(entry.start));
  },
  180,
  { immediate: false },
);
watch(category, () => {
  phase.value = "leaving";
  swap();
});
function loadMore() {
  limit.value += batch;
  nextTick(() => entry.update(true));
}
useIntersectionObserver(
  more,
  ([entry]) => {
    if (entry?.isIntersecting) loadMore();
  },
  { root: feed, rootMargin: "200px" },
);

// 同一条动态只测量一次当前宽度。追加下一批时不改变已排好的顺序。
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
watch(columns, () => nextTick(() => entry.update(true)));

const footer = [
  "LINK UP AND LIVE REAL.",
  "INTRODUCING THE RHODES ISLAND COMMUNICATION CHANNEL (RICC): THE ULTIMATE SOLUTION TO OUR OPERATORS' DEMAND FOR SOCIAL CONNECTION.",
  "ACCESS NOW",
];
// 页脚逐字写出。
const typed = ref(0);
const typing = useIntervalFn(() => {
  typed.value++;
  if (typed.value >= footer.join("").length) typing.pause();
}, 12);
const slogan = computed(() => {
  let rest = typed.value;
  return footer.map((line) => {
    const text = line.slice(0, Math.max(0, rest));
    rest -= line.length;
    return text;
  });
});

const notice = ref<{ text: string; failed?: boolean }>();
const { start: hideNotice } = useTimeoutFn(
  () => {
    notice.value = undefined;
  },
  () => (notice.value?.failed ? 2000 : 3000),
  { immediate: false },
);
async function refresh() {
  if (isLoading.value) return;
  notice.value = undefined;
  const before = new Set(filtered.value.map((p) => p.id));
  await refetch();
  if (status.value === "error")
    notice.value = { text: "连接动态频道失败", failed: true };
  else {
    if (
      category.value &&
      !data.value?.categories.some((c) => c.id === category.value)
    )
      category.value = 0;
    const added = filtered.value.some((p) => !before.has(p.id));
    notice.value = { text: added ? "更新了帖文" : "已经是最新啦" };
    reset();
    if (added) {
      entry.reset();
      await nextTick();
      entry.start();
    }
  }
  hideNotice();
}

// 下拉距离越大阻力越大，超过 60 后松手刷新。单位与网页设计稿一致。
const PULL_MAX = 120;
const PULL_READY = 60;
let raw = 0;
const pull = ref(0);
const pulling = ref(false);
function drag(distance: number) {
  raw = Math.min(PULL_MAX * 2, Math.max(0, distance));
  pulling.value = raw > 0;
  pull.value = PULL_MAX * (1 - Math.exp((-2 * raw) / PULL_MAX));
}
function release() {
  const go = pull.value >= PULL_READY;
  raw = 0;
  pulling.value = false;
  pull.value = 0;
  if (go) refresh();
}
useDragScroll(feed, {
  enabled: () => !isLoading.value,
  move: (px) => drag((px * 16) / unit.value),
  end: release,
});
const shift = computed(() =>
  isLoading.value && !pulling.value ? PULL_READY : pull.value,
);
let startY: number | undefined;
function touchStart(e: TouchEvent) {
  startY =
    !selected.value && feed.value?.scrollTop === 0 && e.touches.length === 1
      ? e.touches[0].clientY
      : undefined;
}
function touchMove(e: TouchEvent) {
  if (startY !== undefined && e.touches.length === 1)
    drag(((e.touches[0].clientY - startY) * 16) / unit.value);
}
function touchEnd() {
  if (startY !== undefined) release();
  startY = undefined;
}
// 占满整页时，在顶部继续向上滚动也会拉出刷新。嵌在页面里时把滚动留给外层页面。
const { start: wheelEnd } = useTimeoutFn(release, 120, { immediate: false });
function wheel(e: WheelEvent) {
  if (!props.immersive || isLoading.value || selected.value) return;
  if (raw === 0 && (e.deltaY >= 0 || (feed.value?.scrollTop ?? 0) > 0)) return;
  e.preventDefault();
  drag(raw - (e.deltaY * 16) / unit.value);
  wheelEnd();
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
      :class="{ immersive, 'ricc-compact': compact }"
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
        <span v-for="(line, i) in slogan" :key="i">{{ line }}</span>
      </div>
      <FirstPaint
        v-if="stage !== 'done' && status !== 'error'"
        :notes="data?.posts"
        :leaving="stage === 'visible'"
        @ready="reveal"
      />
      <div
        v-if="data"
        class="content"
        :class="{ visible: stage !== 'loading' }"
      >
        <Categories
          v-model="category"
          :categories="data.categories"
          :locked="phase !== 'idle'"
        />
        <button
          class="refresh"
          type="button"
          :disabled="isLoading"
          title="刷新动态"
          aria-label="刷新动态"
          @click="refresh"
        >
          <img :src="ui('refresh-spinner')" alt="" />
        </button>
        <div class="sound-tools">
          <button type="button" :aria-pressed="!muted" @click="toggleBgm">
            {{ muted ? "打开背景音乐" : "关闭背景音乐" }}
          </button>
        </div>
        <div v-if="notice" :key="notice.text" class="toast" role="status">
          <div class="notice" :class="{ failed: notice.failed }">
            <i v-if="!notice.failed"
              ><img :src="ui('refresh-spinner')" alt=""
            /></i>
            <span>{{ notice.text }}</span>
          </div>
        </div>
        <div
          ref="feed"
          class="feed"
          :aria-busy="isLoading"
          @scroll.passive="entry.update()"
          @touchstart.passive="touchStart"
          @touchmove.passive="touchMove"
          @touchend="touchEnd"
          @touchcancel="touchEnd"
          @wheel="wheel"
        >
          <div v-if="shift" class="puller" aria-hidden="true">
            <span
              class="spinner"
              :style="{
                '--size': isLoading ? 1 : Math.min(1, pull / PULL_READY),
              }"
              ><i><img :src="ui('circular-spinner')" alt="" /></i
            ></span>
          </div>
          <div
            class="sheet"
            :class="[phase, { pulling }]"
            :style="{
              transform: shift
                ? `translate3d(0, ${shift / 16}em, 0)`
                : undefined,
            }"
          >
            <div v-if="!filtered.length" class="status empty">
              <img :src="ui('initial-error')" alt="" />
              <span>此分类暂时没有内容</span>
            </div>
            <div v-else :key="shownCategory" class="columns">
              <div v-for="(column, i) in columns" :key="i" class="column">
                <div
                  v-for="note in column"
                  :key="note.id"
                  ref="tiles"
                  class="tile"
                  :class="entry.state(note.id)"
                  :data-post="note.id"
                  @animationend="entry.finish"
                >
                  <article>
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
                      <RichText
                        :text="note.content"
                        :emojis="data.emojis"
                        plain
                      />
                    </div>
                    <div class="liked">
                      <img :src="ui('like_inactive')" alt="点赞名单" />
                      <Likes
                        :names="note.likedBy.map((a) => a.name)"
                        :class="{ none: !note.likedBy.length }"
                      />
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
            </div>
            <div v-if="filtered.length" class="end">
              <AkButton
                v-if="limit < filtered.length"
                ref="more"
                size="sm"
                @click="loadMore"
                >加载更多</AkButton
              >
              <span v-else>- 已经到底啦 -</span>
            </div>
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
      </div>
      <div
        v-else-if="status === 'error' && !isLoading"
        class="status"
        role="alert"
      >
        暂时无法加载频道 <AkButton @click="refetch()">重试</AkButton>
      </div>
      <div v-else-if="stage === 'done'" class="status">
        <AkSpinner description="正在加载动态…" />
      </div>
      <div v-if="immersive" class="blackout" :class="{ lit }" />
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
  background: #bababa
    linear-gradient(
      rgb(0 0 0 / 0.21) 0%,
      rgb(0 0 0 / 0.19) 20%,
      rgb(0 0 0 / 0.137) 40%,
      rgb(0 0 0 / 0.075) 60%,
      rgb(0 0 0 / 0.024) 80%,
      transparent 100%
    );
  -webkit-font-smoothing: antialiased;
  text-size-adjust: none;
  user-select: none;
}
.immersive {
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
.blackout {
  position: absolute;
  inset: 0;
  z-index: 9;
  background: #000;
  pointer-events: none;
  transition: opacity 0.6s ease-in-out;
}
.lit {
  opacity: 0;
}
.content {
  position: relative;
  height: 100%;
  opacity: 0.01;
  pointer-events: none;
  transition: opacity 1s cubic-bezier(0.5, 0, 0, 1);
}
.content.visible {
  opacity: 1;
  pointer-events: auto;
}

.brand,
.meta,
.liked,
.status {
  display: flex;
  align-items: center;
}
.brand {
  position: absolute;
  top: 1em;
  left: 1.6875em;
  z-index: 4;
  width: 46.25em;
  height: 7.25em;
  max-width: calc(100% - 3.375em);
  padding: 0 0.75em 0 2.75em;
  background: #fff;
  border-radius: 3.75em;
  box-shadow: 0 0.25em 1.25em rgb(0 0 0 / 0.08);
  font-family: var(--mono);
}
.channel .brand button {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 5.0625em;
  height: 3.25em;
}
.brand button::after {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  width: 10.5625em;
  height: 100%;
  border-radius: 3.75em 0 0 3.75em;
}
.brand button img {
  display: block;
  width: 5.0625em;
  height: auto;
}
.logo {
  flex: none;
  width: 4.125em;
  height: 4.3125em;
  object-fit: contain;
  margin-left: 5.75em;
}
.brand span:first-of-type {
  flex: none;
  margin-left: calc(0.75 * var(--u));
  font-size: 2em;
  line-height: 1;
}
.brand span:last-of-type {
  margin-left: calc(0.75 * var(--u));
  font-size: 1.5625em;
  letter-spacing: calc(0.05 * var(--u));
  line-height: 1.1;
  overflow: hidden;
  text-overflow: ellipsis;
}
.footer {
  position: absolute;
  bottom: calc(2.25 * var(--u));
  left: calc(3.25 * var(--u));
  right: calc(3.25 * var(--u));
  font: 1.125em / calc(1.5 * var(--u)) var(--mono);
  letter-spacing: calc(0.025 * var(--u));
  opacity: 0.5;
  color: #f2f2f2;
  pointer-events: none;
}
.footer span {
  display: block;
  min-height: calc(1.5 * var(--u));
  white-space: pre-wrap;
}
.channel .refresh {
  position: absolute;
  z-index: 2;
  top: 1.5em;
  right: 1.5em;
  opacity: 0;
  width: 4.5em;
  height: 4.5em;
  padding: 0.75em;
  background: white;
  border-radius: 50%;
  transition: opacity 0.2s;
}
.refresh img {
  display: block;
  width: 100%;
  filter: brightness(0) opacity(0.8);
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
  overflow: hidden auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
  overflow-anchor: none;
}
.feed::-webkit-scrollbar {
  display: none;
}
.puller {
  position: absolute;
  top: 2.875em;
  left: 0;
  right: 0;
  height: 5.25em;
  display: grid;
  place-items: center;
}
.spinner {
  position: relative;
  width: 5em;
  height: 5em;
}
.spinner i {
  position: absolute;
  top: -150%;
  left: -150%;
  width: 400%;
  height: 400%;
}
.spinner img {
  display: block;
  width: 100%;
  height: 100%;
  max-width: none;
  transform: scale(calc(0.5 * var(--size)));
}
.sheet {
  transition:
    opacity 0.18s,
    transform 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94);
}
.sheet.pulling {
  transition: none;
}
.sheet.leaving {
  opacity: 0;
  pointer-events: none;
}
.columns {
  display: flex;
  gap: 3.75em;
  width: 77.5em;
  max-width: 100%;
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
  --shift: -15%;
  --turn: 4deg;
  transform-origin: top left;
}
.column:nth-child(2) .tile {
  --shift: 15%;
  --turn: -4deg;
  transform-origin: top right;
}
.pending {
  opacity: 0.01;
  transform: translateX(var(--shift)) rotate(var(--turn));
}
.animating {
  animation: entry 0.6s linear both;
}
@keyframes entry {
  from {
    opacity: 0;
    transform: translateX(var(--shift)) rotate(var(--turn));
  }
  25% {
    opacity: 0.4375;
    transform: translateX(calc(0.31641 * var(--shift)))
      rotate(calc(0.38108 * var(--turn)));
  }
  50% {
    opacity: 0.75;
    transform: translateX(calc(0.0625 * var(--shift)))
      rotate(calc(0.08578 * var(--turn)));
  }
  75% {
    opacity: 0.9375;
    transform: translateX(calc(0.00391 * var(--shift)))
      rotate(calc(0.0058 * var(--turn)));
  }
  to {
    opacity: 1;
    transform: translateX(0) rotate(0);
  }
}
article {
  position: relative;
  background: white;
  border-radius: 1.25em;
  min-width: 0;
  isolation: isolate;
  transition: box-shadow 0.2s;
}
article:hover {
  box-shadow: 0 0.375em 1.1875em rgb(0 0 0 / 0.12);
}
article .open {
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
}
.liked img {
  display: block;
  width: 3.5625em;
  height: 3.5em;
  flex: none;
}
.liked .names {
  flex: 1;
  min-width: 0;
  margin-left: calc(1 * var(--u));
  font: 1.3125em/1.3 var(--bold);
  color: #252525;
}
.liked .none {
  color: #828282;
}
.status {
  height: 100%;
  flex-direction: column;
  justify-content: center;
  gap: 0.75em;
  color: white;
  font-size: 2.125em;
}
.empty {
  height: auto;
  min-height: calc(45 * var(--u));
  margin-top: calc(10 * var(--u));
  gap: calc(1.75 * var(--u));
  letter-spacing: calc(0.125 * var(--u));
  -webkit-text-stroke: calc(0.125 * var(--u)) #000;
  paint-order: stroke fill;
}
.empty img {
  width: calc(31.25 * var(--u));
  max-width: 100%;
  height: auto;
}
.end {
  padding: 4.0625em 0 6.5em;
  text-align: center;
  color: white;
}
.end span {
  font: 1.5em var(--bold);
}
.toast {
  position: absolute;
  top: 8.625em;
  left: 0;
  right: 0;
  z-index: 4;
  padding: 0 1.5em;
  display: flex;
  justify-content: center;
  pointer-events: none;
}
.notice {
  display: flex;
  align-items: center;
  max-width: 100%;
  min-height: 6.125em;
  padding: 0.875em 2.5em 0.875em 0.875em;
  background: #fff;
  border-radius: 100em;
  color: #262626;
  box-shadow:
    0 0 0 0.4375em #99e2e0,
    0 0 0 0.5em rgb(153 226 224 / 0.7),
    0 0 1.125em 0.875em rgb(153 226 224 / 0.98),
    0 0 2.375em 0.875em rgb(153 226 224 / 0.8),
    0 0 4em 1.25em rgb(153 226 224 / 0.4);
  animation: notice 3s both;
}
.notice i {
  flex: none;
  display: grid;
  place-items: center;
  width: 4.375em;
  height: 4.375em;
  border-radius: 50%;
  background: #29ddd7;
}
.notice img {
  width: 2.3125em;
  height: auto;
  filter: brightness(0);
}
.notice span {
  margin-left: calc(1.1875 * var(--u));
  font-size: 1.6875em;
  line-height: 1.2;
}
.notice.failed {
  min-height: 6.375em;
  padding: 1.5em 3.75em;
  color: #fcfcfc;
  background: rgb(180 180 180 / 0.75);
  box-shadow: none;
  animation: notice 2s both;
}
.notice.failed span {
  margin: 0;
}
@keyframes notice {
  0% {
    opacity: 0;
    transform: translateY(-0.75em);
  }
  8%,
  88% {
    opacity: 1;
    transform: none;
  }
  to {
    opacity: 0;
    transform: translateY(-0.375em);
  }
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
  .spinner i {
    animation: spin 0.7s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
}
@media (prefers-reduced-motion: reduce) {
  .content,
  .sheet,
  .blackout {
    transition-duration: 0.01ms;
  }
  .notice {
    animation: none;
  }
}
</style>
