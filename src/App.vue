<script setup lang="ts">
import { defineAsyncComponent, defineComponent, h, onMounted, onBeforeUnmount } from 'vue'
import { VercountProvider } from '@vercount/vue'
import AppHeader from './components/AppHeader.vue'
import AppToast from './components/AppToast.vue'
import { clearUrlLoadParams, loadBlueprintFromUrl } from './utils/urlLoader'
import { activeTool, registerToolViewLoaders } from './stores/tool'
import type { ToolId } from './stores/tool'
import { applyBlueprint } from './stores/blueprintImport'
import { startBlueprintMessageBridge } from './utils/postMessageBridge'
import { show } from './stores/toast'

const toolViewLoaders = {
  preview: () => import('./components/SphereParse.vue'),
  factory: () => import('./components/FactoryParse.vue'),
  paint: () => import('./components/PaintingParse.vue'),
  mecha: () => import('./components/MechaParse.vue'),
} satisfies Record<ToolId, () => Promise<unknown>>
registerToolViewLoaders(toolViewLoaders)

const enableExternalLoad = import.meta.env.VITE_ENABLE_EXTERNAL_LOAD === 'true'
const visitorStatsEnabled = import.meta.env.VITE_VISITOR_STATS === 'true'
const showFooter = import.meta.env.VITE_SHOW_FOOTER === 'true'
const pathname = window.location.pathname

const AppBoundary = defineComponent({
  setup(_, { slots }) {
    return () =>
      visitorStatsEnabled
        ? h(VercountProvider, { pathname: `${pathname.replace(/\/$/, '')}/${activeTool.value}` }, slots)
        : slots.default?.()
  },
})

const SphereParse = defineAsyncComponent(toolViewLoaders.preview)
const FactoryParse = defineAsyncComponent(toolViewLoaders.factory)
const PaintingParse = defineAsyncComponent(toolViewLoaders.paint)
const MechaParse = defineAsyncComponent(toolViewLoaders.mecha)
const FooterBar = defineAsyncComponent(() => import('./components/FooterBar.vue'))

/** URL 参数加载（?src=... / 旧版 ?txt=...） */
function loadUrlBlueprint() {
  // 关闭时也要清掉参数，否则参数会留在地址栏
  if (!enableExternalLoad) {
    clearUrlLoadParams()
    return
  }
  loadBlueprintFromUrl({
    onLoadStart: () => show('正在加载蓝图', 30_000),
    onLoaded: (data, label) => {
      void applyBlueprint(data, label)
    },
    onError: (e) => show(`加载蓝图失败：\n${e.message}`),
  })
}

let stopBlueprintBridge: (() => void) | undefined

// 全局拖放拦截 / 中键自动滚动阻止
function onGlobalDragOver(e: DragEvent) {
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'
}
function onGlobalDrop(e: DragEvent) {
  e.preventDefault()
}
function onMouseDown(e: MouseEvent) {
  if (e.button === 1) e.preventDefault()
}

onMounted(() => {
  window.addEventListener('dragover', onGlobalDragOver)
  window.addEventListener('drop', onGlobalDrop)
  document.addEventListener('mousedown', onMouseDown)

  // URL 参数加载（?src=... / 旧版 ?txt=...）
  loadUrlBlueprint()

  // postMessage 投递：宿主页打开 / 嵌入本页后可直接发送蓝图文本或机甲蓝图
  if (enableExternalLoad) {
    stopBlueprintBridge = startBlueprintMessageBridge({
      onLoad: (data) => applyBlueprint(data),
    })
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('dragover', onGlobalDragOver)
  window.removeEventListener('drop', onGlobalDrop)
  document.removeEventListener('mousedown', onMouseDown)
  stopBlueprintBridge?.()
})
</script>

<template>
  <AppBoundary>
    <div class="app">
      <AppHeader />
      <PaintingParse v-if="activeTool === 'paint'" />
      <FactoryParse v-else-if="activeTool === 'factory'" />
      <MechaParse v-else-if="activeTool === 'mecha'" />
      <SphereParse v-else />
    </div>

    <FooterBar v-if="showFooter" />
    <AppToast />
  </AppBoundary>
</template>
