<script setup lang="ts">
import { AkDialog } from "@mooncellwiki/prts-design-vue";

import { sklandAsset } from "../model/getUrl";

const open = defineModel<boolean>({ default: false });
</script>

<template>
  <AkDialog
    v-model="open"
    size="lg"
    title="取得森空岛凭证"
    class="as-dialog as-help-dialog"
  >
    <div class="as-shots">
      <figure>
        <figcaption>1. 登录森空岛官网。</figcaption>
        <img
          :src="sklandAsset('step1.jpg')"
          width="1908"
          height="908"
          loading="lazy"
          referrerpolicy="no-referrer"
          alt="森空岛官网首页，右上角显示已登录的头像"
        />
      </figure>
      <figure>
        <figcaption>2. 按 F12，在「控制台」（Console）里粘贴命令。</figcaption>
        <img
          :src="sklandAsset('step2.jpg')"
          width="784"
          height="476"
          loading="lazy"
          referrerpolicy="no-referrer"
          alt="开发者工具的控制台，已输入取得凭证的命令"
        />
      </figure>
      <figure>
        <figcaption>3. 按回车，复制返回的整串字符。</figcaption>
        <img
          :src="sklandAsset('step3.jpg')"
          width="892"
          height="537"
          loading="lazy"
          referrerpolicy="no-referrer"
          alt="控制台返回一长串字符，中间带一个逗号"
        />
      </figure>
    </div>
  </AkDialog>
</template>

<style scoped lang="scss">
.as-shots {
  display: grid;
  gap: var(--ak-space-5);

  figure {
    margin: 0;
  }

  figcaption {
    margin-bottom: var(--ak-space-2);
    font-size: var(--ak-fs-sm);
    line-height: 1.6;
  }

  img {
    display: block;
    width: 100%;
    height: auto;
    border: 1px solid var(--ak-border);
  }
}
</style>
