<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from "vue";

import { AkIcon } from "@mooncellwiki/prts-design-vue";
import { useSwipe } from "@vueuse/core";

import Cover from "./Cover.vue";
import RichText from "./RichText.vue";
import { color, typeLabels, type Note } from "./source";

const props = defineProps<{ note: Note; emojis: Record<string, string> }>();
defineEmits<{ close: [] }>();
const modal = useTemplateRef("modal");
const lightbox = useTemplateRef("lightbox");
const player = useTemplateRef("player");
const index = ref(0);
const picture = computed(() => props.note.pictures[index.value]);
const failed = ref(false);
const audioError = ref(false);
function step(delta: number) {
  const count = props.note.pictures.length;
  if (count < 2) return;
  index.value = (index.value + delta + count) % count;
  failed.value = false;
}
onMounted(() => modal.value?.showModal());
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
    :aria-label="`${note.author.name}的动态`"
    @close.self="
      player?.pause();
      $emit('close');
    "
    @click.self="modal?.close()"
    @keydown.left="step(-1)"
    @keydown.right="step(1)"
  >
    <div class="shell">
      <div class="bar">
        <span>{{ typeLabels[note.type] }}</span>{{ note.labels }}
        <button type="button" aria-label="关闭详情" @click="modal?.close()">
          <AkIcon name="x" :size="22" />
        </button>
      </div>
      <div class="body">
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
        </div>
        <div v-else class="media">
          <Cover :note="note" :emojis="emojis" detail />
          <audio
            v-if="note.audio"
            ref="player"
            :src="note.audio"
            controls
            preload="none"
            @error="audioError = true"
          />
        </div>
        <div class="copy">
          <div
            class="author"
            :style="{ color: color(note.displayParams?.detailAuthorNameColor) }"
          >
            <img v-if="note.author.avatar" :src="note.author.avatar" alt="" />
            {{ note.author.name }}
          </div>
          <div v-if="note.music" class="song">
            <strong>{{ note.music.name || note.title }}</strong>
            <span>{{ note.music.artist }}</span>
            <small v-if="audioError || !note.audio">{{
              audioError ? "音频加载失败" : "暂无可播放的音源"
            }}</small>
          </div>
          <strong v-else-if="note.type === 'pic' && note.title">{{
            note.title
          }}</strong>
          <RichText :text="note.content" :emojis="emojis" />
          <div v-if="note.likedBy.length" class="people">
            <span v-for="person in note.likedBy" :key="person.name">
              <img
                v-if="person.avatar"
                :src="person.avatar"
                alt=""
                loading="lazy"
              />{{ person.name }}
            </span>
            赞过
          </div>
        </div>
        <div v-if="note.pictures.length > 1" class="pager">
          <button type="button" aria-label="上一张" @click="step(-1)">
            <AkIcon name="chevron-left" :size="20" />
          </button>
          <span aria-live="polite"
            >{{ index + 1 }} / {{ note.pictures.length }}</span
          >
          <button type="button" aria-label="下一张" @click="step(1)">
            <AkIcon name="chevron-right" :size="20" />
          </button>
        </div>
      </div>
    </div>
    <dialog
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
      >
        <AkIcon name="x" :size="24" />
      </button>
      <div v-if="note.pictures.length > 1" class="pager">
        <button type="button" aria-label="上一张" @click="step(-1)">
          <AkIcon name="chevron-left" :size="24" />
        </button>
        <span aria-live="polite"
          >{{ index + 1 }} / {{ note.pictures.length }}</span
        >
        <button type="button" aria-label="下一张" @click="step(1)">
          <AkIcon name="chevron-right" :size="24" />
        </button>
      </div>
    </dialog>
  </dialog>
</template>

<style scoped>
dialog {
  padding: 0;
  border: 0;
  color: #232d36;
  overscroll-behavior: contain;
}
dialog::backdrop {
  background: #101b2b82;
  backdrop-filter: blur(12px);
}
.detail {
  border-radius: 18px;
  background: #edf2f5f5;
  width: min(1080px, 94vw);
  max-height: 92dvh;
  box-shadow: 0 20px 90px #10131f59;
}
.bar,
.author,
.people,
.people span,
.pager {
  display: flex;
  align-items: center;
  gap: var(--ak-space-2);
}
.bar {
  background: white;
  padding: var(--ak-space-1) var(--ak-space-3) var(--ak-space-1)
    var(--ak-space-5);
  font-size: var(--ak-fs-sm);
  color: #616d76;
  position: sticky;
  top: 0;
  z-index: 2;
}
.bar span,
.pager {
  font-family: var(--ak-font-mono);
}
button {
  display: grid;
  place-items: center;
  padding: 0;
  background: none;
  border: 0;
  margin: 0;
  cursor: pointer;
  color: inherit;
  width: 40px;
  height: 40px;
  border-radius: 50%;
}
button:hover {
  background: #849bad2e;
}
.bar button {
  margin-left: auto;
}
.body {
  display: grid;
  position: relative;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  height: min(70vh, 610px);
}
.gallery,
.media {
  min-height: 0;
  display: grid;
  place-items: center;
  position: relative;
  overflow: hidden;
  background: #17202d;
}
.media .cover {
  max-height: 100%;
}
.zoom {
  width: 100%;
  height: 100%;
  border-radius: 0;
  cursor: zoom-in;
  min-height: 0;
  touch-action: pan-y;
}
.zoom img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.media audio {
  position: absolute;
  bottom: var(--ak-space-4);
  width: 92%;
}
.copy {
  padding: clamp(var(--ak-space-4), 3vw, var(--ak-space-10));
  overflow-y: auto;
  overflow-wrap: anywhere;
  line-height: 1.9;
  overscroll-behavior: contain;
}
.copy > * {
  display: block;
  margin-bottom: var(--ak-space-4);
}
.copy .author {
  display: flex;
  font-weight: bold;
  font-size: 1.2em;
  line-height: 1.4;
}
.author img,
.people img {
  display: block;
  border-radius: 50%;
  width: 44px;
  aspect-ratio: 1;
  object-fit: cover;
}
.copy .people {
  display: flex;
  flex-wrap: wrap;
  padding-top: var(--ak-space-4);
  border-top: 1px solid #18233422;
  color: #586674;
  font-size: var(--ak-fs-sm);
}
.people img {
  width: 24px;
}
.song > * {
  display: block;
}
.song small {
  font-size: var(--ak-fs-xs);
  color: #556673;
}
.pager,
.dismiss {
  position: absolute;
  color: white;
  bottom: var(--ak-space-3);
  background: #101b2bc4;
  border-radius: 24px;
  left: 30%;
  transform: translateX(-50%);
  font-size: var(--ak-fs-sm);
}
.lightbox[open] {
  display: grid;
  place-items: center;
  width: 100vw;
  height: 100dvh;
  max-height: none;
  max-width: none;
  background: #09101ae8;
}
.lightbox img {
  display: block;
  max-width: 100%;
  max-height: 96dvh;
  cursor: zoom-out;
  touch-action: pan-y pinch-zoom;
}
.lightbox .pager {
  left: 50%;
}
.dismiss {
  left: auto;
  right: var(--ak-space-4);
  top: var(--ak-space-4);
  transform: none;
}
@media (max-width: 639px) {
  .body {
    display: block;
    height: auto;
  }
  .gallery,
  .media {
    height: 40dvh;
  }
  .body .pager {
    left: 50%;
    top: calc(40dvh - 50px);
    bottom: auto;
  }
  .copy {
    overflow: visible;
  }
}
@media (prefers-reduced-motion: no-preference) {
  dialog[open] {
    animation: open 0.24s ease-out;
  }
  @keyframes open {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.97);
    }
  }
}
</style>
