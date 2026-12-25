<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  useId,
  useTemplateRef,
  watch,
} from "vue";

import {
  AkButton,
  AkChip,
  AkDialog,
  AkInput,
  AkSelect,
  AkSlider,
  AkTag,
  useToast,
  type SelectOption,
  type SelectValue,
} from "@mooncellwiki/prts-design-vue";
import { isClient, useEventListener, useResizeObserver } from "@vueuse/core";
import { snapdom } from "@zumer/snapdom";

import HelpDialog from "./HelpDialog.vue";
import ImportForm from "./ImportForm.vue";
import OperatorPicker from "./OperatorPicker.vue";
import ResultDialog from "./ResultDialog.vue";
import SignBanner from "./SignBanner.vue";
import { DEFAULT_SHOW_INFO, DEFAULT_SIGN, SHOW_ITEMS } from "./option";
import {
  SAMPLE_CHAR_DATA,
  SAMPLE_CHAR_INFO_MAP,
  SAMPLE_DOCTOR,
  SAMPLE_EQUIP_INFO_MAP,
  SAMPLE_SELECTED,
} from "./sample";
import {
  filterKeptSelection,
  getPlayerBinding,
  getPlayerInfo,
  parseCred,
  resolveReimportTarget,
  SklandError,
  type SklandCredentials,
} from "./skland";

import type {
  BindingListItem,
  Char,
  CharInfo,
  DoctorInfo,
  EquipInfo,
  ShowInfo,
} from "./types";

const toast = useToast();
const id = useId();
const uidId = `${id}-uid`;
const scaleId = `${id}-scale`;
const sizeId = `${id}-size`;
const signId = `${id}-sign`;
const signHelpId = `${id}-sign-help`;
const showId = `${id}-show`;

const rootEl = useTemplateRef<HTMLElement>("rootEl");
const viewEl = useTemplateRef<HTMLElement>("viewEl");
const bannerRef = useTemplateRef<InstanceType<typeof SignBanner>>("bannerRef");
const inlineImportRef =
  useTemplateRef<InstanceType<typeof ImportForm>>("inlineImportRef");
const redoImportRef =
  useTemplateRef<InstanceType<typeof ImportForm>>("redoImportRef");

// ── 状态 ──
const ready = ref(false);
const activeCred = ref<SklandCredentials | null>(null);
const credInput = ref("");
const importLoading = ref(false);
const importError = ref("");
const switchingRole = ref(false);
let importSeq = 0;

const redoOpen = ref(false);
const helpOpen = ref(false);

const bindingList = ref<BindingListItem[]>([]);
const selectUid = ref<string>("");
const doctorInfo = ref<DoctorInfo>({ ...SAMPLE_DOCTOR });
const chars = ref<Char[]>([]);
const charData = ref<Record<string, Char>>({ ...SAMPLE_CHAR_DATA });
const charInfoMap = ref<Record<string, CharInfo>>({ ...SAMPLE_CHAR_INFO_MAP });
const equipmentInfoMap = ref<Record<string, EquipInfo>>({
  ...SAMPLE_EQUIP_INFO_MAP,
});
const selected = ref<string[]>([...SAMPLE_SELECTED]);

const customSign = ref(DEFAULT_SIGN);
const signOver = ref(false);
const showInfo = reactive<ShowInfo>(DEFAULT_SHOW_INFO());
const imgScale = ref(2);
const scaleAdjusting = ref(false);
let scaleTimer = 0;

const liveMessage = ref("");

// ── 导出结果 ──
const generating = ref(false);
const resultOpen = ref(false);
const resultUrl = ref("");
const resultBlob = ref<Blob | null>(null);
const resultPixelWidth = ref(0);
const resultPixelHeight = ref(0);
const resultDisplayWidth = ref(1000);

function revokeResultUrl() {
  if (resultUrl.value.startsWith("blob:")) {
    URL.revokeObjectURL(resultUrl.value);
  }
}

onBeforeUnmount(() => {
  revokeResultUrl();
  window.clearTimeout(scaleTimer);
});

// ── 宽度与横幅缩放 ──
const width = ref(980);
const bannerWidth = ref(1000);
const bannerFit = ref(1);

const narrow = computed(() => width.value < 640);
const cols = computed(() =>
  Math.max(2, Math.floor((width.value - 12) / (narrow.value ? 158 : 168))),
);

function checkSignOverflow() {
  const el = bannerRef.value?.signEl;
  if (!el) {
    signOver.value = false;
    return;
  }
  signOver.value = el.offsetTop + el.offsetHeight > 300;
}

function measureLayout() {
  const root = rootEl.value;
  if (root) {
    const measured = root.clientWidth || root.offsetWidth;
    if (measured > 0) width.value = measured;
  }
  const view = viewEl.value;
  const banner = bannerRef.value?.bannerEl;
  if (view && banner) {
    const bw = banner.offsetWidth;
    if (bw > 0) {
      bannerWidth.value = bw;
      const pad =
        (Number.parseFloat(getComputedStyle(view).paddingLeft) || 0) * 2;
      const avail = Math.max(0, view.clientWidth - pad);
      // 最小缩到 0.3（手机上六名干员正好看全），再多就横向滚动
      bannerFit.value = avail > 0 ? Math.max(0.3, Math.min(1, avail / bw)) : 1;
    }
  }
  checkSignOverflow();
}

onMounted(measureLayout);

if (isClient && typeof window.ResizeObserver === "function") {
  let frame = 0;
  const scheduleMeasure = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(measureLayout);
  };
  useResizeObserver(rootEl, scheduleMeasure);
  useResizeObserver(() => bannerRef.value?.bannerEl, scheduleMeasure);
  onBeforeUnmount(() => cancelAnimationFrame(frame));
} else if (isClient) {
  useEventListener("resize", measureLayout);
}

watch(
  [() => selected.value.length, ready, customSign],
  () => {
    nextTick(measureLayout);
  },
  { flush: "post" },
);

// ── 角色下拉与导出尺寸 ──
const roleOptions = computed<SelectOption[]>(() =>
  bindingList.value.map((b) => ({
    value: b.uid,
    label: `${b.nickName} · ${b.channelMasterId === "2" ? "B服" : b.channelName}`,
  })),
);

const exportPixelWidth = computed(() => bannerWidth.value * imgScale.value);
const exportPixelHeight = computed(() => 300 * imgScale.value);
const sizeText = computed(
  () => `${exportPixelWidth.value} × ${exportPixelHeight.value}`,
);
const sizeTip = computed(() =>
  selected.value.length ? `尺寸：${sizeText.value}` : "",
);

const bannerAriaLabel = computed(() => {
  const names = selected.value
    .map((charId) => charInfoMap.value[charId]?.name)
    .filter(Boolean);
  return `${doctorInfo.value.nickName}的横幅${
    names.length ? `：${names.join("、")}` : ""
  }`;
});

const downloadFilename = computed(() => {
  const safeName = doctorInfo.value.nickName
    .replaceAll(/[\\/:*?"<>|]/g, "_")
    .trim();
  return `${safeName ? `arksign-${safeName}` : "arksign"}.png`;
});

function formatScaleValue(v: number) {
  return `${v} 倍${selected.value.length ? `，${sizeText.value}` : ""}`;
}

function onScaleInput() {
  scaleAdjusting.value = true;
  window.clearTimeout(scaleTimer);
  scaleTimer = window.setTimeout(() => {
    scaleAdjusting.value = false;
  }, 1200);
}

// ── 图像容错（与设计稿一致：取不到的图藏掉只留底色，换回有效图时恢复） ──
function onImgError(e: Event) {
  if (e.target instanceof HTMLImageElement) {
    e.target.style.visibility = "hidden";
  }
}

function onImgLoad(e: Event) {
  if (e.target instanceof HTMLImageElement && e.target.style.visibility) {
    e.target.style.visibility = "";
  }
}

// ── 导入 / 重新导入 / 切换角色 ──
function applyPlayerData(
  role: BindingListItem,
  playerInfo: Awaited<ReturnType<typeof getPlayerInfo>>,
  nextSelected: string[],
) {
  const nextData: Record<string, Char> = {};
  for (const c of playerInfo.chars) {
    nextData[c.charId] = c;
  }
  selectUid.value = role.uid;
  doctorInfo.value = {
    nickName: playerInfo.nickName,
    level: playerInfo.level,
    avatar: playerInfo.avatar,
    server: role.channelMasterId,
  };
  chars.value = playerInfo.chars;
  charData.value = nextData;
  charInfoMap.value = playerInfo.charInfoMap;
  equipmentInfoMap.value = playerInfo.equipmentInfoMap;
  selected.value = nextSelected;
}

function focusActiveImportInput() {
  const form = redoOpen.value ? redoImportRef.value : inlineImportRef.value;
  nextTick(() => form?.focusInput());
}

async function handleImportSubmit() {
  if (importLoading.value) return;
  const isReimport = ready.value;
  importError.value = "";

  let creds: SklandCredentials;
  try {
    creds = parseCred(credInput.value);
  } catch (err) {
    importError.value =
      err instanceof Error ? err.message : "森空岛凭证格式不正确。";
    focusActiveImportInput();
    return;
  }

  const seq = ++importSeq;
  importLoading.value = true;
  try {
    const binding = await getPlayerBinding("", creds.secret, creds.cred);
    if (seq !== importSeq) return;

    const { target, keptRole } = resolveReimportTarget(
      binding.bindingList,
      isReimport ? selectUid.value : undefined,
    );
    const playerInfo = await getPlayerInfo(
      `uid=${target.uid}`,
      creds.secret,
      creds.cred,
      target.uid,
    );
    if (seq !== importSeq) return;

    const nextSelected =
      isReimport && keptRole
        ? filterKeptSelection(
            selected.value,
            playerInfo.chars,
            playerInfo.charInfoMap,
          )
        : [];

    activeCred.value = creds;
    bindingList.value = binding.bindingList;
    applyPlayerData(target, playerInfo, nextSelected);
    ready.value = true;
    credInput.value = "";
    importError.value = "";

    if (isReimport) {
      redoOpen.value = false;
      toast.success(
        nextSelected.length
          ? `练度已更新，保留了 ${nextSelected.length} 名已选干员`
          : `已更新，共 ${playerInfo.chars.length} 名干员`,
      );
    }
  } catch (err) {
    if (seq !== importSeq) return;
    importError.value =
      err instanceof SklandError
        ? err.message
        : err instanceof Error
          ? err.message
          : "导入失败，请稍后重试。";
    focusActiveImportInput();
  } finally {
    if (seq === importSeq) {
      importLoading.value = false;
    }
  }
}

function openRedo() {
  credInput.value = "";
  importError.value = "";
  redoOpen.value = true;
  nextTick(() => {
    redoImportRef.value?.focusInput();
  });
}

watch(redoOpen, (open) => {
  if (!open) {
    // 取消、✕、Esc 或导入成功后关闭：若仍在请求中则丢弃过期回调
    if (importLoading.value) {
      importSeq++;
      importLoading.value = false;
    }
    importError.value = "";
  }
});

async function handleChangeUid(value: SelectValue | null | undefined) {
  if (!value || typeof value !== "string" || value === selectUid.value) return;
  const creds = activeCred.value;
  const role = bindingList.value.find((b) => b.uid === value);
  if (!creds || !role || switchingRole.value) return;

  switchingRole.value = true;
  try {
    const playerInfo = await getPlayerInfo(
      `uid=${role.uid}`,
      creds.secret,
      creds.cred,
      role.uid,
    );
    applyPlayerData(role, playerInfo, []);
  } catch (err) {
    toast.error(
      err instanceof Error ? err.message : "切换角色失败，请重新导入凭证。",
    );
  } finally {
    switchingRole.value = false;
  }
}

// ── 选中、移除、排序与朗读 ──
function announce(msg: string) {
  liveMessage.value = msg;
}

function nameOf(charId: string) {
  return charInfoMap.value[charId]?.name ?? charId;
}

function toggleSelected(charId: string) {
  const list = [...selected.value];
  const at = list.indexOf(charId);
  if (at < 0) {
    list.push(charId);
    selected.value = list;
    announce(`已加入${nameOf(charId)}，第 ${list.length} 位`);
  } else {
    list.splice(at, 1);
    selected.value = list;
    announce(`已移除${nameOf(charId)}`);
  }
}

function moveSelected({
  charId,
  toIndex,
}: {
  charId: string;
  toIndex: number;
}) {
  const list = [...selected.value];
  const at = list.indexOf(charId);
  if (at < 0 || toIndex < 0 || toIndex >= list.length || toIndex === at) return;
  list.splice(at, 1);
  list.splice(toIndex, 0, charId);
  selected.value = list;
  announce(`${nameOf(charId)}移到第 ${toIndex + 1} 位`);
}

function reorderSelected(nextSelected: string[]) {
  selected.value = nextSelected;
}

function clearSelected() {
  selected.value = [];
  announce("已清空");
}

function onBannerReordered({
  charId,
  toIndex,
}: {
  charId: string;
  toIndex: number;
}) {
  announce(`${nameOf(charId)}移到第 ${toIndex + 1} 位`);
}

// ── 生成图片（截 .charSignInner 本身，按 dpr: 1 保证输出像素与提示一致） ──
async function generateImage() {
  if (generating.value || !selected.value.length) return;
  const el = bannerRef.value?.bannerEl;
  if (!el) {
    toast.error("图片生成失败，未找到横幅元素");
    return;
  }

  generating.value = true;
  const currentBannerWidth = el.offsetWidth || bannerWidth.value;
  const currentScale = imgScale.value;

  try {
    const capture = await snapdom(el, {
      scale: currentScale,
      dpr: 1,
    });
    const blob = await capture.toBlob({
      format: "png",
      dpr: 1,
    });

    revokeResultUrl();
    const url = URL.createObjectURL(blob);
    resultBlob.value = blob;
    resultUrl.value = url;
    resultDisplayWidth.value = currentBannerWidth;
    resultPixelWidth.value = currentBannerWidth * currentScale;
    resultPixelHeight.value = 300 * currentScale;
    resultOpen.value = true;
  } catch (err) {
    toast.error(
      err instanceof Error ? `图片生成失败：${err.message}` : "图片生成失败",
    );
  } finally {
    generating.value = false;
  }
}
</script>

<template>
  <div
    ref="rootEl"
    class="as"
    :class="{ 'as--narrow': narrow }"
    :style="{ '--as-cols': cols }"
    @error.capture="onImgError"
    @load.capture="onImgLoad"
  >
    <!-- 重新导入对话框：复用同一份导入表单 -->
    <AkDialog v-model="redoOpen" title="重新导入" class="as-dialog as-redo">
      <ImportForm
        v-if="redoOpen"
        ref="redoImportRef"
        v-model="credInput"
        :loading="importLoading"
        :error="importError"
        cancelable
        @submit="handleImportSubmit"
        @cancel="redoOpen = false"
        @open-help="helpOpen = true"
      />
    </AkDialog>

    <!-- 工作台：横幅预览 + 未导入时的导入表单 / 导入后的四行设置 -->
    <section class="as-work" aria-label="横幅">
      <div ref="viewEl" class="as-view ak-bg-dots">
        <AkTag v-if="!ready" class="as-view__tag">示例</AkTag>
        <div
          class="as-fit"
          :style="{
            '--as-w': bannerWidth,
            '--as-fit': bannerFit,
          }"
        >
          <div class="as-fit__scale">
            <SignBanner
              ref="bannerRef"
              v-model:selected="selected"
              :doctor-info="doctorInfo"
              :custom-sign="customSign"
              :char-data="charData"
              :char-info-map="charInfoMap"
              :equipment-info-map="equipmentInfoMap"
              :show-info="showInfo"
              :draggable="ready"
              @reordered="onBannerReordered"
            />
          </div>
        </div>
      </div>

      <ImportForm
        v-if="!ready"
        ref="inlineImportRef"
        v-model="credInput"
        :loading="importLoading"
        :error="importError"
        @submit="handleImportSubmit"
        @open-help="helpOpen = true"
      />

      <template v-else>
        <div class="as-row">
          <label class="as-row__label" :for="uidId">游戏角色</label>
          <div class="as-row__body">
            <AkSelect
              :id="uidId"
              :model-value="selectUid"
              :options="roleOptions"
              :disabled="switchingRole"
              @update:model-value="handleChangeUid"
            />
            <AkButton
              class="as-again"
              icon="refresh"
              :disabled="switchingRole"
              @click="openRedo"
            >
              重新导入
            </AkButton>
            <span class="as-row__note">{{ chars.length }} 名干员</span>
          </div>
        </div>

        <div class="as-row">
          <span class="as-row__label">清晰度</span>
          <div class="as-row__body">
            <div class="as-scale">
              <label
                class="as-scale__bar"
                :class="{ 'is-adjusting': scaleAdjusting }"
                :data-ak-tip="sizeTip || undefined"
              >
                <AkSlider
                  :id="scaleId"
                  v-model="imgScale"
                  :min="1"
                  :max="5"
                  :step="1"
                  label="清晰度"
                  :format-value="formatScaleValue"
                  :style="{ '--as-p': (imgScale - 1) / 4 }"
                  @input="onScaleInput"
                />
              </label>
              <output class="as-scale__n ak-num" :for="scaleId"
                >{{ imgScale }}×</output
              >
            </div>
            <AkButton
              variant="primary"
              :disabled="!selected.length"
              :loading="generating"
              :label="generating ? '正在生成图片' : undefined"
              :data-ak-tip="sizeTip || undefined"
              :aria-describedby="sizeTip ? sizeId : undefined"
              @click="generateImage"
            >
              生成图片
            </AkButton>
            <span :id="sizeId" hidden>{{ sizeTip }}</span>
          </div>
        </div>

        <div class="as-row">
          <label class="as-row__label" :for="signId">签名</label>
          <div class="as-row__body">
            <AkInput
              :id="signId"
              v-model="customSign"
              autocomplete="off"
              placeholder="建议不要超过两行"
              :aria-describedby="signOver ? signHelpId : undefined"
            />
            <span
              :id="signHelpId"
              class="ak-help"
              :class="{ 'is-over': signOver }"
            >
              {{ signOver ? "太长了，横幅上显示不全" : "" }}
            </span>
          </div>
        </div>

        <div class="as-row">
          <span :id="showId" class="as-row__label">显示内容</span>
          <div class="as-row__body" role="group" :aria-labelledby="showId">
            <AkChip
              v-for="item in SHOW_ITEMS"
              :key="item.key"
              v-model="showInfo[item.key]"
            >
              {{ item.label }}
            </AkChip>
          </div>
        </div>
      </template>
    </section>

    <!-- 选择干员 -->
    <OperatorPicker
      v-if="ready"
      :selected="selected"
      :chars="chars"
      :char-data="charData"
      :char-info-map="charInfoMap"
      :live-message="liveMessage"
      @toggle="toggleSelected"
      @move="moveSelected"
      @reorder="reorderSelected"
      @clear="clearSelected"
      @announce="announce"
    />

    <HelpDialog v-model="helpOpen" />

    <ResultDialog
      v-model="resultOpen"
      :image-url="resultUrl"
      :image-blob="resultBlob"
      :pixel-width="resultPixelWidth"
      :pixel-height="resultPixelHeight"
      :display-width="resultDisplayWidth"
      :filename="downloadFilename"
      :alt="bannerAriaLabel"
    />
  </div>
</template>

<style scoped lang="scss">
.as {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--ak-space-4);

  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  :deep([hidden]) {
    display: none !important;
  }

  :deep(.ak-btn__icon) {
    width: 14px;
    height: 14px;
  }

  :deep(.ak-chip:focus-visible) {
    outline: 2px solid var(--ak-focus);
    outline-offset: 2px;
  }

  :deep(.as-redo > .ak-dialog__body) {
    padding: 0;
  }

  :deep(.as-redo .as-row:first-child) {
    border-top: 0;
  }
}

.as-work {
  border: 1px solid var(--ak-border);
  background: var(--ak-bg-surface);
}

.as-view {
  position: relative;
  padding: var(--ak-space-5);
  overflow-x: auto;
  background-color: var(--ak-bg-inset);
}

.as-view__tag {
  position: absolute;
  left: 0;
  top: 0;
  z-index: 1;
}

/* 横幅永远按 1× 排版（高 300），外层只用 transform 缩小着看：预览与导出是同一份排版 */
.as-fit {
  width: calc(var(--as-w, 1000) * var(--as-fit, 1) * 1px);
  height: calc(300px * var(--as-fit, 1));
  margin: 0 auto;
}

.as-fit__scale {
  width: max-content;
  transform: scale(var(--as-fit, 1));
  transform-origin: 0 0;
}

.as-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  align-items: center;
  border-top: 1px solid var(--ak-border);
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

  :deep(.ak-chip) {
    height: 30px;
  }

  :deep(.ak-select) {
    width: auto;
    max-width: 100%;
  }

  > .ak-help {
    margin-left: 6px;

    &:empty {
      display: none;
    }

    &.is-over {
      color: var(--ak-warning);
    }
  }
}

.as-row__note {
  margin-left: 6px;
  font-size: var(--ak-fs-xs);
  color: var(--ak-fg-muted);
}

.as-scale {
  display: flex;
  align-items: center;
  gap: var(--ak-space-3);
  margin-right: 6px;
}

/* 提示挂在这一层，只包滑杆：居中以轨道为准，不把右边的倍数算进去 */
.as-scale__bar {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;

  &[data-ak-tip]:active::after,
  &[data-ak-tip].is-adjusting::after {
    opacity: 1;
    transform: translate(-50%, 0);
    max-width: calc(100vw - 32px);
    padding: 5px 8px;
  }

  /* 轨道仍画 4px，可点高度撑到 24px；走过的一段填主色，其余用深一档边框色 */
  > :deep(.ak-slider) {
    flex: 1 1 auto;
    width: 200px;
    min-width: 0;
    height: 24px;
    margin: 0;
    cursor: pointer;
    --_to: calc(8px + (100% - 16px) * var(--as-p, 0));
    background: linear-gradient(
        to right,
        var(--ak-accent) var(--_to),
        var(--ak-border-strong) var(--_to)
      )
      center / 100% 4px no-repeat;

    &:focus-visible {
      outline-offset: 2px;
    }

    @media (forced-colors: active) {
      background-image: linear-gradient(CanvasText, CanvasText);
    }
  }
}

.as-scale__n {
  flex: none;
  min-width: 2em;
  font-size: var(--ak-fs-body);
}

/* 窄屏（组件窄于 640） */
.as--narrow {
  .as-view {
    padding: var(--ak-space-3);
  }

  /* 手机上留白窄，左上角会压住等级；左下角是横幅的空处 */
  .as-view__tag {
    top: auto;
    bottom: 0;
  }

  .as-scale {
    flex: 1 1 0;
    min-width: 0;
  }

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

    :deep(.ak-select) {
      flex: 1 1 164px;
      min-width: 0;
    }

    :deep(.as-again) {
      padding: 0 10px;
    }

    > .ak-help {
      margin-left: 0;
    }
  }

  .as-row__note {
    margin-left: 0;
  }
}
</style>

<style lang="css">
.as-is-dragging,
.as-is-dragging * {
  cursor: grabbing !important;
}
</style>
