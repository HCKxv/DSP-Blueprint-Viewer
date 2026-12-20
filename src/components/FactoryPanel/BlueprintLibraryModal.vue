<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import BaseModal from '../BaseModal.vue'
import FactoryThumb from './FactoryThumb.vue'
import { itemName } from '../../data/itemsData.js'
import { iconUrl } from '../../factory/icon/iconUrls'
import blueprintTileUrl from '../../assets/factory/blueprint-tile.png'
import blueprintFolderUrl from '../../assets/factory/blueprint-folder.png'
import { closeFactoryModal } from '../../stores/factory'
import {
  library,
  libraryEntries,
  libraryOpen,
  libraryPath,
  libraryPathNames,
  canLibraryGoUp,
  libraryEntryKey,
  pickLibraryFolder,
  authorizeLibraryFolder,
  reloadLibrary,
  libraryGoUp,
  libraryJumpTo,
  librarySelect,
  libraryOpenEntry,
  type LibraryEntry,
} from '../../stores/blueprintLibrary'

const rootEl = ref<HTMLElement | null>(null)
const bodyEl = ref<HTMLElement | null>(null)

// 打开时把焦点收进弹窗
watch(
  () => libraryOpen.value,
  async (open) => {
    if (!open) return
    await nextTick()
    rootEl.value?.focus({ preventScroll: true })
  },
)

// 换了目录：滚回顶部；原来聚焦的卡片 / 路径段没了就把焦点收回弹窗容器
watch(
  () => libraryPath.value,
  async () => {
    await nextTick()
    if (bodyEl.value) bodyEl.value.scrollTop = 0
    if (libraryOpen.value && !rootEl.value?.contains(document.activeElement)) {
      rootEl.value?.focus({ preventScroll: true })
    }
  },
)

function onItemClick(entry: LibraryEntry): void {
  librarySelect(entry)
}

function onItemOpen(entry: LibraryEntry): void {
  void libraryOpenEntry(entry)
}

function itemTitle(entry: LibraryEntry): string {
  if (entry.kind === 'folder') return `蓝图集：${entry.name}（双击进入）`
  return `${entry.name}（双击在预览中打开）`
}

function shortFileName(name: string): string {
  return name.replace(/\.txt$/i, '')
}

/** 蓝图集卡片固定 3 个图标位: [x, y, 边长]（100×110 卡片中心为原点，y 向上） */
const FOLDER_ICON_SLOTS: ReadonlyArray<readonly [number, number, number]> = [
  [-18, -21, 40],
  [22, -21, 40],
  [2, -21, 40],
]

/** 卡片尺寸 */
const CARD_WIDTH = 100
const CARD_HEIGHT = 110

interface FolderIconSlot {
  itemId: number
  name: string
  icon: string
  style: Record<string, string>
}

/** 蓝图集卡片上的图标：来自 `_intro_`（BPBOOK） */
function folderIcons(entry: LibraryEntry): FolderIconSlot[] {
  const icons = entry.header?.icons ?? []
  const out: FolderIconSlot[] = []
  for (let i = 0; i < FOLDER_ICON_SLOTS.length; i += 1) {
    const itemId = Number(icons[i]) || 0
    if (!itemId) continue
    const [x, y, size] = FOLDER_ICON_SLOTS[i]
    out.push({
      itemId,
      name: itemName(itemId),
      icon: iconUrl(itemId),
      style: {
        left: `${((CARD_WIDTH / 2 + x - size / 2) / CARD_WIDTH) * 100}%`,
        top: `${((CARD_HEIGHT / 2 - y - size / 2) / CARD_HEIGHT) * 100}%`,
        width: `${(size / CARD_WIDTH) * 100}%`,
        height: `${(size / CARD_HEIGHT) * 100}%`,
      },
    })
  }
  return out
}
</script>

<template>
  <BaseModal :open="libraryOpen" title="蓝图库" width="min(920px, 92vw)" @close="closeFactoryModal('library')">
    <div ref="rootEl" class="library" tabindex="-1">
      <!-- 顶部: 返回上一级 / 路径 / 重新选择文件夹 -->
      <div class="library-bar">
        <button
          class="btn-sm btn-ghost library-btn library-up"
          type="button"
          :disabled="!canLibraryGoUp || !!library.opening"
          @click="libraryGoUp()"
        >
          <svg viewBox="0 0 12 12"><path d="M9.5 11V4.5H3M5.5 2 3 4.5 5.5 7" /></svg>
        </button>

        <nav class="library-path">
          <template v-for="(name, i) in libraryPathNames" :key="i">
            <span v-if="i > 0" class="library-path-sep">/</span>
            <button
              :class="['library-path-item', { current: i === libraryPathNames.length - 1 }]"
              type="button"
              :disabled="library.choosing || !!library.opening"
              @click="libraryJumpTo(i)"
            >{{ name }}</button>
          </template>
          <span v-if="!libraryPathNames.length" class="library-path-empty">未选择文件夹</span>
        </nav>

        <button
          class="btn-sm btn-ghost library-btn"
          type="button"
          :disabled="library.choosing || !!library.opening"
          @click="pickLibraryFolder()"
        >{{ library.choosing ? '选择中…' : '重新选择文件夹' }}</button>
      </div>

      <!-- 下方: 蓝图与蓝图集的缩略图 -->
      <div ref="bodyEl" class="library-body scroll-y">
        <div v-if="library.phase === 'probing'" class="library-state">正在检查蓝图库文件夹…</div>
        <div v-else-if="library.phase === 'loading'" class="library-state">正在读取蓝图库…</div>

        <div v-else-if="library.phase === 'empty'" class="library-state">
          <p class="library-state-title">还没有选择蓝图文件夹</p>
          <p class="library-state-desc">选择游戏的蓝图目录<br>默认在<strong>「文档\Dyson Sphere Program\Blueprint」</strong></p>
          <button
            class="btn-sm btn-primary"
            type="button"
            :disabled="library.choosing"
            @click="pickLibraryFolder()"
          >{{ library.choosing ? '选择中…' : '选择蓝图文件夹' }}</button>
        </div>

        <div v-else-if="library.phase === 'need-permission'" class="library-state">
          <p class="library-state-title">{{ library.message || '需要访问文件夹的授权' }}</p>
          <p class="library-state-desc">浏览器需要你确认后才能读取文件夹里的蓝图。</p>
          <div class="library-state-actions">
            <button
              class="btn-sm btn-primary"
              type="button"
              :disabled="library.choosing"
              @click="authorizeLibraryFolder()"
            >{{ library.choosing ? '请求中…' : '授权访问' }}</button>
            <button
              class="btn-sm btn-ghost"
              type="button"
              :disabled="library.choosing"
              @click="pickLibraryFolder()"
            >重新选择文件夹</button>
          </div>
        </div>

        <div v-else-if="library.phase === 'unsupported'" class="library-state">
          <p class="library-state-title">当前浏览器不支持访问本地文件夹</p>
          <p class="library-state-desc">{{ library.message || '请使用 Chrome 或 Edge 桌面版打开本页面。' }}</p>
        </div>

        <div v-else-if="library.phase === 'error'" class="library-state">
          <p class="library-state-title">{{ library.message }}</p>
          <div class="library-state-actions">
            <button
              class="btn-sm btn-primary"
              type="button"
              :disabled="library.choosing"
              @click="reloadLibrary()"
            >重试</button>
            <button
              class="btn-sm btn-ghost"
              type="button"
              :disabled="library.choosing"
              @click="pickLibraryFolder()"
            >重新选择文件夹</button>
          </div>
        </div>

        <div v-else-if="library.phase === 'ready' && !libraryEntries.length" class="library-state">
          这个文件夹里没有蓝图或蓝图集
        </div>

        <div v-else class="library-grid">
          <button
            v-for="entry in libraryEntries"
            :key="libraryEntryKey(entry)"
            class="library-item"
            :class="{
              selected: library.selected === libraryEntryKey(entry),
              opening: library.opening === entry.name,
            }"
            type="button"
            :title="itemTitle(entry)"
            @click="onItemClick(entry)"
            @dblclick="onItemOpen(entry)"
            @keydown.enter.prevent="onItemOpen(entry)"
          >
            <!-- 蓝图集 -->
            <span
              v-if="entry.kind === 'folder'"
              class="library-folder-card"
              :style="{ backgroundImage: `url(${blueprintFolderUrl})` }"
            >
              <span class="library-folder-name"><span class="library-folder-text">{{ entry.name }}</span></span>
              <template v-for="(slot, i) in folderIcons(entry)" :key="i">
                <img
                  v-if="slot.icon"
                  class="library-folder-icon"
                  :style="slot.style"
                  :src="slot.icon"
                  :alt="slot.name"
                />
                <span v-else class="library-folder-fallback" :style="slot.style">{{ `#${slot.itemId}` }}</span>
              </template>
            </span>

            <!-- 蓝图 -->
            <FactoryThumb
              v-else-if="entry.header"
              readonly
              :layout="entry.header.layout"
              :icons="entry.header.icons"
              :short-desc="entry.header.shortDesc"
            />
            <span
              v-else
              class="library-file-placeholder"
              :class="{ corrupt: entry.loaded && entry.corrupt }"
              :style="{ backgroundImage: `url(${blueprintTileUrl})` }"
            >
              <span class="library-file-name">{{ shortFileName(entry.name) }}</span>
            </span>

            <span v-if="library.opening === entry.name" class="library-item-busy">打开中…</span>
          </button>
        </div>
      </div>
    </div>
  </BaseModal>
</template>

<style scoped>
.library {
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: min(62vh, 560px);
  min-height: 300px;
  outline: none;
  font-size: 13px;
}

/* ── 顶部栏 ── */
.library-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  min-width: 0;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--line);
}

.library-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  white-space: nowrap;
}

.library-btn svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* 只有图标的返回上一级按钮 */
.library-up {
  padding: 3px 6px;
}

.library-up svg {
  width: 14px;
  height: 14px;
}

.library-path {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  white-space: nowrap;
  font-size: 12px;
  line-height: 1.5;
  scrollbar-width: thin;
}

.library-path::-webkit-scrollbar {
  height: 4px;
}

.library-path::-webkit-scrollbar-thumb {
  background: #334;
  border-radius: var(--radius-xs);
}

.library-path-sep {
  flex: none;
  color: var(--fg-muted);
}

.library-path-item {
  flex: none;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 2px 5px;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--fg-secondary);
  font-size: 12px;
  font-weight: normal;
  line-height: 1.5;
}

.library-path-item:hover:enabled {
  background: var(--state-hover);
  color: var(--fg);
}

.library-path-item.current {
  color: var(--fg);
  font-weight: bold;
}

.library-path-empty {
  color: var(--fg-muted);
  padding: 2px 4px;
}

/* ── 内容区状态 ── */
.library-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 100%;
  padding: 24px 12px;
  text-align: center;
  color: var(--fg-secondary);
  font-size: 13px;
  line-height: 1.6;
}

.library-state-title {
  margin: 0;
  color: var(--fg);
  font-size: 14px;
  font-weight: bold;
}

.library-state-desc {
  margin: 0;
  max-width: 440px;
  color: var(--fg-muted);
  font-size: 12px;
}

.library-state-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}

/* ── 缩略图网格 ── */
.library-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  gap: 10px;
  align-content: start;
  padding: 2px 0 6px;
}

.library-item {
  position: relative;
  display: block;
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-xs);
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: normal;
  text-align: initial;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}

.library-item:hover {
  background: rgba(67, 100, 235, 0.1);
  border-color: var(--line-hover);
}

.library-item.selected {
  background: rgba(67, 100, 235, 0.16);
  border-color: var(--fg-accent);
}

.library-item:focus-visible {
  outline: 2px solid var(--fg-accent);
  outline-offset: 2px;
}

.library-item.opening {
  opacity: 0.72;
}

.library-item-busy {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  background: rgba(9, 14, 26, 0.85);
  border: 1px solid var(--line-strong);
  color: var(--fg);
  font-size: 11px;
  white-space: nowrap;
  pointer-events: none;
}

/* 蓝图集卡片: 蓝图夹底图（blueprint-folder-880px）+ 名字在上 + `_intro_` 图标在下 */
.library-folder-card {
  position: relative;
  display: block;
  aspect-ratio: 10 / 11;
  container-type: inline-size;   /* 文字用 cqw 跟着宽度缩放 */
  border-radius: var(--radius-xs);
  background-repeat: no-repeat;
  background-position: center;
  background-size: 100% 100%;
}

.library-folder-name {
  position: absolute;
  z-index: 1;
  left: 9%;
  right: 5%;
  top: 23.6%;
  height: 35cqw;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  font-size: 10.5cqw;
  font-weight: bold;
  line-height: 1.15;
  color: #f2f7ff;
  text-align: center;
  text-shadow: 0 1px 3px rgba(0, 20, 60, 0.9), 0 0 5px rgba(0, 20, 60, 0.55);
  pointer-events: none;
}

.library-folder-text {
  max-height: calc(2 * 1.15em);   /* 两行高度 */
  overflow: hidden;
  overflow-wrap: anywhere;
}

.library-folder-icon,
.library-folder-fallback {
  position: absolute;
  z-index: 1;
  object-fit: contain;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #eaf3ff;
  font-size: 11cqw;
  font-weight: bold;
  text-shadow: 0 1px 3px rgba(0, 20, 60, 0.9);
  overflow: hidden;
  pointer-events: none;
  user-select: none;
}

/* 蓝图头部未读完 / 损坏时的占位卡片 */
.library-file-placeholder {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  aspect-ratio: 10 / 11;
  border-radius: var(--radius-xs);
  background-repeat: no-repeat;
  background-position: center;
  background-size: 100% 100%;
  overflow: hidden;
}

.library-file-placeholder.corrupt {
  filter: grayscale(0.8);
  opacity: 0.6;
}

.library-file-name {
  max-width: 100%;
  padding: 0 6% 7%;
  font-size: 12px;
  font-weight: bold;
  line-height: 1.2;
  color: #f2f7ff;
  text-shadow: 0 1px 3px rgba(0, 20, 60, 0.9), 0 0 5px rgba(0, 20, 60, 0.55);
  text-align: center;
  word-break: break-all;
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  line-clamp: 2;
  -webkit-line-clamp: 2;
}
</style>