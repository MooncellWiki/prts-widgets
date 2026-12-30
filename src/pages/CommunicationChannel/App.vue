<script setup lang="ts">
import CommunicationChannel from "@/widgets/CommunicationChannel/index.vue";

import { usePageTheme } from "../shared/usePageTheme";

usePageTheme();
const params = new URLSearchParams(location.search);
</script>

<template>
  <CommunicationChannel standalone :still="params.has('still')" />
</template>
