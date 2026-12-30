<script setup lang="ts">
import { onScopeDispose } from "vue";

import StoryPlayerDebugShell from "./StoryPlayerDebugShell.vue";
import { installStoryRecorderApi, StoryRecorder } from "./storyRecorder";

const recorder = new StoryRecorder(() => document.querySelector("canvas"));
const uninstall = installStoryRecorderApi(recorder);
onScopeDispose(() => {
  uninstall();
  recorder.dispose();
});
</script>

<template>
  <StoryPlayerDebugShell />
</template>
