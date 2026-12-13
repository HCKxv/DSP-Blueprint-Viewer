<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { DysonSpherePreview } from '../../sphere/preview/preview.js'
import { downloadCanvas } from '../../utils/download'
import { setPreview } from '../../stores/preview'
import { show } from '../../stores/toast'

const canvasEl = ref<HTMLCanvasElement | null>(null)
const tipsOpen = ref(false)
const tipsBtnEl = ref<HTMLButtonElement | null>(null)
let preview: DysonSpherePreview | null = null

function closeTipsOnOutside(event: PointerEvent) {
  if (!tipsOpen.value) return
  const target = event.target as Node
  if (tipsBtnEl.value?.contains(target)) return
  tipsOpen.value = false
}

onMounted(() => {
  if (!canvasEl.value) return
  preview = new DysonSpherePreview()
  preview.init(canvasEl.value)
  setPreview(preview)
  document.addEventListener('pointerdown', closeTipsOnOutside)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeTipsOnOutside)
  setPreview(null)
  preview?.dispose()
  preview = null
})

// 导出当前预览画面为 PNG 并触发下载
async function onExportImage() {
  if (!preview) {
    show('预览尚未初始化')
    return
  }
  const out = preview.exportImage(2)
  if (!out) {
    show('导出失败：无法生成图片')
    return
  }
  try {
    await downloadCanvas(out, '戴森球预览图')
    show('已导出图片')
  } catch (error) {
    show(`导出失败：${(error as Error).message}`)
  }
}
</script>

<template>
  <div class="canvas-container">
    <canvas ref="canvasEl"></canvas>
    <div class="view-help">
      <button
        ref="tipsBtnEl"
        class="view-help-btn"
        :class="{ active: tipsOpen }"
        type="button"
        @click="tipsOpen = !tipsOpen"
      >?</button>
      <div
        v-if="tipsOpen"
        class="view-help-tip"
      ><span class="view-help-label">转动视角：</span>WASD / 中键拖动 / 双指拖动</div>
    </div>
    <button
      class="export-btn btn-sm"
      type="button"
      title="导出当前预览为 PNG 图片"
      @click="onExportImage"
    >导出图片</button>
  </div>
</template>

<style scoped>
.canvas-container {
  flex: 1;
  position: relative;
  width: 100%;
  min-height: 0;
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--bg-stage);
}

.view-help {
  display: inline-flex;
  position: absolute;
  left: 10px;
  bottom: 10px;
  z-index: 2;
  pointer-events: auto;
}

.view-help-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: 50%;
  background: color-mix(in srgb, var(--bg-panel) 60%, transparent);
  color: var(--fg-muted);
  font-size: 12px;
  font-family: inherit;
  line-height: 1;
  cursor: pointer;
}

.view-help-btn:hover,
.view-help-btn.active {
  color: var(--fg);
  border-color: var(--accent);
  background: color-mix(in srgb, var(--bg-panel) 80%, transparent);
}

.view-help-tip {
  position: absolute;
  left: 0;
  bottom: calc(100% + 8px);
  z-index: 3;
  min-width: 232px;
  padding: 4px 6px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--bg-panel) 60%, transparent);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  color: var(--fg-secondary);
  font-size: 12px;
  line-height: 1.5;
  pointer-events: auto;
  white-space: nowrap;
}

.view-help-label {
  color: var(--fg-accent);
}

.export-btn {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 2;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}
</style>
