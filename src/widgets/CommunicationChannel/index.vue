<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from "vue";

import {
  AkButton,
  AkIcon,
  AkScope,
  AkSpinner,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";
import {
  useIntersectionObserver,
  useScrollLock,
  useTimeoutFn,
} from "@vueuse/core";

import { useHostTheme } from "@/utils/useHostTheme";
import { useWidgetLayout } from "@/utils/useWidgetLayout";

import Cover from "./Cover.vue";
import Detail from "./Detail.vue";
import RichText from "./RichText.vue";
import { channelQuery, typeLabels, type Note } from "./source";

const props = defineProps<{ source?: string; standalone?: boolean }>();
const theme = useHostTheme();
const root = useTemplateRef("root");
const feed = useTemplateRef("feed");
const more = useTemplateRef("more");
const { narrow, width } = useWidgetLayout(root);
const { data, status, isLoading, refetch } = useQuery(
  channelQuery(props.source || "weedy"),
);
const category = ref(0);
const selected = ref<Note>();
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

// 已知图片比例，按短列放置。加载下一批时先前卡片的位置不动。
const columns = computed(() => {
  if (narrow.value) return [visible.value];
  const result: Note[][] = [[], []];
  const heights = [0, 0];
  const cardWidth = Math.min(420, width.value / 2);
  for (const note of visible.value) {
    const column = heights[0] <= heights[1] ? 0 : 1;
    result[column].push(note);
    heights[column] +=
      cardWidth / note.ratio + 110 + (note.likedBy.length ? 36 : 0);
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
    <section
      ref="root"
      class="channel"
      :class="{ narrow, standalone }"
      aria-label="罗德岛动态频道"
    >
      <svg
        class="mesh"
        viewBox="0 0 1200 800"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          v-for="i in 64"
          :key="i"
          :d="`M-10 ${70 + i * 12} Q240 ${180 + i * 14} 530 ${70 + i * 9} T1210 ${180 + i * 10}`"
        />
      </svg>
      <div class="toolbar">
        <div class="brand">
          <svg
            viewBox="0 0 40 40"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
          >
            <path d="M3 21a17 17 0 1 1 9 14l-9 2 2-9Z" />
            <path d="M10 20h3m3-6v12m5-17v22m5-16v10m3-5h3" />
          </svg>
          <div>
            <strong>罗德岛动态频道</strong>
            <span>Rhodes Island Communication Channel.</span>
          </div>
        </div>
        <div v-if="data" class="tools">
          <label class="filter">
            <AkIcon name="grid" :size="17" />
            <select v-model.number="category" aria-label="动态分类">
              <option :value="0">全部</option>
              <option v-for="c in data.categories" :key="c.id" :value="c.id">
                {{ c.name }}
              </option>
            </select>
            <AkIcon name="chevron-right" :size="16" />
          </label>
          <button
            class="refresh"
            type="button"
            aria-label="刷新动态"
            title="刷新动态"
            :disabled="isLoading"
            @click="refresh"
          >
            <AkIcon name="refresh" :size="19" />
          </button>
        </div>
      </div>
      <div
        v-if="data"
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
            <article v-for="note in column" :key="note.id" class="tile">
              <div class="meta">
                <span>{{ typeLabels[note.type] }}</span>{{ note.labels }}
              </div>
              <Cover :note="note" :emojis="data.emojis" />
              <div class="summary">
                <div v-if="note.music" class="track">
                  <b>{{ note.music.name || note.title }}</b><span>{{
                    note.music.artist
                  }}</span>
                </div>
                <RichText
                  v-else
                  :text="note.content || note.title"
                  :emojis="data.emojis"
                />
              </div>
              <div v-if="note.likedBy.length" class="liked">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  aria-hidden="true"
                >
                  <path
                    d="M12 21C10 19 2 14 2 8a5.3 5.3 0 0 1 10-2 5.3 5.3 0 0 1 10 2c0 6-8 11-10 13Z"
                  />
                </svg>
                <span
                  >{{
                    note.likedBy
                      .slice(0, 2)
                      .map((a) => a.name)
                      .join("、")
                  }}{{
                    note.likedBy.length > 2
                      ? `等 ${note.likedBy.length} 人`
                      : ""
                  }}赞过</span
                >
              </div>
              <button
                type="button"
                class="open"
                :aria-label="`查看${note.author.name}的动态 ${note.title || note.music?.name || note.content?.slice(0, 32) || ''}`"
                @click="selected = note"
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
          <span v-else>已经到底啦</span>
        </div>
        <Detail
          v-if="selected"
          :note="selected"
          :emojis="data.emojis"
          @close="selected = undefined"
        />
      </div>
      <div
        v-else-if="status === 'error' && !isLoading"
        class="status"
        role="alert"
      >
        暂时无法加载频道
        <AkButton @click="refetch()">重试</AkButton>
      </div>
      <div v-else class="status"><AkSpinner description="正在加载动态…" /></div>
    </section>
  </AkScope>
</template>

<style scoped>
.channel {
  --gap: clamp(var(--ak-space-4), 2.4vw, var(--ak-space-8));
  --paper: #fff;
  --primary: #1c252c;
  --secondary: #6b747e;
  display: flex;
  flex-direction: column;
  position: relative;
  isolation: isolate;
  background:
    radial-gradient(ellipse at 0% 10%, #789fae 0, transparent 46%),
    radial-gradient(ellipse at 93% 52%, #98c8c7 0, transparent 42%),
    linear-gradient(140deg, #6d7889, #a5b2b8 44%, #61758b);
  color: var(--primary);
  height: clamp(520px, 82dvh, 1000px);
  overflow: hidden;
  font-family: var(--ak-font-body);
  font-size: var(--ak-fs-body);
  border-radius: var(--ak-space-3);
}
.channel.standalone {
  height: 100vh;
  height: 100dvh;
  border-radius: 0;
}
.mesh {
  position: absolute;
  inset: 0;
  z-index: -1;
  width: 100%;
  height: 100%;
  stroke: #efffff36;
  fill: none;
  stroke-width: 0.8;
}
.toolbar,
.brand,
.tools,
.filter,
.meta,
.liked,
.pull,
.status,
.end {
  display: flex;
  align-items: center;
}
.toolbar {
  padding: var(--ak-space-4) var(--ak-space-5);
  justify-content: space-between;
  gap: var(--ak-space-2);
}
.brand,
.filter,
.refresh {
  border-radius: 50px;
  background: var(--paper);
  box-shadow: 0 4px 18px #2239511c;
}
.brand {
  padding: var(--ak-space-3) var(--ak-space-6) var(--ak-space-3)
    var(--ak-space-4);
  gap: var(--ak-space-3);
}
.brand svg {
  width: 36px;
  color: #1f343b;
}
.brand strong {
  font-size: 18px;
  letter-spacing: 0.08em;
  line-height: 1.2;
  display: block;
}
.brand span {
  font: 11px var(--ak-font-mono);
  display: block;
  letter-spacing: -0.01em;
  margin-top: 3px;
}
.tools {
  gap: var(--ak-space-2);
}
.filter {
  position: relative;
  color: var(--paper);
  background: var(--primary);
}
.filter svg {
  position: absolute;
  left: var(--ak-space-4);
  pointer-events: none;
}
.filter svg:last-child {
  left: auto;
  right: var(--ak-space-3);
  transform: rotate(90deg);
}
.filter select,
.refresh,
.open {
  border: none;
  color: inherit;
  cursor: pointer;
  font: inherit;
  margin: 0;
}
.filter select {
  appearance: none;
  background: none;
  max-width: 200px;
  padding: 0 var(--ak-space-8) 0 var(--ak-space-10);
  border-radius: inherit;
  height: 44px;
  font-size: var(--ak-fs-sm);
  font-weight: 600;
}
.filter option {
  background: white;
  color: var(--primary);
}
.refresh {
  height: 44px;
  width: 44px;
  padding: 0;
  display: grid;
  place-items: center;
}
.refresh:disabled {
  opacity: 0.65;
  cursor: progress;
}
.feed {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: #fff8 transparent;
  overflow-anchor: none;
}
.columns {
  display: flex;
  align-items: flex-start;
  gap: var(--gap);
  max-width: 864px;
  margin: auto;
  padding: var(--ak-space-2) var(--ak-space-5) var(--ak-space-6);
}
.column {
  display: grid;
  gap: var(--gap);
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  flex: 1;
}
.tile {
  background: var(--paper);
  position: relative;
  border-radius: 16px;
  box-shadow: 0 4px 20px #192b4112;
  overflow: hidden;
  isolation: isolate;
}
.open {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border-radius: inherit;
  background: none;
}
.open:focus-visible {
  outline: 3px solid #096778;
  outline-offset: -4px;
}
.meta,
.liked {
  gap: var(--ak-space-2);
  font-size: var(--ak-fs-xs);
  padding: var(--ak-space-2) var(--ak-space-4);
  color: var(--secondary);
}
.meta span {
  font-family: var(--ak-font-mono);
  font-size: 13px;
}
.summary {
  padding: var(--ak-space-4);
  font-size: var(--ak-fs-body);
  line-height: 1.65;
  color: #303640;
  overflow-wrap: anywhere;
}
.summary .markup {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.track span {
  display: block;
  color: var(--secondary);
  font-size: var(--ak-fs-sm);
}
.liked {
  padding: 0 var(--ak-space-4) var(--ak-space-4);
  font-size: var(--ak-fs-sm);
  color: #4f5961;
}
.liked svg {
  flex: none;
  width: 17px;
  color: #596776;
}
.liked span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.status,
.end,
.pull {
  justify-content: center;
  color: white;
  gap: var(--ak-space-3);
  text-shadow: 0 1px 3px #16284166;
}
.status {
  min-height: 320px;
  flex-direction: column;
}
.end {
  padding-bottom: var(--ak-space-8);
  font-size: var(--ak-fs-sm);
}
.end::before,
.end::after {
  content: "";
  width: 36px;
  height: 1px;
  background: #ffffffa8;
}
.notice {
  position: absolute;
  left: 50%;
  top: 78px;
  z-index: 2;
  transform: translateX(-50%);
  background: #19252ee6;
  color: white;
  font-size: var(--ak-fs-sm);
  padding: var(--ak-space-2) var(--ak-space-5);
  border-radius: 32px;
}
.narrow .toolbar {
  padding: var(--ak-space-3);
  flex-wrap: wrap;
}
.narrow .brand {
  padding: var(--ak-space-2) var(--ak-space-3);
  gap: 6px;
}
.narrow .brand strong {
  font-size: var(--ak-fs-sm);
  letter-spacing: 0.01em;
}
.narrow .brand span,
.narrow .filter svg:first-child {
  display: none;
}
.narrow .brand svg {
  width: 24px;
}
.narrow .filter select {
  max-width: 104px;
  padding-left: var(--ak-space-3);
  height: 40px;
}
.narrow .refresh {
  width: 40px;
  height: 40px;
}
.narrow .columns {
  padding: var(--ak-space-1) var(--ak-space-3) var(--ak-space-6);
}
@media (prefers-reduced-motion: no-preference) {
  .tile {
    transition:
      box-shadow 0.2s,
      transform 0.2s;
  }
  .tile:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 24px #1227372e;
  }
  .columns {
    animation: enter 0.3s ease;
  }
  @keyframes enter {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
}
</style>
