import { computed, markRaw, nextTick, reactive } from 'vue'
import { createDefaultMechaBlueprint, parseMecha, serializeMecha } from '../mecha/mechaParser'
import type { MechaBlueprint } from '../mecha/mechaParser'
import type { MechaAction, MechaViewer } from '../mecha/MechaViewer'
import {
  MECHA_ARMOR,
  MECHA_PART_IDS,
  loadBlueprintVoxelTextures,
  loadMechaAssets,
  loadSampleMecha,
} from '../mecha/mechaAssets'
import type { MechaAssets } from '../mecha/mechaAssets'
import { displayMechaName } from '../mecha/mechaStats'
import { saveAsBinary } from '../utils/download'
import { show } from './toast'
import {
  MECHA_HISTORY_LIMIT,
  clearMechaHistoryRecords,
  deleteMechaHistoryRecords,
  mechaContentId,
  readMechaHistoryRecords,
  writeMechaHistoryChanges,
} from '../mecha/mechaHistory'
import type { MechaHistoryRecord } from '../mecha/mechaHistory'

export { createDefaultMechaBlueprint, parseMecha }
export { MECHA_HISTORY_LIMIT }

/** 机甲预览工具的状态 */
export type MechaPartsTab = 'orig' | 'custom'

export interface MechaHistoryItem {
  id: string
  /** 加载时的文件名 */
  name: string
  /** 机甲名（历史记录标题） */
  mechaName: string
  size: number
  loadedAt: number
}

export const DEFAULT_MECHA_KEY = '__default__'
export const MAX_MECHA_BYTES = 64 * 1024 * 1024

export const mecha = reactive({
  assets: null as MechaAssets | null,
  blueprint: null as MechaBlueprint | null,
  label: '',
  sample: '',
  historyId: '',
  history: [] as MechaHistoryItem[],
  hiddenPartIds: new Set<number>(),
  hiddenBoneIds: new Set<number>(),
  action: 'default' as MechaAction,
  partsTab: 'orig' as MechaPartsTab,
  autoRotate: false,
  loading: false,
  loadingText: '',
  assetError: '',
})

/** 3D 预览实例 */
let viewer: MechaViewer | null = null
/** 当前预览器已渲染的蓝图 */
let renderedBlueprint: MechaBlueprint | null = null
/** 当前蓝图的原始 .mecha 二进制；保存时优先原样写出 */
let activeRawBuffer: ArrayBuffer | null = null

export function mechaVisibilityFromBlueprint(bp: MechaBlueprint, partIds: Iterable<number>) {
  const parts = new Set<number>()
  for (const id of partIds) {
    if (((bp.partHideMask >> BigInt(id)) & 1n) !== 0n) parts.add(id)
  }
  const bones = new Set<number>()
  for (const b of bp.bones) {
    if (b.hide) bones.add(b.boneId)
  }
  return { parts, bones }
}

function sameIdSet(a: Set<number>, b: Set<number>) {
  if (a.size !== b.size) return false
  for (const id of a) if (!b.has(id)) return false
  return true
}

export const canRestoreMechaVisibility = computed(() => {
  const bp = mecha.blueprint
  if (!bp) return false
  const base = mechaVisibilityFromBlueprint(bp, MECHA_PART_IDS)
  return !sameIdSet(base.parts, mecha.hiddenPartIds) || !sameIdSet(base.bones, mecha.hiddenBoneIds)
})

function applyVisibility() {
  if (!viewer) return
  for (const partId of MECHA_PART_IDS) {
    viewer.setPartVisible(partId, !mecha.hiddenPartIds.has(partId))
  }
  for (const bone of mecha.blueprint?.bones ?? []) {
    if (bone.voxelCount > 0) viewer.setBoneVisible(bone.boneId, !mecha.hiddenBoneIds.has(bone.boneId))
  }
}

// ── 加载历史（IndexedDB 持久化） ──

const historyBuffers = new Map<string, ArrayBuffer>()
let historyLoaded = false
let historyLoadPromise: Promise<void> | null = null
let historyQueue: Promise<void> = Promise.resolve()
let historyPersistWarned = false

function historyItemOf(
  record: Pick<MechaHistoryRecord, 'id' | 'name' | 'mechaName' | 'size' | 'loadedAt'>,
): MechaHistoryItem {
  return {
    id: record.id,
    name: record.name,
    mechaName: record.mechaName.trim() || record.name || '机甲蓝图',
    size: record.size,
    loadedAt: record.loadedAt,
  }
}

function sameBuffer(a: ArrayBuffer, b: ArrayBuffer): boolean {
  if (a === b) return true
  if (a.byteLength !== b.byteLength) return false
  const va = new Uint8Array(a)
  const vb = new Uint8Array(b)
  for (let i = 0; i < va.length; i++) {
    if (va[i] !== vb[i]) return false
  }
  return true
}

function warnHistoryPersist(error: unknown) {
  console.warn('[mecha] 机甲蓝图历史记录持久化失败', error)
  if (historyPersistWarned) return
  historyPersistWarned = true
  show('历史记录保存失败，仅本次浏览有效')
}

function ensureMechaHistoryLoaded(): Promise<void> {
  if (historyLoaded) return Promise.resolve()
  if (!historyLoadPromise) {
    historyLoadPromise = (async () => {
      try {
        const records = await readMechaHistoryRecords()
        const kept = records.slice(0, MECHA_HISTORY_LIMIT)
        const overflow = records.slice(MECHA_HISTORY_LIMIT).map((record) => record.id)
        if (overflow.length) void deleteMechaHistoryRecords(overflow).catch(() => {})
        historyBuffers.clear()
        for (const record of kept) historyBuffers.set(record.id, record.buffer)
        mecha.history = kept.map(historyItemOf)
      } catch (error) {
        console.warn('[mecha] 读取机甲蓝图历史记录失败', error)
      } finally {
        historyLoaded = true
        historyLoadPromise = null
      }
    })()
  }
  return historyLoadPromise
}

function enqueueHistory<T>(task: () => Promise<T>): Promise<T> {
  const run = historyQueue.then(task, task)
  historyQueue = run.then(() => undefined, () => undefined)
  return run
}

function recordMechaHistory(buffer: ArrayBuffer, name: string, mechaName: string): Promise<void> {
  return enqueueHistory(async () => {
    await ensureMechaHistoryLoaded()
    let id = await mechaContentId(buffer)
    const existing = historyBuffers.get(id)
    if (existing && !sameBuffer(existing, buffer)) {
      const base = id
      let suffix = Date.now().toString(36)
      while (historyBuffers.has(`${base}-${suffix}`)) suffix += 'x'
      id = `${base}-${suffix}`
    }
    const record: MechaHistoryRecord = {
      id,
      name: name || '机甲蓝图',
      mechaName: mechaName || '机甲蓝图',
      size: buffer.byteLength,
      loadedAt: Date.now(),
      buffer,
    }
    const previous = mecha.history
    const next = [historyItemOf(record), ...previous.filter((item) => item.id !== id)]
      .slice(0, MECHA_HISTORY_LIMIT)
    const nextIds = new Set(next.map((item) => item.id))
    const droppedIds = previous
      .map((item) => item.id)
      .filter((itemId) => !nextIds.has(itemId))
    try {
      await writeMechaHistoryChanges([record], droppedIds)
    } catch (error) {
      warnHistoryPersist(error)
    }
    historyBuffers.set(id, buffer)
    for (const droppedId of droppedIds) historyBuffers.delete(droppedId)
    mecha.history = next
  })
}

function touchMechaHistory(id: string): Promise<void> {
  return enqueueHistory(async () => {
    await ensureMechaHistoryLoaded()
    const item = mecha.history.find((entry) => entry.id === id)
    const buffer = historyBuffers.get(id)
    if (!item || !buffer) return
    const record: MechaHistoryRecord = {
      ...item,
      loadedAt: Date.now(),
      buffer,
    }
    const next = [historyItemOf(record), ...mecha.history.filter((entry) => entry.id !== id)]
    try {
      await writeMechaHistoryChanges([record])
    } catch (error) {
      warnHistoryPersist(error)
    }
    mecha.history = next
  })
}

/** 从加载卡片的历史记录中移除一项 */
export function removeMechaHistoryItem(id: string) {
  void enqueueHistory(async () => {
    await ensureMechaHistoryLoaded()
    if (!mecha.history.some((item) => item.id === id) && !historyBuffers.has(id)) return
    mecha.history = mecha.history.filter((item) => item.id !== id)
    historyBuffers.delete(id)
    if (mecha.historyId === id) mecha.historyId = ''
    try {
      await deleteMechaHistoryRecords([id])
    } catch (error) {
      warnHistoryPersist(error)
    }
  })
}

/** 清空全部加载历史 */
export function clearMechaHistory() {
  void enqueueHistory(async () => {
    await ensureMechaHistoryLoaded()
    if (mecha.history.length === 0 && historyBuffers.size === 0) return
    mecha.history = []
    historyBuffers.clear()
    if (mecha.historyId) mecha.historyId = ''
    try {
      await clearMechaHistoryRecords()
      show('历史记录已清空')
    } catch (error) {
      warnHistoryPersist(error)
    }
  })
}

/** 挂上 / 摘掉预览实例 */
export function attachMechaViewer(instance: MechaViewer | null) {
  viewer = instance
  renderedBlueprint = null
  if (!viewer) return
  viewer.setAction(mecha.action)
  viewer.setAutoRotate(mecha.autoRotate)
}

/** 加载基础 3D 资源，并确保当前预览器已完成初始化 */
async function ensureAssets(): Promise<MechaAssets> {
  if (mecha.assets) {
    viewer?.setAssets(mecha.assets)
    return mecha.assets
  }
  mecha.loadingText = '正在加载 3D 资源…'
  const assets = markRaw(await loadMechaAssets())
  mecha.assets = assets
  viewer?.setAssets(assets)
  return assets
}

/** 3D 预览统一渲染流程 */
async function renderBlueprintToViewer(): Promise<void> {
  const bp = mecha.blueprint
  const target = viewer
  if (!bp || !target || renderedBlueprint === bp) return
  renderedBlueprint = bp
  mecha.assetError = ''
  try {
    await ensureAssets()
    if (mecha.blueprint !== bp || viewer !== target) return

    mecha.loadingText = '正在加载机甲材质…'
    await loadBlueprintVoxelTextures(bp)
    if (mecha.blueprint !== bp || viewer !== target) return

    mecha.loadingText = '正在组装机甲…'
    await waitFrame()
    if (mecha.blueprint !== bp || viewer !== target) return
    target.setBlueprint(bp)
    applyVisibility()
  } catch (e) {
    if (mecha.blueprint !== bp || viewer !== target) return
    renderedBlueprint = null
    mecha.assetError = (e as Error)?.message || '资源加载失败'
  }
}

function commitMechaBlueprint(
  bp: MechaBlueprint,
  label: string,
  sampleKey: string,
  partIds: Iterable<number>,
  historyId = '',
  rawBuffer: ArrayBuffer | null = null,
) {
  const { parts, bones } = mechaVisibilityFromBlueprint(bp, partIds)
  mecha.blueprint = markRaw(bp)
  mecha.label = label
  mecha.sample = sampleKey
  mecha.historyId = historyId
  activeRawBuffer = rawBuffer
  mecha.hiddenPartIds = parts
  mecha.hiddenBoneIds = bones
}

function commitDefaultMecha() {
  const bp = createDefaultMechaBlueprint(MECHA_ARMOR.materials[0]?.colors)
  commitMechaBlueprint(bp, '伊卡洛斯', DEFAULT_MECHA_KEY, MECHA_PART_IDS)
}

const waitFrame = async () => {
  await nextTick()
  await new Promise((r) => setTimeout(r, 16))
}

let activeLoadingTasks = 0
/** 带加载态的异步任务 */
async function withLoading<T>(task: () => Promise<T>): Promise<T> {
  activeLoadingTasks++
  mecha.loading = true
  try {
    return await task()
  } finally {
    activeLoadingTasks--
    mecha.loading = activeLoadingTasks > 0
  }
}

/** 3D 预览重试 */
export async function retryMechaPreview() {
  if (!viewer) return
  if (!mecha.blueprint) {
    await loadDefaultMecha()
    return
  }
  mecha.assetError = ''
  await withLoading(() => renderBlueprintToViewer())
}

export async function initMecha() {
  void ensureMechaHistoryLoaded()
  await retryMechaPreview()
}

interface CommitMechaOptions {
  historyId?: string
  saveHistory?: boolean
}

async function commitMechaBuffer(
  buffer: ArrayBuffer,
  label: string,
  sampleKey: string,
  options: CommitMechaOptions = {},
): Promise<MechaBlueprint> {
  return await withLoading(async () => {
    mecha.loadingText = '正在解析机甲蓝图…'
    await waitFrame()
    const bp = parseMecha(buffer)
    const finalLabel = label || bp.name || '机甲蓝图'
    const mechaName = displayMechaName(bp)
    // 先提交蓝图：左侧数据只依赖蓝图与内置 model/armor，不等待 3D 资源
    commitMechaBlueprint(bp, finalLabel, sampleKey, MECHA_PART_IDS, options.historyId ?? '', buffer)
    if (options.saveHistory) void recordMechaHistory(buffer, finalLabel, mechaName)
    await renderBlueprintToViewer()
    return bp
  })
}

/** 外部导入用：解析并写入蓝图；3D 资源加载失败时保留蓝图数据并记录资源错误 */
export async function loadMechaBlueprint(
  buffer: ArrayBuffer,
  label = '',
  sampleKey = '',
): Promise<MechaBlueprint> {
  return await commitMechaBuffer(buffer, label, sampleKey, { saveHistory: true })
}

async function importMechaBuffer(
  buffer: ArrayBuffer,
  label: string,
  sampleKey = '',
  options: CommitMechaOptions = {},
): Promise<boolean> {
  if (mecha.loading) return false
  try {
    await commitMechaBuffer(buffer, label, sampleKey, options)
    return true
  } catch (e) {
    show(`加载机甲蓝图失败：\n${(e as Error).message}`)
    return false
  }
}

export async function loadDefaultMecha() {
  mecha.assetError = ''
  await withLoading(async () => {
    commitDefaultMecha()
    await renderBlueprintToViewer()
  })
}

export async function loadMechaFile(file: File) {
  if (!file) return
  if (file.size > MAX_MECHA_BYTES) {
    show('文件过大，无法作为机甲蓝图加载')
    return
  }
  try {
    const buffer = await file.arrayBuffer()
    await importMechaBuffer(buffer, file.name, '', { saveHistory: true })
  } catch (e) {
    show(`读取文件失败：\n${(e as Error).message}`)
  }
}

export async function loadMechaSample(file: string) {
  try {
    const buf = await loadSampleMecha(file)
    await importMechaBuffer(buf, `${file}.mecha`, file)
  } catch (e) {
    show(`加载示例失败：\n${(e as Error).message}`)
  }
}

/** 从加载卡片的历史记录中重新加载一份蓝图 */
export async function loadMechaHistoryItem(id: string) {
  if (mecha.loading) return
  await ensureMechaHistoryLoaded()
  const entry = mecha.history.find((item) => item.id === id)
  const buffer = historyBuffers.get(id)
  if (!entry || !buffer) {
    show('该历史记录已失效')
    return
  }
  const ok = await importMechaBuffer(buffer, entry.name, '', { historyId: id })
  if (ok) void touchMechaHistory(id)
}

export function toggleMechaPart(partId: number) {
  const next = new Set(mecha.hiddenPartIds)
  if (next.has(partId)) next.delete(partId)
  else next.add(partId)
  mecha.hiddenPartIds = next
  viewer?.setPartVisible(partId, !next.has(partId))
}

export function toggleMechaBone(boneId: number) {
  const next = new Set(mecha.hiddenBoneIds)
  if (next.has(boneId)) next.delete(boneId)
  else next.add(boneId)
  mecha.hiddenBoneIds = next
  viewer?.setBoneVisible(boneId, !next.has(boneId))
}

export function restoreMechaVisibility() {
  const bp = mecha.blueprint
  if (!bp) return
  const { parts, bones } = mechaVisibilityFromBlueprint(bp, MECHA_PART_IDS)
  mecha.hiddenPartIds = parts
  mecha.hiddenBoneIds = bones
  applyVisibility()
}

export function setMechaAction(action: MechaAction) {
  mecha.action = action
  viewer?.setAction(action)
}

export async function saveMechaBlueprint() {
  const bp = mecha.blueprint
  if (!bp) return
  try {
    // 有原始 .mecha 数据时原样保存；没有来源文件（如默认外观）时才回退到编码器
    const buffer = activeRawBuffer ?? serializeMecha(bp)
    const base = (mecha.label || bp.name || '伊卡洛斯').replace(/\.mecha$/i, '').trim() || '伊卡洛斯'
    const saved = await saveAsBinary(buffer, {
      suggestedName: `${base}.mecha`,
      startIn: 'documents',
      types: [{ description: '机甲蓝图', accept: { 'application/octet-stream': ['.mecha'] } }],
    })
    if (saved.error) throw new Error(saved.error)
    if (saved.canceled) return
    show(saved.handle ? `已保存到 ${saved.handle.name}` : '已下载机甲蓝图')
  } catch (e) {
    show(`保存失败：\n${(e as Error).message}`)
  }
}

export function toggleMechaAutoRotate() {
  mecha.autoRotate = !mecha.autoRotate
  viewer?.setAutoRotate(mecha.autoRotate)
}

export function resetMechaView() {
  viewer?.resetView()
}

export function setMechaPartsTab(tab: MechaPartsTab) {
  mecha.partsTab = tab
}