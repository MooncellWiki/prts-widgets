<script setup lang="ts">
import CommunicationChannel from "./App.vue";

const params = new URLSearchParams(location.search);

/** 从别的页面点进来的，退出就回到那一页 */
function goBack() {
  if (!document.referrer || history.length <= 1) return false;
  history.back();
  return true;
}
</script>

<template>
  <CommunicationChannel
    immersive
    autoplay
    :still="params.has('still')"
    :exit="goBack"
  />
</template>
