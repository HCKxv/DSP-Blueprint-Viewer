<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import FactoryInfo from './FactoryInfo.vue'
import FactorySelection from './FactorySelection.vue'
import FactoryStats from './FactoryStats.vue'
import FactoryBatchEdit from './FactoryBatchEdit.vue'
import FactorySettings from './FactorySettings.vue'
import ToolSlider from '../ToolSlider.vue'
import {
  factory,
  factoryView,
  hasBlueprint,
  hasChanges,
  closeBlueprint,
  copyBlueprint,
  revertBlueprint,
  saveBlueprintFile,
  openFactoryModal,
} from '../../stores/factory'
import { show } from '../../stores/toast'

/** 电脑端（鼠标/触控板）才显示「蓝图库」按钮；触屏设备隐藏 */
const isDesktop = ref(true)
let coarsePointerMq: MediaQueryList | null = null

function onCoarsePointerChange(e: MediaQueryListEvent) {
  isDesktop.value = !e.matches
}

onMounted(() => {
  coarsePointerMq = window.matchMedia('(hover: none), (pointer: coarse)')
  isDesktop.value = !coarsePointerMq.matches
  coarsePointerMq.addEventListener('change', onCoarsePointerChange)
})

onBeforeUnmount(() => {
  coarsePointerMq?.removeEventListener('change', onCoarsePointerChange)
  coarsePointerMq = null
})

/** 五档的图标在模板里，这里只要 value 与 label */
const viewItems = [
  { value: 'info', label: '信息' },
  { value: 'detail', label: '详情' },
  { value: 'stats', label: '统计' },
  { value: 'batch', label: '批量编辑' },
  { value: 'settings', label: '设置' },
]

function onClose() {
  if (!hasBlueprint.value) return
  closeBlueprint()
  show('已关闭蓝图')
}

async function onCopy() {
  const res = await copyBlueprint()
  show(res.message)
}

/** 还原修改: 从原始蓝图字符串整份恢复 */
async function onRevert() {
  const res = await revertBlueprint()
  if (res.message) show(res.message)
}

/** 保存到文件 */
async function onSave() {
  const res = await saveBlueprintFile()
  if (res.message) show(res.message) // 取消保存时 message 为空，不弹提示
}
</script>

<template>
  <div class="factory-toolbar">
    <button
      class="btn-sm"
      type="button"
      :disabled="factory.parsing"
      @click="openFactoryModal('open')"
    >打开蓝图</button>
    <button
      v-if="isDesktop"
      class="btn-sm btn-ghost"
      type="button"
      :disabled="factory.parsing"
      @click="openFactoryModal('library')"
    >蓝图库</button>

    <!-- 五档滑块: 信息 / 详情 / 统计 / 批量编辑 / 设置 -->
    <ToolSlider
      v-model="factoryView"
      class="factory-view-switch"
      :items="viewItems"
    >
      <template #item="{ item }">
        <!-- 信息 -->
        <svg v-if="item.value === 'info'" viewBox="0 0 16 16">
          <rect x="3" y="2.2" width="10" height="11.6" rx="1.6" />
          <path d="M5.6 5.4h4.8" />
          <path d="M5.6 8h4.8" />
          <path d="M5.6 10.6h3.1" />
        </svg>
        <!-- 详情 -->
        <svg v-else-if="item.value === 'detail'" viewBox="0 0 16 16">
          <circle cx="6.9" cy="6.9" r="4.35" />
          <path d="M10.1 10.1 13.45 13.45" />
        </svg>
        <!-- 统计 -->
        <svg v-else-if="item.value === 'stats'" viewBox="0 0 16 16">
          <circle cx="8" cy="8" r="5.2" />
          <path d="M8 8V2.8" />
          <path d="M8 8L10.6 12.5" />
          <path d="M8 8L2.8 8" />
        </svg>
        <!-- 批量编辑 -->
        <svg v-else-if="item.value === 'batch'" viewBox="0 0 16 16">
          <path d="M10.16 3.94A4.6 4.6 0 0 1 9.94 12.17" />
          <path d="M5.84 12.06A4.6 4.6 0 0 1 6.06 3.83" />
          <polygon points="10.79 10.9 8.72 12.54 11.19 13.47" />
          <polygon points="5.21 5.1 7.28 3.46 4.81 2.53" />
        </svg>
        <!-- 设置 -->
        <svg v-else viewBox="0 0 16 16">
          <path transform="rotate(30 8 8)" d="M5.4 3.5 6.48 3.03 6.7 1.32H9.3L9.52 3.03 10.6 3.5 11.55 4.2 13.13 3.54 14.43 5.79 13.07 6.83 13.2 8 13.07 9.17 14.43 10.21 13.13 12.46 11.55 11.8 10.6 12.5 9.52 12.97 9.3 14.68H6.7L6.48 12.97 5.4 12.5 4.45 11.8 2.87 12.46 1.57 10.21 2.93 9.17 2.8 8 2.93 6.83 1.57 5.79 2.87 3.54 4.45 4.2Z" />
          <circle cx="8" cy="8" r="2.2" />
        </svg>
      </template>
    </ToolSlider>
  </div>

  <div class="scroll-y factory-scroll">
    <FactorySettings v-if="factoryView === 'settings'" />
    <FactoryBatchEdit v-else-if="factoryView === 'batch'" />
    <FactoryStats v-else-if="factoryView === 'stats'" />
    <FactorySelection v-else-if="factoryView === 'detail'" />
    <FactoryInfo v-else />
  </div>

  <!-- 关闭/还原/复制/保存 -->
  <div class="factory-footer">
    <button
      class="btn-sm btn-ghost"
      type="button"
      :disabled="!hasBlueprint || factory.parsing"
      @click="onClose"
    >关闭蓝图</button>
    <button
      class="btn-sm btn-ghost factory-revert"
      type="button"
      :disabled="!hasBlueprint || factory.parsing || !hasChanges"
      @click="onRevert"
    >还原修改</button>
    <button
      class="btn-sm btn-ghost"
      type="button"
      :disabled="!hasBlueprint || factory.parsing"
      @click="onCopy"
    >复制蓝图<template v-if="hasChanges"> *</template></button>
    <button
      class="btn-sm btn-ghost"
      type="button"
      :disabled="!hasBlueprint || factory.parsing"
      @click="onSave"
    >保存蓝图</button>
  </div>
</template>

<style scoped>
.factory-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--line);
  flex-shrink: 0;
}

.factory-scroll {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

/* 底部操作条: 不跟着内容滚走 */
.factory-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end; /* 复制 / 保存靠右 */
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  flex-shrink: 0;
}

.factory-revert {
  margin-right: auto;
}

/* 五档滑块（滑动件本身见 components/ToolSlider.vue） */
.factory-view-switch {
  display: inline-grid;
  grid-template-columns: repeat(5, 1fr);
  margin-left: auto;
}

.factory-view-switch :deep(.tool-slider-btn) {
  justify-content: center;
  padding: 3px 8px; /* 四档都是图标，左右内边距压到 8px，图标间距 16px */
  min-height: 24px; /* 文字换成图标后别被压矮，滑块高度跟旁边按钮对齐 */
  font-size: 12px;
  gap: 0;
}

/* 信息 = 文件 / 详情 = 放大镜 / 统计 = 饼状图 / 批量编辑 = 循环双箭头 / 设置 = 齿轮，线性图标跟着档位文字色走 */
.factory-view-switch :deep(svg) {
  width: 14px;
  height: 14px;
  display: block;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.3;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* 批量编辑档的两个箭头是实心三角 */
.factory-view-switch :deep(svg polygon) {
  fill: currentColor;
  stroke: none;
}
</style>
