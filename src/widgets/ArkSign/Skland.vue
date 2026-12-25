<script setup lang="ts">
import { ref } from "vue";

import { AkButton, AkInput } from "@mooncellwiki/prts-design-vue";

const commandValue =
  "localStorage.getItem('SK_OAUTH_CRED_KEY')+','+localStorage.getItem('SK_TOKEN_CACHE_KEY')";

// 这份说明放在对话框里，对话框在顶层，轻提示会被它盖住，所以结果写在按钮旁边
const copyResult = ref("");

async function textCopy() {
  let copied: boolean;
  // 如果当前浏览器版本不兼容navigator.clipboard
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(commandValue);
      copied = true;
    } catch {
      copied = false;
    }
  } else {
    const ele = document.createElement("input");
    ele.value = commandValue;
    document.body.append(ele);
    ele.select();
    copied = document.execCommand("copy");
    ele.remove();
  }
  copyResult.value = copied ? "复制成功！" : "复制失败，请手动选择文字复制";
}
</script>

<template>
  <ol class="sk-steps">
    <li class="sk-step">
      <p>
        首先，使用PC端浏览器或带有开发者工具功能的移动端浏览器（如狐猴浏览器）登录网页端
        <a href="https://www.skland.com/" target="_blank">森空岛官网</a>
        进行登录，如果已经登录，建议退出重新登录一次。
      </p>
      <img
        src="https://static.prts.wiki/charinfo/img/skland/step1.jpg"
        alt="森空岛官网的登录入口"
      />
    </li>
    <li class="sk-step">
      <p>按下F12呼出开发者工具，选择控制台（console）页签，输入以下命令：</p>
      <AkInput
        type="textarea"
        label="控制台命令"
        readonly
        :rows="2"
        :model-value="commandValue"
      />
      <div class="sk-copy">
        <AkButton variant="outline" size="sm" @click="textCopy">
          复制命令
        </AkButton>
        <span role="status">{{ copyResult }}</span>
      </div>
      <img
        src="https://static.prts.wiki/charinfo/img/skland/step2.jpg"
        alt="在控制台里输入命令"
      />
    </li>
    <li class="sk-step">
      <p>
        按下回车，复制全部控制台返回的信息，格式应为中间带逗号的一长串字符。
      </p>
      <img
        src="https://static.prts.wiki/charinfo/img/skland/step3.jpg"
        alt="控制台返回的凭证"
      />
    </li>
    <li class="sk-step">
      <p>
        把上一步获取的字符串粘贴到“森空岛凭证”输入栏内，点击导入数据按钮即可。
      </p>
    </li>
  </ol>
</template>

<style scoped lang="scss">
.sk-steps {
  display: grid;
  gap: var(--ak-space-6);
  margin: 0;
  padding: 0;
  list-style: none;
  counter-reset: sk-step;
}

.sk-step {
  display: grid;
  gap: var(--ak-space-3);
  counter-increment: sk-step;

  p {
    margin: 0;

    &::before {
      content: counter(sk-step, decimal-leading-zero) ".";
      margin-right: var(--ak-space-2);
      font: 700 var(--ak-fs-body-lg) / 1 var(--ak-font-label);
    }
  }

  a {
    color: var(--ak-link);

    &:hover {
      color: var(--ak-link-hover);
      text-decoration: underline;
    }
  }

  img {
    display: block;
    width: 100%;
    height: auto;
    border: 1px solid var(--ak-border);
    box-sizing: border-box;
  }

  .ak-textarea {
    min-height: 0;
    font-family: var(--ak-font-mono);
    font-size: var(--ak-fs-xs);
  }
}

.sk-copy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ak-space-2) var(--ak-space-3);
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-sm);
}
</style>
