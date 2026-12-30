import { createApp } from "vue";

import { createStores, pagePinia, prefetch } from "@/shared/store/pinia";
import StoryNavigation from "@/widgets/StoryNavigation/index.vue";
import { storyNavigationQuery } from "@/widgets/StoryNavigation/source";

// 剧情页的 #root 留给 StoryPlayer。多个导航共享索引，各自维护筛选和选中章。
const styles = ["skins.arknights.components", "skins.arknights.fonts"];
document
  .querySelectorAll<HTMLElement>(".story-navigation-root")
  .forEach((root, index) => {
    const pinia = pagePinia();
    const app = createApp(StoryNavigation, { page: root.dataset.page }).use(
      createStores({ pinia }),
    );
    app.config.idPrefix = `sn-${index}`;
    prefetch(pinia, storyNavigationQuery);
    (window.RLQ = window.RLQ || []).push([styles, () => app.mount(root)]);
  });
