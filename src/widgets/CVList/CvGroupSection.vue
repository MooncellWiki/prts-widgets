<script setup lang="ts">
import { AkAvatar } from "@mooncellwiki/prts-design-vue";

import CvHighlight from "./CvHighlight.vue";
import { hashOfCv, shortLangName, UNKNOWN_CV_LABEL } from "./data";

import type { CvEntry, CvGroup, CvLang } from "./types";

const props = defineProps<{
  group: CvGroup;
  cols: number;
  foldedQuery: string;
  targetHash: string;
  speaks: Map<string, CvLang[]>;
  brokenAvatars: Set<string>;
}>();

const emit = defineEmits<{
  avatarError: [avatar: string];
}>();

function alsoLangs(cv: CvEntry): CvLang[] {
  if (!cv.name) return [];
  const langs = props.speaks.get(cv.name);
  return langs ? langs.filter((l) => l.key !== cv.lang.key) : [];
}
</script>

<template>
  <component
    :is="group.key ? 'section' : 'div'"
    class="cv-group"
    :class="{ 'cv-group--flat': !group.key }"
  >
    <h3 v-if="group.key" class="cv-group__head">
      <span
        class="cv-group__key"
        :class="{ 'cv-group__key--text': group.text }"
      >
        {{ group.key }}<small v-if="group.unit">{{ group.unit }}</small>
      </span>
      {{ " " }}
      <span>{{
        group.unknown || !group.count
          ? ""
          : `${group.count} 位${group.unit ? "配音" : ""}`
      }}</span>
    </h3>
    <ul class="cv-grid">
      <li
        v-for="cv in group.cvs"
        :key="`${cv.lang.key}:${cv.name}`"
        class="cv-item"
        :class="{ 'is-target': Boolean(cv.hash) && cv.hash === targetHash }"
        :style="{
          '--_s': Math.min(cv.list.length, cols),
          '--_ps': Math.min(cv.list.length, 4),
        }"
      >
        <h4 class="cv-name">
          <template v-if="cv.name">
            <a :href="cv.hash">
              <CvHighlight :text="cv.name" :query="foldedQuery" />
            </a>
            <a
              v-for="lang in alsoLangs(cv)"
              :key="lang.key"
              class="cv-also"
              :href="hashOfCv(lang.name, cv.name)"
            >
              另见{{ shortLangName(lang) }}
            </a>
          </template>
          <span v-else class="is-unknown">{{ UNKNOWN_CV_LABEL }}</span>
        </h4>
        <ul class="cv-ops">
          <li v-for="op in cv.list" :key="op.voiceId">
            <a class="cv-op" :href="op.href">
              <AkAvatar
                class="ak-r-avatar"
                :data-rarity="op.rarity || undefined"
              >
                <img
                  :src="op.avatarUrl"
                  alt=""
                  width="48"
                  height="48"
                  loading="lazy"
                  decoding="async"
                  referrerpolicy="no-referrer"
                  :class="{ 'is-broken': brokenAvatars.has(op.avatar) }"
                  @error="emit('avatarError', op.avatar)"
                />
              </AkAvatar>
              <span class="cv-op__text">
                <span class="cv-op__name">
                  <CvHighlight :text="op.name" :query="foldedQuery" />
                </span>
                <span v-if="op.skin" class="cv-op__skin">{{ op.skin }}</span>
              </span>
            </a>
          </li>
        </ul>
      </li>
    </ul>
  </component>
</template>

<style scoped lang="scss">
.cv-group {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);

  + .cv-group {
    border-top: 1px solid var(--ak-border-subtle);
  }
}

.cv-group__head {
  position: sticky;
  top: 0;
  align-self: start;
  margin: 0;
  padding: 10px 0 10px var(--ak-space-3);
  border: 0;
  color: var(--ak-fg-muted);
  font: 400 var(--ak-fs-xs) / 1.3 var(--ak-font-body);

  .skin-arknights & {
    top: var(--ak-header-h);
  }
}

.cv-group__key {
  display: block;
  color: var(--ak-fg);
  font-size: var(--ak-fs-body-lg);
  font-weight: 700;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;

  > small {
    margin-left: 1px;
    color: var(--ak-fg-muted);
    font-size: var(--ak-fs-xs);
    font-weight: 400;
  }
}

.cv-group__key--text {
  font-size: var(--ak-fs-sm);
  line-height: 1.35;
}

.cv-group--flat {
  grid-template-columns: minmax(0, 1fr);

  > .cv-grid {
    padding-left: var(--ak-space-3);
  }
}

// 每位配音占两行（名字一行、干员一行），用 subgrid 和同排的对齐：有人的名字折行时，整排的横线和头像照样齐。
// 不认 subgrid 时各排各的，只是不对齐。
.cv-grid {
  display: grid;
  grid-template-columns: repeat(var(--cv-cols, 6), minmax(0, 1fr));
  column-gap: var(--cv-gap);
  margin: 0;
  padding: 4px var(--ak-space-3) 8px 0;
  list-style: none;
}

.cv-item {
  display: grid;
  grid-column: span var(--_s, 1);
  grid-template-rows: auto 1fr;
  min-width: 0;
  margin: 0;
  padding: 4px 0;
  scroll-margin-block: 40px 24px;

  .skin-arknights & {
    scroll-margin-block: calc(var(--ak-header-h) + 40px) 24px;
  }
}

@supports (grid-template-rows: subgrid) {
  .cv-item {
    grid-row: span 2;
    grid-template-rows: subgrid;
  }
}

.cv-name {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  align-content: flex-end;
  column-gap: var(--ak-space-2);
  margin: 0;
  padding: 0 0 3px;
  border: 0;
  border-bottom: 1px solid var(--ak-border-strong);
  font: 700 var(--ak-fs-sm) / 1.35 var(--ak-font-body);

  > a {
    min-width: 0;
    overflow-wrap: anywhere;
    scroll-margin-block: 40px 24px;

    .skin-arknights & {
      scroll-margin-block: calc(var(--ak-header-h) + 40px) 24px;
    }

    &,
    &:is(:visited, :active) {
      color: var(--ak-fg);
      text-decoration: none;
    }

    &:hover {
      color: var(--ak-link);
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid var(--ak-focus);
      outline-offset: 1px;
    }
  }

  > .cv-also,
  > .cv-also:is(:visited, :active) {
    color: var(--ak-link);
    font-size: var(--ak-fs-xs);
    font-weight: 400;
    line-height: 1.55;
  }

  > .is-unknown {
    color: var(--ak-fg-muted);
    font-weight: 400;
  }
}

// 从链接点进来的那一位：淡青底 + 主色横线，直到换语言、搜索或点了别人。
.cv-item.is-target {
  background: var(--ak-mark-bg);
  box-shadow:
    4px 0 0 var(--ak-mark-bg),
    -4px 0 0 var(--ak-mark-bg);

  > .cv-name {
    border-bottom-color: var(--ak-accent);
    box-shadow: 0 1px 0 var(--ak-accent);
  }
}

// 干员：头像 48 + 名字；时装、精英二另有语音的，名字下面写明是哪一套。
.cv-ops {
  display: grid;
  grid-template-columns: repeat(var(--_s, 1), minmax(0, 1fr));
  align-content: start;
  column-gap: var(--cv-gap);
  margin: 0;
  padding: 3px 0 0;
  list-style: none;

  > li {
    min-width: 0;
    margin: 0;
  }
}

.cv-op {
  --_a: 48px;

  display: flex;
  align-items: flex-start;
  gap: var(--ak-space-2);
  height: 100%;
  padding: 3px 0;
  scroll-margin-block: 40px 24px;

  .skin-arknights & {
    scroll-margin-block: calc(var(--ak-header-h) + 40px) 24px;
  }

  &,
  &:is(:visited, :hover, :active) {
    color: var(--ak-fg-secondary);
    text-decoration: none;
  }

  &:hover {
    background: var(--ak-bg-hover);

    .cv-op__name {
      color: var(--ak-link);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 0;
  }

  > .ak-avatar {
    --_s: var(--_a);

    border: 0;

    > img.is-broken {
      visibility: hidden;
    }
  }
}

.cv-op__text {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  min-height: var(--_a);
  line-height: 1.3;
}

.cv-op__name {
  font-size: var(--ak-fs-sm);
  overflow-wrap: anywhere;
}

.cv-op__skin {
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-xs);
}

// 窄：分组改成一条横的组头，头像 40、字小一档，手机上每行三格。
.cv--narrow {
  .cv-group {
    grid-template-columns: minmax(0, 1fr);
  }

  .cv-group__head {
    z-index: 1;
    display: flex;
    align-items: baseline;
    gap: var(--ak-space-2);
    padding: 3px var(--ak-space-2);
    background: var(--ak-bg-surface-2);
  }

  .cv-group__key {
    font-size: var(--ak-fs-body);
  }

  .cv-group__key--text {
    font-size: var(--ak-fs-sm);
  }

  .cv-grid {
    padding: 4px var(--ak-space-2) 8px;
  }

  .cv-name {
    font-size: 13px;
  }

  .cv-op {
    --_a: 40px;

    gap: 6px;
  }

  .cv-op__name {
    font-size: 13px;
    line-height: 1.25;
  }

  .cv-op__skin {
    font-size: max(11px, var(--ak-fs-cjk-min));
    line-height: 1.25;
  }
}

@media print {
  .cv-group__head {
    position: static;
  }

  .cv-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .cv-item {
    grid-column: span var(--_ps, 1);
    break-inside: avoid;
  }

  .cv-ops {
    grid-template-columns: repeat(var(--_ps, 1), minmax(0, 1fr));
  }
}
</style>
