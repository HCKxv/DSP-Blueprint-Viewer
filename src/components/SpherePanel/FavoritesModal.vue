<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import BaseModal from '../BaseModal.vue'
import {
  store,
  capturePreview,
  closeFavoritesModal,
  encodeParsedBlueprint,
  parseBlueprint,
} from '../../stores/preview'
import {
  previewFavorites,
  PREVIEW_FAVORITE_LIMIT,
  loadPreviewFavorites,
  savePreviewFavorite,
  removePreviewFavorite,
  getPreviewFavoriteCode,
  touchPreviewFavorite,
  type PreviewFavoriteItem,
} from '../../stores/previewFavorites'
import { blueprintTypeName } from '../../blueprint/sphere/sphereUtils.js'
import { canvasToBlob } from '../../utils/download'
import { show } from '../../stores/toast'

const nameInput = ref<HTMLInputElement | null>(null)
const favoriteName = ref('')
const nameError = ref('')
const saving = ref(false)
/** 正在载入的收藏 id */
const loadingId = ref('')

/** 打开弹窗时从预览画布导出的当前画面（列表缩略图） */
const currentThumbUrl = ref('')
const currentThumb = ref<Blob | null>(null)
const currentTypeId = ref(0)
const capturing = ref(false)
const thumbFailed = ref(false)
let captureToken = 0

const currentTypeName = computed(() => (
  currentTypeId.value ? blueprintTypeName(currentTypeId.value) : ''
))

const currentMeta = computed(() => {
  if (!store.parsed) return '尚未解析蓝图'
  const parts = [currentTypeName.value]
  if (capturing.value) parts.push('正在生成预览…')
  else if (thumbFailed.value) parts.push('预览画面不可用')
  return parts.filter(Boolean).join(' · ')
})

const canAdd = computed(() => !!store.parsed && !saving.value && !loadingId.value)

const THUMB_MAX_WIDTH = 100
const THUMB_MAX_HEIGHT = 72

function createThumbBlob(source: HTMLCanvasElement): Promise<Blob | null> {
  const ratio = Math.min(THUMB_MAX_WIDTH / source.width, THUMB_MAX_HEIGHT / source.height, 1)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(source.width * ratio))
  canvas.height = Math.max(1, Math.round(source.height * ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.resolve(null)
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvasToBlob(canvas, 'image/webp', 0.85)
}

function releaseCurrent(): number {
  if (currentThumbUrl.value) URL.revokeObjectURL(currentThumbUrl.value)
  currentThumbUrl.value = ''
  currentThumb.value = null
  currentTypeId.value = 0
  capturing.value = false
  thumbFailed.value = false
  return ++captureToken
}

async function captureCurrentPreview() {
  const token = releaseCurrent()
  if (!store.parsed) return
  currentTypeId.value = Number(store.parsed.typeId) || 0
  if (!store.previewExportable) {
    thumbFailed.value = true
    return
  }
  const canvas = capturePreview(1)
  if (!canvas) {
    thumbFailed.value = true
    return
  }
  capturing.value = true
  const blob = await createThumbBlob(canvas)
  if (token !== captureToken) return
  capturing.value = false
  if (!blob) {
    thumbFailed.value = true
    return
  }
  currentThumb.value = blob
  currentThumbUrl.value = URL.createObjectURL(blob)
}

watch(
  () => store.showFavoritesModal,
  (open) => {
    if (!open) {
      releaseCurrent()
      return
    }
    favoriteName.value = ''
    nameError.value = ''
    saving.value = false
    loadingId.value = ''
    void loadPreviewFavorites()
    void captureCurrentPreview()
  },
)

watch(favoriteName, () => {
  if (nameError.value) nameError.value = ''
})

// 弹窗打开期间 3D 构建完成，补拍缩略图
watch(
  () => store.previewExportable,
  (exportable) => {
    if (exportable && store.showFavoritesModal && store.parsed && !currentThumb.value) {
      void captureCurrentPreview()
    }
  },
)

function closeModal() {
  if (saving.value || loadingId.value) return
  closeFavoritesModal()
}

async function onAdd() {
  if (!canAdd.value) return
  const name = favoriteName.value.trim()
  if (!name) {
    nameError.value = '请输入收藏名称'
    nameInput.value?.focus()
    return
  }
  if (previewFavorites.items.length >= PREVIEW_FAVORITE_LIMIT) {
    nameError.value = `最多收藏 ${PREVIEW_FAVORITE_LIMIT} 个，请先删除不需要的收藏`
    return
  }
  saving.value = true
  try {
    // 先取快照
    const thumb = currentThumb.value
    const typeId = currentTypeId.value
    // 收藏的是当前已解析蓝图重新编码后的文本；缩略图另存一份用于列表展示
    const code = await encodeParsedBlueprint()
    if (!code) {
      nameError.value = '请先解析并预览蓝图'
      return
    }
    const res = await savePreviewFavorite(name, thumb, typeId, code)
    if (!res.ok) {
      nameError.value = res.message
      return
    }
    favoriteName.value = ''
    show(res.message)
  } catch (error) {
    nameError.value = `收藏失败：${(error as Error).message}`
  } finally {
    saving.value = false
  }
}

/** 点击收藏项：把保存的蓝图重新载入预览 */
async function onLoad(item: PreviewFavoriteItem) {
  if (previewFavorites.busyId || loadingId.value || saving.value) return
  const code = getPreviewFavoriteCode(item.id)
  if (!code) {
    show('这条收藏已不存在')
    return
  }
  loadingId.value = item.id
  void touchPreviewFavorite(item.id)
  store.input = code
  closeFavoritesModal()
  try {
    await parseBlueprint()
    if (!store.errorMessage) show(`已载入收藏「${item.name}」`)
  } finally {
    loadingId.value = ''
  }
}

async function onRemove(item: PreviewFavoriteItem) {
  if (previewFavorites.busyId || loadingId.value) return
  const res = await removePreviewFavorite(item.id)
  show(res.message)
}

onBeforeUnmount(() => {
  releaseCurrent()
  closeFavoritesModal()
})

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function formatTime(ts: number) {
  const d = new Date(ts)
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
</script>

<template>
  <BaseModal :open="store.showFavoritesModal" title="收藏" :width="460" @close="closeModal">
    <div class="favorites">
      <!-- 当前预览 -->
      <div class="record-row current-row">
        <div class="record-main">
          <img v-if="currentThumbUrl" class="record-thumb" :src="currentThumbUrl" />
          <span v-else class="record-thumb record-thumb-empty">{{ capturing ? '生成中' : '无预览' }}</span>
          <span class="record-info">
            <span class="record-head">
              <span class="record-name">当前预览</span>
            </span>
            <span class="record-meta">{{ currentMeta }}</span>
          </span>
        </div>
      </div>

      <!-- 添加收藏 -->
      <div class="favorite-form">
        <input
          ref="nameInput"
          v-model="favoriteName"
          class="input-dark favorite-input"
          type="text"
          maxlength="40"
          placeholder="输入收藏名称"
          :disabled="saving"
          @keydown.enter.prevent="onAdd"
        />
        <button
          class="btn-sm btn-primary favorite-add"
          type="button"
          :disabled="!canAdd"
          @click="onAdd"
        >{{ saving ? '收藏中…' : '添加收藏' }}</button>
      </div>
      <div v-if="nameError" class="favorite-error">{{ nameError }}</div>
      <div v-else class="favorite-hint">收藏仅保存在当前浏览器，不会上传到服务器</div>

      <!-- 收藏列表 -->
      <div class="favorite-list-head">
        <span class="favorite-list-title">收藏列表</span>
        <span class="favorite-list-count">{{ previewFavorites.items.length }} / {{ PREVIEW_FAVORITE_LIMIT }}</span>
      </div>

      <div v-if="!previewFavorites.loaded" class="favorite-note">
        <template v-if="previewFavorites.error">
          <span class="favorite-load-error">{{ previewFavorites.error }}</span>
          <button class="btn-sm btn-ghost" type="button" @click="loadPreviewFavorites()">重试</button>
        </template>
        <template v-else>读取收藏记录…</template>
      </div>

      <div v-else-if="previewFavorites.items.length === 0" class="favorite-note">
        还没有收藏。输入名称后点击「添加收藏」，保存当前蓝图。
      </div>

      <div v-else class="favorite-list">
        <div v-for="item in previewFavorites.items" :key="item.id" class="record-row">
          <button
            class="record-main"
            type="button"
            :disabled="!!previewFavorites.busyId || !!loadingId || saving"
            @click="onLoad(item)"
          >
            <img v-if="item.thumbUrl" class="record-thumb" :src="item.thumbUrl" />
            <span v-else class="record-thumb record-thumb-empty">无预览</span>
            <span class="record-info">
              <span class="record-head">
                <span class="record-name">{{ item.name }}</span>
                <span class="record-time">{{ formatTime(item.createdAt) }}</span>
              </span>
              <span class="record-meta">{{ item.typeName }}</span>
            </span>
          </button>
          <button
            class="record-remove"
            type="button"
            :disabled="!!previewFavorites.busyId || !!loadingId || saving"
            @click="onRemove(item)"
          >×</button>
        </div>
      </div>
    </div>
  </BaseModal>
</template>

<style scoped>
.favorites {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.current-row:hover {
  border-color: var(--line);
  background: var(--bg-secondary);
}

.current-row .record-main {
  cursor: default;
}

.record-thumb-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  color: var(--fg-muted);
  white-space: nowrap;
}

.favorite-form {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.favorite-input {
  flex: 1;
  min-width: 0;
  padding: 6px 8px;
  text-align: left;
}

.favorite-add {
  flex: none;
  padding: 6px 12px;
  white-space: nowrap;
}

.favorite-error,
.favorite-hint {
  font-size: 11px;
  line-height: 1.5;
}

.favorite-error {
  color: var(--danger);
}

.favorite-hint {
  color: var(--fg-muted);
}

.favorite-list-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding-top: 2px;
}

.favorite-list-title {
  font-size: 12px;
  font-weight: bold;
  color: var(--fg-secondary);
}

.favorite-list-count {
  font-size: 11px;
  color: var(--fg-muted);
  font-variant-numeric: tabular-nums;
}

.favorite-note {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--fg-muted);
}

.favorite-load-error {
  flex: 1;
  min-width: 0;
  color: var(--danger);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.favorite-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 320px;
  overflow-y: auto;
  padding-right: 2px;
}
</style>