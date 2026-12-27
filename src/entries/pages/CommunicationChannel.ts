import { createApp } from "vue";

import "@mooncellwiki/prts-design-css/standalone.css";
import "@/pages/page.css";

import CommunicationChannel from "@/pages/CommunicationChannel.vue";
import { createStores } from "@/utils/pinia";

createApp(CommunicationChannel).use(createStores()).mount("#root");
