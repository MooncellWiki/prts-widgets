import { createApp } from "vue";

import "@mooncellwiki/prts-design-css/standalone.css";
import "../shared/page.css";

import { createStores } from "@/shared/store/pinia";

import CommunicationChannel from "./App.vue";

createApp(CommunicationChannel).use(createStores()).mount("#root");
