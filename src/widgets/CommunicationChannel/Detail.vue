<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from "vue";

import { useSwipe } from "@vueuse/core";

import Cover from "./Cover.vue";
import RichText from "./RichText.vue";
import { color, typeLabels, ui, type Note } from "./source";

const props = defineProps<{
  note: Note;
  origin?: HTMLElement;
  emojis: Record<string, string>;
  compact?: boolean;
  playing: boolean;
  progress: number;
  audioError: boolean;
}>();
defineEmits<{ close: []; toggle: [] }>();
const modal = useTemplateRef("modal");
const lightbox = useTemplateRef("lightbox");

const index = ref(0);
const picture = computed(() => props.note.pictures[index.value]);
const failed = ref(false);

function step(delta: number) {
  const next = index.value + delta;
  if (next < 0 || next >= props.note.pictures.length) return;
  index.value = next;
  failed.value = false;
}
const visual = useTemplateRef("visual");
function transition(reverse = false) {
  const from = props.origin?.getBoundingClientRect();
  const target = visual.value;
  if (
    !target?.animate ||
    !from?.width ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const to = target.getBoundingClientRect();
  if (!to.width) return;
  const x = from.x + from.width / 2 - to.x - to.width / 2;
  const y = from.y + from.height / 2 - to.y - to.height / 2;
  const scale = from.width / to.width;
  const transform = `translate(${x}px, ${y}px) scale(${scale})`;
  return target.animate(
    [
      { transform, opacity: 0.7 },
      { transform: "none", opacity: 1 },
    ],
    {
      duration: reverse ? 280 : 380,
      easing: "cubic-bezier(.16,1,.3,1)",
      direction: reverse ? "reverse" : "normal",
    },
  );
}
let closing = false;
function close() {
  if (closing) return;
  closing = true;
  const motion = transition(true);
  if (!motion) {
    modal.value?.close();
    return;
  }
  motion.onfinish = motion.oncancel = () => modal.value?.close();
}
onMounted(() => {
  modal.value?.showModal();
  transition();
});
for (const target of [useTemplateRef("gallery"), lightbox]) {
  useSwipe(target, {
    threshold: 50,
    onSwipeEnd(_, direction) {
      if (direction === "left") step(1);
      if (direction === "right") step(-1);
    },
  });
}
</script>

<template>
  <dialog
    ref="modal"
    class="detail"
    :class="{ compact }"
    :aria-label="`${note.author.name}的动态`"
    @close.self="$emit('close')"
    @click.self="close"
    @cancel.self.prevent="close"
    @keydown.left="step(-1)"
    @keydown.right="step(1)"
  >
    <div class="shell">
      <div class="bar">
        <span>{{ typeLabels[note.type] }}</span>
        <button type="button" aria-label="关闭详情" @click="close" />
      </div>
      <div class="body">
        <div ref="visual" class="visual">
          <div
            v-if="note.type === 'pic' && picture"
            ref="gallery"
            class="gallery"
          >
            <button
              type="button"
              class="zoom"
              aria-label="查看大图"
              :disabled="failed"
              @click="lightbox?.showModal()"
            >
              <span v-if="failed">图片暂时无法显示</span>
              <img
                v-else
                :key="picture"
                :src="picture"
                :alt="note.title || '动态配图'"
                @error="failed = true"
              />
            </button>
            <template v-if="note.pictures.length > 1">
              <button
                v-if="index > 0"
                type="button"
                class="arrow prev"
                aria-label="上一张"
                @click="step(-1)"
              />
              <button
                v-if="index < note.pictures.length - 1"
                type="button"
                class="arrow next"
                aria-label="下一张"
                @click="step(1)"
              />
              <span class="count" aria-live="polite"
                >{{ index + 1 }}/{{ note.pictures.length }}</span
              >
            </template>
          </div>
          <div v-else class="media">
            <div
              v-if="note.music"
              class="record"
              :style="{ '--hue': Number(note.coverParams?.fluid?.hue ?? 170) }"
            >
              <div class="disc">
                <img v-if="note.cover" :src="note.cover" alt="" />
              </div>
              <button
                v-if="note.audio && !audioError"
                type="button"
                class="play"
                :class="{ playing }"
                :aria-label="playing ? '暂停' : '播放'"
                @click="$emit('toggle')"
              >
                <span class="transport"><img :src="ui('play')" alt="" /></span>
                <span
                  class="position"
                  :style="{ transform: `scaleX(${progress})` }"
                />
              </button>
            </div>
            <Cover v-else :note="note" :emojis="emojis" detail />
          </div>
        </div>
        <div class="copy">
          <div
            class="author"
            :style="{ color: color(note.displayParams?.detailAuthorNameColor) }"
          >
            <img :src="note.author.avatar || ui('avatar_default')" alt="" />
            <span>{{ note.author.name }}</span>
          </div>
          <div class="reading">
            <div v-if="note.music" class="song" :class="{ playing }">
              <svg viewBox="0 0 40 32" fill="currentColor" aria-hidden="true">
                <path
                  d="M0 11h5v21H0zM7 4h5v28H7zM14 0h5v32h-5zM21 9h5v23h-5zM28 12h5v20h-5zM35 17h5v15h-5z"
                />
              </svg>
              <div>
                <span>{{ note.title || note.music.name }}</span><span>{{
                  note.content || note.music.artist
                }}</span>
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
    <dialog
      v-if="picture"
      ref="lightbox"
      class="lightbox"
      aria-label="大图浏览"
      @click.self="lightbox?.close()"
    >
      <img
        :src="picture"
        :alt="note.title || '动态配图'"
        @click="lightbox?.close()"
      />
      <button
        type="button"
        class="dismiss"
        aria-label="关闭大图"
        @click="lightbox?.close()"
      />
      <div class="pager">
        <button
          type="button"
          aria-label="上一张"
          :disabled="index === 0"
          @click="step(-1)"
        >
          <img :src="ui('back')" alt="" />
        </button>
        <span aria-live="polite"
          >{{ index + 1 }}/{{ note.pictures.length }}</span
        >
        <button
          type="button"
          aria-label="下一张"
          :disabled="index === note.pictures.length - 1"
          @click="step(1)"
        >
          <img :src="ui('back')" alt="" />
        </button>
      </div>
    </dialog>
  </dialog>
</template>

<style scoped>
dialog {
  --du: min(100vw / 120, 100dvh / 67.5);
  width: 100vw;
  height: 100dvh;
  max-width: none;
  max-height: none;
  padding: 0;
  border: none;
  margin: auto;
  background: transparent;
  color: #333;
  font: var(--du)/normal var(--body);
  overflow: hidden;
  overscroll-behavior: contain;
}
dialog[open] {
  display: grid;
  place-items: center;
}
.detail::backdrop {
  background: rgb(0 0 0/0.3);
}
button {
  background: none;
  border: none;
  margin: 0;
  padding: 0;
  cursor: pointer;
  display: grid;
  place-items: center;
  font: inherit;
}
.shell {
  position: relative;
  top: 1.375em;
  left: 0.75em;
  width: 107.5em;
  height: 49.875em;
  display: flex;
  flex-direction: column;
  border-radius: 1.5em;
  overflow: hidden;
  backdrop-filter: blur(1.125em);
  box-shadow: 0 0.375em 2.5em #0003;
}
.bar,
.author,
.people,
.pager,
.song {
  display: flex;
  align-items: center;
}
.bar {
  background: white;
  height: 2.9375em;
  flex: none;
  padding: 0 0.5em 0 1.5625em;
  justify-content: space-between;
}
.bar span {
  font: 1.375em/1 var(--mono);
  color: #8c8c8c;
}
.bar button,
.dismiss {
  width: 2.5em;
  height: 2.5em;
  border-radius: 50%;
  background: #29ddd7;
  position: relative;
}
.bar button::before,
.bar button::after,
.dismiss::before,
.dismiss::after {
  content: "";
  height: 0.1875em;
  width: 2em;
  position: absolute;
  background: currentColor;
  transform: rotate(45deg);
  border-radius: 1em;
}
.bar button::after,
.dismiss::after {
  transform: rotate(-45deg);
}
.bar button:hover {
  background: #eee;
}
.body {
  min-height: 0;
  flex: 1;
  display: grid;
  grid-template-columns: 60% 40%;
  background: rgb(255 255 255/0.56);
}
.visual {
  position: relative;
}
.gallery,
.media {
  position: absolute;
  inset: 2.3125em 1.3125em 1.75em 1.875em;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 1em;
}
.media .cover,
.record {
  width: 100%;
  max-height: 100%;
  border-radius: 1em;
  overflow: hidden;
}
.record {
  aspect-ratio: 741/509;
  background: hsl(var(--hue) 50% 94%);
  display: grid;
  place-items: center;
  position: relative;
}
.disc {
  border-radius: 50%;
  overflow: hidden;
  width: 50%;
  aspect-ratio: 1;
  position: relative;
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
.play {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.position {
  position: absolute;
  bottom: -0.25em;
  left: 0;
  right: 0;
  height: 1em;
  background: #62dbd2;
  transform-origin: left;
  transition: transform 0.25s linear;
}
.transport {
  display: grid;
  place-items: center;
  position: absolute;
  right: 1.875em;
  bottom: 1.875em;
  width: 5.5625em;
  height: 5.5em;
}
.play img {
  width: 100%;
}
.unavailable {
  font: 1.375em var(--body);
}
.play.playing .transport {
  border-radius: 50%;
  background: #29ddd7;
}
.play.playing img {
  display: none;
}
.play.playing .transport::before {
  content: "";
  width: 0.65em;
  height: 2.2em;
  border-inline: 0.55em solid black;
}
.zoom {
  width: 100%;
  height: 100%;
  padding-inline: 0.5em;
  display: flex;
  justify-content: center;
  touch-action: pan-y;
  cursor: zoom-in;
}
.zoom img {
  display: block;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 1em;
}
.arrow {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  border-radius: 50%;
  width: 4em;
  height: 4em;
  background: #ffffffd1;
}
.arrow::before {
  content: "";
  width: 0.875em;
  height: 0.875em;
  border: solid #333;
  border-width: 0.1875em 0.1875em 0 0;
  transform: translateX(-15%) rotate(45deg);
}
.prev {
  left: 0.75em;
  transform: translateY(-50%) rotate(180deg);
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
  background: #0005;
  color: #e4e4e4;
  border-radius: 1em;
  pointer-events: none;
}
.copy {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 2.3125em 1.5em 1.75em 1.375em;
}
.author {
  flex: none;
  gap: 0.75em;
  margin: 0 0 1.0625em -0.75em;
}
.author img {
  display: block;
  width: 4.5em;
  height: 4.5em;
  border-radius: 50%;
  object-fit: cover;
  background: #656565;
}
.author span {
  font: 1.875em var(--bold);
  overflow-wrap: anywhere;
}
.reading {
  overflow: auto;
  scrollbar-width: thin;
  overflow-wrap: anywhere;
  overscroll-behavior: contain;
  padding-right: 1.5em;
}
.reading .markup {
  display: block;
  margin-bottom: var(--du);
  font: 1.6875em/1.5 var(--mono);
  color: #161616;
}
.people {
  gap: 0.625em;
  padding: 0.75em 0 2.5em;
}
.people img {
  display: block;
  flex: none;
  width: 4em;
  height: 4em;
}
.people span {
  font: 1.625em/1.3 var(--bold);
  color: #252525;
}
.people .none {
  color: #828282;
}
.song {
  margin: 0.25em -0.9em 1.25em 0;
  gap: 1em;
  background: #fffc;
  padding: 0.5em 1.3125em;
}
.song svg {
  flex: none;
  width: 3.125em;
  color: #c4c4c4;
}
.song.playing svg {
  color: #13aeac;
}
.song span {
  display: block;
  font-size: 1.75em;
  line-height: 1.5;
  color: #1e1e1e;
}
.song span + span {
  color: #848484;
}
.lightbox::backdrop {
  backdrop-filter: blur(1.75em);
  background: rgb(255 255 255/0.18);
}
.lightbox[open] {
  padding: 2.5em 8em 8.4375em;
}
.lightbox > img {
  display: block;
  cursor: zoom-out;
  width: 100%;
  height: 100%;
  min-height: 0;
  object-fit: contain;
  touch-action: pan-y pinch-zoom;
}
.dismiss {
  position: absolute;
  top: 2.125em;
  right: 2.5em;
  width: 4em;
  height: 4em;
  background: #0004;
  color: white;
}
.dismiss::before,
.dismiss::after {
  width: 2.25em;
  height: 0.25em;
}
.pager {
  position: absolute;
  bottom: 1.1875em;
  width: 33em;
  height: 6.25em;
  border-radius: 3.125em;
  background: #0008;
  color: white;
}
.pager button {
  flex: 1;
  height: 100%;
}
.pager img {
  width: 5.0625em;
  filter: invert(1);
}
.pager button:disabled {
  opacity: 0.24;
  cursor: default;
}
.pager button:last-child img {
  transform: rotate(180deg);
}
.pager span {
  width: 33.333%;
  text-align: center;
  font: 2.1875em/1.6 var(--mono);
  border-inline: 1px solid #fff8;
}
@media (max-width: 639px) {
  .compact {
    --du: 11px;
  }
  .compact .shell {
    width: 94vw;
    height: fit-content;
    max-height: 90dvh;
    left: 0;
    top: 0;
  }
  .compact .body {
    display: block;
    overflow-y: auto;
  }
  .compact .visual {
    height: 40dvh;
  }
  .compact .copy {
    padding: 1.5em;
  }
  .compact .reading {
    padding: 0;
    overflow: visible;
  }
}
@media (prefers-reduced-motion: no-preference) {
  dialog[open] .shell {
    animation: open 0.28s ease-out;
  }
  @keyframes open {
    from {
      opacity: 0;
      transform: scale(0.95);
    }
  }
}
</style>
