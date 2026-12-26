<script setup lang="ts">
import CommunicationChannel from "@/widgets/CommunicationChannel/index.vue";

import { usePageTheme } from "./usePageTheme";

usePageTheme();
const params = new URLSearchParams(location.search);
const source = params.get("source") === "weedy" ? "weedy" : "torappu";
</script>

<template>
  <CommunicationChannel
    standalone
    :source="source"
    :still="params.has('still')"
  />
</template>
