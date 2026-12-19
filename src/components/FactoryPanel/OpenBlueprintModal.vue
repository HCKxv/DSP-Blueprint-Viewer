<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BaseModal from '../BaseModal.vue'
import {
  activeFactoryModal,
  closeFactoryModal,
  loadBlueprintFile,
  loadBlueprintText,
} from '../../stores/factory'
import { show } from '../../stores/toast'

const text = ref('')
const error = ref('')
const busy = ref(false)
const dragging = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const isOpen = computed(() => activeFactoryModal.value === 'open')

watch(
  isOpen,
  (open) => {
    if (!open) return
    text.value = ''
    error.value = ''
    busy.value = false
    dragging.value = false
  },
)

async function pickFile() {
  if (busy.value) return
  // 优先用 File System Access API: 只有它能拿到文件句柄（「保存蓝图」要写回原路径）
  const pickOpen = (window as any).showOpenFilePicker
  if (typeof pickOpen !== 'function') {
    fileInput.value?.click()
    return
  }
  try {
    const [handle] = await pickOpen({
      id: 'dsp-blueprint-open',
      multiple: false,
      types: [{ description: '工厂蓝图', accept: { 'text/plain': ['.txt'] } }],
    })
    await importWith(() => loadBlueprintFile(handle))
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return // 用户取消
    error.value = `打开文件失败：${(err as Error).message}`
  }
}

async function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // 允许重复选择同一文件
  if (file) await importWith(() => loadBlueprintFile(file))
}

/** 四条导入路径共用的收尾: 置忙、导入、报错或关窗 */
async function importWith(load: () => Promise<{ ok: boolean, message: string }>) {
  busy.value = true
  error.value = ''
  const res = await load()
  busy.value = false
  if (!res.ok) {
    error.value = res.message
    return
  }
  show(res.message)
  closeFactoryModal('open')
}

async function onImportText() {
  const value = text.value.trim()
  if (!value || busy.value) return
  await importWith(() => loadBlueprintText(value))
}

async function onImportClipboard() {
  if (busy.value) return
  error.value = ''
  let value = ''
  try {
    if (typeof navigator.clipboard?.readText !== 'function') throw new Error('剪贴板不可用')
    value = (await navigator.clipboard.readText()).trim()
  } catch {
    error.value = '无法读取剪贴板，请在输入框手动粘贴（Ctrl+V）'
    return
  }
  if (!value) {
    error.value = '剪贴板里没有文本内容'
    return
  }
  text.value = value
  await onImportText()
}

function onDragOver(e: DragEvent) {
  e.preventDefault()
  e.stopPropagation()
  if (busy.value) return
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  dragging.value = true
}

function onDragLeave(e: DragEvent) {
  e.preventDefault()
  e.stopPropagation()
  const el = e.currentTarget as HTMLElement
  if (!el.contains(e.relatedTarget as Node | null)) dragging.value = false
}

async function onDrop(e: DragEvent) {
  e.preventDefault()
  e.stopPropagation()
  dragging.value = false
  if (busy.value) return
  const file = e.dataTransfer?.files?.[0]
  if (!file) {
    error.value = '未检测到蓝图文件'
    return
  }
  // 拖进来的文件也能拿到句柄（Chromium）: 必须在事件还活着的时候发起
  const getHandle = (e.dataTransfer?.items?.[0] as any)?.getAsFileSystemHandle
  let handle: FileSystemFileHandle | null = null
  if (typeof getHandle === 'function') {
    try {
      const picked = await getHandle.call(e.dataTransfer!.items[0])
      handle = picked?.kind === 'file' ? picked : null
    } catch {
      handle = null
    }
  }
  await importWith(() => loadBlueprintFile(handle ?? file))
}

function onClose() {
  if (busy.value) return
  closeFactoryModal('open')
}
</script>

<template>
  <BaseModal :open="isOpen" title="打开蓝图" @close="onClose">
    <div class="factory-import">
      <input
        ref="fileInput"
        class="hidden"
        type="file"
        accept=".txt,text/plain"
        @change="onFileChange"
      />

      <div
        class="factory-import-drop"
        :class="{ 'drag-over': dragging }"
        tabindex="0"
        @click="pickFile"
        @keydown.enter.prevent="pickFile"
        @keydown.space.prevent="pickFile"
        @dragover="onDragOver"
        @dragenter="onDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
      >
        <div class="factory-import-drop-title">点击选择蓝图文件</div>
        <div class="factory-import-drop-sub">或把 .txt 蓝图文件拖放到此处</div>
        <div class="drop-hint" :class="{ show: dragging }">📂 释放文件以打开蓝图</div>
      </div>

      <div class="factory-import-or"><span>或粘贴蓝图代码</span></div>

      <textarea
        v-model="text"
        class="factory-import-text"
        :placeholder="'BLUEPRINT:...'"
        spellcheck="false"
      ></textarea>

      <div v-if="error" class="factory-import-error">{{ error }}</div>

      <div class="btn-group center">
        <button
          class="btn-sm"
          type="button"
          :disabled="busy"
          @click="onImportClipboard"
        >从剪贴板导入</button>
        <button
          class="btn-sm"
          type="button"
          :disabled="busy || !text.trim()"
          @click="onImportText"
        >{{ busy ? '解析中…' : '导入' }}</button>
        <button class="btn-sm btn-ghost" type="button" :disabled="busy" @click="onClose">取消</button>
      </div>
    </div>
  </BaseModal>
</template>

<style scoped>
.factory-import {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.factory-import-drop {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 32px 12px;
  border-radius: var(--radius-sm);
  border: 1px dashed var(--line-hover);
  background: var(--bg-secondary);
  text-align: center;
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.factory-import-drop:hover {
  border-color: var(--accent);
}

.factory-import-drop.drag-over {
  border-color: var(--accent);
  box-shadow: 0 0 12px color-mix(in srgb, var(--accent) 40%, transparent);
}

.factory-import-drop-title {
  font-size: 13px;
  color: var(--fg);
}

.factory-import-drop-sub {
  font-size: 11px;
  color: var(--fg-muted);
}

.factory-import-drop .drop-hint {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
  font-size: 13px;
  font-weight: bold;
  color: var(--fg);
  opacity: 0;
  transition: opacity 0.2s;
  text-align: center;
  background: rgba(16, 22, 36, 0.9);
  padding: 10px 16px;
  border-radius: var(--radius-sm);
  border: 2px dashed var(--accent);
  white-space: nowrap;
}

.factory-import-drop .drop-hint.show {
  opacity: 1;
}

/* 「或」分隔线 */
.factory-import-or {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--fg-muted);
  white-space: nowrap;
}

.factory-import-or::before,
.factory-import-or::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--line);
}

.factory-import-text {
  width: 100%;
  min-height: 90px;
  max-height: 180px;
  box-sizing: border-box;
  padding: 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--bg-secondary);
  color: var(--fg);
  font-size: 12px;
  line-height: 1.5;
  resize: vertical;
}

.factory-import-error {
  font-size: 12px;
  line-height: 1.5;
  color: var(--danger);
  word-break: break-all;
}
</style>
