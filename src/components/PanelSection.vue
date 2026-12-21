<script setup lang="ts">
import { ref } from 'vue'

const props = withDefaults(defineProps<{
  title: string
  /** 初始是否折叠（默认展开） */
  defaultCollapsed?: boolean
}>(), {
  defaultCollapsed: false,
})

const collapsed = ref(props.defaultCollapsed)
</script>

<template>
  <div class="panel-section">
    <div class="panel-section-header" :class="{ collapsed }" @click="collapsed = !collapsed">
      <span class="arrow">▼</span>
      <span class="panel-section-title">{{ title }}</span>
      <!-- 卡片级操作: 放在标题栏右侧，点击不触发折叠 -->
      <span v-if="$slots.extra" class="panel-section-extra" @click.stop>
        <slot name="extra" />
      </span>
    </div>
    <div class="panel-section-body" :class="{ collapsed }">
      <slot />
    </div>
  </div>
</template>

<style scoped>
/* 折叠分组（.arrow 见 styles/shared.css）
   注意: 收起态只写在 body 上 —— 顶栏也带 .collapsed（用来转箭头），
   把它做成全局的 .collapsed { display: none } 会把标题栏一起藏掉，卡片就展不开了 */
.panel-section {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-panel);
  overflow: hidden;
  flex-shrink: 0;
}

.panel-section-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  font-size: 13px;
  font-weight: bold;
  color: var(--fg-secondary);
  cursor: pointer;
  user-select: none;
}

.panel-section-header:hover {
  background: var(--state-hover);
  color: var(--fg);
}

.panel-section-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.panel-section-extra {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: default;
}

.panel-section-extra .btn-sm {
  font-weight: normal;
}

.panel-section-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 4px 10px 10px;
  min-width: 0;
}

.panel-section-body.collapsed {
  display: none;
}

/* 让参数面板里的分组直接参与本体排布，分组分隔线才连续 */
.panel-section-body > .paint-projection {
  display: contents;
}
</style>
