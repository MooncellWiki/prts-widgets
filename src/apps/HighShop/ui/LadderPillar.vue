<template>
  <span class="ladder-pillar-group" aria-hidden="true">
    <span class="ladder-pillar" style="height: 20px; opacity: 1" />
    <span class="ladder-pillar" style="height: 16px; opacity: 0.7" />
    <span class="ladder-pillar" style="height: 12px; opacity: 0.5" />
  </span>
</template>

<style scoped>
.ladder-pillar-group {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  vertical-align: bottom;
}

.ladder-pillar {
  display: inline-block;
  width: 4px;
  background: currentColor;
}
</style>
