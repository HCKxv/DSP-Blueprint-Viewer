import { markRaw, reactive, shallowRef, toRaw, watch } from 'vue'
import { parseBlueprintString } from '../blueprint/sphere/sphereParser.js'
import { SPHERE_BLUEPRINT_PREFIX } from '../blueprint/prefixes.js'
import { extractSingleShell, extractStructure } from '../sphere/edit.js'
import { stringifyBlueprint } from '../blueprint/sphere/sphereEncoder.js'
import { computePower } from '../sphere/power/power.js'
import { fmtKW } from '../utils/energy.js'
import { computePointsAsync } from '../sphere/power/powerAsync.js'
import { buildStatsTree, type StatNode } from '../sphere/statsTree'
import { saveAsText } from '../utils/download'
import { toPlainCopy } from '../utils/clonePlain.js'
import { show } from './toast'

/** DysonSpherePreview 的命令式子集（由 PreviewPanel 注入实例） */
export interface DysonPreview {
  render(body: unknown): Promise<boolean>
  clearScene(): void
  setLayerVisible(type: 'shell' | 'cloud', id: number, visible: boolean): void
  setGridVisible(visible: boolean): void
  setRotationEnabled(enabled: boolean): void
  setRotationSpeed(speed: number): void
  setSunColor(luminosity: number): void
  setBackgroundMode(mode: 'plain' | 'star'): void
  setModel(model: 'detailed' | 'simplified'): void
  setSailDensity(density: number): void
  exportImage(scale?: number): HTMLCanvasElement | null
}

// 响应式全局状态
const store = reactive({
  // 蓝图输入与解析结果
  input: '',
  parsing: false,
  parsed: null as Record<string, any> | null,
  powerResult: null as Record<string, any> | null,
  powerText: '0 W',
  statsTree: [] as StatNode[],
  errorMessage: '',
  showRadiusInput: true,
  previewExportable: false,

  // 设置
  radius: 10000,
  luminosity: 1.0,
  isNode: true,
  isFrame: true,
  isFaces: true,
  gridVisible: true,
  rotateEnabled: true,
  speed: 0.05,
  background: 'star' as 'plain' | 'star',
  model: 'detailed' as 'detailed' | 'simplified',
  sailDensity: 8,
  menuCollapsed: true,

  showCopyShellModal: false,
  showColorReplaceModal: false,
  showGenerateBlueprintModal: false,
  showFavoritesModal: false,
})

// ─────────────────────────────────────────────────────────────
// 显示设置本地持久化（localStorage）
// ─────────────────────────────────────────────────────────────
const SETTINGS_KEY = 'dyson-preview-settings'

/** 从 localStorage 恢复显示设置 */
function loadDisplaySettings() {
  let data: Record<string, unknown>
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return
    data = JSON.parse(raw)
  } catch {
    return // 数据损坏时忽略，使用默认值
  }
  if (!data || typeof data !== 'object') return
  if (typeof data.gridVisible === 'boolean') store.gridVisible = data.gridVisible
  if (typeof data.rotateEnabled === 'boolean') store.rotateEnabled = data.rotateEnabled
  if (data.speed === 0.01 || data.speed === 0.05 || data.speed === 0.2) store.speed = data.speed
  if (data.background === 'plain' || data.background === 'star') store.background = data.background
  if (data.model === 'detailed' || data.model === 'simplified') store.model = data.model
  if (typeof data.sailDensity === 'number' && Number.isFinite(data.sailDensity)) {
    store.sailDensity = Math.max(1, Math.min(16, Math.round(data.sailDensity)))
  }
}

/** 将显示设置写入 localStorage */
function saveDisplaySettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      gridVisible: store.gridVisible,
      rotateEnabled: store.rotateEnabled,
      speed: store.speed,
      background: store.background,
      model: store.model,
      sailDensity: store.sailDensity,
    }))
  } catch {
    /* localStorage 不可用（隐私模式等）时忽略 */
  }
}

loadDisplaySettings()

// 显示设置变化时自动保存
watch(
  () => [store.gridVisible, store.rotateEnabled, store.speed, store.background, store.model, store.sailDensity] as const,
  saveDisplaySettings,
)

// ─────────────────────────────────────────────────────────────
// 3D 预览实例（由 PreviewPanel 在挂载时注入）
// ─────────────────────────────────────────────────────────────
const preview = shallowRef<DysonPreview | null>(null)

/** 渲染蓝图：渲染期间标记画布不可导出，完成后按结果更新 */
function renderPreview(parsed: Record<string, any>) {
  const instance = preview.value
  store.previewExportable = false
  if (!instance) return
  instance.render(toRaw(parsed)).then((ok) => {
    if (preview.value === instance && store.parsed === parsed) store.previewExportable = ok
  })
}

/** 注入预览实例 */
export function setPreview(instance: DysonPreview | null) {
  preview.value = instance
  store.previewExportable = false
  if (!instance) return
  // 挂载时把已保存的显示设置应用到预览实例
  instance.setGridVisible(store.gridVisible)
  instance.setRotationEnabled(store.rotateEnabled)
  instance.setRotationSpeed(store.speed)
  instance.setBackgroundMode(store.background)
  instance.setModel(store.model)
  instance.setSailDensity(store.sailDensity)

  instance.setSunColor(clampLum(store.luminosity))
  if (store.parsed) {
    // 切回「球体预览」时先把工具界面绘制出来，再重建 3D 场景：
    afterPaint(() => {
      // 这两帧内可能又切走或换了实例，此时不该再渲染
      if (preview.value !== instance || !store.parsed) return
      renderPreview(store.parsed)
    })
  }
}

/** 从当前预览画布导出画面；预览未初始化或无法导出时返回 null */
export function capturePreview(scale = 1): HTMLCanvasElement | null {
  return preview.value?.exportImage(scale) ?? null
}

// ─────────────────────────────────────────────────────────────
// 工具
// ─────────────────────────────────────────────────────────────
function clampLum(v: number): number {
  if (Number.isNaN(v) || v <= 0) return 0.1
  if (v > 10) return 10
  return v
}

function clampRadius(v: number): number {
  if (Number.isNaN(v) || v < 4000) return 4000
  return v
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

/** 等界面真正绘制出一帧后再执行回调 */
function afterPaint(callback: () => void): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => callback())
  })
}

/** 弹「另存为」对话框把蓝图文本存成 .txt */
export async function saveBlueprintText(text: string, baseName: string): Promise<string> {
  const saved = await saveAsText(text, {
    suggestedName: `${baseName}.txt`,
    startIn: 'downloads',
    types: [{ description: '蓝图文件', accept: { 'text/plain': ['.txt'] } }],
  })
  if (saved.error) throw new Error(saved.error)
  if (saved.canceled) return ''
  return saved.handle ? `已保存到 ${saved.handle.name}` : '已下载蓝图'
}

// ─────────────────────────────────────────────────────────────
// 动作
// ─────────────────────────────────────────────────────────────

/** 刷新发电量显示（光度 / 节点 / 框架 / 壳面变化时调用） */
export function refreshPower() {
  if (!store.powerResult) return
  store.powerText = fmtKW(
    computePower(
      store.powerResult,
      clampLum(store.luminosity),
      store.isNode,
      store.isFrame,
      store.isFaces,
    ),
  )
}

/** 构建信息面板节点树 */
function buildTree(parsed: Record<string, any>, powerResult: Record<string, any> | null) {
  store.statsTree = buildStatsTree(parsed, powerResult, {
    onExportShell: (orbitId) => extractShellLayer(orbitId, 'copy'),
    onPreviewShell: (orbitId) => extractShellLayer(orbitId, 'preview'),
    onExportStructure: (type) => extractStructureBlueprint(type, 'copy'),
    onPreviewStructure: (type) => extractStructureBlueprint(type, 'preview'),
    onCopyBlueprint: copyBlueprint,
    onCopyToMultiLayer: openCopyShellModal,
    onLayerVisible: setLayerVisible,
    onChangeColor: openColorReplaceModal,
  })
}

/** 计算结构与细胞点数并更新 */
async function updatePoints() {
  const parsed = store.parsed
  if (!parsed) return

  store.powerText = '计算中...'
  let powerResult: Record<string, any> | null
  try {
    powerResult = await computePointsAsync(toRaw(parsed), clampRadius(store.radius), { key: 'preview' })
  } catch (error) {
    if ((error as Error).name === 'AbortError' || parsed !== store.parsed) return
    store.powerText = '计算失败'
    store.powerResult = null
    show(`发电量计算失败：\n${(error as Error).message}`)
    return
  }
  if (parsed !== store.parsed) return   // 期间换了蓝图: 这次结果作废

  store.powerResult = powerResult
  if (powerResult) {
    refreshPower()
  } else {
    store.powerText = '0 W'   // 没有壳数据（例如只有戴森云）
  }
  buildTree(parsed, powerResult)
}

/** 解析并预览输入框中的蓝图字符串 */
export async function parseBlueprint() {
  const text = store.input.trim()
  if (!text) return

  show('解析蓝图中...', 10000)
  store.parsing = true
  store.errorMessage = ''
  store.parsed = null
  store.previewExportable = false
  store.powerResult = null
  store.powerText = '0 W'
  store.statsTree = []
  closeBlueprintModals()

  preview.value?.clearScene()
  await nextFrame() // 等待下一帧，确保禁用样式已应用

  try {
    const parsed = await parseBlueprintString(text)

    store.showRadiusInput = parsed.typeId === 1
    buildTree(parsed, null)
    // markRaw：蓝图数据不需要深层响应式（面板由 statsTree / powerResult 驱动）。
    // 若交给 Vue 代理，编码 / 提取时库内 { ...node } 式展开会把嵌套代理写回数据，
    // 之后 structuredClone 就会抛「#<Object> could not be cloned」
    store.parsed = markRaw(parsed)
    updatePoints()
    renderPreview(parsed)

    show('成功解析蓝图')
  } catch (error) {
    store.errorMessage = (error as Error).message
    show(`解析蓝图失败：\n${(error as Error).message}`)
  } finally {
    store.parsing = false
  }
}

/** 重置：清空已解析的蓝图 */
export function resetBlueprint() {
  store.parsed = null
  store.previewExportable = false
  store.powerResult = null
  store.powerText = '0 W'
  store.statsTree = []
  store.errorMessage = ''
  store.showRadiusInput = true
  store.parsing = false
  closeBlueprintModals()
  preview.value?.clearScene()
  show('已清空蓝图')
}

/** 单层壳半径变化：重新计算结构与细胞点数（随半径变化） */
export async function onRadiusChange() {
  store.radius = clampRadius(store.radius)
  if (store.parsed?.typeId !== 1) return
  await updatePoints()
}

/** 光度系数变化：更新恒星颜色并刷新发电量 */
export function onLuminosityChange() {
  const val = clampLum(store.luminosity)
  store.luminosity = val
  preview.value?.setSunColor(val)
  refreshPower()
}

/** 壳层 / 云轨道显示开关 */
export function setLayerVisible(type: 'shell' | 'cloud', id: number, visible: boolean) {
  preview.value?.setLayerVisible(type, id, visible)
}

/** 提取结果的处理方式：复制到剪贴板 / 写回输入框并重新解析预览 */
type ExtractOutput = 'copy' | 'preview'

/** 处理提取出的蓝图文本 */
async function applyExtractedText(text: string, output: ExtractOutput, copiedMessage: string) {
  if (output === 'preview') {
    store.input = text
    parseBlueprint()
    return
  }
  await navigator.clipboard.writeText(text)
  show(copiedMessage)
}

/** 提取多层壳中的某个壳层 */
async function extractShellLayer(orbitId: number, output: ExtractOutput) {
  const parsed = store.parsed
  if (!parsed) {
    show('当前没有已解析的蓝图')
    return
  }
  try {
    const single = extractSingleShell(toRaw(parsed), orbitId)
    const text = await stringifyBlueprint(toPlainCopy(single))
    await applyExtractedText(text, output, `已提取壳层 ${orbitId} 为单层壳蓝图，并复制到剪贴板`)
  } catch (error) {
    show(`提取壳层失败：\n${(error as Error).message}`)
  }
}

/** 提取戴森壳或云 */
async function extractStructureBlueprint(type: 'shell' | 'cloud', output: ExtractOutput) {
  const parsed = store.parsed
  if (!parsed) {
    show('当前没有已解析的蓝图')
    return
  }
  try {
    const single = extractStructure(toRaw(parsed), type)
    const text = await stringifyBlueprint(toPlainCopy(single))
    await applyExtractedText(text, output, `已提取为${type === 'shell' ? '戴森壳' : '戴森云'}蓝图，并复制到剪贴板`)
  } catch (error) {
    show(`提取蓝图失败：\n${(error as Error).message}`)
  }
}

/** 打开生成多层弹窗 */
function openCopyShellModal() {
  const parsed = store.parsed
  if (!parsed) {
    show('当前没有已解析的蓝图')
    return
  }
  if (parsed.typeId !== 1) {
    show('仅单层壳蓝图支持复制到多层')
    return
  }
  store.showCopyShellModal = true
}

/** 关闭生成多层弹窗 */
function closeCopyShellModal() {
  store.showCopyShellModal = false
}

/** 打开颜色替换弹窗 */
function openColorReplaceModal() {
  store.showColorReplaceModal = true
}

/** 关闭颜色替换弹窗 */
export function closeColorReplaceModal() {
  store.showColorReplaceModal = false
}

/** 打开生成蓝图弹窗 */
export function openGenerateBlueprintModal() {
  store.showGenerateBlueprintModal = true
}

/** 关闭生成蓝图弹窗 */
export function closeGenerateBlueprintModal() {
  store.showGenerateBlueprintModal = false
}

/** 打开收藏弹窗 */
export function openFavoritesModal() {
  store.showFavoritesModal = true
}

/** 关闭收藏弹窗 */
export function closeFavoritesModal() {
  store.showFavoritesModal = false
}

/** 关闭所有依赖当前蓝图的弹窗 */
function closeBlueprintModals() {
  store.showCopyShellModal = false
  store.showColorReplaceModal = false
  store.showGenerateBlueprintModal = false
  store.showFavoritesModal = false
}

/** 将当前已解析的蓝图对象重新编码为蓝图文本；没有已解析蓝图时返回 null */
export async function encodeParsedBlueprint(): Promise<string | null> {
  const parsed = store.parsed
  if (!parsed) return null
  return stringifyBlueprint(toPlainCopy(toRaw(parsed)))
}

/** 导出蓝图文件 */
export async function exportBlueprint() {
  if (!store.parsed) {
    show('当前没有已解析的蓝图')
    return
  }
  try {
    const text = await encodeParsedBlueprint()
    if (!text) return
    const saved = await saveBlueprintText(text, '戴森球')
    if (saved) show(saved)   // 取消保存不提示
  } catch (error) {
    show(`导出蓝图失败：\n${(error as Error).message}`)
  }
}

/** 复制蓝图到剪贴板 */
export async function copyBlueprint() {
  if (!store.parsed) {
    show('当前没有已解析的蓝图')
    return
  }
  try {
    const text = await encodeParsedBlueprint()
    if (!text) return
    await navigator.clipboard.writeText(text)
    show('已复制蓝图到剪贴板')
  } catch (error) {
    show(`复制蓝图失败：\n${(error as Error).message}`)
  }
}

/** 刻度显示开关 */
export function setGridVisible(visible: boolean) {
  store.gridVisible = visible
  preview.value?.setGridVisible(visible)
}

/** 旋转开关 */
export function setRotationEnabled(enabled: boolean) {
  store.rotateEnabled = enabled
  preview.value?.setRotationEnabled(enabled)
}

/** 转速 */
export function setRotationSpeed(speed: number) {
  store.speed = speed
  preview.value?.setRotationSpeed(speed)
}

/** 背景切换（纯色 / 星空） */
export function setBackground(mode: 'plain' | 'star') {
  store.background = mode
  preview.value?.setBackgroundMode(mode)
}

/** 模型精度切换 */
export function setModel(model: 'detailed' | 'simplified') {
  store.model = model
  preview.value?.setModel(model)
  if (store.parsed) renderPreview(store.parsed)
}

/** 太阳帆密度倍率 */
export function setSailDensity(density: number) {
  store.sailDensity = Math.max(1, Math.min(16, Math.round(density)))
  preview.value?.setSailDensity(store.sailDensity)
}

/** 处理拖放得到的蓝图文本/文件内容，校验后自动解析 */
export function handleBlueprintText(text: string) {
  const trimmed = (text || '').trim()
  if (!trimmed) {
    show('内容为空')
    return
  }
  if (!trimmed.startsWith(SPHERE_BLUEPRINT_PREFIX)) {
    show('内容不是有效的球体蓝图')
    return
  }

  store.input = trimmed
  parseBlueprint()
}

export { store }
