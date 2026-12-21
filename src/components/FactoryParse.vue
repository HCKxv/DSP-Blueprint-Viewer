<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import FactoryInputInfo from './FactoryPanel/FactoryInputInfo.vue'
import FactoryPreview from './FactoryPanel/FactoryPreview.vue'
import OpenBlueprintModal from './FactoryPanel/OpenBlueprintModal.vue'
import BlueprintLibraryModal from './FactoryPanel/BlueprintLibraryModal.vue'
import { activeFactoryModal, toggleFactoryModal } from '../stores/factory'
import { library } from '../stores/blueprintLibrary'

/** 焦点在输入框 / 下拉框 / 可编辑区里时不响应快捷键 */
function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  const tag = el?.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable === true
}

function onShortcutKeydown(e: KeyboardEvent): void {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
  if (isTypingTarget(e.target)) return

  const modal = activeFactoryModal.value

  // O：蓝图库开着时关闭，否则切到蓝图库
  if (e.code === 'KeyO') {
    e.preventDefault()
    toggleFactoryModal('library')
    return
  }

  // I：打开蓝图开着时关闭，否则切到打开蓝图
  if (e.code === 'KeyI') {
    if (modal === 'library' && (library.choosing || library.opening)) return
    e.preventDefault()
    toggleFactoryModal('open')
  }
}

onMounted(() => window.addEventListener('keydown', onShortcutKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onShortcutKeydown))
</script>

<template>
  <div class="panels panels--factory">
    <div class="col panel factory-col-input">
      <FactoryInputInfo />
    </div>
    <div class="col panel factory-col-preview">
      <FactoryPreview />
    </div>
  </div>

  <OpenBlueprintModal />
  <BlueprintLibraryModal />
</template>

<style scoped>
/* 工厂工具: 左「蓝图预览」右「蓝图输入和信息」。行数必须固定成一行，
   否则命中 .panels 在 (max-width:1500px) 的 auto minmax(0,1fr) */
.panels--factory {
  grid-template-columns: minmax(450px, 2fr) minmax(420px,  1fr);
  grid-template-rows: minmax(0, 1fr);
  grid-template-areas: "center left";
}

.panels--factory > .factory-col-input {
  grid-area: left;
  min-height: 0;
}

.panels--factory > .factory-col-preview {
  grid-area: center;
  min-width: 0;
  min-height: 0;
}

/* 窄屏: 预览在上、输入栏在下 */
@media (max-width: 960px) {
  .panels--factory {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas:
      "center"
      "left";
  }

  .panels--factory > .factory-col-preview {
    order: 1;
    aspect-ratio: 1 / 1;
  }

  /* 舞台本来有 240px 底（见 FactoryPreview.vue）: 视口很矮时它会顶破 60vh 被裁掉 */
  .panels--factory > .factory-col-preview :deep(.factory-preview-stage) {
    min-height: 0;
  }
}
</style>
