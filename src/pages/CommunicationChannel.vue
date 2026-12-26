<script setup lang="ts">
import CommunicationChannel from "@/widgets/CommunicationChannel/index.vue";

import { usePageTheme } from "./usePageTheme";

usePageTheme();
const params = new URLSearchParams(location.search);
const source =
  import.meta.env.DEV && params.has("demo")
    ? "demo"
    : params.get("source") === "torappu"
      ? "torappu"
      : "weedy";
</script>

<template>
  <CommunicationChannel standalone :source="source" />
</template>
