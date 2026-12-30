import { createApp } from "vue";

import "@mooncellwiki/prts-design-css/standalone.css";
import "virtual:uno.css";

import StoryPlayerPage from "./Page.vue";
import "@/hosts/page/page.css";

createApp(StoryPlayerPage).mount("#root");
