<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";

import {
  AkButton,
  AkCheckbox,
  AkCheckboxGroup,
  AkDialog,
  AkEmpty,
  AkField,
  AkInput,
  AkInputNumber,
  AkMessage,
  AkPanel,
  AkSelect,
  useToast,
} from "@mooncellwiki/prts-design-vue";
import { snapdom } from "@zumer/snapdom";
import { VueDraggable } from "vue-draggable-plus";

import { STATIC_ENDPOINT } from "@/utils/consts";
import { useWidgetLayout } from "@/utils/useWidgetLayout";

import howToGetSklandToken from "./Skland.vue";
import {
  charAvatar,
  docAvatar,
  elite,
  equip,
  portrait,
  potential,
  profession,
  server,
  skill,
  specialized,
  starWhite,
  starYellow,
} from "./getUrl";
import { filterProfessionList, filterRarityList, sortList } from "./option";
import { getPlayerBinding, getPlayerInfo } from "./skland";

import type { BindingListItem, Char, PlayerInfo } from "./types";

const root = useTemplateRef<HTMLElement>("root");
const { narrow } = useWidgetLayout(root);
const doctorInfo = ref<{
  nickName: string;
  level: number;
  avatar: PlayerInfo["status"]["avatar"];
  server: string;
}>({
  nickName: "doctor",
  level: 120,
  avatar: {
    id: "avatar_def_08",
    type: "ICON",
  },
  server: "1",
});
const modalShow = ref(false);
const showImgResult = ref(false);
const message = useToast();
const selectFilterProfession = ref("all");
const selectFilterRarity = ref("all");
const sortOrder = ref(true);
const selectSort = ref("level");
const customSign = ref("签名内容，建议不超过两行");
const imgScale = ref<number | null>(1);
const credStr = ref(""); //森空岛凭据input
// 导入失败要照着改凭证或重试，所以写在对应的输入框下面；轻提示几秒就没了，不适合放这类内容
const credError = ref("");
const uidError = ref("");
const importing = ref(false);
const generating = ref(false);
const bindingList = ref<BindingListItem[]>([]); //绑定列表
const bindingListOptions = computed(() => {
  return bindingList.value.map((item) => ({
    label: `${item.nickName}（${item.channelName}）`,
    value: item.uid,
  }));
});
const selectUid = ref<string>(); //默认uid
const charData = ref<Record<string, Char>>({});
const selected = ref<string[]>([]); //选中的干员列表
const charInfoMap = ref<PlayerInfo["charInfoMap"]>({}); //干员信息map
const equipmentInfoMap = ref<PlayerInfo["equipmentInfoMap"]>({}); //模组map
const charSignInner = useTemplateRef("charSignInner");
const resultImgHtml = ref(""); //截图Dom
const showInfoOptions = [
  { key: "profession", label: "职业" },
  { key: "rarity", label: "星级" },
  { key: "elite", label: "精英" },
  { key: "potential", label: "潜能" },
  { key: "level", label: "等级" },
  { key: "equip", label: "模组" },
  { key: "skill", label: "技能" },
];
const showInfo = ref<(string | number)[]>(
  showInfoOptions.map((item) => item.key),
);
const charList = ref<Char[]>([]);
const imported = computed(() => Object.keys(charData.value).length > 0);
function order() {
  const selectedList: Char[] = [];
  const result: Char[] = [];
  for (const [charId, char] of Object.entries(charData.value)) {
    const index = selected.value.indexOf(charId);
    if (index !== -1) {
      selectedList[index] = char;
      continue;
    }
    if (
      selectFilterProfession.value !== "all" &&
      charInfoMap.value[charId].profession !== selectFilterProfession.value
    ) {
      continue;
    }
    if (
      selectFilterRarity.value === "3" &&
      charInfoMap.value[charId].rarity >= 3
    ) {
      continue;
    }
    if (
      selectFilterRarity.value !== "all" &&
      charInfoMap.value[charId].rarity !==
        Number.parseInt(selectFilterRarity.value) - 1
    ) {
      continue;
    }
    result.push(char);
  }
  switch (selectSort.value) {
    case "level": {
      result.sort((a, b) => {
        if (a.evolvePhase === b.evolvePhase) {
          return a.level === b.level
            ? charInfoMap.value[a.charId].rarity -
                charInfoMap.value[b.charId].rarity
            : a.level - b.level;
        }
        return a.evolvePhase - b.evolvePhase;
      });

      break;
    }
    case "gainTime": {
      result.sort((a, b) => a.gainTime - b.gainTime);

      break;
    }
    case "potentialRank": {
      result.sort((a, b) => a.potentialRank - b.potentialRank);

      break;
    }
    case "favorPercent": {
      result.sort((a, b) => a.favorPercent - b.favorPercent);

      break;
    }
  }
  if (sortOrder.value) {
    result.reverse();
  }
  charList.value = selectedList.concat(result);
}
watch(
  () => [
    charData.value,
    selectFilterProfession.value,
    selectFilterRarity.value,
    sortOrder.value,
    selectSort.value,
  ],
  order,
);
const drag = ref(false);
const disabled = ref(false);
const onStart = () => {
  drag.value = true;
};
function onEnd() {
  nextTick(() => {
    drag.value = false;
  });
}

//获取Cred
function getCredAndSecret(text: string) {
  if (!text.includes(",")) {
    console.log("错误");
    throw new Error("可能输入格式不正确，应是一个中间包含逗号的一串字母");
  }
  text = text.replaceAll(/\s+/g, "").replaceAll(/["']/g, "");
  const textArr = text.split(",");
  const cred = textArr[0];
  const secret = textArr[1];
  return { cred, secret };
}
async function importSKLandOperatorData() {
  credError.value = "";
  uidError.value = "";
  importing.value = true;
  try {
    const { cred, secret } = getCredAndSecret(credStr.value);
    if (cred === undefined || secret === undefined) {
      console.log("出错了");
      return false;
    }
    //获取绑定信息
    const playerBinding = await getPlayerBinding("", secret, cred);

    bindingList.value = playerBinding.bindingList;
    selectUid.value = playerBinding.uid;
    doctorInfo.value.server = playerBinding.server;

    const playerInfo = await getPlayerInfo(
      `uid=${playerBinding.uid}`,
      secret,
      cred,
      playerBinding.uid,
    );
    //清空已选的干员
    selected.value = [];
    charData.value = {};
    for (const char of playerInfo.chars) {
      charData.value[char.charId] = char;
    }
    charInfoMap.value = playerInfo.charInfoMap;
    equipmentInfoMap.value = playerInfo.equipmentInfoMap;
    doctorInfo.value.nickName = playerInfo.nickName;
    doctorInfo.value.avatar = playerInfo.avatar;
    doctorInfo.value.level = playerInfo.level;
    clearSelected();
    console.log(playerInfo);
  } catch (error) {
    credError.value = error instanceof Error ? error.message : String(error);
  } finally {
    importing.value = false;
  }
}
async function importSKLandOperatorDataByUid(uid: string) {
  uidError.value = "";
  try {
    const { cred, secret } = getCredAndSecret(credStr.value);
    const playerInfo = await getPlayerInfo(`uid=${uid}`, secret, cred, uid);
    //清空已选的干员
    selected.value = [];
    charData.value = {};
    for (const char of playerInfo.chars) {
      charData.value[char.charId] = char;
    }
    charInfoMap.value = playerInfo.charInfoMap;
    equipmentInfoMap.value = playerInfo.equipmentInfoMap;
    doctorInfo.value.nickName = playerInfo.nickName;
    doctorInfo.value.avatar = playerInfo.avatar;
    doctorInfo.value.level = playerInfo.level;
    clearSelected();
  } catch (error) {
    uidError.value = error instanceof Error ? error.message : String(error);
  }
}
function handleChangeUid(value: unknown) {
  const option = bindingList.value.find((item) => item.uid === value);
  if (!option) return;
  selectUid.value = option.uid;
  doctorInfo.value.server = option.channelMasterId;
  importSKLandOperatorDataByUid(option.uid);
}

function selectChar(charId: string) {
  const index = selected.value.indexOf(charId);
  if (index === -1) {
    selected.value.push(charId);
  } else {
    selected.value.splice(index, 1);
  }
}
function resetFilter() {
  selectFilterProfession.value = "all";
  selectFilterRarity.value = "all";
}
function clearSelected() {
  selected.value = [];
  order();
}
//截图
async function GenerateImg() {
  message.info("图片生成中，请不要关闭或滚动页面~");
  const el = charSignInner.value;
  if (!el) {
    message.error("图片生成失败，未找到截图元素");
    return;
  }
  console.log("开始截图", el.clientWidth, el.clientHeight);
  generating.value = true;
  try {
    const result = await snapdom(el as HTMLElement, {
      scale: imgScale.value ?? 1,
    });
    const imgResult = await result.toPng();
    resultImgHtml.value = imgResult.outerHTML;
    showImgResult.value = true;
  } catch (error) {
    console.error(error);
    message.error("图片生成失败，请重试");
  } finally {
    generating.value = false;
  }
}
function calcSkillRankShow(skills: Char["skills"], skillId: string) {
  const index = skills.findIndex((e) => e.id === skillId);
  const sp = skills[index].specializeLevel;
  return sp === 0 ? true : false;
}
function calcEquip(char: Char) {
  return char.defaultEquipId
    ? equip(equipmentInfoMap.value[char.defaultEquipId].typeIcon)
    : `${STATIC_ENDPOINT}/charinfo/img/skland/skill_icon_none.png`;
}
function calcEquipStyle(char: Char) {
  if (char.defaultEquipId) {
    return equipmentInfoMap.value[char.defaultEquipId].typeIcon === "original"
      ? "height:80%"
      : "transform:translateY(-4%);height:100%;";
  }
  return "height:100%";
}
function calcAvatar(avatar: PlayerInfo["status"]["avatar"]) {
  if (avatar.id) {
    return avatar.type === "ICON"
      ? docAvatar(avatar.id)
      : charAvatar(avatar.id);
  }
  return docAvatar("avatar_def_01");
}
function calcServerColor(id: string) {
  if (id === "1") {
    return { "background-color": "rgba(34, 187, 255, .7)" };
  }
  if (id === "2") {
    return { "background-color": "rgba(255, 129, 174, .7)" };
  }
}
</script>

<template>
  <div ref="root" class="as-root" :class="{ 'as--narrow': narrow }">
    <AkMessage title="操作指南" closable>
      {{
        selected.length > 0
          ? "选择干员后，可以拖拽立绘来进行排序"
          : "导入数据后，在下方干员列表选择喜爱的干员"
      }}
    </AkMessage>
    <div class="charSign">
      <div id="charSignInner" ref="charSignInner" class="charSignInner">
        <div class="circlePoint">
          <img
            crossorigin="anonymous"
            :src="`${STATIC_ENDPOINT}/charinfo/img/skland/rightPoint.png?a=${new Date().getTime()}`"
          />
        </div>
        <div class="leftWrapper">
          <div class="logoBg">
            <img
              crossorigin="anonymous"
              :src="`${STATIC_ENDPOINT}/charinfo/img/skland/Logo_rhodesBlack.png?a=${new Date().getTime()}`"
            />
          </div>
          <div class="avatarWrapper">
            <div id="avatar" class="avatar">
              <img
                v-if="doctorInfo.avatar"
                :src="calcAvatar(doctorInfo.avatar)"
                width="100%"
              />
              <div class="doctorLevel">
                <div class="doctorLevelText">{{ doctorInfo.level }}</div>
              </div>
            </div>
          </div>
          <div class="codeNameWrapper">
            <div class="codeName">
              <div class="server" :style="calcServerColor(doctorInfo.server)">
                <img :src="server(doctorInfo.server)" width="100%" />
              </div>
              <div class="codeNameTextWrapper">
                <div class="codeNameTextInner">
                  {{ doctorInfo.nickName }}
                </div>
              </div>
            </div>
          </div>
          <div class="SignWrapper">
            <div class="SignText">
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
            :disabled="disabled"
            :animation="200"
            ghost-class="ghost"
            easing="cubic-bezier(0.55, 0, 0.1, 1)"
            class="signContainer"
            target=".signContainer-inner"
            @start="onStart"
            @end="onEnd"
          >
            <TransitionGroup
              type="transition"
              tag="div"
              :name="!drag ? 'fade' : undefined"
              class="signContainer-inner"
            >
              <div
                v-for="charId in selected"
                :key="charId"
                class="charSignItem"
              >
                <img
                  class="charImg"
                  :src="portrait(charData[charId].skinId)"
                  alt=""
                />
                <div class="mask"></div>
                <div class="skillWrapper">
                  <div v-show="showInfo.includes('equip')" class="skillIcon">
                    <div class="equipBg">
                      <img
                        crossorigin="anonymous"
                        :src="`${STATIC_ENDPOINT}/charinfo/img/skland/skill_icon_empty.png?a=${new Date().getTime()}`"
                        width="100%"
                      />
                    </div>
                    <div class="equipIcon">
                      <img
                        :src="calcEquip(charData[charId])"
                        :style="calcEquipStyle(charData[charId])"
                      />
                    </div>
                  </div>
                  <div v-show="showInfo.includes('skill')" class="skillIcon">
                    <template v-if="charData[charId].defaultSkillId">
                      <img
                        class="skillRank"
                        :src="
                          specialized(
                            charData[charId].skills,
                            charData[charId].defaultSkillId,
                          )
                        "
                        alt=""
                      />
                      <div
                        v-if="
                          calcSkillRankShow(
                            charData[charId].skills,
                            charData[charId].defaultSkillId,
                          )
                        "
                        class="skillRank"
                      >
                        {{ charData[charId].mainSkillLvl }}
                      </div>
                    </template>
                    <img
                      crossorigin="anonymous"
                      class="skillImg"
                      :src="`${skill(
                        charData[charId].defaultSkillId,
                      )}?a=${new Date().getTime()}`"
                      alt=""
                    />
                  </div>
                </div>
                <div class="bottomWrapper">
                  <div>
                    <img
                      v-show="showInfo.includes('potential')"
                      :src="potential(charData[charId].potentialRank)"
                      alt=""
                    />
                  </div>
                  <div>
                    <div v-show="showInfo.includes('level')" class="level">
                      <br />{{ charData[charId].level }}
                    </div>
                  </div>
                </div>
                <div class="eliteWrapper">
                  <div v-show="showInfo.includes('elite')" class="eliteInner">
                    <img
                      :src="elite(charData[charId].evolvePhase)"
                      width="100%"
                      height="auto"
                    />
                  </div>
                </div>
                <div class="topWrapper">
                  <img
                    v-show="showInfo.includes('profession')"
                    class="professionIcon"
                    :src="profession(charInfoMap[charId].profession)"
                  />
                  <img
                    v-show="showInfo.includes('rarity')"
                    class="rarityIcon"
                    :src="starWhite(charInfoMap[charId].rarity)"
                  />
                </div>
              </div>
            </TransitionGroup>
          </VueDraggable>
        </div>
      </div>
    </div>
    <div class="as-panels">
      <AkPanel title="数据获取" title-tag="h2">
        <template #header-extra>
          <AkButton
            variant="link"
            size="sm"
            icon="info"
            @click="modalShow = true"
          >
            如何获取森空岛凭证
          </AkButton>
        </template>
        <AkField
          label="森空岛凭证"
          :feedback="credError"
          :validation-status="credError ? 'error' : undefined"
        >
          <div class="as-inline">
            <AkInput v-model="credStr" placeholder="请输入您的森空岛凭证" />
            <AkButton
              variant="primary"
              :loading="importing"
              @click="importSKLandOperatorData"
            >
              导入数据
            </AkButton>
          </div>
        </AkField>
        <AkField
          label="选择游戏角色"
          :feedback="uidError"
          :validation-status="uidError ? 'error' : undefined"
        >
          <AkSelect
            :model-value="selectUid"
            :options="bindingListOptions"
            placeholder="导入数据后选择"
            :disabled="bindingListOptions.length === 0"
            @update:model-value="handleChangeUid"
          />
        </AkField>
        <AkField label="选择图片质量">
          <div class="as-inline">
            <AkInputNumber v-model="imgScale" :min="1" :max="5" />
            <AkButton :loading="generating" @click="GenerateImg">
              生成图片
            </AkButton>
          </div>
        </AkField>
      </AkPanel>
      <AkPanel title="信息展示" title-tag="h2">
        <AkField label="自定义签名">
          <AkInput v-model="customSign" placeholder="建议不要超过两行" />
        </AkField>
        <AkField label="自定义信息展示">
          <AkCheckboxGroup v-model="showInfo">
            <AkCheckbox
              v-for="item in showInfoOptions"
              :key="item.key"
              :value="item.key"
            >
              {{ item.label }}
            </AkCheckbox>
          </AkCheckboxGroup>
        </AkField>
      </AkPanel>
    </div>
    <AkPanel title="干员列表" title-tag="h2">
      <template v-if="selected.length > 0" #header-extra>
        <AkButton variant="danger" size="sm" @click="clearSelected">
          清空已选
        </AkButton>
      </template>
      <AkEmpty
        v-if="!imported"
        title="暂无干员"
        description="导入数据后在这里选择干员"
      />
      <template v-else>
        <div class="as-toolbar">
          <AkSelect
            v-model="selectFilterProfession"
            label="职业"
            :options="filterProfessionList"
          />
          <AkSelect
            v-model="selectFilterRarity"
            label="星级"
            :options="filterRarityList"
          />
          <AkSelect v-model="selectSort" label="排序依据" :options="sortList" />
          <AkButton @click="sortOrder = !sortOrder">
            {{ sortOrder ? "倒序 ↓" : "正序 ↑" }}
          </AkButton>
        </div>
        <AkEmpty
          v-if="charList.length === 0"
          title="没有符合条件的干员"
          description="换个职业或星级试试"
        >
          <template #extra>
            <AkButton @click="resetFilter">清除筛选</AkButton>
          </template>
        </AkEmpty>
        <div v-else class="charListWrapper">
          <div
            v-for="item in charList"
            :key="item.charId"
            class="charItem"
            role="button"
            tabindex="0"
            :aria-pressed="selected.includes(item.charId)"
            :aria-label="charInfoMap[item.charId].name"
            @click="selectChar(item.charId)"
            @keydown.enter.prevent="selectChar(item.charId)"
            @keydown.space.prevent="selectChar(item.charId)"
          >
            <img
              :key="item.skinId"
              class="charImg"
              :src="portrait(item.skinId)"
              loading="lazy"
              alt=""
            />
            <div class="mask"></div>
            <div class="name">{{ charInfoMap[item.charId].name }}</div>
            <div class="bottomWrapper">
              <div class="level">{{ item.level }}</div>
              <img :src="potential(item.potentialRank)" alt="" />
            </div>
            <div class="eliteWrapper">
              <div class="eliteInner">
                <img
                  :src="elite(item.evolvePhase)"
                  width="100%"
                  height="auto"
                />
              </div>
            </div>
            <div class="topWrapper">
              <img
                class="professionIcon"
                :src="profession(charInfoMap[item.charId].profession)"
              />
              <img
                class="rarityIcon"
                :src="starYellow(charInfoMap[item.charId].rarity)"
              />
            </div>
            <div v-if="selected.includes(item.charId)" class="selectMask">
              {{ selected.indexOf(item.charId) + 1 }}
            </div>
          </div>
        </div>
      </template>
    </AkPanel>
    <AkDialog v-model="modalShow" title="如何获取森空岛凭证" size="lg">
      <howToGetSklandToken />
    </AkDialog>
    <AkDialog v-model="showImgResult" title="生成结果" size="lg">
      <p class="as-result-tip">右键或长按图片即可保存。</p>
      <div class="as-result" v-html="resultImgHtml"></div>
    </AkDialog>
  </div>
</template>

<style scoped lang="scss">
img {
  max-width: initial;
  /*干掉移动前端 */
  // 签名图按基线对齐排的；Minerva 给正文图片设了 middle，精英化图标会往下掉
  vertical-align: baseline;
}
/*
 * 结果图是 v-html 插进来的，拿不到 scoped 的 data-v 属性，必须用 :deep 才选得中。
 *
 * snapdom 3 返回的 <img> 自带 `width:Npx; height:300px` 内联样式，而 arknights
 * 皮肤全局有 `img { max-width: 100% }`：宽度被夹到容器宽、高度却钉在 300px，图会
 * 横向压扁。这里统一改成等比缩放贴合宽度。
 */
.as-result {
  text-align: center;

  :deep(img) {
    width: auto !important;
    height: auto !important;
    max-width: 100% !important;
  }
}

.as-result-tip {
  margin: 0 0 var(--ak-space-3);
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-sm);
}

.as-root {
  display: grid;
  // 干员选多了签名图会很宽，只让它自己横向滚动，不撑开小部件
  grid-template-columns: minmax(0, 1fr);
  gap: var(--ak-space-4);

  > .ak-message,
  .ak-panel {
    margin: 0;
  }

  // Vector / Minerva 给正文里的 h2 指定了衬线字和行高，标题栏要跟小部件一致
  :deep(.ak-panel__title) {
    font-family: inherit;
    line-height: inherit;
  }
}

.as-panels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
  gap: var(--ak-space-4);
}

.as-inline {
  display: flex;
  gap: var(--ak-space-2);

  .ak-btn {
    flex: none;
  }
}

.as-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ak-space-2);
  margin-bottom: var(--ak-space-4);

  .ak-select {
    width: 128px;
  }

  // 窄屏排成两行两列
  .as--narrow & {
    display: grid;
    grid-template-columns: 1fr 1fr;

    .ak-select {
      width: 100%;
    }
  }
}

.ghost {
  opacity: 0.7;
  outline: 3px solid var(--ak-accent);
  outline-offset: -3px;
  box-sizing: border-box;
}

.signContainer {
  max-width: inherit !important;
  display: flex;
  justify-content: start;
}

.signContainer-inner {
  display: flex;
  justify-content: start;
  flex-wrap: nowrap;
}

.fade-move,
.fade-enter-active,
.fade-leave-active {
  transition: all var(--ak-dur-slow) var(--ak-ease);
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
  transform: scale(0.01) translate(30px, 0);
  /* width: 0 !important; */
}

.fade-leave-active {
  position: absolute;
}

.charListWrapper {
  --charSize: 10px;
  display: grid;
  grid-template-columns: repeat(auto-fill, calc(var(--charSize) * 10));
  justify-content: center;
  gap: var(--ak-space-2);
  user-select: none;

  .as--narrow & {
    --charSize: 7px;
  }
}

.charItem {
  width: calc(var(--charSize) * 10);
  height: calc(var(--charSize) * 20);
  position: relative;
  background-color: #313131;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 2px;
  }
}

.charSignItem {
  width: calc(var(--charSize) * 10);
  height: calc(var(--charSize) * 26.3);
  position: relative;
  margin: calc(var(--charSize) * 0.5);
  background-color: #313131;
}

.charItem .charImg {
  width: 100%;
}

.charSignItem .charImg {
  width: 100%;
  position: absolute;
  top: 0;
  left: 0;
}

.charItem .mask {
  width: 100%;
  height: 45%;
  z-index: 1;
  position: absolute;
  right: 0;
  bottom: 0;
  background-image: linear-gradient(
    to top,
    rgba(49, 49, 49, 1),
    rgba(49, 49, 49, 0)
  );
}

.charSignItem .mask {
  width: 100%;
  height: 40%;
  z-index: 1;
  position: absolute;
  right: 0;
  bottom: calc(var(--charSize) * 6);
  /* background-image: linear-gradient(to top, red 0%, blue 90%); */

  background-image: linear-gradient(
    to top,
    rgba(49, 49, 49, 1) 10%,
    rgba(49, 49, 49, 0) 90%
  );
  background-repeat: no-repeat;
  background-position: bottom;
  background-size: 110% 110%;
  /* background-origin: border-box; */
}

.charItem .name {
  width: 100%;
  height: calc(var(--charSize) * 2.2);
  z-index: 2;
  position: absolute;
  right: 0;
  bottom: 0;
  color: #ffffff;
  box-sizing: border-box;
  padding: 0 calc(var(--charSize) * 0.5);
  font-size: max(12px, calc(var(--charSize) * 1.4));
  line-height: calc(var(--charSize) * 2.2);
  text-align: right;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.charItem .bottomWrapper {
  position: absolute;
  right: 0;
  bottom: calc(var(--charSize) * 2.2);
  z-index: 2;
  width: 100%;
  height: calc(var(--charSize) * 3);
  display: flex;
  justify-content: space-between;
  align-items: center;
  box-sizing: border-box;
  padding: 0 calc(var(--charSize) * 0.6);
}

.charSignItem .bottomWrapper {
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

.charItem .bottomWrapper .level {
  width: calc(var(--charSize) * 3);
  height: calc(var(--charSize) * 3);
  font-size: calc(var(--charSize) * 1.6);
  line-height: calc(var(--charSize) * 3);
  color: #ffffff;
  border-radius: 999px;
  background-color: #242424;
  text-align: center;
}

.charSignItem .bottomWrapper .level {
  width: calc(var(--charSize) * 3);
  height: calc(var(--charSize) * 3);
  font-size: calc(var(--charSize) * 1.4);
  line-height: calc(var(--charSize) * 1.4);
  color: #ffffff;
  border-radius: 999px;
  background-color: #242424;
  text-align: center;
}

.charSignItem .bottomWrapper .level::before {
  content: "LV";
  width: 100%;
  font-size: calc(var(--charSize) * 1);
  line-height: calc(var(--charSize) * 1);
  color: #ffffff;
  text-align: center;
}

.charItem .bottomWrapper img {
  width: calc(var(--charSize) * 2.8);
  height: calc(var(--charSize) * 2.8);
}

.charSignItem .bottomWrapper img {
  width: calc(var(--charSize) * 2.4);
  height: calc(var(--charSize) * 2.4);
}

.charItem .eliteWrapper {
  position: absolute;
  right: 0;
  bottom: calc(var(--charSize) * 4.2);
  z-index: 2;
  width: 100%;
  display: flex;
  justify-content: center;
  box-sizing: border-box;
}

.charSignItem .eliteWrapper {
  position: absolute;
  right: 0;
  bottom: calc(var(--charSize) * 8);
  z-index: 2;
  width: 100%;
  display: flex;
  justify-content: center;
  box-sizing: border-box;
}

.charItem .eliteWrapper .eliteInner {
  width: calc(var(--charSize) * 4);
}

.charSignItem .eliteWrapper .eliteInner {
  width: calc(var(--charSize) * 4.4);
}

.charItem .topWrapper {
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

.charSignItem .topWrapper {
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

.charItem .topWrapper .professionIcon {
  width: calc(var(--charSize) * 2);
  height: calc(var(--charSize) * 2);
}

.charSignItem .topWrapper .professionIcon {
  width: calc(var(--charSize) * 2);
  height: calc(var(--charSize) * 2);
}

.charItem .topWrapper .rarityIcon {
  width: auto;
  height: calc(var(--charSize) * 1.6);
}

.charSignItem .topWrapper .rarityIcon {
  width: auto;
  height: calc(var(--charSize) * 1.6);
}

.charSignItem .skillWrapper {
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

.charSignItem .skillWrapper .skillIcon .skillImg {
  width: calc(var(--charSize) * 4);
  height: calc(var(--charSize) * 4);
}

.charSignItem .skillIcon .equipBg {
  width: 100%;
  height: 100%;
}

.charSignItem .skillIcon .equipIcon {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  justify-content: center;
  align-items: center;
  width: 100%;
  height: 100%;
}

.charSignItem .skillWrapper .skillIcon {
  width: calc(var(--charSize) * 4);
  height: calc(var(--charSize) * 4);
  position: relative;
  margin: 0 calc(var(--charSize) * 0.3);
  /* box-shadow: 0 5px 5px rgba(0,0,0,.3); */
  /* font-size:0; */
}

.charSignItem .skillWrapper .skillIcon .skillRank {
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

.charItem .selectMask {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  border: 3px solid var(--ak-accent);
  position: absolute;
  top: 0;
  left: 0;
  z-index: 3;
  color: #ffffff;
  font-family: var(--ak-font-label);
  font-size: calc(var(--charSize) * 5);
  line-height: calc(var(--charSize) * 5);
  text-align: right;
  padding: calc(var(--charSize) * 0.5);
  text-shadow: 0 1px 2px rgb(0 0 0 / 80%);

  // 小卡片上边框细一点，免得压住底部的名字
  .as--narrow & {
    border-width: 2px;
  }

  &::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    background-color: var(--ak-accent);
    opacity: 0.3;
  }
}

.charSign {
  --charSize: 10px;
  display: flex;
  overflow-x: auto;
  overflow-y: hidden;

  .as--narrow & {
    --charSize: 6px;
  }
}

.charSignInner {
  width: auto;
  height: calc(var(--charSize) * 30);
  background-image: linear-gradient(to right, #313131, #1d1d1d 50%);
  display: flex;
  justify-content: center;
  margin: auto;
  position: relative;
}

.leftWrapper {
  width: calc(var(--charSize) * 30);
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}

.middleWrapper {
  position: relative;
  height: 100%;
  display: flex;
  align-items: center;
}

.middleInner {
  height: 80%;
  width: calc(var(--charSize) * 0.5);
  background-color: #181818;
}

.logoBg {
  position: absolute;
  z-index: 0;
  top: calc(var(--charSize) * -9);
  left: calc(var(--charSize) * -18);
}

.logoBg img {
  width: calc(var(--charSize) * 40);
  opacity: 0.1;
}

.avatarWrapper {
  z-index: 1;
  width: 100%;
  height: calc(var(--charSize) * 13);
  /* background-color: rgba(255, 255, 255, .5); */
  display: flex;
  justify-content: center;
  margin-top: calc(var(--charSize) * 4);
}

.avatar {
  width: calc(var(--charSize) * 13);
  height: calc(var(--charSize) * 13);
  border: 1px solid #f5f5f5;
  box-sizing: border-box;
  background-color: rgba(255, 255, 255, 0.1);
  position: relative;
}

.doctorLevel {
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
 * snapdom 截图时会把每个节点的宽度按实测值钉死（这里就是「68」自身的
 * 22.2188px，一点余量都不留）。arknights 皮肤又全局设了
 * overflow-wrap: break-word，克隆里只要有半个像素的排版误差就会从数字中间
 * 断开，出图变成上下两行的「6」「8」。等级号任何情况下都不该换行，这里显式钉住。
 */
.doctorLevelText {
  font-size: calc(var(--charSize) * 2);
  color: #f5f5f5;
  transform: translateY(-5%);
  white-space: nowrap;
  overflow-wrap: normal;
}

.doctorLevel::after {
  content: "LV";
  font-size: calc(var(--charSize) * 1);
  color: #f5f5f5;
  position: absolute;
  bottom: 0;
  left: 0;
  text-align: center;
  width: 100%;
}

.codeNameWrapper {
  z-index: 1;
  width: 100%;
  display: flex;
  justify-content: center;
  height: calc(var(--charSize) * 3);
  margin-top: calc(var(--charSize) * 2);
}

.codeName {
  /* border: 1px solid #f5f5f5; */
  display: flex;
  justify-content: start;
  align-items: center;
  --borderColor: rgba(255, 255, 255, 0.8);
}

.server {
  width: calc(var(--charSize) * 3);
  height: calc(var(--charSize) * 3);
  border: 1px solid var(--borderColor);
  box-sizing: border-box;
  font-size: 0;
}

.codeNameTextWrapper {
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

.codeNameTextInner {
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

.SignWrapper {
  width: 100%;
  display: flex;
  justify-content: center;
  margin-top: calc(var(--charSize) * 1.5);
}

.SignText {
  max-width: 90%;
  background-color: rgba(255, 255, 255, 0.2);
  padding: calc(var(--charSize) * 0.8) calc(var(--charSize) * 1.5);
  border-radius: calc(var(--charSize) * 0.5);
  color: #f5f5f5;
  font-size: calc(var(--charSize) * 1.2);
  box-sizing: border-box;
}

.rightWrapper {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 0 calc(var(--charSize) * 2) 0 calc(var(--charSize) * 1.5);
}
.circlePoint {
  position: absolute;
  top: 0;
  right: 0;
}
.circlePoint img {
  height: calc(var(--charSize) * 30);
  width: calc(var(--charSize) * 30);
}
</style>
