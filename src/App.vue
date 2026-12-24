<script setup lang="ts">
import { defineAsyncComponent, defineComponent, h, onMounted, onBeforeUnmount, ref } from 'vue'
import { VercountProvider } from '@vercount/vue'
import AppHeader from './components/AppHeader.vue'
import AppBottomNav from './components/AppBottomNav.vue'
import AppToast from './components/AppToast.vue'
import UrlLoadOverlay from './components/UrlLoadOverlay.vue'
import { clearUrlLoadParams, loadBlueprintFromUrl } from './utils/urlLoader'
import { activeTool } from './stores/tool'
import { applyBlueprint } from './stores/blueprintImport'
import { startBlueprintMessageBridge } from './utils/postMessageBridge'
import { show } from './stores/toast'

const enableExternalLoad = import.meta.env.VITE_ENABLE_EXTERNAL_LOAD === 'true'
const visitorStatsEnabled = import.meta.env.VITE_VISITOR_STATS === 'true'
const pathname = window.location.pathname

const AppBoundary = defineComponent({
  setup(_, { slots }) {
    return () =>
      visitorStatsEnabled
        ? h(VercountProvider, { pathname: `${pathname.replace(/\/$/, '')}/${activeTool.value}` }, slots)
        : slots.default?.()
  },
})

const SphereParse = defineAsyncComponent(() => import('./components/SphereParse.vue'))
const FactoryParse = defineAsyncComponent(() => import('./components/FactoryParse.vue'))
const PaintingParse = defineAsyncComponent(() => import('./components/PaintingParse.vue'))
const MechaParse = defineAsyncComponent(() => import('./components/MechaParse.vue'))

/** URL 下载期间的全屏提示浮层 */
const urlLoadVisible = ref(false)

/** URL 参数加载（?src=... / 旧版 ?txt=...） */
function loadUrlBlueprint() {
  // 关闭时也要清掉参数，否则参数会留在地址栏
  if (!enableExternalLoad) {
    clearUrlLoadParams()
    return
  }
  loadBlueprintFromUrl({
    onLoadStart: () => { urlLoadVisible.value = true },
    onLoaded: (data, label) => {
      urlLoadVisible.value = false
      void applyBlueprint(data, label)
    },
    onError: (e) => {
      urlLoadVisible.value = false
      show(`加载蓝图失败：\n${e.message}`)
    },
  })
}

let stopBlueprintBridge: (() => void) | undefined

// 全局拖放拦截 / 中键自动滚动阻止 / 原生右键菜单拦截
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
function onGlobalContextMenu(e: MouseEvent) {
  e.preventDefault()
}

onMounted(() => {
  window.addEventListener('dragover', onGlobalDragOver)
  window.addEventListener('drop', onGlobalDrop)
  document.addEventListener('mousedown', onMouseDown)
  document.addEventListener('contextmenu', onGlobalContextMenu, true)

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
  document.removeEventListener('contextmenu', onGlobalContextMenu, true)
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

    <AppBottomNav />
    <UrlLoadOverlay :show="urlLoadVisible" />
    <AppToast />
  </AppBoundary>
</template>
