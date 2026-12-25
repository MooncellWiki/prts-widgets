<script setup lang="ts">
import { computed } from "vue";

import { TORAPPU_ENDPOINT } from "@/utils/consts";

const props = defineProps<{
  voiceData: Record<string, string[]>;
  mapping: Record<string, string>;
  avatarMapping: Record<string, string>;
  charMapping: Record<string, string>;
}>();

const getAvatarURL = (voiceId: string) => {
  const avatarId = props.avatarMapping[voiceId] || voiceId;
  return new URL(
    `/assets/char_avatar/${encodeURIComponent(avatarId)}.png`,
    TORAPPU_ENDPOINT,
  ).toString();
};

const sortedVoiceData = computed(() => {
  const sortedCvNames = Object.keys(props.voiceData).sort((cvNameA, cvNameB) =>
    cvNameA.localeCompare(cvNameB),
  );

  return sortedCvNames.map((cvName) => ({
    cvName,
    voices: props.voiceData[cvName].map((voiceId) => ({
      voiceId,
      page: props.mapping[props.charMapping[voiceId] || voiceId],
      avatar: getAvatarURL(voiceId),
    })),
  }));
});
</script>

<template>
  <section v-for="item in sortedVoiceData" :key="item.cvName" class="cv-row">
    <h2 :id="item.cvName" class="cv-name">{{ item.cvName }}</h2>
    <div class="cv-avatars">
      <a
        v-for="voice in item.voices"
        :key="voice.voiceId"
        class="cv-avatar ak-avatar ak-avatar--xl"
        :href="`/w/${voice.page}`"
        :title="voice.page"
      >
        <img
          :src="voice.avatar"
          :alt="voice.page"
          loading="lazy"
          width="80"
          height="80"
        />
      </a>
    </div>
  </section>
</template>

<style scoped lang="scss">
// 一位声优一行：名字一列、头像一列，行间细线
.cv-row {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  gap: var(--ak-space-2) var(--ak-space-4);
  padding: var(--ak-space-4) 0;
  border-bottom: 1px solid var(--ak-border-subtle);

  &:first-child {
    padding-top: 0;
  }

  &:last-child {
    border-bottom: 0;
  }

  // 手机上名字叠在头像上方
  .cv--narrow & {
    grid-template-columns: minmax(0, 1fr);
    padding: var(--ak-space-3) 0;
  }
}

.cv-name {
  // 写全外观：Vector / Minerva 给正文里的 h2 指定了衬线字和内边距
  margin: 0;
  padding: 0;
  font: 700 var(--ak-fs-body) / var(--ak-lh-tight) var(--ak-font-body);
  overflow-wrap: anywhere;
  scroll-margin-top: var(--ak-space-4);

  // 页眉吸顶只有 Arknights 皮肤有：从 #语言：声优 跳过来时让出页眉
  .skin-arknights & {
    scroll-margin-top: calc(var(--ak-header-h) + var(--ak-space-4));
  }
}

.cv-avatars {
  display: grid;
  grid-template-columns: repeat(auto-fill, 80px);
  gap: var(--ak-space-2);

  // 手机上头像按列宽伸缩，铺满一行
  .cv--narrow & {
    grid-template-columns: repeat(auto-fill, minmax(60px, 1fr));
  }
}

.cv-avatar {
  box-sizing: border-box;
  border-radius: 0;
  // 头像还没取到时浏览器会画 alt（干员名）；.ak-avatar 的字号是给缩写用的 32px，名字放不下
  font: 400 var(--ak-fs-xs) / var(--ak-lh-tight) var(--ak-font-body);
  transition: border-color var(--ak-dur-fast);

  &:hover {
    border-color: var(--ak-accent);
  }

  .cv--narrow & {
    width: auto;
    height: auto;
    aspect-ratio: 1;
  }
}
</style>
