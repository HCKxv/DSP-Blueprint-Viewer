<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRefs, watch } from 'vue'
import PanelSection from './PanelSection.vue'
import ToolSlider from './ToolSlider.vue'
import {
  DEFAULT_MECHA_KEY,
  MECHA_HISTORY_LIMIT,
  attachMechaViewer,
  authorizeMechaLibraryFolder,
  canRestoreMechaVisibility as canRestoreVisibility,
  clearMechaHistory,
  closeMechaLibrary,
  saveMechaBlueprint,
  initMecha,
  loadDefaultMecha,
  loadMechaFile,
  loadMechaHistoryItem,
  loadMechaSample,
  mecha,
  mechaLibrary,
  mechaLibraryEntries,
  openMechaLibrary,
  openMechaLibraryEntry,
  pickMechaLibraryFolder,
  reloadMechaLibrary,
  removeMechaHistoryItem,
  resetMechaView,
  restoreMechaVisibility,
  retryMechaPreview,
  setMechaAction,
  setMechaPartsTab,
  toggleMechaAutoRotate,
  toggleMechaBone,
  toggleMechaPart,
} from '../stores/mecha'
import type { MechaLibraryEntry } from '../stores/mecha'
import type { BoneArmorData, MechaBlueprint } from '../mecha/mechaParser'
import { MECHA_ARMOR, MECHA_MODEL, SAMPLE_MECHAS } from '../mecha/mechaAssets'
import { MechaViewer } from '../mecha/MechaViewer'
import type { MechaAction } from '../mecha/MechaViewer'
import {
  calcMechaStats,
  displayMechaName,
  formatConsumption,
  formatDurability,
  formatWeight,
  rgbaToCss,
} from '../mecha/mechaStats'
import { itemName } from '../data/itemsData.js'
import { iconUrl } from '../factory/icon/iconUrls'
import { isDesktop } from '../stores/tool'

const {
  assets,
  blueprint,
  label: currentLabel,
  sample: currentSample,
  history: mechaHistory,
  historyId: activeHistoryId,
  hiddenPartIds,
  hiddenBoneIds,
  action: mechaAction,
  partsTab,
  autoRotate,
  loading,
  loadingText,
  assetError,
} = toRefs(mecha)

const stageEl = ref<HTMLElement | null>(null)

const dragOver = ref(false)
/** 操作提示按最近一次指针类型切换 */
const isTouchInput = ref(false)
const MECHA_ACTIONS: { value: MechaAction; label: string }[] = [
  { value: 'default', label: '默认' },
  { value: 'walk', label: '行走' },
  { value: 'mining', label: '采矿' },
  { value: 'fly', label: '飞行' },
]

const PART_TABS: { value: 'orig' | 'custom'; label: string }[] = [
  { value: 'orig', label: '默认部件' },
  { value: 'custom', label: '自定义部件' },
]

function onActionSelect(value: string) {
  setMechaAction(value as MechaAction)
}

function onPartsTabSelect(value: string) {
  setMechaPartsTab(value as 'orig' | 'custom')
}

const fileInput = ref<HTMLInputElement | null>(null)

const modelParts = MECHA_MODEL.parts

const boneMetaMap = new Map<number, { name: string; subIdx: number }>()
for (const b of MECHA_MODEL.bones) boneMetaMap.set(b.boneId, { name: b.name, subIdx: b.subIdx })

const stats = computed(() => {
  if (!blueprint.value) return null
  return calcMechaStats(blueprint.value, MECHA_MODEL, MECHA_ARMOR)
})

const enabledPartCount = computed(() => {
  let n = 0
  for (const p of modelParts) if (!hiddenPartIds.value.has(p.partId)) n++
  return n
})

const mechaName = computed(() => displayMechaName(blueprint.value))

const paletteColors = computed(() => {
  const bp = blueprint.value
  if (!bp) return []
  // 取前 7 个主色板颜色
  return bp.mainColors.slice(0, 7).map((c) => rgbaToCss([c[0], c[1], c[2], 255]))
})

interface VoxelBoneItem {
  bone: BoneArmorData
  name: string
  subIdx: number
  colorCss: string
  dims: string
}

const voxelBones = computed<VoxelBoneItem[]>(() => {
  const bp = blueprint.value
  if (!bp) return []
  const list: VoxelBoneItem[] = []
  for (const bone of bp.bones) {
    if (bone.voxelCount <= 0) continue
    const meta = boneMetaMap.get(bone.boneId)
    // 取第一个体素的材质颜色作为色块
    let colorCss = '#7b8aa6'
    const voxels = bone.voxels
    for (let k = 0; k < voxels.length - 1; k += 2) {
      if (voxels[k] === 0) continue
      const ch = bone.matIds[voxels[k + 1]] ?? 0
      const mat = bp.materials[ch]
      const colors = mat?.colors?.length ? mat.colors : MECHA_ARMOR.materials[mat?.protoId ?? 0]?.colors
      if (colors?.[0]) colorCss = rgbaToCss([colors[0][0], colors[0][1], colors[0][2], 255])
      break
    }
    list.push({
      bone,
      name: meta?.name ?? `骨骼 #${bone.boneId}`,
      subIdx: meta?.subIdx ?? 0,
      colorCss,
      dims: `${bone.sizeX}×${bone.sizeY}×${bone.sizeZ}`,
    })
  }
  return list
})

const activeVoxelBoneCount = computed(() => voxelBones.value.filter((v) => !hiddenBoneIds.value.has(v.bone.boneId)).length)

function partSwatch(bp: MechaBlueprint, part: { partId: number; paletteUse: number[] }): string {
  // 未单独自定义的部件共用主色板
  const isCustom = ((bp.partCustomMask >> BigInt(part.partId)) & 1n) !== 0n
  const colors = isCustom ? (bp.partColors[part.partId] ?? bp.mainColors) : bp.mainColors
  if (!colors) return 'transparent'
  const idx = part.paletteUse?.[0] ?? 0
  const c = colors[idx] ?? colors[0]
  return rgbaToCss([c[0], c[1], c[2], 255])
}

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) void loadMechaFile(file)
  input.value = ''
}

function openFileDialog() {
  fileInput.value?.click()
}

function onDragOver(e: DragEvent) {
  e.preventDefault()
  e.stopPropagation()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  dragOver.value = true
}

function onDragLeave(e: DragEvent) {
  e.stopPropagation()
  dragOver.value = false
}

function onDrop(e: DragEvent) {
  e.preventDefault()
  e.stopPropagation()
  dragOver.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file) void loadMechaFile(file)
}

function formatHistoryTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function stripMechaExt(name: string): string {
  return name.replace(/\.mecha$/i, '')
}

function mechaLibraryEntryName(entry: MechaLibraryEntry): string {
  return entry.mechaName || stripMechaExt(entry.name)
}

function mechaLibraryEntryTitle(entry: MechaLibraryEntry): string {
  return `${mechaLibraryEntryName(entry)}（${entry.name}）\n点击加载到预览`
}

const scrollEl = ref<HTMLElement | null>(null)
const canScrollUp = ref(false)
const canScrollDown = ref(false)

function updateScrollEdges() {
  const el = scrollEl.value
  if (!el) return
  canScrollUp.value = el.scrollTop > 1
  canScrollDown.value = el.scrollTop < el.scrollHeight - el.clientHeight - 1
}

let edgeObserver: ResizeObserver | null = null

function observeScrollContent() {
  edgeObserver?.disconnect()
  const el = scrollEl.value
  if (!el || typeof ResizeObserver === 'undefined') return
  edgeObserver = new ResizeObserver(updateScrollEdges)
  edgeObserver.observe(el)
  for (const child of Array.from(el.children)) edgeObserver.observe(child)
  updateScrollEdges()
}

// 内容高度变化后重新观察滚动区域
watch([partsTab, blueprint, voxelBones], () => nextTick(observeScrollContent))

function onPointerHintDown(e: PointerEvent) {
  if (e.pointerType === 'touch') isTouchInput.value = true
  else if (e.pointerType === 'mouse') isTouchInput.value = false
}

let viewerInstance: MechaViewer | null = null

onMounted(async () => {
  window.addEventListener('pointerdown', onPointerHintDown, { passive: true })
  if (stageEl.value) {
    try {
      viewerInstance = new MechaViewer(stageEl.value)
      attachMechaViewer(viewerInstance)
    } catch (e) {
      assetError.value = `无法初始化 3D 预览：${(e as Error).message}`
      return
    }
  }
  observeScrollContent()
  if (isDesktop.value) openMechaLibrary()
  await initMecha()
})

watch(isDesktop, (desktop) => {
  if (desktop) openMechaLibrary()
  else closeMechaLibrary()
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onPointerHintDown)
  edgeObserver?.disconnect()
  edgeObserver = null
  closeMechaLibrary()
  attachMechaViewer(null)
  viewerInstance?.dispose()
  viewerInstance = null
})
</script>

<template>
  <div class="panels panels--mecha">
    <div class="col mecha-col">
      <div ref="scrollEl" class="scroll-y mecha-scroll" @scroll="updateScrollEdges">
        <PanelSection title="加载机甲蓝图">
          <input
            ref="fileInput"
            type="file"
            accept=".mecha"
            class="mecha-file-input"
            @change="onFileChange"
          />
          <div
            class="mecha-drop"
            :class="{ over: dragOver }"
            @click="openFileDialog"
            @dragover="onDragOver"
            @dragleave="onDragLeave"
            @drop="onDrop"
          >
            <svg class="mecha-drop-icon" viewBox="0 0 24 24">
              <path d="M12 15V4m0 0L8 8m4-4l4 4M4 15v3a2 2 0 002 2h12a2 2 0 002-2v-3" />
            </svg>
            <div class="mecha-drop-main">
              <strong>点击选择</strong> 或拖拽 <code>.mecha</code> 文件到此处
            </div>
            <div class="mecha-drop-sub">读取《戴森球计划》机甲蓝图文件并生成 3D 预览</div>
          </div>

          <div class="mecha-samples-row">
            <div class="mecha-samples">
              <span class="mecha-samples-label">默认外观</span>
              <button
                type="button"
                class="btn-sm btn-ghost mecha-sample-btn"
                :class="{ active: currentSample === DEFAULT_MECHA_KEY }"
                :disabled="loading"
                @click="loadDefaultMecha"
              >伊卡洛斯</button>
            </div>
            <div class="mecha-samples">
              <span class="mecha-samples-label">游戏自带</span>
              <button
                v-for="s in SAMPLE_MECHAS"
                :key="s.file"
                type="button"
                class="btn-sm btn-ghost mecha-sample-btn"
                :class="{ active: currentSample === s.file }"
                :disabled="loading"
                @click="loadMechaSample(s.file)"
              >{{ s.label }}</button>
            </div>
          </div>

          <div v-if="currentLabel" class="mecha-file-line">
            <span class="mecha-file-tag">{{ currentSample === DEFAULT_MECHA_KEY ? '默认' : currentSample ? '自带' : activeHistoryId ? '历史' : '文件' }}</span>
            <span class="mecha-file-name">{{ currentLabel }}</span>
            <button v-if="!currentSample" type="button" class="btn-sm btn-ghost mecha-download-btn" @click="saveMechaBlueprint">保存</button>
          </div>

          <div class="mecha-history">
            <div class="mecha-history-head">
              <span class="mecha-history-title">历史记录</span>
              <div class="mecha-history-actions">
                <span class="mecha-history-note">最多保存 {{ MECHA_HISTORY_LIMIT }} 个</span>
                <button
                  type="button"
                  class="mecha-history-clear"
                  :disabled="loading || mechaHistory.length === 0"
                  @click="clearMechaHistory"
                >清空</button>
              </div>
            </div>
            <div v-if="mechaHistory.length === 0" class="mecha-history-empty">加载过的 .mecha 文件会保存在这里</div>
            <div v-else class="mecha-history-list" :class="{ scrollable: mechaHistory.length > 5 }">
              <div
                v-for="item in mechaHistory"
                :key="item.id"
                class="mecha-history-row"
                :class="{ active: activeHistoryId === item.id }"
              >
                <button
                  type="button"
                  class="mecha-history-item"
                  :disabled="loading"
                  @click="loadMechaHistoryItem(item.id)"
                >
                  <svg class="mecha-history-icon" viewBox="0 0 24 24">
                    <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                  <span class="mecha-history-name">{{ item.mechaName }}</span>
                  <span class="mecha-history-time">{{ formatHistoryTime(item.loadedAt) }}</span>
                </button>
                <button
                  type="button"
                  class="mecha-history-remove"
                  :disabled="loading"
                  @click="removeMechaHistoryItem(item.id)"
                >×</button>
              </div>
            </div>
          </div>
        </PanelSection>

        <PanelSection title="机甲数据">
          <div class="mecha-name-card">
            <div class="mecha-name-text">
              <div class="mecha-name">{{ mechaName }}</div>
            </div>
            <div v-if="paletteColors.length" class="mecha-palette">
              <span
                v-for="(c, i) in paletteColors"
                :key="i"
                class="mecha-palette-card"
                :style="{ background: c }"
              ></span>
            </div>
          </div>

          <div v-if="stats" class="mecha-stats">
            <div class="mecha-stat">
              <span class="mecha-stat-label">机甲重量</span>
              <span class="mecha-stat-value">{{ formatWeight(stats.weight) }}</span>
            </div>
            <div class="mecha-stat">
              <span class="mecha-stat-label">能耗系数</span>
              <span class="mecha-stat-value">{{ formatConsumption(stats.consumption) }}</span>
            </div>
            <div class="mecha-stat">
              <span class="mecha-stat-label">机甲耐久度</span>
              <span class="mecha-stat-value">{{ formatDurability(stats.durability) }}</span>
            </div>
          </div>
          <div v-else class="mecha-empty">等待加载机甲蓝图…</div>

          <div v-if="stats && stats.costItems.length > 0" class="mecha-cost-block">
            <div class="mecha-cost-head">
              <span>耗材统计</span>
              <span class="mecha-section-note">{{ stats.costItems.length }} 种材料</span>
            </div>
            <div class="mecha-cost-list">
              <div v-for="item in stats.costItems" :key="item.itemId" class="mecha-cost-item">
                <img v-if="iconUrl(item.itemId)" class="mecha-cost-icon" :src="iconUrl(item.itemId)" />
                <span v-else class="mecha-cost-icon placeholder"></span>
                <span class="mecha-cost-name">{{ itemName(item.itemId) }}</span>
                <span class="mecha-cost-count">×{{ item.count.toLocaleString() }}</span>
              </div>
            </div>
          </div>
        </PanelSection>

        <PanelSection title="动作">
          <ToolSlider
            :model-value="mechaAction"
            class="mecha-tabs"
            fill
            :items="MECHA_ACTIONS"
            @update:model-value="onActionSelect"
          />
        </PanelSection>

        <PanelSection title="部件">
          <template #extra>
            <button
              v-if="blueprint"
              type="button"
              class="btn-sm btn-ghost mecha-parts-reset"
              :disabled="!canRestoreVisibility"
              @click="restoreMechaVisibility"
            >还原蓝图显示</button>
          </template>
          <ToolSlider
            :model-value="partsTab"
            class="mecha-tabs"
            fill
            :items="PART_TABS"
            @update:model-value="onPartsTabSelect"
          >
            <template #item="{ item }">
              {{ item.label }}
              <span class="mecha-tab-num">
                {{ item.value === 'orig' ? `${enabledPartCount}/${modelParts.length}` : `${activeVoxelBoneCount}/${voxelBones.length}` }}
              </span>
            </template>
          </ToolSlider>

          <div v-if="!blueprint" class="mecha-empty">等待加载机甲蓝图…</div>

          <template v-else-if="partsTab === 'orig'">
            <div class="mecha-part-list">
              <button
                v-for="part in modelParts"
                :key="part.partId"
                type="button"
                class="mecha-part-item"
                :class="{ off: hiddenPartIds.has(part.partId) }"
                @click="toggleMechaPart(part.partId)"
              >
                <span class="mecha-swatch" :style="{ background: partSwatch(blueprint, part) }"></span>
                <span class="mecha-part-name">{{ part.name }}</span>
                <span class="mecha-part-state">
                  {{ hiddenPartIds.has(part.partId) ? '已停用' : '启用' }}
                </span>
              </button>
            </div>
          </template>

          <template v-else>
            <div v-if="voxelBones.length === 0" class="mecha-empty">这份机甲蓝图没有自定义部件</div>
            <div v-else class="mecha-part-list">
              <button
                v-for="item in voxelBones"
                :key="item.bone.boneId"
                type="button"
                class="mecha-part-item"
                :class="{ off: hiddenBoneIds.has(item.bone.boneId) }"
                @click="toggleMechaBone(item.bone.boneId)"
              >
                <span class="mecha-swatch" :style="{ background: item.colorCss }"></span>
                <span class="mecha-part-name">{{ item.name }}<span v-if="item.subIdx > 0" class="mecha-bone-sub"> #{{ item.subIdx }}</span></span>
                <span class="mecha-part-state">
                  {{ hiddenBoneIds.has(item.bone.boneId) ? '已停用' : '启用' }}
                </span>
              </button>
            </div>
          </template>

          <div v-if="blueprint" class="mecha-hint">点击条目可在右侧预览中显示 / 隐藏对应部件（仅本次预览，不改动文件）</div>
        </PanelSection>

        <PanelSection v-if="isDesktop" title="加载机甲蓝图">
          <div class="mecha-lib-bar">
            <span class="mecha-lib-folder">
              {{ mechaLibrary.folder || '未选择文件夹' }}
            </span>
            <button
              type="button"
              class="btn-sm btn-ghost mecha-lib-btn"
              :disabled="!mechaLibrary.folder || mechaLibrary.choosing || !!mechaLibrary.opening || mechaLibrary.phase === 'loading' || mechaLibrary.phase === 'probing'"
              @click="reloadMechaLibrary"
            >刷新</button>
            <button
              type="button"
              class="btn-sm btn-ghost mecha-lib-btn"
              :disabled="mechaLibrary.choosing || !!mechaLibrary.opening"
              @click="pickMechaLibraryFolder"
            >{{ mechaLibrary.choosing ? '选择中…' : mechaLibrary.folder ? '更换文件夹' : '选择文件夹' }}</button>
          </div>

          <div v-if="mechaLibrary.phase === 'probing'" class="mecha-empty">正在检查机甲蓝图文件夹…</div>
          <div v-else-if="mechaLibrary.phase === 'loading'" class="mecha-empty">正在读取机甲蓝图…</div>
          <div v-else-if="mechaLibrary.phase === 'empty'" class="mecha-lib-state">
            <div class="mecha-lib-state-title">还没有选择机甲蓝图文件夹</div>
            <div class="mecha-lib-state-desc">
              选择游戏的机甲目录<br>默认在<strong>「文档\Dyson Sphere Program\Customize\Mecha」</strong>
            </div>
            <button
              type="button"
              class="btn-sm btn-primary"
              :disabled="mechaLibrary.choosing"
              @click="pickMechaLibraryFolder"
            >{{ mechaLibrary.choosing ? '选择中…' : '选择机甲蓝图文件夹' }}</button>
          </div>
          <div v-else-if="mechaLibrary.phase === 'need-permission'" class="mecha-lib-state">
            <div class="mecha-lib-state-title">{{ mechaLibrary.message || '需要访问文件夹的授权' }}</div>
            <div class="mecha-lib-state-desc">浏览器需要你确认后才能读取文件夹里的机甲蓝图。</div>
            <div class="mecha-lib-state-actions">
              <button
                type="button"
                class="btn-sm btn-primary"
                :disabled="mechaLibrary.choosing"
                @click="authorizeMechaLibraryFolder"
              >{{ mechaLibrary.choosing ? '请求中…' : '授权访问' }}</button>
              <button
                type="button"
                class="btn-sm btn-ghost"
                :disabled="mechaLibrary.choosing"
                @click="pickMechaLibraryFolder"
              >重新选择文件夹</button>
            </div>
          </div>
          <div v-else-if="mechaLibrary.phase === 'unsupported'" class="mecha-lib-state">
            <div class="mecha-lib-state-title">当前浏览器不支持访问本地文件夹</div>
            <div class="mecha-lib-state-desc">{{ mechaLibrary.message || '请使用 Chrome 或 Edge 桌面版打开本页面。' }}</div>
          </div>
          <div v-else-if="mechaLibrary.phase === 'error'" class="mecha-lib-state">
            <div class="mecha-lib-state-title">{{ mechaLibrary.message }}</div>
            <div class="mecha-lib-state-actions">
              <button
                type="button"
                class="btn-sm btn-primary"
                :disabled="mechaLibrary.choosing"
                @click="reloadMechaLibrary"
              >重试</button>
              <button
                type="button"
                class="btn-sm btn-ghost"
                :disabled="mechaLibrary.choosing"
                @click="pickMechaLibraryFolder"
              >重新选择文件夹</button>
            </div>
          </div>
          <div v-else-if="!mechaLibraryEntries.length" class="mecha-lib-state">
            <div class="mecha-lib-state-title">这个文件夹里没有机甲蓝图</div>
            <div class="mecha-lib-state-desc">
              请选择游戏目录下的<br><strong>「文档\Dyson Sphere Program\Customize\Mecha」</strong>
            </div>
          </div>
          <div v-else class="mecha-lib-grid">
            <button
              v-for="entry in mechaLibraryEntries"
              :key="entry.name"
              type="button"
              class="mecha-lib-item"
              :class="{ opening: mechaLibrary.opening === entry.name }"
              :disabled="loading || mechaLibrary.choosing || (!!mechaLibrary.opening && mechaLibrary.opening !== entry.name)"
              :title="mechaLibraryEntryTitle(entry)"
              @click="openMechaLibraryEntry(entry)"
            >
              <span class="mecha-lib-thumb" :class="{ corrupt: entry.corrupt }">
                <img v-if="entry.thumbnail" class="mecha-lib-img" :src="entry.thumbnail" draggable="false" />
                <span v-else class="mecha-lib-thumb-text">
                  {{ stripMechaExt(entry.name) }}
                  <em v-if="entry.corrupt" class="mecha-lib-corrupt">已损坏</em>
                </span>
                <span v-if="mechaLibrary.opening === entry.name" class="mecha-lib-busy">加载中…</span>
              </span>
              <span class="mecha-lib-name">{{ mechaLibraryEntryName(entry) }}</span>
              <span v-if="entry.mechaName" class="mecha-lib-file">{{ entry.name }}</span>
            </button>
          </div>
        </PanelSection>
      </div>

      <div class="scroll-edge-blur top" :class="{ show: canScrollUp }"></div>
      <div class="scroll-edge-blur bottom" :class="{ show: canScrollDown }"></div>
    </div>

    <div class="col panel mecha-col-preview">
      <div class="mecha-stage-wrap">
        <div ref="stageEl" class="mecha-stage"></div>

        <div class="mecha-stage-top">
          <div class="mecha-stage-chips">
            <button
              type="button"
              class="mecha-chip"
              :class="{ on: autoRotate }"
              @click="toggleMechaAutoRotate"
            >旋转</button>
            <button type="button" class="mecha-chip" @click="resetMechaView">重置视角</button>
          </div>
        </div>

        <div class="mecha-stage-hint">{{ isTouchInput ? '双指拖动旋转 · 双指捏合缩放' : '左键拖动平移 · 中键拖动旋转 · 滚轮缩放' }}</div>

        <div v-if="assetError" class="mecha-stage-overlay error">
          <div class="mecha-overlay-title">3D 预览资源加载失败</div>
          <div class="mecha-overlay-sub">{{ assetError }}</div>
          <button type="button" class="btn-sm btn-ghost" @click="retryMechaPreview">重试</button>
        </div>
        <div v-else-if="loading || !blueprint || !assets" class="mecha-stage-overlay">
          <span class="mecha-spinner"></span>
          <div class="mecha-overlay-title">{{ loading ? loadingText : '正在准备 3D 预览…' }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.panels--mecha {
  grid-template-columns: minmax(380px, 1fr) minmax(0, 2.15fr);
  grid-template-rows: minmax(0, 1fr);
  grid-template-areas: "left center";
  column-gap: 6px;
}

.panels--mecha > .mecha-col {
  grid-area: left;
}

.panels--mecha > .mecha-col-preview {
  grid-area: center;
  min-width: 0;
}

.mecha-col {
  overflow: hidden;
  position: relative;
}

.mecha-scroll {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 2px;
}

.scroll-edge-blur {
  position: absolute;
  left: 0;
  right: 0;
  height: 30px;
  z-index: 2;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.18s ease;
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
}

.scroll-edge-blur.show {
  opacity: 1;
}

.scroll-edge-blur.top {
  top: 0;
  background: linear-gradient(to bottom, rgba(11, 16, 32, 0.7), rgba(11, 16, 32, 0));
  mask-image: linear-gradient(to bottom, #000 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%);
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%);
}

.scroll-edge-blur.bottom {
  bottom: 0;
  background: linear-gradient(to top, rgba(11, 16, 32, 0.7), rgba(11, 16, 32, 0));
  mask-image: linear-gradient(to top, #000 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%);
  -webkit-mask-image: linear-gradient(to top, #000 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%);
}

.mecha-file-input {
  display: none;
}

.mecha-drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 16px 12px 14px;
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
  cursor: pointer;
  text-align: center;
  transition: border-color 0.16s ease, background 0.16s ease;
}

.mecha-drop:hover,
.mecha-drop:focus-visible {
  border-color: var(--accent);
  background: var(--state-hover);
  outline: none;
}

.mecha-drop.over {
  border-color: var(--fg-accent);
  background: color-mix(in srgb, var(--accent) 22%, var(--bg-secondary));
}

.mecha-drop-icon {
  width: 26px;
  height: 26px;
  fill: none;
  stroke: var(--fg-accent);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.mecha-drop-main {
  font-size: 13px;
  color: var(--fg-secondary);
}

.mecha-drop-main strong {
  color: var(--fg);
}

.mecha-drop-main code {
  padding: 1px 4px;
  border-radius: 3px;
  background: var(--bg-component);
  color: var(--fg-accent);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
}

.mecha-drop-sub {
  font-size: 11px;
  color: var(--fg-muted);
}

.mecha-samples-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  column-gap: 16px;
  row-gap: 4px;
}

.mecha-samples {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 4px;
}

.mecha-samples-label {
  flex: none;
  font-size: 11px;
  color: var(--fg-muted);
  white-space: nowrap;
}

.mecha-sample-btn {
  flex: none;
  padding: 2px 6px;
  font-size: 11px;
  line-height: 1.4;
}

.mecha-sample-btn.active {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 30%, var(--bg-component));
  color: var(--fg);
}

.mecha-file-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
  color: var(--fg-secondary);
}

.mecha-file-tag {
  flex: none;
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--line-strong);
  background: var(--bg-component);
  color: var(--fg-muted);
  font-size: 11px;
}

.mecha-file-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mecha-download-btn {
  flex: none;
  padding: 2px 7px;
  font-size: 11px;
  line-height: 1.4;
}

.mecha-history {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 7px;
  border-top: 1px solid var(--line);
}

.mecha-history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.mecha-history-title {
  font-size: 12px;
  color: var(--fg-secondary);
}

.mecha-history-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.mecha-history-note {
  font-size: 11px;
  color: var(--fg-muted);
  white-space: nowrap;
}

.mecha-history-clear {
  padding: 1px 5px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: none;
  color: var(--fg-muted);
  font-size: 11px;
  line-height: 1.4;
  cursor: pointer;
  transition: color 0.14s ease, border-color 0.14s ease, background 0.14s ease;
}

.mecha-history-clear:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--danger) 55%, var(--line));
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  color: var(--danger);
}

.mecha-history-clear:disabled {
  opacity: 0.45;
  cursor: default;
}

.mecha-history-empty {
  padding: 3px 0;
  font-size: 11px;
  color: var(--fg-muted);
}

.mecha-history-list {
  --mecha-history-row-height: 29px;
  --mecha-history-row-gap: 3px;
  display: flex;
  flex-direction: column;
  gap: var(--mecha-history-row-gap);
  /* 高度最多显示 5 条，多出的记录在列表内滚动查看 */
  max-height: calc(5 * var(--mecha-history-row-height) + 4 * var(--mecha-history-row-gap));
  overflow-y: auto;
}

/* 出现滚动条时给条目和滚动条之间留出间距 */
.mecha-history-list.scrollable {
  padding-right: 6px;
}

.mecha-history-row {
  flex: none;
  display: flex;
  align-items: stretch;
  height: var(--mecha-history-row-height);
  box-sizing: border-box;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--bg-secondary);
  transition: border-color 0.14s ease, background 0.14s ease;
}

.mecha-history-row:hover {
  border-color: var(--line-hover);
  background: var(--state-hover);
}

.mecha-history-row.active {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 18%, var(--bg-secondary));
}

.mecha-history-item {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 7px;
  border: 0;
  background: none;
  color: var(--fg-secondary);
  font-size: 12px;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}

.mecha-history-item:hover:not(:disabled) {
  color: var(--fg);
}

.mecha-history-item:disabled,
.mecha-history-remove:disabled {
  cursor: default;
  opacity: 0.5;
}

.mecha-history-icon {
  width: 13px;
  height: 13px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.mecha-history-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mecha-history-row.active .mecha-history-name {
  color: var(--fg);
  font-weight: bold;
}

.mecha-history-time {
  flex: none;
  font-size: 10px;
  color: var(--fg-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.mecha-history-remove {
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

.mecha-history-remove:hover:not(:disabled) {
  background: color-mix(in srgb, var(--danger) 16%, transparent);
  color: var(--danger);
}

.mecha-name-card {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.mecha-name-text {
  flex: 1;
  min-width: 0;
}

.mecha-name {
  font-size: 18px;
  font-weight: bold;
  color: var(--fg);
  line-height: 1.3;
  word-break: break-word;
}

/* 色卡：一行 7 张倾斜平行四边形 */
.mecha-palette {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 148px;
  height: 22px;
}

.mecha-palette-card {
  flex: none;
  width: 16px;
  height: 22px;
  border-radius: 1.5px;
  transform: skewX(-27deg);
}

.mecha-stats {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mecha-stat {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
}

.mecha-stat-label {
  font-size: 13px;
  color: var(--fg-secondary);
  white-space: nowrap;
}

.mecha-stat-value {
  font-size: 13px;
  font-weight: bold;
  color: var(--fg);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mecha-empty {
  padding: 10px 8px;
  border: 1px dashed var(--line);
  border-radius: var(--radius-xs);
  font-size: 12px;
  color: var(--fg-muted);
  text-align: center;
}

.mecha-section-note {
  font-size: 11px;
  font-weight: normal;
  color: var(--fg-muted);
  white-space: nowrap;
}

.mecha-cost-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mecha-cost-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--fg-secondary);
}

.mecha-cost-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}

.mecha-cost-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 7px 4px 4px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--bg-secondary);
  min-width: 0;
}

.mecha-cost-icon {
  width: 24px;
  height: 24px;
  flex: none;
  object-fit: contain;
}

.mecha-cost-icon.placeholder {
  border-radius: var(--radius-xs);
  background: var(--bg-component);
}

.mecha-cost-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--fg-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mecha-cost-count {
  flex: none;
  font-size: 12px;
  font-weight: bold;
  color: var(--fg);
  font-variant-numeric: tabular-nums;
}

/* 动作 / 部件分段滑块 */
.mecha-tabs :deep(.tool-slider-btn) {
  padding: 4px 6px;
  font-size: 12px;
  color: var(--fg-muted);
}

.mecha-tabs :deep(.tool-slider-btn:hover) {
  color: var(--fg);
}

.mecha-tabs :deep(.tool-slider-btn.active),
.mecha-tabs :deep(.tool-slider-btn.active:hover) {
  color: #fff;
  font-weight: bold;
}

.mecha-tab-num {
  font-size: 11px;
  font-weight: normal;
  opacity: 0.8;
  font-variant-numeric: tabular-nums;
}

.mecha-part-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}

.mecha-parts-reset {
  padding: 2px 7px;
  font-size: 11px;
  line-height: 1.4;
}

.mecha-part-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 4px 7px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--bg-secondary);
  color: var(--fg-secondary);
  font-size: 12px;
  line-height: 1.4;
  text-align: left;
  transition: border-color 0.14s ease, background 0.14s ease, opacity 0.14s ease;
}

.mecha-part-item:hover {
  border-color: var(--line-hover);
  background: var(--state-hover);
  color: var(--fg);
}

.mecha-part-item.off {
  opacity: 0.45;
  background: var(--state-disabled);
}

.mecha-part-item.off .mecha-part-state {
  color: var(--fg-muted);
}

.mecha-swatch {
  width: 10px;
  height: 10px;
  flex: none;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.3);
}

.mecha-part-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mecha-part-state {
  flex: none;
  font-size: 11px;
  color: var(--fg-muted);
  white-space: nowrap;
}

.mecha-bone-sub {
  color: var(--fg-muted);
  font-weight: normal;
}

.mecha-hint {
  font-size: 11px;
  line-height: 1.6;
  color: var(--fg-muted);
}

/* ── 加载机甲蓝图（机甲蓝图文件夹） ── */
.mecha-lib-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.mecha-lib-folder {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--fg-muted);
}

.mecha-lib-btn {
  flex: none;
  padding: 2px 6px;
  font-size: 11px;
  line-height: 1.4;
}

.mecha-lib-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px 8px;
  border: 1px dashed var(--line);
  border-radius: var(--radius-xs);
  text-align: center;
}

.mecha-lib-state-title {
  font-size: 12px;
  color: var(--fg-secondary);
}

.mecha-lib-state-desc {
  font-size: 11px;
  line-height: 1.6;
  color: var(--fg-muted);
}

.mecha-lib-state-desc strong {
  font-weight: normal;
  color: var(--fg-secondary);
  word-break: break-all;
}

.mecha-lib-state-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.mecha-lib-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 8px;
  align-content: start;
  align-items: start;
}

.mecha-lib-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.mecha-lib-item:disabled {
  cursor: default;
}

.mecha-lib-item.opening {
  opacity: 0.72;
}

.mecha-lib-thumb {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 100%;
  min-height: 0;
  aspect-ratio: 216 / 280;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--bg-secondary);
  transition: border-color 0.14s ease;
}

.mecha-lib-item:not(:disabled):hover .mecha-lib-thumb {
  border-color: var(--accent);
}

.mecha-lib-thumb.corrupt {
  filter: grayscale(0.8);
  opacity: 0.6;
}

.mecha-lib-img {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.mecha-lib-thumb-text {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  max-width: 100%;
  max-height: 100%;
  padding: 0 6px;
  overflow: hidden;
  font-size: 11px;
  line-height: 1.35;
  color: var(--fg-muted);
  text-align: center;
  word-break: break-all;
}

.mecha-lib-corrupt {
  font-style: normal;
  color: var(--danger);
}

.mecha-lib-busy {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--line-strong);
  background: rgba(9, 14, 26, 0.85);
  color: var(--fg);
  font-size: 11px;
  white-space: nowrap;
  pointer-events: none;
}

.mecha-lib-name {
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--fg-secondary);
}

.mecha-lib-item:not(:disabled):hover .mecha-lib-name {
  color: var(--fg);
}

.mecha-lib-file {
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10px;
  color: var(--fg-muted);
}

.mecha-col-preview {
  padding: 0;
  overflow: hidden;
  position: relative;
}

.mecha-stage-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 360px;
  overflow: hidden;
  border-radius: calc(var(--radius-sm) - 1px);
  background: #060a14;
}

.mecha-stage {
  position: absolute;
  inset: 0;
}

.mecha-stage-top {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  z-index: 2;
  pointer-events: none;
}

.mecha-stage-chips {
  margin-left: auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  pointer-events: auto;
}

.mecha-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--line-strong);
  background: rgba(13, 22, 43, 0.78);
  color: var(--fg-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  white-space: nowrap;
  backdrop-filter: blur(6px);
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}

.mecha-chip:hover {
  border-color: var(--accent);
  background: rgba(27, 43, 78, 0.9);
  color: var(--fg);
}

.mecha-chip.on {
  border-color: rgba(94, 150, 255, 0.85);
  background: rgba(52, 92, 196, 0.62);
  color: #fff;
}

.mecha-chip.on::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #8fe3ff;
  box-shadow: 0 0 6px #6ec8ff;
}

.mecha-stage-hint {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 10px;
  text-align: center;
  font-size: 11px;
  color: rgba(188, 200, 224, 0.55);
  pointer-events: none;
  z-index: 2;
  letter-spacing: 0.04em;
}

.mecha-stage-overlay {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 20px;
  background: rgba(7, 12, 24, 0.55);
  backdrop-filter: blur(2px);
  text-align: center;
}

.mecha-stage-overlay.error {
  background: rgba(7, 12, 24, 0.78);
}

.mecha-overlay-title {
  font-size: 14px;
  font-weight: bold;
  color: var(--fg);
}

.mecha-overlay-sub {
  font-size: 12px;
  color: var(--fg-muted);
  max-width: 400px;
  word-break: break-word;
}

.mecha-spinner {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 3px solid rgba(110, 168, 255, 0.25);
  border-top-color: var(--fg-accent);
  animation: mecha-spin 0.85s linear infinite;
}

@keyframes mecha-spin {
  to {
    transform: rotate(360deg);
  }
}

/* 窄屏：预览在上、信息在下 */
@media (max-width: 960px) {
  .panels--mecha {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas:
      "center"
      "left";
  }

  .panels--mecha > .mecha-col-preview {
    order: 1;
    aspect-ratio: 3 / 4;
    min-height: 0;
  }

  .panels--mecha > .mecha-col-preview .mecha-stage-wrap {
    min-height: 0;
  }

  .panels--mecha > .mecha-col {
    order: 2;
  }
}
</style>