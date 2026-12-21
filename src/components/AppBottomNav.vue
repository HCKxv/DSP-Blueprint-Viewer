<script setup lang="ts">
import { computed } from 'vue'
import ToolSlider from './ToolSlider.vue'
import { TOOLS, activeTool, switchTool } from '../stores/tool'

const toolItems = computed(() => TOOLS.map((t) => ({ value: t.id, label: t.label })))
</script>

<template>
  <div class="bottom-nav">
    <ToolSlider
      :model-value="activeTool"
      fill
      :items="toolItems"
      @update:model-value="switchTool"
    />
  </div>
</template>

<style scoped>
/* 宽屏由页头里的滑动按钮负责切换，这里不显示 */
.bottom-nav {
  display: none;
}

/* 窄屏（与页头只留标题同断点）：固定在底部居中的悬浮导航栏 */
@media (max-width: 960px) {
  .bottom-nav {
    display: block;
    position: fixed;
    left: 12px;
    right: 12px;
    bottom: calc(var(--bottom-nav-inset) + env(safe-area-inset-bottom, 0px));
    z-index: 50;
    max-width: 460px;
    height: var(--bottom-nav-height);
    margin: 0 auto;
    padding: 4px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--bg-panel) 88%, transparent);
    -webkit-backdrop-filter: blur(14px) saturate(1.4);
    backdrop-filter: blur(14px) saturate(1.4);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
  }
}

/* 外框已经承担描边和底色，滑块自带的隐去；只改颜色不动宽度，保住指示块的几何 */
.bottom-nav :deep(.tool-slider) {
  height: 100%;
  border-color: transparent;
  background: transparent;
}

.bottom-nav :deep(.tool-slider-btn) {
  padding: 8px 2px;
}
</style>