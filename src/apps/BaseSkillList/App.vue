<script setup lang="ts">
import { computed } from "vue";

import {
  AkButton,
  AkEmpty,
  AkScope,
  AkSpinner,
  AkToastProvider,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import { useHostTheme } from "@/shared/composables/useHostTheme";

import { baseSkillSourceQuery } from "./data";
import Main from "./ui/Main.vue";

/**
 * 后勤技能一览（PRTS Design 视觉，排布同干员一览 / 道具一览，设计稿见 prts-design 的 /patterns/riic）：
 * 筛选 → 工具条（搜索 · 排序 · 显示方式）→ 结果栏（条数 · 已选条件 · 复制链接 · 分页）→ 结果。
 * 数据直接读游戏的 building_data（data.ts，入口挂载前先 prefetch）；这一层只管作用域、读取中与失败，其余在 Main.vue。
 * room 指定了设施 = 设施页（罗德岛基建/制造站 …）里嵌着的那份，只看这个设施。
 * 根节点标 ak-not-prose，不吃皮肤的正文排版；data-no-toggle 让皮肤脚本别替芯片翻状态。
 */
withDefaults(
  defineProps<{
    /** 设施的游戏 ID（MANUFACTURE）或名字（制造站） */
    room?: string;
  }>(),
  { room: "" },
);

const {
  data: source,
  status,
  isLoading,
  refetch,
} = useQuery(baseSkillSourceQuery);
/** 游戏数据没取到：出失败提示，不再转圈；重取期间转圈 */
const failed = computed(() => status.value === "error" && !isLoading.value);

const theme = useHostTheme();
</script>

<template>
  <AkScope class="rs ak-not-prose" :theme="theme" data-no-toggle>
    <AkToastProvider>
      <AkEmpty v-if="failed" title="后勤技能数据读取失败">
        <AkButton variant="link" @click="refetch()">重新读取</AkButton>
      </AkEmpty>
      <!-- 外壳预渲染与数据还没回来时 -->
      <AkSpinner v-else-if="!source" description="正在读取后勤技能数据…" />
      <Main v-else :source="source" :room="room" />
    </AkToastProvider>
  </AkScope>
</template>

<style lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.rs.ak-scope[data-theme] {
  background-color: transparent;
}

/*
 * 设施色：每个设施两种颜色，都是游戏自己的——亮色主题用技能名条的底色 buffColor（深、能压白字），
 * 暗色主题用进驻面板技能图标的光环色（亮、在黑底上看得清）。两种都由数据写进 style="--rs-c; --rs-h"（带 data-rc 的元素），这里只选用哪个：
 * 得写在带着这两个变量的元素上，写在外层的话 var(--rs-c) 在外层就解析成空了。
 * 暗色的四种来路 = 令牌的那几条（tokens.css 2c + 跟随系统），再加别的皮肤上 AkScope 的 data-theme。
 */
.rs [data-rc] {
  --rs-room: var(--rs-c);
}

:root[data-theme="dark"] .rs [data-rc],
html.skin-theme-clientpref-night .rs [data-rc],
.rs.ak-scope[data-theme="dark"] [data-rc] {
  --rs-room: var(--rs-h);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]):not(.skin-theme-clientpref-day):not(
      [data-theme="dark"]
    ):not(.skin-theme-clientpref-night)
    .rs:not([data-theme="light"])
    [data-rc] {
    --rs-room: var(--rs-h);
  }
}

// 设施线稿 / 职业线稿：白色线稿当遮罩、填 currentColor（同干员一览的职业图标）
.rs-glyph {
  flex: none;
  width: 16px;
  height: 16px;
  background: currentColor;
  -webkit-mask: center / contain no-repeat;
  mask: center / contain no-repeat;
}

/*
 * 线稿 + 汉字：<span class="rs-gl"><i class="rs-glyph" />名字</span>，线稿和字排在同一行里，中线对着汉字的字面中线——
 * 基线上 0.38em，CJK 字体表意字框（基线下 0.12em ~ 上 0.88em）的中点，思源 / 苹方 / 雅黑都是这个数。
 * 不用 flex 的 align-items: center：那是按字体的 ascent / descent 居中，各字体不一样，线稿会比字高 0.5–1.5px，
 * 换个皮肤换个字体又不一样。--rs-gl 是线稿边长，--rs-gl-gap 是线稿与字的间距；em 是字号（线稿继承 .rs-gl 的）。
 */
.rs-gl {
  white-space: nowrap;

  > .rs-glyph {
    display: inline-block;
    width: var(--rs-gl, 16px);
    height: var(--rs-gl, 16px);
    margin-right: var(--rs-gl-gap, 6px);
    vertical-align: calc(0.38em - var(--rs-gl, 16px) / 2);
  }
}
</style>
