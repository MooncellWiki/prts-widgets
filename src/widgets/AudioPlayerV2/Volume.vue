<script setup lang="ts">
import { AkButton, AkSlider } from "@mooncellwiki/prts-design-vue";
import {
  VolumeOffOutlined as VolumeOffIcon,
  VolumeUpOutlined as VolumeUpIcon,
  VolumeMuteOutlined as VolumeMuteIcon,
} from "@vicons/material";

const vol = defineModel<number>("vol", { default: 100 });
const mute = defineModel<boolean>("mute", { default: false });

const toggleMute = () => {
  mute.value = !mute.value;
};
</script>

<template>
  <div class="ap-volume">
    <AkButton
      variant="ghost"
      class="ak-btn--icon"
      :label="mute ? '取消静音' : '静音'"
      :title="mute ? '取消静音' : '静音'"
      @click="toggleMute"
    >
      <VolumeMuteIcon v-if="mute" class="ap-volume__icon" />
      <VolumeOffIcon v-else-if="vol === 0" class="ap-volume__icon" />
      <VolumeUpIcon v-else class="ap-volume__icon" />
    </AkButton>
    <AkSlider
      v-model="vol"
      class="ap-volume__slider"
      label="音量"
      :min="0"
      :max="100"
      :disabled="mute"
      :format-value="(value) => `${value}%`"
      :style="{ '--ap-fill': vol / 100 }"
    />
  </div>
</template>

<style scoped lang="scss">
.ap-volume {
  display: flex;
  flex: 0 1 136px;
  align-items: center;
  gap: var(--ak-space-1);
  min-width: 0;
}

.ap-volume__icon {
  width: 20px;
  height: 20px;
}

.ap-volume__slider {
  flex: 1 1 0;
  min-width: 0;
}
</style>
