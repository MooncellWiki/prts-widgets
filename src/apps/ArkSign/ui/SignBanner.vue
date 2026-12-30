<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef } from "vue";

import { isClient } from "@vueuse/core";
import { VueDraggable, type SortableEvent } from "vue-draggable-plus";

import {
  elite,
  equip,
  portrait,
  potential,
  profession,
  resolveDoctorAvatar,
  server,
  skill,
  sklandAsset,
  specialized,
  starWhite,
} from "../model/getUrl";
import { isProfessionKey } from "../model/option";

import type {
  Char,
  CharInfo,
  DoctorInfo,
  EquipInfo,
  ShowInfo,
} from "../model/types";

const props = defineProps<{
  doctorInfo: DoctorInfo;
  customSign: string;
  charData: Record<string, Char>;
  charInfoMap: Record<string, CharInfo>;
  equipmentInfoMap: Record<string, EquipInfo>;
  showInfo: ShowInfo;
  draggable: boolean;
}>();

const selected = defineModel<string[]>("selected", { required: true });

const emit = defineEmits<{
  reordered: [payload: { charId: string; toIndex: number }];
  layoutChanged: [];
}>();

const bannerEl = useTemplateRef<HTMLElement>("bannerEl");
const signEl = useTemplateRef<HTMLElement>("signEl");

defineExpose({ bannerEl, signEl });

const dragging = ref(false);
const prefersReducedMotion = computed(
  () =>
    isClient &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
);

function setDocDragging(active: boolean) {
  if (isClient) {
    document.documentElement.classList.toggle("as-is-dragging", active);
  }
}

function onDragStart() {
  dragging.value = true;
  setDocDragging(true);
}

function onDragEnd(event: SortableEvent) {
  setDocDragging(false);
  const { oldIndex, newIndex } = event;
  const draggedId = (event.item as HTMLElement | undefined)?.dataset.id;
  nextTick(() => {
    dragging.value = false;
    if (
      typeof oldIndex === "number" &&
      typeof newIndex === "number" &&
      oldIndex !== newIndex
    ) {
      const charId = draggedId ?? selected.value[newIndex];
      if (charId) emit("reordered", { charId, toIndex: newIndex });
    }
  });
}

onBeforeUnmount(() => {
  setDocDragging(false);
});

const serverBgStyle = computed(() => {
  if (props.doctorInfo.server === "2") {
    return { backgroundColor: "rgba(255, 129, 174, .7)" };
  }
  return { backgroundColor: "rgba(34, 187, 255, .7)" };
});

const bannerAriaLabel = computed(() => {
  const names = selected.value
    .map((id) => props.charInfoMap[id]?.name)
    .filter(Boolean);
  return `${props.doctorInfo.nickName}的横幅${
    names.length ? `：${names.join("、")}` : "，还没有选干员"
  }`;
});

function findSkill(char: Char) {
  if (!char.defaultSkillId || !Array.isArray(char.skills)) return undefined;
  return char.skills.find((s) => s.id === char.defaultSkillId);
}

function findEquip(char: Char) {
  if (!char.defaultEquipId) return undefined;
  const eq = props.equipmentInfoMap?.[char.defaultEquipId];
  return eq && typeof eq.typeIcon === "string" && eq.typeIcon.trim()
    ? eq
    : undefined;
}

function equipImgSrc(char: Char) {
  const eq = findEquip(char);
  return eq ? equip(eq.typeIcon) : sklandAsset("skill_icon_none.png");
}

function equipImgStyle(char: Char) {
  const eq = findEquip(char);
  if (!eq) return "height:100%";
  return eq.typeIcon === "original"
    ? "height:80%"
    : "transform:translateY(-4%);height:100%;";
}
</script>

<template>
  <!-- 横幅本体（= 导出的图）：结构与样式照搬现网，不套设计系统组件和配色 -->
  <div
    ref="bannerEl"
    class="charSignInner"
    :class="{ 'is-draggable': draggable }"
    role="img"
    :aria-label="bannerAriaLabel"
  >
    <div class="circlePoint">
      <img
        crossorigin="anonymous"
        referrerpolicy="no-referrer"
        draggable="false"
        alt=""
        :src="sklandAsset('rightPoint.png')"
      />
    </div>
    <div class="leftWrapper">
      <div class="logoBg">
        <img
          crossorigin="anonymous"
          referrerpolicy="no-referrer"
          draggable="false"
          alt=""
          :src="sklandAsset('Logo_rhodesBlack.png')"
        />
      </div>
      <div class="avatarWrapper">
        <div class="avatar">
          <img
            crossorigin="anonymous"
            draggable="false"
            alt=""
            :src="resolveDoctorAvatar(doctorInfo.avatar)"
            width="100%"
          />
          <div class="doctorLevel">
            <div class="doctorLevelText">{{ doctorInfo.level }}</div>
          </div>
        </div>
      </div>
      <div class="codeNameWrapper">
        <div class="codeName">
          <div class="server" :style="serverBgStyle">
            <img
              crossorigin="anonymous"
              referrerpolicy="no-referrer"
              draggable="false"
              alt=""
              :src="server(doctorInfo.server)"
              width="100%"
            />
          </div>
          <div class="codeNameTextWrapper">
            <div class="codeNameTextInner">
              {{ doctorInfo.nickName }}
            </div>
          </div>
        </div>
      </div>
      <div class="SignWrapper">
        <div ref="signEl" class="SignText">
          {{ customSign }}
        </div>
      </div>
    </div>
    <div class="middleWrapper">
      <div class="middleInner"></div>
    </div>
    <div class="rightWrapper">
      <VueDraggable
        v-model="selected"
        :disabled="!draggable"
        :animation="prefersReducedMotion ? 0 : 200"
        :delay="250"
        :delay-on-touch-only="true"
        :touch-start-threshold="4"
        ghost-class="ghost"
        easing="cubic-bezier(0.55, 0, 0.1, 1)"
        class="signContainer"
        target=".signContainer-inner"
        @start="onDragStart"
        @end="onDragEnd"
      >
        <TransitionGroup
          type="transition"
          tag="div"
          :name="!dragging && !prefersReducedMotion ? 'fade' : undefined"
          class="signContainer-inner"
          @after-enter="emit('layoutChanged')"
          @after-leave="emit('layoutChanged')"
        >
          <div
            v-for="charId in selected"
            :key="charId"
            class="charSignItem"
            :data-id="charId"
          >
            <template v-if="charData[charId] && charInfoMap[charId]">
              <img
                class="charImg"
                crossorigin="anonymous"
                draggable="false"
                alt=""
                :src="portrait(charData[charId].skinId)"
              />
              <div class="mask"></div>
              <div class="skillWrapper">
                <div v-show="showInfo.equip" class="skillIcon">
                  <div class="equipBg">
                    <img
                      crossorigin="anonymous"
                      referrerpolicy="no-referrer"
                      draggable="false"
                      alt=""
                      :src="sklandAsset('skill_icon_empty.png')"
                      width="100%"
                    />
                  </div>
                  <div class="equipIcon">
                    <img
                      crossorigin="anonymous"
                      :referrerpolicy="
                        findEquip(charData[charId]) ? undefined : 'no-referrer'
                      "
                      draggable="false"
                      alt=""
                      :src="equipImgSrc(charData[charId])"
                      :style="equipImgStyle(charData[charId])"
                    />
                  </div>
                </div>
                <div v-show="showInfo.skill" class="skillIcon">
                  <template v-if="findSkill(charData[charId])">
                    <img
                      class="skillRank"
                      crossorigin="anonymous"
                      draggable="false"
                      alt=""
                      :src="
                        specialized(
                          charData[charId].skills,
                          charData[charId].defaultSkillId,
                        )
                      "
                    />
                    <div
                      v-if="findSkill(charData[charId])?.specializeLevel === 0"
                      class="skillRank"
                    >
                      {{ charData[charId].mainSkillLvl }}
                    </div>
                    <img
                      class="skillImg"
                      crossorigin="anonymous"
                      draggable="false"
                      alt=""
                      :src="skill(charData[charId].defaultSkillId)"
                    />
                  </template>
                  <img
                    v-else
                    class="skillImg"
                    crossorigin="anonymous"
                    referrerpolicy="no-referrer"
                    draggable="false"
                    alt=""
                    :src="sklandAsset('skill_icon_none.png')"
                  />
                </div>
              </div>
              <div class="bottomWrapper">
                <div>
                  <img
                    v-show="showInfo.potential"
                    crossorigin="anonymous"
                    draggable="false"
                    alt=""
                    :src="potential(charData[charId].potentialRank)"
                  />
                </div>
                <div>
                  <div v-show="showInfo.level" class="level">
                    <br />{{ charData[charId].level }}
                  </div>
                </div>
              </div>
              <div class="eliteWrapper">
                <div v-show="showInfo.elite" class="eliteInner">
                  <img
                    crossorigin="anonymous"
                    draggable="false"
                    alt=""
                    :src="elite(charData[charId].evolvePhase)"
                    width="100%"
                    height="auto"
                  />
                </div>
              </div>
              <div class="topWrapper">
                <img
                  v-if="isProfessionKey(charInfoMap[charId].profession)"
                  v-show="showInfo.profession"
                  class="professionIcon"
                  crossorigin="anonymous"
                  draggable="false"
                  alt=""
                  :src="profession(charInfoMap[charId].profession)"
                />
                <img
                  v-show="showInfo.rarity"
                  class="rarityIcon"
                  crossorigin="anonymous"
                  draggable="false"
                  alt=""
                  :src="starWhite(charInfoMap[charId].rarity)"
                />
              </div>
            </template>
          </div>
        </TransitionGroup>
      </VueDraggable>
    </div>
  </div>
</template>

<style scoped lang="css">
/* 撤掉外围的 border-box 和皮肤的 img 限宽，回到横幅原来的盒模型。
 * 用 .charSignInner.charSignInner（0,3,0）确保压过外围 .as *（0,2,0），
 * 同时保留后面同特指度的局部 border-box 声明（如 .avatar、.bottomWrapper、.SignText）。 */
.charSignInner.charSignInner,
.charSignInner.charSignInner *,
.charSignInner.charSignInner *::before,
.charSignInner.charSignInner *::after {
  box-sizing: content-box;
}

.charSignInner.charSignInner img {
  max-width: initial;
  vertical-align: baseline;
}

.charSignInner {
  --charSize: 10px;
  width: max-content;
  height: calc(var(--charSize) * 30);
  background-image: linear-gradient(to right, #313131, #1d1d1d 50%);
  display: flex;
  justify-content: center;
  margin: 0;
  position: relative;
  user-select: none;
}

.charSignInner .ghost {
  opacity: 0.7;
  background: #c8ebfb;
  border: 3px solid #0c93d6;
  box-sizing: border-box;
}

.charSignInner .signContainer {
  max-width: inherit !important;
  display: flex;
  justify-content: start;
}

.charSignInner .signContainer-inner {
  display: flex;
  justify-content: start;
  flex-wrap: nowrap;
}

@media (prefers-reduced-motion: no-preference) {
  .fade-move,
  .fade-enter-active,
  .fade-leave-active {
    transition: all 0.2s cubic-bezier(0.55, 0, 0.1, 1);
  }

  .fade-enter-from,
  .fade-leave-to {
    opacity: 0;
    transform: scale(0.01) translate(30px, 0);
  }

  .charSignInner .charSignItem.fade-leave-active {
    position: absolute;
  }
}

.charSignInner .charSignItem {
  width: calc(var(--charSize) * 10);
  height: calc(var(--charSize) * 26.3);
  position: relative;
  margin: calc(var(--charSize) * 0.5);
  background-color: #313131;
}

.charSignInner.is-draggable .charSignItem {
  cursor: grab;
  touch-action: pan-x pan-y;
}

.charSignInner .charSignItem .charImg {
  width: 100%;
  position: absolute;
  top: 0;
  left: 0;
}

.charSignInner .charSignItem .mask {
  width: 100%;
  height: 40%;
  z-index: 1;
  position: absolute;
  right: 0;
  bottom: calc(var(--charSize) * 6);
  background-image: linear-gradient(
    to top,
    rgba(49, 49, 49, 1) 10%,
    rgba(49, 49, 49, 0) 90%
  );
  background-repeat: no-repeat;
  background-position: bottom;
  background-size: 110% 110%;
}

.charSignInner .charSignItem .bottomWrapper {
  position: absolute;
  right: 0;
  bottom: calc(var(--charSize) * 6.1);
  z-index: 2;
  width: 100%;
  height: calc(var(--charSize) * 3);
  display: flex;
  justify-content: space-between;
  align-items: center;
  box-sizing: border-box;
  padding: 0 calc(var(--charSize) * 0.8);
}

.charSignInner .charSignItem .bottomWrapper .level {
  width: calc(var(--charSize) * 3);
  height: calc(var(--charSize) * 3);
  font-size: calc(var(--charSize) * 1.4);
  line-height: calc(var(--charSize) * 1.4);
  color: #ffffff;
  border-radius: 999px;
  background-color: #242424;
  text-align: center;
}

.charSignInner .charSignItem .bottomWrapper .level::before {
  content: "LV";
  width: 100%;
  font-size: calc(var(--charSize) * 1);
  line-height: calc(var(--charSize) * 1);
  color: #ffffff;
  text-align: center;
}

.charSignInner .charSignItem .bottomWrapper img {
  width: calc(var(--charSize) * 2.4);
  height: calc(var(--charSize) * 2.4);
}

.charSignInner .charSignItem .eliteWrapper {
  position: absolute;
  right: 0;
  bottom: calc(var(--charSize) * 8);
  z-index: 2;
  width: 100%;
  display: flex;
  justify-content: center;
  box-sizing: border-box;
}

.charSignInner .charSignItem .eliteWrapper .eliteInner {
  width: calc(var(--charSize) * 4.4);
}

.charSignInner .charSignItem .topWrapper {
  position: absolute;
  left: 0;
  top: calc(var(--charSize) * 0.5);
  z-index: 2;
  width: 100%;
  height: calc(var(--charSize) * 2);
  display: flex;
  justify-content: start;
  align-items: center;
  box-sizing: border-box;
  padding: 0 calc(var(--charSize) * 0.5);
}

.charSignInner .charSignItem .topWrapper .professionIcon {
  width: calc(var(--charSize) * 2);
  height: calc(var(--charSize) * 2);
}

.charSignInner .charSignItem .topWrapper .rarityIcon {
  width: auto;
  height: calc(var(--charSize) * 1.6);
}

.charSignInner .charSignItem .skillWrapper {
  position: absolute;
  bottom: calc(var(--charSize) * 1.5);
  right: 0;
  width: 100%;
  z-index: 2;
  height: calc(var(--charSize) * 4);
  display: flex;
  justify-content: center;
  align-items: center;
}

.charSignInner .charSignItem .skillWrapper .skillIcon {
  width: calc(var(--charSize) * 4);
  height: calc(var(--charSize) * 4);
  position: relative;
  margin: 0 calc(var(--charSize) * 0.3);
}

.charSignInner .charSignItem .skillWrapper .skillIcon .skillImg {
  width: calc(var(--charSize) * 4);
  height: calc(var(--charSize) * 4);
}

.charSignInner .charSignItem .skillIcon .equipBg {
  width: 100%;
  height: 100%;
}

.charSignInner .charSignItem .skillIcon .equipIcon {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  justify-content: center;
  align-items: center;
  width: 100%;
  height: 100%;
}

.charSignInner .charSignItem .skillWrapper .skillIcon .skillRank {
  position: absolute;
  top: 0;
  left: 0;
  background-color: #000;
  width: calc(var(--charSize) * 1);
  height: calc(var(--charSize) * 1);
  color: #ffffff;
  font-size: calc(var(--charSize) * 1);
  line-height: calc(var(--charSize) * 1);
  display: flex;
  justify-content: center;
  align-items: center;
}

.charSignInner .leftWrapper {
  width: calc(var(--charSize) * 30);
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}

.charSignInner .middleWrapper {
  position: relative;
  height: 100%;
  display: flex;
  align-items: center;
}

.charSignInner .middleInner {
  height: 80%;
  width: calc(var(--charSize) * 0.5);
  background-color: #181818;
}

.charSignInner .logoBg {
  position: absolute;
  z-index: 0;
  top: calc(var(--charSize) * -9);
  left: calc(var(--charSize) * -18);
}

.charSignInner .logoBg img {
  width: calc(var(--charSize) * 40);
  opacity: 0.1;
}

.charSignInner .avatarWrapper {
  z-index: 1;
  width: 100%;
  height: calc(var(--charSize) * 13);
  display: flex;
  justify-content: center;
  margin-top: calc(var(--charSize) * 4);
}

.charSignInner .avatar {
  width: calc(var(--charSize) * 13);
  height: calc(var(--charSize) * 13);
  border: 1px solid #f5f5f5;
  box-sizing: border-box;
  background-color: rgba(255, 255, 255, 0.1);
  position: relative;
}

.charSignInner .doctorLevel {
  position: absolute;
  top: 0;
  left: 0;
  transform: translate(-50%, -50%);
  background-color: #313131;
  width: calc(var(--charSize) * 4);
  height: calc(var(--charSize) * 4);
  border: 2px solid #f0bc02;
  border-radius: 999px;
  display: flex;
  justify-content: center;
}

/*
 * snapdom 截图时会把每个节点的宽度按实测值钉死，arknights 皮肤全局设了
 * overflow-wrap: break-word，克隆里只要有半像素误差就会从数字中间断开。
 * 等级号任何情况下都不该换行，这里显式钉住。
 */
.charSignInner .doctorLevelText {
  font-size: calc(var(--charSize) * 2);
  color: #f5f5f5;
  transform: translateY(-5%);
  white-space: nowrap;
  overflow-wrap: normal;
}

.charSignInner .doctorLevel::after {
  content: "LV";
  font-size: calc(var(--charSize) * 1);
  color: #f5f5f5;
  position: absolute;
  bottom: 0;
  left: 0;
  text-align: center;
  width: 100%;
}

.charSignInner .codeNameWrapper {
  z-index: 1;
  width: 100%;
  display: flex;
  justify-content: center;
  height: calc(var(--charSize) * 3);
  margin-top: calc(var(--charSize) * 2);
}

.charSignInner .codeName {
  display: flex;
  justify-content: start;
  align-items: center;
  --borderColor: rgba(255, 255, 255, 0.8);
}

.charSignInner .server {
  width: calc(var(--charSize) * 3);
  height: calc(var(--charSize) * 3);
  border: 1px solid var(--borderColor);
  box-sizing: border-box;
  font-size: 0;
}

.charSignInner .codeNameTextWrapper {
  height: calc(var(--charSize) * 3);
  background-image: linear-gradient(
    to right,
    var(--borderColor) 20%,
    transparent 80%
  );
  background-repeat: no-repeat;
  background-position: left;
  background-size: 110% 110%;
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
}

.charSignInner .codeNameTextInner {
  width: 100%;
  height: calc(100% - 2px);
  background-image: linear-gradient(to right, #262626 20%, #292929 80%);
  background-repeat: no-repeat;
  background-position: left;
  background-size: 110% 110%;
  padding: 0 calc(var(--charSize) * 1);
  color: #f5f5f5;
  font-size: calc(var(--charSize) * 1.6);
  line-height: calc(var(--charSize) * 3 - 2px);
  box-sizing: border-box;
  white-space: nowrap;
}

.charSignInner .SignWrapper {
  width: 100%;
  display: flex;
  justify-content: center;
  margin-top: calc(var(--charSize) * 1.5);
}

.charSignInner .SignText {
  max-width: 90%;
  background-color: rgba(255, 255, 255, 0.2);
  padding: calc(var(--charSize) * 0.8) calc(var(--charSize) * 1.5);
  border-radius: calc(var(--charSize) * 0.5);
  color: #f5f5f5;
  font-size: calc(var(--charSize) * 1.2);
  box-sizing: border-box;
}

.charSignInner .rightWrapper {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 0 calc(var(--charSize) * 2) 0 calc(var(--charSize) * 1.5);
}

.charSignInner .circlePoint {
  position: absolute;
  top: 0;
  right: 0;
}

.charSignInner .circlePoint img {
  height: calc(var(--charSize) * 30);
  width: calc(var(--charSize) * 30);
}
</style>
