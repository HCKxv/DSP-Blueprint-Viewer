import { computed, markRaw, nextTick, reactive } from 'vue'
import { createDefaultMechaBlueprint, parseMecha, serializeMecha } from '../mecha/mechaParser'
import type { MechaBlueprint } from '../mecha/mechaParser'
import type { MechaAction, MechaViewer } from '../mecha/MechaViewer'
import type { MechaAssets } from '../mecha/mechaAssets'
import { saveAsBinary } from '../utils/download'
import { show } from './toast'

export { createDefaultMechaBlueprint, parseMecha }

/** 机甲预览工具的状态 */
export type MechaPartsTab = 'orig' | 'custom'

export const DEFAULT_MECHA_KEY = '__default__'
export const MAX_MECHA_BYTES = 64 * 1024 * 1024

export const mecha = reactive({
  assets: null as MechaAssets | null,
  blueprint: null as MechaBlueprint | null,
  label: '',
  sample: '',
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
let shownBlueprint: MechaBlueprint | null = null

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
  const assets = mecha.assets
  if (!bp || !assets) return false
  const base = mechaVisibilityFromBlueprint(bp, assets.model.parts.map((p) => p.partId))
  return !sameIdSet(base.parts, mecha.hiddenPartIds) || !sameIdSet(base.bones, mecha.hiddenBoneIds)
})

function syncViewerBlueprint(bp: MechaBlueprint) {
  if (!viewer || !mecha.assets || shownBlueprint === bp) return
  shownBlueprint = bp
  viewer.setBlueprint(bp)
}

function applyVisibility() {
  if (!viewer) return
  for (const p of mecha.assets?.model.parts ?? []) {
    viewer.setPartVisible(p.partId, !mecha.hiddenPartIds.has(p.partId))
  }
  for (const bone of mecha.blueprint?.bones ?? []) {
    if (bone.voxelCount > 0) viewer.setBoneVisible(bone.boneId, !mecha.hiddenBoneIds.has(bone.boneId))
  }
}

/** 挂上 / 摘掉预览实例 */
export function attachMechaViewer(instance: MechaViewer | null) {
  viewer = instance
  shownBlueprint = null
  if (!viewer || !mecha.assets) return
  viewer.setAssets(mecha.assets)
  viewer.setAction(mecha.action)
  viewer.setAutoRotate(mecha.autoRotate)
  if (mecha.blueprint) {
    syncViewerBlueprint(mecha.blueprint)
    applyVisibility()
  }
}

function commitMechaBlueprint(
  bp: MechaBlueprint,
  label: string,
  sampleKey: string,
  partIds: Iterable<number>,
) {
  const { parts, bones } = mechaVisibilityFromBlueprint(bp, partIds)
  mecha.blueprint = markRaw(bp)
  mecha.label = label
  mecha.sample = sampleKey
  mecha.hiddenPartIds = parts
  mecha.hiddenBoneIds = bones
  syncViewerBlueprint(mecha.blueprint)
  applyVisibility()
}

async function ensureAssets(): Promise<MechaAssets> {
  if (mecha.assets) return mecha.assets
  const { loadMechaAssets } = await import('../mecha/mechaAssets')
  const assets = markRaw(await loadMechaAssets())
  mecha.assets = assets
  shownBlueprint = null
  if (viewer) {
    viewer.setAssets(assets)
    viewer.setAction(mecha.action)
    viewer.setAutoRotate(mecha.autoRotate)
    if (mecha.blueprint) {
      syncViewerBlueprint(mecha.blueprint)
      applyVisibility()
    }
  }
  return assets
}

export async function initMecha() {
  mecha.assetError = ''
  try {
    await ensureAssets()
    if (!mecha.blueprint) loadDefaultMecha()
  } catch (e) {
    mecha.assetError = (e as Error).message || '资源加载失败'
  }
}

const waitFrame = async () => {
  await nextTick()
  await new Promise((r) => setTimeout(r, 16))
}

async function commitMechaBuffer(
  buffer: ArrayBuffer,
  label: string,
  sampleKey: string,
  afterParse?: () => Promise<void>,
): Promise<MechaBlueprint> {
  const bp = parseMecha(buffer)
  await afterParse?.()
  const assets = await ensureAssets()
  commitMechaBlueprint(
    bp,
    label || bp.name || '机甲蓝图',
    sampleKey,
    assets.model.parts.map((p) => p.partId),
  )
  return bp
}

/** 外部导入用：解析、加载资源并写入状态，失败时抛错 */
export async function loadMechaBlueprint(
  buffer: ArrayBuffer,
  label = '',
  sampleKey = '',
): Promise<MechaBlueprint> {
  return await commitMechaBuffer(buffer, label, sampleKey)
}

async function importMechaBuffer(buffer: ArrayBuffer, label: string, sampleKey = '') {
  mecha.loading = true
  mecha.loadingText = '正在解析机甲蓝图…'
  await waitFrame()
  try {
    await commitMechaBuffer(buffer, label, sampleKey, async () => {
      mecha.loadingText = '正在生成体素装甲…'
      await waitFrame()
    })
  } catch (e) {
    show(`加载机甲蓝图失败：\n${(e as Error).message}`)
  } finally {
    mecha.loading = false
  }
}

export function loadDefaultMecha() {
  const assets = mecha.assets
  if (!assets) return
  const bp = createDefaultMechaBlueprint(assets.armor.materials[0]?.colors)
  commitMechaBlueprint(bp, '伊卡洛斯', DEFAULT_MECHA_KEY, assets.model.parts.map((p) => p.partId))
}

export async function loadMechaFile(file: File) {
  if (!file) return
  if (file.size > MAX_MECHA_BYTES) {
    show('文件过大，无法作为机甲蓝图加载')
    return
  }
  try {
    const buffer = await file.arrayBuffer()
    await importMechaBuffer(buffer, file.name)
  } catch (e) {
    show(`读取文件失败：\n${(e as Error).message}`)
  }
}

export async function loadMechaSample(file: string) {
  try {
    const { loadSampleMecha } = await import('../mecha/mechaAssets')
    const buf = await loadSampleMecha(file)
    await importMechaBuffer(buf, `${file}.mecha`, file)
  } catch (e) {
    show(`加载示例失败：\n${(e as Error).message}`)
  }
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
  const assets = mecha.assets
  if (!bp || !assets) return
  const { parts, bones } = mechaVisibilityFromBlueprint(bp, assets.model.parts.map((p) => p.partId))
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
    const buffer = serializeMecha(bp)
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