<script setup lang="ts">
import { AkAvatar } from "@mooncellwiki/prts-design-vue";

import CvHighlight from "./CvHighlight.vue";
import { hashOfCv, shortLangName, UNKNOWN_CV_LABEL } from "./data";

import type { CvEntry, CvGroup, CvLang } from "./types";

const props = defineProps<{
  group: CvGroup;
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
    :class="{ 'cv-group--flat': !group.key, 'cv-group--text': group.text }"
  >
    <!-- 跳转条跳过来时焦点落在组名上，键盘和读屏从这一组接着往下 -->
    <h3 v-if="group.key" class="cv-group__key" tabindex="-1">
      {{ group.key }}<small v-if="group.unit">{{ group.unit }}</small>
    </h3>
    <ul class="cv-rows">
      <li
        v-for="cv in group.cvs"
        :key="`${cv.lang.key}:${cv.name}`"
        class="cv-row"
        :class="{ 'is-target': Boolean(cv.hash) && cv.hash === targetHash }"
      >
        <div class="cv-name">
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
        </div>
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
                  width="36"
                  height="36"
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
                <span v-if="op.note" class="cv-op__note">{{ op.note }}</span>
              </span>
            </a>
          </li>
        </ul>
      </li>
    </ul>
  </component>
</template>

<style scoped lang="scss">
// 分组：左边一窄条写首字母 / 干员数 / 语言，往下翻时吸在跳转条下面；右边是名单。
.cv-group {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr);
  padding-right: var(--ak-space-3);
  scroll-margin-top: var(--cv-top);

  + .cv-group {
    border-top: 1px solid var(--ak-border);
  }
}

.cv-group--text {
  grid-template-columns: 84px minmax(0, 1fr);
}

.cv-group--flat {
  grid-template-columns: minmax(0, 1fr);
  padding-left: var(--ak-space-3);
}

.cv-group__key {
  position: sticky;
  top: var(--cv-top);
  align-self: start;
  margin: 0;
  padding: var(--ak-space-1) 0 var(--ak-space-1) var(--ak-space-3);
  border: 0;
  color: var(--ak-fg-muted);
  font: 700 var(--ak-fs-body) / var(--cv-row) var(--ak-font-body);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;

  &:focus {
    outline: none;
  }

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: -2px;
  }

  > small {
    margin-left: 1px;
    font-size: var(--ak-fs-xs);
    font-weight: 400;
  }

  .cv-group--text > & {
    font-size: var(--ak-fs-sm);

    > small {
      display: block;
      margin: -8px 0 0;
      line-height: 1.4;
    }
  }
}

// 一人一行：名字一列，干员从同一条竖线起往右排，一行排不下才折行。
.cv-rows,
.cv-ops {
  margin: 0;
  padding: 0;
  list-style: none;
}

.cv-row {
  display: grid;
  grid-template-columns: 148px minmax(0, 1fr);
  column-gap: var(--ak-space-3);
  min-width: 0;
  margin: 0;
  padding: var(--ak-space-1) 0;
  scroll-margin-block: calc(var(--cv-top) + 8px) 24px;

  + .cv-row {
    border-top: 1px solid var(--ak-border-subtle);
  }

  // 从链接点进来的那一位：淡青底 + 左边一条主色，直到换语言、搜索或点了别人。
  &.is-target {
    position: relative;
    background: var(--ak-mark-bg);
    box-shadow: -5px 0 0 var(--ak-mark-bg);

    &::before {
      content: "";
      position: absolute;
      inset: 0 auto 0 -8px;
      width: 3px;
      background: var(--ak-accent);
    }
  }
}

.cv-name {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  align-content: center;
  align-self: start;
  column-gap: 6px;
  min-width: 0;
  min-height: var(--cv-row);
  font: 700 var(--ak-fs-sm) / 1.3 var(--ak-font-body);
  overflow-wrap: anywhere;

  > a {
    min-width: 0;
    // 用键盘往回走时，焦点不被吸顶的页眉和跳转条挡住
    scroll-margin-block: calc(var(--cv-top) + 8px) 24px;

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
    white-space: nowrap;
  }

  > .is-unknown {
    color: var(--ak-fg-muted);
    font-weight: 400;
  }
}

.cv-ops {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
  gap: var(--ak-space-1) var(--ak-space-2);

  > li {
    min-width: 0;
    margin: 0;
  }
}

.cv-op {
  display: flex;
  align-items: center;
  gap: var(--ak-space-2);
  scroll-margin-block: calc(var(--cv-top) + 8px) 24px;

  &,
  &:is(:visited, :hover, :active) {
    color: var(--ak-fg-secondary);
    text-decoration: none;
  }

  &:hover .cv-op__name {
    color: var(--ak-link);
    text-decoration: underline;
  }

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 1px;
  }

  > .ak-avatar {
    --_s: var(--cv-row);

    // 文字高过头像时头像不往下掉，和同排的齐
    align-self: flex-start;
    border: 0;

    > img.is-broken {
      visibility: hidden;
    }
  }
}

.cv-op__text {
  min-width: 0;
  line-height: 1.25;
}

.cv-op__name {
  display: block;
  font-size: var(--ak-fs-sm);
  overflow-wrap: anywhere;
}

.cv-op__note {
  display: block;
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-xs);
}

// 窄：组名改成一条横的，不吸顶（跳转条已经标出看到哪一组）；名字在左，干员两个一排。
.cv--narrow {
  .cv-group {
    grid-template-columns: minmax(0, 1fr);
    padding: 0;
  }

  .cv-group__key,
  .cv-group--text > .cv-group__key {
    position: static;
    padding: 3px var(--ak-space-2);
    background: var(--ak-bg-surface-2);
    font-size: var(--ak-fs-sm);
    line-height: 1.4;

    > small {
      display: inline;
      margin: 0 0 0 4px;
    }
  }

  .cv-rows {
    padding-inline: var(--ak-space-2);
  }

  .cv-row {
    grid-template-columns: 72px minmax(0, 1fr);
    column-gap: var(--ak-space-2);
  }

  .cv-name {
    font-size: 13px;
  }

  .cv-ops {
    grid-template-columns: repeat(auto-fill, minmax(94px, 1fr));
  }

  .cv-op {
    gap: 6px;
  }

  .cv-op__name {
    font-size: 13px;
  }

  .cv-op__note {
    font-size: max(11px, var(--ak-fs-cjk-min));
  }
}

@media print {
  .cv-group__key {
    position: static;
  }

  .cv-row {
    break-inside: avoid;
  }
}
</style>
