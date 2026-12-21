<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import BaseModal from '../BaseModal.vue'
import {
  painting,
  currentMode,
  currentPaintMode,
  paintingRecords,
  PAINT_RECORD_LIMIT,
  loadPaintingRecords,
  savePaintingRecord,
  restorePaintingRecord,
  removePaintingRecord,
  type PaintingRecordItem,
} from '../../stores/painting'
import { show } from '../../stores/toast'

/** 当前输入图片 + 生成配置的摘要（保存弹窗里确认存的是什么） */
const currentSummary = computed(() => `${currentPaintMode.value.label} · ${currentMode.value.label}`)
const canSave = computed(() => !!painting.imageUrl && !painting.imageLoading)

onMounted(() => {
  void loadPaintingRecords()
})

// ── 保存弹窗: 输入名字 ──

const saveOpen = ref(false)
const recordName = ref('')
const nameError = ref('')
const saving = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)

function openSaveDialog() {
  if (!canSave.value) return
  if (paintingRecords.items.length >= PAINT_RECORD_LIMIT) {
    show(`最多保存 ${PAINT_RECORD_LIMIT} 条记录，请先删除不需要的记录`)
    return
  }
  recordName.value = ''
  nameError.value = ''
  saveOpen.value = true
  nextTick(() => nameInput.value?.focus())
}

function closeSaveDialog() {
  if (saving.value) return
  saveOpen.value = false
}

watch(recordName, () => {
  if (nameError.value) nameError.value = ''
})

async function confirmSave() {
  if (saving.value) return
  const name = recordName.value.trim()
  if (!name) {
    nameError.value = '请输入记录名称'
    nameInput.value?.focus()
    return
  }
  saving.value = true
  try {
    const res = await savePaintingRecord(name)
    if (!res.ok) {
      nameError.value = res.message
      return
    }
    saveOpen.value = false
    show(res.message)
  } finally {
    saving.value = false
  }
}

// ── 记录列表 ──

async function onRestore(item: PaintingRecordItem) {
  if (paintingRecords.busyId) return
  const res = await restorePaintingRecord(item.id)
  show(res.message)
}

async function onRemove(item: PaintingRecordItem) {
  if (paintingRecords.busyId) return
  const res = await removePaintingRecord(item.id)
  show(res.message)
}

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function formatTime(ts: number) {
  const d = new Date(ts)
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
</script>

<template>
  <div class="paint-records">
    <button
      class="btn btn-ghost record-save-btn"
      type="button"
      :disabled="!canSave"
      @click="openSaveDialog"
    >保存当前图片与配置</button>

    <div v-if="!paintingRecords.loaded" class="record-note">
      <template v-if="paintingRecords.error">
        <span class="record-error">{{ paintingRecords.error }}</span>
        <button class="btn-sm btn-ghost" type="button" @click="loadPaintingRecords()">重试</button>
      </template>
      <template v-else>读取保存记录…</template>
    </div>

    <div v-else-if="paintingRecords.items.length === 0" class="record-note">
      还没有保存记录。保存当前图片与生成配置后，点击记录即可复现。
    </div>

    <div v-else class="record-list">
      <div v-for="item in paintingRecords.items" :key="item.id" class="record-row">
        <button
          class="record-main"
          type="button"
          :disabled="!!paintingRecords.busyId"
          @click="onRestore(item)"
        >
          <img class="record-thumb" :src="item.previewUrl" />
          <span class="record-info">
            <span class="record-head">
              <span class="record-name">{{ item.name }}</span>
              <span class="record-time">{{ formatTime(item.createdAt) }}</span>
            </span>
            <span class="record-meta">{{ item.summary }}</span>
          </span>
          <span v-if="paintingRecords.busyId === item.id" class="record-busy">载入中…</span>
        </button>
        <button
          class="record-remove"
          type="button"
          :disabled="!!paintingRecords.busyId"
          title="删除记录"
          @click="onRemove(item)"
        >×</button>
      </div>
    </div>

    <!-- 保存弹窗: 必须输入名字 -->
    <BaseModal :open="saveOpen" title="保存记录" :width="440" @close="closeSaveDialog">
      <div class="record-save">
        <div class="record-save-target">
          <img v-if="painting.imageUrl" class="record-save-thumb" :src="painting.imageUrl" />
          <div class="record-save-info">
            <span class="record-save-file">{{ painting.imageName || '当前图片' }}</span>
            <span class="record-save-summary">
              {{ currentSummary }} · {{ painting.imageWidth }}×{{ painting.imageHeight }}
            </span>
          </div>
        </div>

        <div class="record-save-field">
          <span class="record-save-label">记录名称</span>
          <input
            ref="nameInput"
            v-model="recordName"
            class="input-dark record-save-input"
            type="text"
            maxlength="40"
            placeholder="输入名称"
            @keydown.enter.prevent="confirmSave"
          />
        </div>
        <div v-if="nameError" class="record-save-error">{{ nameError }}</div>

        <div class="record-save-actions">
          <button class="btn-sm btn-ghost" type="button" :disabled="saving" @click="closeSaveDialog">取消</button>
          <button class="btn-sm btn-primary" type="button" :disabled="saving" @click="confirmSave">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </BaseModal>
  </div>
</template>

<style scoped>
.paint-records {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

/* 全局 button 是 width: fit-content，这里要撑满整行 */
.record-save-btn {
  width: 100%;
  min-width: 0;
}

.record-note {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--fg-muted);
}

.record-error {
  flex: 1;
  min-width: 0;
  color: var(--danger);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.record-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  /* 最多露出约 5 条，多出的记录在列表内滚动查看 */
  max-height: 284px;
  overflow-y: auto;
  padding-right: 2px;
}

.record-row {
  flex: none;
  display: flex;
  align-items: stretch;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--bg-secondary);
  transition: border-color 0.14s ease, background 0.14s ease;
}

.record-row:hover {
  border-color: var(--line-hover);
  background: var(--state-hover);
}

.record-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 6px;
  border: 0;
  background: none;
  color: var(--fg-secondary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.record-main:hover:not(:disabled) {
  background: none;
}

.record-main:hover:not(:disabled) .record-name {
  color: var(--fg-accent);
}

.record-main:disabled,
.record-remove:disabled {
  cursor: default;
  opacity: 0.5;
}

.record-thumb {
  flex: none;
  width: 50px;
  height: 36px;
  object-fit: contain;
  border-radius: var(--radius-xs);
  border: 1px solid var(--line);
  background: var(--bg-stage);
}

.record-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.record-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.record-name {
  flex: 1;
  min-width: 0;
  font-weight: bold;
  color: var(--fg);
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.record-time {
  flex: none;
  font-size: 10px;
  color: var(--fg-muted);
  white-space: nowrap;
}

.record-meta {
  font-size: 10px;
  line-height: 1.4;
  color: var(--fg-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.record-busy {
  flex: none;
  font-size: 10px;
  color: var(--fg-accent);
  white-space: nowrap;
}

.record-remove {
  flex: none;
  width: 24px;
  padding: 0;
  border: 0;
  border-left: 1px solid var(--line);
  border-radius: 0 var(--radius-xs) var(--radius-xs) 0;
  background: none;
  color: var(--fg-muted);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  transition: color 0.14s ease, background 0.14s ease;
}

.record-remove:hover:not(:disabled) {
  background: color-mix(in srgb, var(--danger) 16%, transparent);
  color: var(--danger);
}

/* ── 保存弹窗 ── */
.record-save {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.record-save-target {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--bg-secondary);
}

.record-save-thumb {
  flex: none;
  width: 64px;
  height: 44px;
  object-fit: contain;
  border-radius: var(--radius-xs);
  border: 1px solid var(--line);
  background: var(--bg-stage);
}

.record-save-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.record-save-file {
  font-size: 12px;
  color: var(--fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.record-save-summary {
  font-size: 11px;
  color: var(--fg-muted);
}

.record-save-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.record-save-label {
  font-size: 12px;
  color: var(--fg-secondary);
}

.record-save-input {
  width: 100%;
  padding: 6px 8px;
  text-align: left;
}

.record-save-error {
  font-size: 11px;
  line-height: 1.5;
  color: var(--danger);
}

.record-save-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
</style>