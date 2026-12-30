<script setup lang="ts">
import { usePageTheme } from "@/hosts/page/usePageTheme";

import CommunicationChannel from "./App.vue";

usePageTheme();
const params = new URLSearchParams(location.search);
</script>

<template>
  <CommunicationChannel standalone :still="params.has('still')" />
</template>
