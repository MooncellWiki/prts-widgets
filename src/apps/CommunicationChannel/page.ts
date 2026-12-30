import { mountPageApp } from "@/hosts/page/mountPageApp";
import { createStores } from "@/shared/store/pinia";

import Page from "./Page.vue";

mountPageApp(Page, { plugins: [createStores()] });
