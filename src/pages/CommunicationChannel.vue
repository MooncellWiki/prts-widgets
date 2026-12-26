<script setup lang="ts">
import CommunicationChannel from "@/widgets/CommunicationChannel/index.vue";

import { usePageTheme } from "./usePageTheme";

usePageTheme();
const params = new URLSearchParams(location.search);
const preferred = params.get("source");
const localAssets = import.meta.env.DEV && import.meta.env.VITE_CHANNEL_ASSETS;
const source =
  preferred === "torappu" || (preferred !== "weedy" && localAssets)
    ? "torappu"
    : "weedy";
</script>

<template>
  <CommunicationChannel
    standalone
    :source="source"
    :still="params.has('still')"
  />
</template>
