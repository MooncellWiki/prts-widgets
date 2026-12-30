import { createApp } from "vue";

import "@mooncellwiki/prts-design-css/standalone.css";
import "@/hosts/page/page.css";

import { createStores } from "@/shared/store/pinia";

import CommunicationChannel from "./Page.vue";

createApp(CommunicationChannel).use(createStores()).mount("#root");
