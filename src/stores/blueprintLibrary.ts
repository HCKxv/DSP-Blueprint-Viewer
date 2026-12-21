/**
 * 工厂工具 · 蓝图库弹窗
 *
 * 通过浏览器的目录句柄授权（File System Access API）读取游戏蓝图目录：
 *   - 目录（蓝图集）与 .txt 文件（蓝图）列成缩略图；
 *   - 根目录句柄存进 IndexedDB，下次按 O 打开直接取回；
 *   - 浏览器不提供父级句柄，向上返回靠自己的路径栈（根 → 当前）。
 */
import { computed, markRaw, reactive, ref, shallowRef, watch } from 'vue'
import { parseBlueprintHeader } from '../blueprint/factory/factoryParser.js'
import { parseBookHeader } from '../blueprint/factory/bookHeader.js'
import { activeFactoryModal, closeFactoryModal, loadBlueprintText, setLibraryFolderHandle } from './factory'
import { show } from './toast'
import { idbGet, idbWrite } from '../utils/idb'
import type { IdbConfig } from '../utils/idb'

/** 蓝图库弹窗状态 */
export type LibraryPhase =
  /** 还没选过蓝图文件夹 */
  | 'empty'
  /** 正在检查已保存的文件夹授权 */
  | 'probing'
  /** 有句柄，但还没拿到读取授权 */
  | 'need-permission'
  /** 浏览器不支持 showDirectoryPicker */
  | 'unsupported'
  /** 正在读取当前目录 */
  | 'loading'
  /** 列表已就绪 */
  | 'ready'
  /** 读取目录失败 */
  | 'error'

/** 缩略图用得到的蓝图头部字段（蓝图集取 `_intro_` 里的图标） */
export interface LibraryHeader {
  layout: number
  icons: number[]
  shortDesc: string
}

/** 蓝图库里的一个条目：蓝图（.txt）或蓝图集（子目录） */
export interface LibraryEntry {
  kind: 'blueprint' | 'folder'
  /** 文件 / 文件夹名（末级） */
  name: string
  /** 目录 / 文件句柄（markRaw 过：Vue 代理后调它的方法会 Illegal invocation） */
  handle: FileSystemDirectoryHandle | FileSystemFileHandle
  /** 缩略图信息是否已读完（读取失败也算读完） */
  loaded: boolean
  /** 缩略图头部；读取失败 / 没有 `_intro_` 时为 null */
  header: LibraryHeader | null
  /** 蓝图文件损坏或不是工厂蓝图 */
  corrupt: boolean
}

/** 弹窗的界面状态 */
export const library = reactive({
  phase: 'probing' as LibraryPhase,
  /** 状态说明 / 错误文案 */
  message: '',
  /** 正在等文件夹选择框或授权框返回 */
  choosing: false,
  /** 正在读取全文准备打开的蓝图文件名；null = 空闲 */
  opening: null as string | null,
  /** 单击选中的条目（`kind:name`） */
  selected: '',
})

/** 蓝图库弹窗是否打开（和「打开蓝图」共用 activeFactoryModal 开关，互斥） */
export const libraryOpen = computed(() => activeFactoryModal.value === 'library')

/** 路径栈：根目录 → 当前目录 */
export const libraryPath = shallowRef<FileSystemDirectoryHandle[]>([])

/** 当前目录里的条目（蓝图集在前、蓝图在后） */
export const libraryEntries = ref<LibraryEntry[]>([])

/** 路径栏要显示的文件夹名链 */
export const libraryPathNames = computed(() => libraryPath.value.map((handle) => handle.name))

/** 能不能返回上一级：已经在根目录就不行（浏览器拿不到根的父级） */
export const canLibraryGoUp = computed(() => libraryPath.value.length > 1)

/** 给 v-for / 选中态用的稳定 key */
export function libraryEntryKey(entry: LibraryEntry): string {
  return `${entry.kind}:${entry.name}`
}

// ─────────────────────────────────────────────────────────────
// 状态与计数
// ─────────────────────────────────────────────────────────────

/** 根目录句柄（不响应式；句柄换没换看 phase / entries） */
let rootHandle: FileSystemDirectoryHandle | null = null

/** 每次切目录 / 关窗 / 重选 / 重新授权都自增；异步结果回来时对不上就丢弃 */
let loadSeq = 0

/** 只读开头 32KB：头部以第一个 `"` 结束 */
const HEADER_SLICE_BYTES = 32768

/** 同时读多少个文件的头部 */
const READ_CONCURRENCY = 8

function invalidateLoad(): number {
  return ++loadSeq
}

/** 这一轮异步工作是否还属于当前打开的弹窗 / 当前目录 */
function isCurrent(token: number): boolean {
  return token === loadSeq && libraryOpen.value
}

// ─────────────────────────────────────────────────────────────
// 句柄持久化（IndexedDB）
// ─────────────────────────────────────────────────────────────

const LIBRARY_DB: IdbConfig = {
  dbName: 'dsp-blueprint-viewer',
  version: 1,
  storeName: 'file-handles',
}
const ROOT_KEY = 'blueprint-library-root'

async function loadStoredRoot(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return (await idbGet<FileSystemDirectoryHandle>(LIBRARY_DB, ROOT_KEY)) ?? null
  } catch {
    return null
  }
}

/** 把根目录句柄存进 IndexedDB；存不了（隐私模式等）只影响下次打开，不影响本次使用 */
async function storeRoot(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    await idbWrite(LIBRARY_DB, (store) => store.put(handle, ROOT_KEY))
  } catch {
    /* 持久化失败不提示：本次仍用内存里的句柄 */
  }
}

/** 换根目录句柄并同步给工厂 */
function applyRootHandle(handle: FileSystemDirectoryHandle | null): void {
  rootHandle = handle ? markRaw(handle) : null
  setLibraryFolderHandle(rootHandle)
}

// 启动时取回上次的蓝图文件夹并同步给工厂
void loadStoredRoot().then((stored) => {
  if (stored && !rootHandle) applyRootHandle(stored)
})

// ─────────────────────────────────────────────────────────────
// 权限
// ─────────────────────────────────────────────────────────────

type ReadMode = { mode: 'read' }
type PermissionHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor: ReadMode) => Promise<PermissionState>
  requestPermission?: (descriptor: ReadMode) => Promise<PermissionState>
}

async function queryReadPermission(handle: FileSystemDirectoryHandle): Promise<PermissionState> {
  const query = (handle as PermissionHandle).queryPermission
  if (typeof query !== 'function') return 'granted'
  try {
    return await query.call(handle, { mode: 'read' })
  } catch {
    return 'prompt'
  }
}

/** 请求授权：必须在用户手势里调用；没有手势时浏览器会拒绝，返回 denied 让界面出「授权访问」按钮 */
async function requestReadPermission(handle: FileSystemDirectoryHandle): Promise<PermissionState> {
  const request = (handle as PermissionHandle).requestPermission
  if (typeof request !== 'function') return 'granted'
  try {
    return await request.call(handle, { mode: 'read' })
  } catch {
    return 'denied'
  }
}

// ─────────────────────────────────────────────────────────────
// 目录选择
// ─────────────────────────────────────────────────────────────

type DirectoryPicker = (options?: {
  id?: string
  mode?: 'read' | 'readwrite'
  startIn?: FileSystemHandle | string
}) => Promise<FileSystemDirectoryHandle>

function getDirectoryPicker(): DirectoryPicker | null {
  const picker = (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker
  return typeof picker === 'function' ? (picker as DirectoryPicker) : null
}

const UNSUPPORTED_MESSAGE = '当前浏览器不支持访问本地文件夹，请使用 Chrome 或 Edge 桌面版打开本页面'

// ─────────────────────────────────────────────────────────────
// 弹窗生命周期
// ─────────────────────────────────────────────────────────────

// 弹窗开关变化时统一处理蓝图库的初始化和清理：
// 打开 = 重置选中并探测已保存的文件夹句柄；关闭 = 作废还在路上的异步结果
watch(
  libraryOpen,
  (open) => {
    if (open) {
      library.selected = ''
      void probeSavedRoot()
      return
    }
    library.opening = null
    invalidateLoad()
  },
  { flush: 'sync' },
)

/** 打开弹窗时：取回句柄 → 检查 / 请求授权 → 读当前目录 */
async function probeSavedRoot(): Promise<void> {
  const token = invalidateLoad()
  library.choosing = false
  library.message = ''
  if (!getDirectoryPicker()) {
    library.phase = 'unsupported'
    library.message = UNSUPPORTED_MESSAGE
    return
  }
  if (!rootHandle) {
    library.phase = 'probing'
    const stored = await loadStoredRoot()
    if (!isCurrent(token)) return
    applyRootHandle(stored)
  }
  if (!rootHandle) {
    library.phase = 'empty'
    libraryPath.value = []
    libraryEntries.value = []
    return
  }
  if (libraryPath.value.length === 0) libraryPath.value = [rootHandle]

  const permission = await queryReadPermission(rootHandle)
  if (!isCurrent(token)) return
  if (permission === 'granted') {
    await loadDirectory(token)
    return
  }
  // 授权过期：尽量借按 O 这次用户手势直接弹浏览器授权框；弹不出来就出「授权访问」按钮
  const requested = await requestReadPermission(rootHandle)
  if (!isCurrent(token)) return
  if (requested === 'granted') {
    await loadDirectory(token)
    return
  }
  library.phase = 'need-permission'
  library.message = `需要访问文件夹「${rootHandle.name}」的授权`
}

/** 「授权访问」按钮：重新向浏览器请求读取授权 */
export async function authorizeLibraryFolder(): Promise<void> {
  if (library.choosing || library.opening) return
  const handle = rootHandle
  if (!handle) {
    library.phase = 'empty'
    return
  }
  const token = invalidateLoad()
  library.choosing = true
  const permission = await requestReadPermission(handle)
  library.choosing = false
  if (!isCurrent(token)) return
  if (permission !== 'granted') {
    library.phase = 'need-permission'
    library.message = '没有获得访问授权，可以再试一次，或重新选择文件夹'
    return
  }
  if (libraryPath.value.length === 0) libraryPath.value = [handle]
  await loadDirectory(token)
}

/** 用户点「选择蓝图文件夹」/「重新选择句柄」：弹目录选择框（必须在用户手势里） */
export async function pickLibraryFolder(): Promise<void> {
  if (library.choosing || library.opening) return
  const picker = getDirectoryPicker()
  if (!picker) {
    library.phase = 'unsupported'
    library.message = UNSUPPORTED_MESSAGE
    return
  }
  // 记下弹选择框前的轮次：弹框期间弹窗被关掉 / 重开的话，选完的结果不能再改当前界面
  const startedAt = loadSeq
  library.choosing = true
  let picked: FileSystemDirectoryHandle
  try {
    picked = await picker({ id: 'dsp-blueprint-library', mode: 'read', startIn: 'documents' })
  } catch (error) {
    library.choosing = false
    if ((error as Error)?.name === 'AbortError') return // 用户取消：保持原状态
    show(`选择文件夹失败：${(error as Error)?.message || error}`)
    return
  } finally {
    library.choosing = false
  }
  if (!picked) return
  if (startedAt !== loadSeq) return
  const token = invalidateLoad()
  applyRootHandle(picked)
  libraryPath.value = [picked]
  libraryEntries.value = []
  library.selected = ''
  library.message = ''
  void storeRoot(rootHandle)
  if (!isCurrent(token)) return
  await loadDirectory(token)
}

/** 读取当前目录失败后的「重试」 */
export async function reloadLibrary(): Promise<void> {
  if (!libraryOpen.value || library.choosing || library.opening) return
  const handle = rootHandle
  if (!handle) return
  const token = invalidateLoad()
  const permission = await queryReadPermission(handle)
  if (!isCurrent(token)) return
  if (permission !== 'granted') {
    library.phase = 'need-permission'
    library.message = `需要访问文件夹「${handle.name}」的授权`
    return
  }
  await loadDirectory(token)
}

// ─────────────────────────────────────────────────────────────
// 目录导航
// ─────────────────────────────────────────────────────────────

/** 返回上一级：根目录时什么也不做 */
export function libraryGoUp(): void {
  if (library.opening || library.choosing) return
  if (libraryPath.value.length <= 1) return
  const token = invalidateLoad()
  libraryPath.value = libraryPath.value.slice(0, -1)
  void loadDirectory(token)
}

/** 点路径栏里的目录：跳到那一层（index 是 libraryPath 里的下标）；点当前目录（最后一项）即重新读取刷新 */
export function libraryJumpTo(index: number): void {
  if (library.opening || library.choosing) return
  const path = libraryPath.value
  if (index < 0 || index >= path.length) return
  const token = invalidateLoad()
  libraryPath.value = path.slice(0, index + 1)
  void loadDirectory(token)
}

/** 进入一个蓝图集（双击目录 / 键盘回车） */
export function libraryEnterFolder(entry: LibraryEntry): void {
  if (entry.kind !== 'folder') return
  if (library.opening || library.choosing) return
  const token = invalidateLoad()
  libraryPath.value = [...libraryPath.value, entry.handle as FileSystemDirectoryHandle]
  void loadDirectory(token)
}

/** 单击选中一个条目（只是高亮，不打开） */
export function librarySelect(entry: LibraryEntry): void {
  if (library.opening) return
  library.selected = libraryEntryKey(entry)
}

/** 双击 / 回车打开一个条目：蓝图集进入目录，蓝图读全文后在预览中打开 */
export async function libraryOpenEntry(entry: LibraryEntry): Promise<void> {
  if (library.opening || library.choosing) return
  if (entry.kind === 'folder') {
    libraryEnterFolder(entry)
    return
  }
  const token = loadSeq
  library.opening = entry.name
  let text: string
  try {
    const file = await (entry.handle as FileSystemFileHandle).getFile()
    text = await file.text()
  } catch (error) {
    if (token === loadSeq && libraryOpen.value) {
      library.opening = null
      show(`读取蓝图失败：${(error as Error)?.message || error}`)
    }
    return
  }
  if (token !== loadSeq || !libraryOpen.value) return
  const res = await loadBlueprintText(text, entry.handle as FileSystemFileHandle, '')
  if (token !== loadSeq || !libraryOpen.value) return
  library.opening = null
  if (!res.ok) {
    show(`加载蓝图失败：\n${res.message}`)
    return
  }
  show(res.message)
  closeFactoryModal('library')
}

// ─────────────────────────────────────────────────────────────
// 读当前目录
// ─────────────────────────────────────────────────────────────

/** 蓝图库的排序与游戏一致 */
function gameNameKey(name: string): string {
  let key = ''
  for (let i = 0; i < name.length; i += 1) {
    const ch = name[i]
    const upper = ch.toUpperCase()
    // 只接受 1:1 的大写映射（ß → SS 这类展开在 NTFS 里按原字符比较）
    key += upper.length === 1 ? upper : ch
  }
  return key
}

function compareName(a: { name: string }, b: { name: string }): number {
  const ka = gameNameKey(a.name)
  const kb = gameNameKey(b.name)
  return ka < kb ? -1 : ka > kb ? 1 : 0
}

function describeDirectoryError(error: unknown, folderName: string): string {
  const name = (error as Error)?.name
  if (name === 'NotFoundError') return `找不到文件夹「${folderName}」，它可能已被移动或删除`
  if (name === 'NotAllowedError' || name === 'SecurityError') return `没有读取文件夹「${folderName}」的权限`
  return `读取文件夹「${folderName}」失败：${(error as Error)?.message || error}`
}

/** 遍历目录条目（TS 自带的 DOM 类型还没收 values / entries 这两个异步迭代方法） */
type IterableDirectoryHandle = FileSystemDirectoryHandle & {
  values?: () => AsyncIterableIterator<FileSystemHandle>
  entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>
}

async function listChildren(dir: FileSystemDirectoryHandle): Promise<FileSystemHandle[]> {
  const handle = dir as IterableDirectoryHandle
  const children: FileSystemHandle[] = []
  if (typeof handle.values === 'function') {
    for await (const child of handle.values()) children.push(child)
  } else if (typeof handle.entries === 'function') {
    for await (const [, child] of handle.entries()) children.push(child)
  } else {
    throw new Error('当前浏览器不支持遍历文件夹')
  }
  return children
}

async function loadDirectory(token: number): Promise<void> {
  const dir = libraryPath.value[libraryPath.value.length - 1]
  if (!dir) return
  library.phase = 'loading'
  library.message = ''
  library.selected = ''
  libraryEntries.value = []

  let children: FileSystemHandle[]
  try {
    children = await listChildren(dir)
  } catch (error) {
    if (!isCurrent(token)) return
    library.phase = 'error'
    library.message = describeDirectoryError(error, dir.name)
    return
  }
  if (!isCurrent(token)) return

  // 先是全部子目录（蓝图集），再是 *.txt（蓝图）；同组按名字排
  const folders = children
    .filter((child): child is FileSystemDirectoryHandle => child.kind === 'directory')
    .sort(compareName)
  const files = children
    .filter((child): child is FileSystemFileHandle => child.kind === 'file' && /\.txt$/i.test(child.name))
    .sort(compareName)

  libraryEntries.value = [
    ...folders.map((handle): LibraryEntry => ({
      kind: 'folder',
      name: handle.name,
      handle: markRaw(handle),
      loaded: false,
      header: null,
      corrupt: false,
    })),
    ...files.map((handle): LibraryEntry => ({
      kind: 'blueprint',
      name: handle.name,
      handle: markRaw(handle),
      loaded: false,
      header: null,
      corrupt: false,
    })),
  ]
  library.phase = 'ready'

  // 缩略图头部并发读取；拿 reactive 代理来改字段，界面才会跟着更新
  const list = libraryEntries.value
  await mapLimit(list, READ_CONCURRENCY, async (entry) => {
    if (!isCurrent(token)) return
    if (entry.kind === 'folder') await readFolderHeader(entry)
    else await readBlueprintHeader(entry)
    if (!isCurrent(token)) return
    entry.loaded = true
  })
}

/** 读蓝图文件的头部（只读开头 32KB） */
async function readBlueprintHeader(entry: LibraryEntry): Promise<void> {
  try {
    const file = await (entry.handle as FileSystemFileHandle).getFile()
    const head = await file.slice(0, HEADER_SLICE_BYTES).text()
    const header = parseBlueprintHeader(head)
    const icons = Array.isArray(header?.icons) ? header.icons.slice(0, 5).map((id: unknown) => Number(id) || 0) : []
    entry.header = {
      layout: Number(header?.layout) || 0,
      icons: [0, 1, 2, 3, 4].map((i) => icons[i] || 0),
      shortDesc: typeof header?.shortDesc === 'string' ? header.shortDesc : '',
    }
    entry.corrupt = false
  } catch {
    entry.header = null
    entry.corrupt = true
  }
}

/** 读蓝图集的 `_intro_`（没有或读不了就只显示文件夹本身，不算损坏） */
async function readFolderHeader(entry: LibraryEntry): Promise<void> {
  try {
    const dir = entry.handle as FileSystemDirectoryHandle
    const intro = await dir.getFileHandle('_intro_')
    const text = await (await intro.getFile()).text()
    const book = parseBookHeader(text)
    if (!book) {
      entry.header = null
      return
    }
    entry.header = {
      layout: book.layout,
      icons: book.icons.slice(0, 5),
      shortDesc: book.desc,
    }
  } catch {
    entry.header = null
  }
}

/** 并发执行 worker，同时最多 limit 个（顺序不保证） */
async function mapLimit<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  if (!items.length) return
  let next = 0
  const run = async (): Promise<void> => {
    for (;;) {
      const index = next++
      if (index >= items.length) return
      await worker(items[index])
    }
  }
  const lanes = Math.min(limit, items.length)
  await Promise.all(Array.from({ length: lanes }, () => run()))
}