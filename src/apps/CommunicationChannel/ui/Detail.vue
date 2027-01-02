<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef } from "vue";

import { color, typeLabels, ui, type Note } from "../data";
import { canFly, contain, fade, fly, onScreen } from "../engine/flight";
import { fluidHue } from "../engine/fluid";
import { useCarousel } from "../state/carousel";

import Cover from "./Cover.vue";
import Fluid from "./Fluid.vue";
import Lightbox from "./Lightbox.vue";
import Marquee from "./Marquee.vue";
import PlayToggle from "./PlayToggle.vue";
import RichText from "./RichText.vue";

const props = defineProps<{
  note: Note;
  origin?: HTMLElement;
  emojis: Record<string, string>;
  compact?: boolean;
  playing: boolean;
  progress: number;
  audioError: boolean;
}>();
const emit = defineEmits<{ close: []; toggle: [] }>();
const modal = useTemplateRef("modal");
const visual = useTemplateRef("visual");
const gallery = useTemplateRef("gallery");
const proxy = useTemplateRef("proxy");
const enlarged = ref(false);

const index = ref(0);
const failed = ref(new Set<string>());
const carousel = useCarousel(gallery, index, () => props.note.pictures.length);
const current = () =>
  gallery.value?.querySelectorAll<HTMLImageElement>(".zoom img")[
    Math.min(index.value, 1)
  ];
const fluid = ref(true);
const hue = computed(() => fluidHue(props.note.coverParams?.fluid));
// 进度条颜色随封面色相变化，与默认主题保持同样的饱和度和亮度。
const tint = computed(() => `hsl(${175.3 + hue.value - 170} 63.2% 62.4%)`);

// 封面从卡片飞到详情，途中淡去作者和渐变；停稳后换成真正的内容。关闭时反向飞回。
const phase = ref<"measuring" | "moving" | "handoff" | "open" | "closing">(
  "measuring",
);
const flying = ref(true);
let leaving = false;
const DURATION = props.note.type === "text" ? 420 : 380;
const EASING =
  props.note.type === "pic"
    ? "cubic-bezier(.2,.8,.2,1)"
    : "cubic-bezier(.16,1,.3,1)";
const settled = computed(
  () => phase.value === "handoff" || phase.value === "open",
);

function flight(back = false) {
  const from = props.origin?.isConnected
    ? props.origin.getBoundingClientRect()
    : undefined;
  const el = proxy.value;
  if (!from || !onScreen(from) || !visual.value || !el || !canFly(el)) return;
  const style = getComputedStyle(visual.value);
  const area = visual.value.getBoundingClientRect();
  const inset = props.note.type === "pic" ? Number.parseFloat(style.gap) : 0;
  const target = contain(
    {
      left: area.left + inset,
      top: area.top,
      width: area.width - 2 * inset,
      height: area.height,
    },
    props.note.ratio,
  );
  el.style.setProperty("--origin", `${from.width}px`);
  el.style.setProperty("--fit", String(target.width / from.width));
  fade(el.querySelector(".decor"), back ? 0 : 1, back ? 1 : 0, 0.55 * DURATION);
  if (back) fade(el, 1, 0, 80, DURATION - 80);
  return fly(el, from, target, {
    duration: DURATION,
    easing: EASING,
    radius: [0, Number.parseFloat(style.borderRadius) || 0],
    back,
  }).finished;
}
const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

onMounted(async () => {
  modal.value?.showModal();
  await nextTick();
  const motion = flight();
  phase.value = "moving";
  if (motion) {
    await motion.catch(() => {});
    if (leaving) return;
    phase.value = "handoff";
    await wait(120);
  }
  if (leaving) return;
  phase.value = "open";
  flying.value = false;
});
async function close() {
  if (leaving) return;
  leaving = true;
  flying.value = true;
  await nextTick();
  const motion = flight(true);
  if (!motion) flying.value = false;
  phase.value = "closing";
  if (canFly(modal.value))
    await Promise.all([motion?.catch(() => {}), wait(420)]);
  modal.value?.close();
}
function zoom(src: string) {
  if (!carousel.dragged() && !failed.value.has(src)) enlarged.value = true;
}
</script>

<template>
  <dialog
    ref="modal"
    class="detail"
    :class="[phase, { compact }]"
    :aria-label="`${note.author.name}的动态`"
    @close.self="emit('close')"
    @cancel.self.prevent="close"
    @keydown.left="carousel.step(-1)"
    @keydown.right="carousel.step(1)"
  >
    <div class="veil" @click="close" />
    <div class="shell">
      <div class="bar">
        <span>{{ typeLabels[note.type] }}</span>
        <button type="button" aria-label="关闭详情" @click="close" />
      </div>
      <div class="body">
        <div class="side">
          <div ref="visual" class="visual" :class="[note.type, { settled }]">
            <div
              v-if="note.type === 'pic' && note.pictures.length"
              ref="gallery"
              class="gallery"
              :class="{ dragging: carousel.dragging.value }"
              v-on="carousel.handlers"
            >
              <div class="reel" :style="carousel.style()">
                <div v-for="(src, i) in note.pictures" :key="src" class="slide">
                  <button
                    v-if="Math.abs(i - index) <= 1"
                    type="button"
                    class="zoom"
                    aria-label="查看大图"
                    :disabled="failed.has(src)"
                    :tabindex="i === index ? 0 : -1"
                    @click="zoom(src)"
                  >
                    <img
                      v-if="failed.has(src)"
                      class="broken"
                      :src="ui('image-error')"
                      alt="图片暂时无法显示"
                    />
                    <img
                      v-else
                      :src="src"
                      :alt="note.title || '动态配图'"
                      draggable="false"
                      @error="failed.add(src)"
                    />
                  </button>
                </div>
              </div>
              <template v-if="note.pictures.length > 1">
                <button
                  v-if="index > 0"
                  type="button"
                  class="arrow prev"
                  aria-label="上一张"
                  @pointerdown.stop
                  @click="carousel.step(-1)"
                />
                <button
                  v-if="index < note.pictures.length - 1"
                  type="button"
                  class="arrow next"
                  aria-label="下一张"
                  @pointerdown.stop
                  @click="carousel.step(1)"
                />
                <span class="count" aria-live="polite"
                  >{{ index + 1 }}/{{ note.pictures.length }}</span
                >
              </template>
            </div>
            <div
              v-else-if="note.music"
              class="record"
              :style="{
                background: `hsl(${hue} 45% 94%)`,
                '--fill': tint,
              }"
            >
              <div class="disc">
                <img v-if="note.cover" :src="note.cover" alt="" />
              </div>
              <Fluid
                v-if="phase === 'open' && fluid"
                class="fluid"
                :params="note.coverParams?.fluid ?? {}"
                :playing="playing"
                @failed="fluid = false"
              />
              <button
                v-if="note.audio && !audioError"
                type="button"
                class="play"
                :aria-label="playing ? '暂停' : '播放'"
                @click="emit('toggle')"
              >
                <span class="rail"
                  ><i :style="{ transform: `scaleX(${progress})` }"
                /></span>
                <span class="transport"><PlayToggle :playing="playing" /></span>
              </button>
            </div>
            <Cover v-else :note="note" :emojis="emojis" detail />
          </div>
        </div>
        <div class="copy">
          <div
            class="author"
            :style="{
              color:
                color(note.displayParams?.detailAuthorNameColor) ??
                color(note.displayParams?.authorNameColor),
            }"
          >
            <img :src="note.author.avatar || ui('avatar_default')" alt="" />
            <span>{{ note.author.name }}</span>
          </div>
          <div class="reading" :class="{ wide: note.music }">
            <div v-if="note.music" class="song" :class="{ playing }">
              <span class="bars" aria-hidden="true"
                ><i v-for="i in 6" :key="i"
              /></span>
              <div>
                <Marquee
                  class="name"
                  :text="note.title || note.music.name || ''"
                />
                <Marquee
                  class="artist"
                  :text="note.content || note.music.artist || ''"
                />
              </div>
            </div>
            <RichText v-else :text="note.content" :emojis="emojis" />
            <div
              v-if="note.music && (!note.audio || audioError)"
              class="unavailable"
              role="alert"
            >
              暂无可播放的音源
            </div>
            <div class="people">
              <img :src="ui('like_inactive')" alt="" />
              <span v-if="note.likedBy.length"
                >{{
                  note.likedBy.map((a) => a.name).join("、")
                }}点赞了此帖</span
              >
              <span v-else class="none">点赞</span>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div v-if="flying" ref="proxy" class="proxy" :class="note.type">
      <div
        v-if="note.music"
        class="record"
        :style="{ background: `hsl(${hue} 45% 94%)` }"
      >
        <img v-if="note.cover" class="full" :src="note.cover" alt="" />
      </div>
      <Cover
        v-else-if="note.type === 'text'"
        :note="note"
        :emojis="emojis"
        detail
      />
      <img v-else-if="note.cover" class="full" :src="note.cover" alt="" />
      <div class="decor">
        <Cover :note="{ ...note, cover: '' }" :emojis="emojis" bare />
      </div>
    </div>
    <Lightbox
      v-if="enlarged"
      v-model="index"
      :pictures="note.pictures"
      :title="note.title || '动态配图'"
      :origin="current"
      @close="enlarged = false"
    />
  </dialog>
</template>

<style scoped>
.detail {
  --du: min(100vw / 120, 100dvh / 67.5);
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  max-width: none;
  max-height: none;
  padding: 0;
  border: none;
  margin: 0;
  background: transparent;
  color: #333;
  font: var(--du)/normal var(--body);
  overflow: hidden;
  overscroll-behavior: contain;
  user-select: none;
}
.detail[open] {
  display: grid;
  place-items: center;
}
.detail::backdrop {
  background: none;
}
button {
  background: none;
  border: none;
  margin: 0;
  padding: 0;
  cursor: pointer;
  font: inherit;
}
.veil {
  position: absolute;
  inset: 0;
  cursor: pointer;
  background: rgb(0 0 0 / 0.3);
  opacity: 0;
  transition: opacity 0.32s cubic-bezier(0.16, 1, 0.3, 1);
}
.shell {
  position: relative;
  top: 1.375em;
  left: 0.75em;
  width: 107.5em;
  max-width: calc(100% - 3.5em);
  height: 49.875em;
  display: flex;
  flex-direction: column;
  border-radius: 1.5em;
}
.shell::before,
.shell::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
}
.shell::before {
  background: rgb(255 255 255 / 0.08);
  backdrop-filter: blur(1.125em);
}
.shell::after {
  box-shadow: 0 1.125em 4.375em rgb(0 0 0 / 0.24);
}
.shell::before,
.shell::after,
.shell > * {
  opacity: 0;
  transition: opacity 0.36s cubic-bezier(0.16, 1, 0.3, 1);
}
.detail:not(.measuring, .closing) :is(.veil, .shell > *),
.detail:not(.measuring, .closing) .shell::before,
.detail:not(.measuring, .closing) .shell::after {
  opacity: 1;
}
.closing :is(.veil, .shell > *),
.closing .shell::before,
.closing .shell::after {
  pointer-events: none;
  transition-duration: 0.42s;
  transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
}
.bar,
.author,
.people,
.song {
  display: flex;
  align-items: center;
}
.bar {
  position: relative;
  z-index: 2;
  flex: none;
  height: 2.9375em;
  padding: 0 0.5em 0 1.5625em;
  justify-content: space-between;
  background: white;
  border-radius: 1.5em 1.5em 0 0;
}
.bar span {
  font: 1.375em/1 var(--mono);
  color: #8c8c8c;
}
.bar button {
  position: relative;
  width: 2.5em;
  height: 2.5em;
  border: 0.0625em solid rgb(10 164 167 / 0.24);
  border-radius: 50%;
  color: black;
  background: #29ddd7;
  transition: background 0.15s;
}
.bar button:hover {
  background: #fff;
}
.bar button::before,
.bar button::after {
  content: "";
  position: absolute;
  top: calc(50% - 0.09375em);
  left: calc(50% - 1em);
  width: 2em;
  height: 0.1875em;
  border-radius: 0.09375em;
  background: currentColor;
  transform: rotate(45deg);
}
.bar button::after {
  transform: rotate(-45deg);
}
.body {
  position: relative;
  z-index: 1;
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
  background: rgb(255 255 255 / 0.56);
  border-radius: 0 0 1.5em 1.5em;
}
.side {
  position: relative;
  flex: 3 60%;
  min-width: 0;
  overflow: hidden;
}
.visual {
  position: absolute;
  inset: 2.3125em 1.3125em 1.75em 1.875em;
  display: flex;
  gap: 0.5em;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 1em;
  opacity: 0;
  transition: opacity 0.12s cubic-bezier(0.16, 1, 0.3, 1);
}
.visual.settled {
  opacity: 1;
}
.visual > .cover,
.visual > .record {
  max-height: 100%;
  border-radius: 1em;
  overflow: hidden;
}
.gallery {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  touch-action: pan-y;
}
.reel {
  display: flex;
  width: 100%;
  height: 100%;
  transition: transform 0s cubic-bezier(0.33, 1, 0.68, 1);
}
.slide {
  flex: 0 0 100%;
  width: 100%;
  height: 100%;
  padding: 0 0.5em;
}
.zoom {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  cursor: zoom-in;
}
.dragging,
.dragging .zoom {
  cursor: grabbing;
}
.zoom img {
  display: block;
  max-width: 100%;
  max-height: 100%;
  border-radius: 1em;
}
.zoom .broken {
  width: 15.625em;
  border-radius: 0;
}
.arrow {
  position: absolute;
  top: 50%;
  width: 4em;
  height: 4em;
  border-radius: 50%;
  background: rgb(255 255 255 / 0.82);
  transform: translateY(-50%);
  transition: background 0.15s;
  animation: appear 0.28s cubic-bezier(0.16, 1, 0.3, 1) 0.1s both;
}
.arrow:hover {
  background: #fff;
}
.arrow::before {
  content: "";
  position: absolute;
  top: 50%;
  left: 50%;
  box-sizing: border-box;
  width: 0.875em;
  height: 0.875em;
  border: solid #333;
  border-width: 0.1875em 0.1875em 0 0;
  transform: translate(-65%, -50%) rotate(45deg);
}
.prev {
  left: 0.75em;
}
.prev::before {
  transform: translate(-35%, -50%) rotate(-135deg);
}
.next {
  right: 0.75em;
}
.count {
  position: absolute;
  top: calc(var(--du) * 0.75);
  right: 0;
  padding: calc(0.1875 * var(--du)) calc(1.375 * var(--du));
  font: 1.75em var(--mono);
  background: rgb(0 0 0 / 0.36);
  color: #e4e4e4;
  border-radius: calc(1.3125 * var(--du));
  pointer-events: none;
  animation: appear 0.28s cubic-bezier(0.16, 1, 0.3, 1) 0.1s both;
}
@keyframes appear {
  from {
    opacity: 0;
  }
}
.record {
  position: relative;
  width: 100%;
  aspect-ratio: 741/509;
}
.disc,
.fluid {
  position: absolute;
  top: 50%;
  left: 25%;
  width: 50%;
  aspect-ratio: 1;
  transform: translateY(-50%);
}
.disc {
  border-radius: 50%;
  overflow: hidden;
}
.disc img {
  position: absolute;
  top: -50%;
  left: -50%;
  width: 200%;
  max-width: none;
  height: 200%;
  object-fit: cover;
}
.fluid {
  animation: appear 0.12s ease both;
}
.play {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.play:focus-visible {
  outline: 0.125em solid var(--fill);
  outline-offset: -0.25em;
}
.rail {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -0.25em;
  height: 1em;
  overflow: hidden;
}
.rail i {
  display: block;
  height: 100%;
  background: var(--fill);
  transform-origin: 0;
  transition: transform 0.25s linear;
}
.transport {
  position: absolute;
  right: 1.875em;
  bottom: 1.875em;
  width: 5.5625em;
  height: 5.5em;
  animation: pop 0.38s cubic-bezier(0.16, 1, 0.3, 1);
}
@keyframes pop {
  from {
    transform: scale(0);
  }
}
.copy {
  flex: 2 40%;
  display: flex;
  flex-direction: column;
  min-width: 20em;
  min-height: 0;
  padding: 2.3125em 1.5em 1.75em 1.375em;
}
.author {
  flex: none;
  margin: 0 0 1.0625em -0.75em;
}
.author img {
  display: block;
  flex: none;
  width: 4.5em;
  height: 4.5em;
  border-radius: 50%;
  object-fit: cover;
  background: #656565;
}
.author span {
  margin-left: calc(0.75 * var(--du));
  font: 1.875em var(--bold);
  overflow-wrap: anywhere;
}
.reading {
  flex: 1;
  min-height: 0;
  margin-left: -1em;
  padding: 0 1.5em 0 1em;
  overflow: hidden auto;
  overflow-wrap: anywhere;
  overscroll-behavior: contain;
}
.reading.wide {
  padding-right: 0;
}
.reading::-webkit-scrollbar {
  width: 0.625em;
}
.reading::-webkit-scrollbar-thumb {
  border-radius: 0.1875em;
  background: #a7a8a4;
}
.reading .markup {
  display: block;
  margin-bottom: var(--du);
  font: 1.6875em/1.5 var(--mono);
  color: #161616;
}
.people {
  padding: 0.75em 0 2.5em;
}
.people img {
  display: block;
  flex: none;
  width: 4em;
  height: 4em;
  object-fit: contain;
}
.people span {
  flex: 1;
  min-width: 0;
  margin-left: calc(0.625 * var(--du));
  font: 1.625em/1.3 var(--bold);
  color: #252525;
}
.people .none {
  color: #828282;
}
.song {
  margin: 0.25em 0.625em 1.25em 0;
  padding: 0.625em 1.25em;
  background: rgb(255 255 255 / 0.8);
}
.song > div {
  min-width: 0;
  margin-left: 1em;
}
.name,
.artist {
  font-size: 1.75em;
  color: #1e1e1e;
}
.artist {
  margin-top: calc(0.125 * var(--du));
  color: #848484;
}
.unavailable {
  font: 1.375em var(--body);
}
.bars {
  flex: none;
  display: flex;
  align-items: flex-end;
  gap: 0.1875em;
  width: 3.1875em;
  height: 2.5em;
}
.bars i {
  flex: none;
  width: 0.375em;
  height: 100%;
  background: #c5c5c5;
  transform: scaleY(var(--rest));
  transform-origin: 50% 100%;
  animation: bounce var(--beat) linear infinite paused;
}
.playing .bars i {
  animation-play-state: running;
}
.bars i:nth-child(1) {
  --rest: 0.68;
  --beat: 5.63s;
  --b1: 0.24;
  --b2: 0.92;
  --b3: 0.4;
  --b4: 0.15;
  --b5: 0.78;
  --b6: 0.33;
  --b7: 0.97;
  --b8: 0.52;
}
.bars i:nth-child(2) {
  --rest: 0.87;
  --beat: 5.87s;
  --b1: 0.36;
  --b2: 0.7;
  --b3: 0.12;
  --b4: 0.95;
  --b5: 0.46;
  --b6: 0.82;
  --b7: 0.2;
  --b8: 0.6;
}
.bars i:nth-child(3) {
  --rest: 1;
  --beat: 5.49s;
  --b1: 0.45;
  --b2: 0.18;
  --b3: 0.76;
  --b4: 0.3;
  --b5: 0.88;
  --b6: 0.55;
  --b7: 0.1;
  --b8: 0.67;
}
.bars i:nth-child(4) {
  --rest: 0.73;
  --beat: 5.09s;
  --b1: 0.2;
  --b2: 0.58;
  --b3: 0.94;
  --b4: 0.38;
  --b5: 0.13;
  --b6: 0.84;
  --b7: 0.44;
  --b8: 0.27;
}
.bars i:nth-child(5) {
  --rest: 0.64;
  --beat: 4.8s;
  --b1: 0.9;
  --b2: 0.28;
  --b3: 0.5;
  --b4: 0.11;
  --b5: 0.72;
  --b6: 0.98;
  --b7: 0.35;
  --b8: 0.8;
}
.bars i:nth-child(6) {
  --rest: 0.48;
  --beat: 5.36s;
  --b1: 0.16;
  --b2: 0.8;
  --b3: 0.34;
  --b4: 0.66;
  --b5: 0.1;
  --b6: 0.92;
  --b7: 0.57;
  --b8: 0.25;
}
@keyframes bounce {
  0%,
  100% {
    transform: scaleY(var(--rest));
  }
  11% {
    transform: scaleY(var(--b1));
  }
  23% {
    transform: scaleY(var(--b2));
  }
  34% {
    transform: scaleY(var(--b3));
  }
  45% {
    transform: scaleY(var(--b4));
  }
  59% {
    transform: scaleY(var(--b5));
  }
  69% {
    transform: scaleY(var(--b6));
  }
  83% {
    transform: scaleY(var(--b7));
  }
  94% {
    transform: scaleY(var(--b8));
  }
}
.proxy {
  position: fixed;
  z-index: 3;
  overflow: hidden;
  pointer-events: none;
  transform-origin: 0 0;
  will-change: transform, opacity;
}
.handoff .proxy {
  opacity: 0;
  transition: opacity 80ms cubic-bezier(0.16, 1, 0.3, 1) 40ms;
}
.proxy .full {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.decor {
  position: absolute;
  top: 0;
  left: 0;
  width: var(--origin);
  transform: scale(var(--fit));
  transform-origin: 0 0;
}
.detail :deep(*) {
  box-sizing: border-box;
}
@media (max-width: 639px) {
  .compact {
    --du: 11px;
  }
  .compact .shell {
    width: 94vw;
    max-width: none;
    height: fit-content;
    max-height: 90dvh;
    left: 0;
    top: 0;
  }
  .compact .body {
    display: block;
    overflow-y: auto;
  }
  .compact .side {
    height: 40dvh;
  }
  .compact .copy {
    padding: 1.5em;
  }
  .compact .reading {
    overflow: visible;
  }
}
@media (prefers-reduced-motion: reduce) {
  .veil,
  .shell::before,
  .shell::after,
  .shell > *,
  .visual {
    transition-duration: 80ms !important;
  }
  .transport,
  .bars i {
    animation: none;
  }
}
</style>
