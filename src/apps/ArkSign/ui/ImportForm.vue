<script setup lang="ts">
import { onBeforeUnmount, ref, useId, useTemplateRef } from "vue";

import { AkButton, AkInput } from "@mooncellwiki/prts-design-vue";

import { SKLAND_COMMAND } from "../model/option";

const props = withDefaults(
  defineProps<{
    loading?: boolean;
    error?: string;
    cancelable?: boolean;
  }>(),
  {
    loading: false,
    error: "",
    cancelable: false,
  },
);

const cred = defineModel<string>({ default: "" });

const emit = defineEmits<{
  submit: [];
  cancel: [];
  openHelp: [];
}>();

const id = useId();
const credId = `${id}-cred`;
const msgId = `${id}-msg`;
const howId = `${id}-how`;
const copyMsgId = `${id}-copy-msg`;

const formEl = useTemplateRef<HTMLFormElement>("formEl");
const cmdEl = useTemplateRef<HTMLElement>("cmdEl");

const copied = ref(false);
const copyError = ref("");
const copyStatus = ref("");
let copyTimer = 0;
let copySeq = 0;
let unmounted = false;

function focusInput() {
  formEl.value
    ?.querySelector<HTMLInputElement>(`#${CSS.escape(credId)}`)
    ?.focus();
}

defineExpose({ focusInput });

function onSubmit() {
  if (props.loading) return;
  emit("submit");
}

async function copyCommand() {
  const seq = ++copySeq;
  copied.value = false;
  copyError.value = "";
  copyStatus.value = "";
  window.clearTimeout(copyTimer);

  try {
    if (!navigator.clipboard?.writeText) throw new Error("no clipboard");
    await navigator.clipboard.writeText(SKLAND_COMMAND);
    if (unmounted || seq !== copySeq) return;
    copied.value = true;
    copyStatus.value = "命令已复制";
    copyTimer = window.setTimeout(() => {
      if (seq !== copySeq) return;
      copied.value = false;
      copyStatus.value = "";
    }, 2000);
  } catch {
    if (unmounted || seq !== copySeq) return;
    let selectedAll = false;
    if (cmdEl.value) {
      try {
        cmdEl.value.focus();
        const sel = window.getSelection?.();
        if (sel && typeof sel.selectAllChildren === "function") {
          sel.selectAllChildren(cmdEl.value);
          selectedAll =
            sel.toString === Object.prototype.toString ||
            sel.toString().trim() === SKLAND_COMMAND;
        }
      } catch {
        selectedAll = false;
      }
    }
    copyError.value = selectedAll
      ? "没能自动复制，命令已选中，请手动复制。"
      : "没能自动复制，请选中上方命令后手动复制。";
  }
}

onBeforeUnmount(() => {
  unmounted = true;
  copySeq++;
  window.clearTimeout(copyTimer);
});
</script>

<template>
  <form
    ref="formEl"
    class="as-import"
    :aria-busy="loading"
    novalidate
    @submit.prevent="onSubmit"
  >
    <div class="as-row as-row--top">
      <label class="as-row__label" :for="credId">森空岛凭证</label>
      <div class="as-row__body">
        <AkInput
          :id="credId"
          v-model="cred"
          class="as-cred"
          autocomplete="off"
          spellcheck="false"
          placeholder="粘贴控制台返回的整串字符"
          :readonly="loading"
          :status="error ? 'error' : undefined"
          :aria-describedby="error ? msgId : undefined"
        />
        <AkButton
          type="submit"
          variant="primary"
          :loading="loading"
          :aria-disabled="loading || undefined"
          :label="loading ? '正在导入' : undefined"
        >
          导入数据
        </AkButton>
        <AkButton v-if="cancelable" @click="emit('cancel')">取消</AkButton>
        <p
          :id="msgId"
          class="ak-help ak-help--error as-row__msg"
          role="alert"
          :hidden="!error"
        >
          {{ error }}
        </p>
      </div>
    </div>
    <div class="as-row as-row--top">
      <span :id="howId" class="as-row__label">取得方法</span>
      <div class="as-row__body as-row__body--how">
        <ol class="as-steps" :aria-labelledby="howId">
          <li>
            用电脑浏览器登录<a
              href="https://www.skland.com/"
              target="_blank"
              rel="noopener"
              >森空岛官网</a
            >。已经登录的，建议退出后重新登录一次。
          </li>
          <li>
            按 F12 打开开发者工具，在「控制台」里运行这条命令：
            <span class="as-cmd">
              <code ref="cmdEl" tabindex="0" aria-label="取得凭证的命令">{{
                SKLAND_COMMAND
              }}</code>
              <AkButton
                size="sm"
                :aria-describedby="copyError ? copyMsgId : undefined"
                @click="copyCommand"
                >{{ copied ? "已复制" : "复制命令" }}</AkButton
              >
            </span>
            <p
              :id="copyMsgId"
              class="ak-help ak-help--error as-cmd__msg"
              role="alert"
              :hidden="!copyError"
            >
              {{ copyError }}
            </p>
            <span class="ak-sr-only" role="status">{{ copyStatus }}</span>
          </li>
          <li>
            复制返回的整串字符，中间带一个逗号，粘贴到上面的输入框，点「导入数据」。
          </li>
        </ol>
        <p class="ak-help">
          <AkButton variant="link" class="as-more" @click="emit('openHelp')"
            >看图示</AkButton
          >
        </p>
      </div>
    </div>
  </form>
</template>

<style scoped lang="scss">
.as-import a {
  color: var(--ak-link);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.as-import p,
.as-import ol {
  margin: 0;
  padding: 0;
  list-style: none;
}

.as-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  align-items: center;
  border-top: 1px solid var(--ak-border);

  &.as-row--top {
    align-items: start;

    > .as-row__label {
      padding-top: 16px;
    }
  }
}

.as-row__label {
  padding-left: var(--ak-space-4);
  font-weight: 600;
  font-size: var(--ak-fs-sm);
  line-height: 1.4;
  color: var(--ak-fg-secondary);
}

.as-row__body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: var(--ak-space-2) var(--ak-space-4) var(--ak-space-2) 0;

  :deep(.ak-input) {
    flex: 1 1 280px;
    max-width: 520px;
  }

  > .ak-help {
    margin-left: 6px;

    &:empty {
      display: none;
    }
  }

  > .as-row__msg {
    flex: 1 1 100%;
    margin: 0;
  }
}

.as-row__body--how {
  display: block;
  padding-top: 15px;
  padding-bottom: 15px;

  > .ak-help {
    margin: var(--ak-space-3) 0 0;
  }
}

.as-steps {
  counter-reset: as-step;

  > li {
    position: relative;
    padding: 0 0 var(--ak-space-3) 34px;
    font-size: var(--ak-fs-sm);
    line-height: 1.6;
    counter-increment: as-step;

    &::before {
      content: counter(as-step);
      position: absolute;
      left: 0;
      top: 0;
      display: grid;
      place-items: center;
      width: 22px;
      height: 22px;
      background: var(--ak-bg-inverse);
      color: var(--ak-fg-inverse);
      font: 700 13px / 1 var(--ak-font-label);
    }

    &:last-child {
      padding-bottom: 0;
    }
  }
}

.as-import :deep(.as-more) {
  font-size: inherit;
}

.as-cmd {
  display: flex;
  width: fit-content;
  max-width: 100%;
  margin-top: 6px;
  border: 1px solid var(--ak-border-strong);
  background: var(--ak-bg-surface);

  > code {
    flex: 1;
    min-width: 0;
    padding: 6px 10px;
    overflow-x: auto;
    border: 0;
    background: none;
    color: var(--ak-fg);
    font: 12px / 1.5 var(--ak-font-mono);
    white-space: nowrap;
    scrollbar-width: none;
  }

  > :deep(.ak-btn) {
    flex: none;
    border-width: 0 0 0 1px;
  }
}

.as-import p.as-cmd__msg {
  margin-top: 6px;
  font-size: var(--ak-fs-xs);
}

.as--narrow {
  .as-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .as-row__label {
    padding: 10px var(--ak-space-3) 0;
  }

  .as-row__body {
    padding: 6px var(--ak-space-3) 10px;

    :deep(.ak-input) {
      flex-basis: 100%;
      font-size: 16px;
    }

    > .ak-help {
      margin-left: 0;
    }
  }

  /* 未导入时与「导入数据」同一行，同导入后的下拉 + 「重新导入」 */
  .as-work .as-row__body :deep(.as-cred) {
    flex-basis: 164px;
  }
}
</style>
