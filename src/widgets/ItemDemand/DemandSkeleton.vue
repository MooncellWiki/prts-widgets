<script setup lang="ts">
import { AkSkeleton } from "@mooncellwiki/prts-design-vue";

defineProps<{ pageSize: number }>();
</script>

<template>
  <div class="demand-skeleton" role="status" aria-label="正在读取材料需求…">
    <div class="skeleton-summary">
      <AkSkeleton :repeat="5" />
    </div>
    <div class="skeleton-toolbar">
      <div class="skeleton-tabs">
        <AkSkeleton :repeat="4" />
      </div>
      <AkSkeleton />
    </div>
    <div class="skeleton-grid">
      <AkSkeleton class="skeleton-card" :repeat="pageSize" />
    </div>
    <div class="skeleton-pager">
      <AkSkeleton :repeat="5" />
    </div>
  </div>
</template>

<style scoped lang="scss">
.demand-skeleton {
  container-type: inline-size;
  display: grid;
  gap: 16px;

  :deep(.ak-skeleton) {
    // 浅色画布和默认扫光底色相同，加深底色以区分轮廓。
    --ak-bg-surface-2: var(--ak-border);
    // 其他皮肤的组件样式由 ResourceLoader 异步加载，先显示静态占位。
    color: var(--ak-bg-active, rgba(128, 128, 128, 0.18));
    background-color: currentColor;
  }
}

.skeleton-summary {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  justify-items: center;
  padding: 12px 0;
  background: var(--ak-bg-surface, transparent);

  :deep(.ak-skeleton) {
    width: 65%;
    height: 20px;
  }
}

.skeleton-toolbar {
  display: grid;
  grid-template-columns: minmax(0, 360px) 200px;
  justify-content: space-between;
  gap: 8px;

  :deep(.ak-skeleton) {
    height: 38px;
  }
}

.skeleton-tabs,
.skeleton-pager {
  display: grid;
  grid-auto-flow: column;
  gap: 8px;
}

.skeleton-pager {
  justify-content: center;
  grid-auto-columns: 32px;

  :deep(.ak-skeleton) {
    height: 35px;
  }
}

.skeleton-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  justify-items: center;
  row-gap: 12px;
  font-size: var(--ak-fs-sm, 14px);
}

.skeleton-grid :deep(.skeleton-card) {
  position: relative;
  width: var(--portrait, 88px);
  height: var(--portrait, 88px);
  // 头像下留出姓名（1.5em）和四行用量（各 1.6em）。
  margin: 4px 0 calc(12px + 7.9em);

  &::before,
  &::after {
    content: "";
    position: absolute;
    top: calc(100% + 8px);
    width: 100%;
    height: 0.9em;
    background: currentColor;
  }

  &::after {
    top: calc(100% + 12px + 1.8em);
    left: 10%;
    width: 80%;
    height: 0.75em;
    box-shadow:
      0 1.6em,
      0 3.2em,
      0 4.8em;
  }
}

// 预渲染时还不能测量结果区，断点与 index.vue 保持一致。
@mixin narrow($width) {
  @container (max-width: #{$width}px) {
    @content;
  }
  @supports not (container-type: inline-size) {
    @media (max-width: #{$width}px) {
      @content;
    }
  }
}

@include narrow(864) {
  .skeleton-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@include narrow(672) {
  .skeleton-summary {
    padding: 8px 0;

    :deep(.ak-skeleton) {
      height: 40px;
    }
  }

  .skeleton-toolbar {
    grid-template-columns: 1fr;
  }

  .skeleton-grid {
    --portrait: 80px;
    font-size: var(--ak-fs-xs, 12px);
  }
}

@include narrow(512) {
  .skeleton-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@include narrow(336) {
  .skeleton-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
