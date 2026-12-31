import { mountPageApp } from "@/hosts/page/mountPageApp";

import Page from "./Page.vue";
import { parseStageMapParams } from "./data/stage";

const { theme } = parseStageMapParams(
  new URLSearchParams(window.location.search),
);

mountPageApp(Page, { theme });
