import { reactive } from 'vue'
import { blueprintTypeName } from '../blueprint/sphere/sphereUtils.js'
import { idbCleanInvalid, idbGetAll, idbWrite, type IdbConfig } from '../utils/idb'

/** 一条收藏记录: 蓝图文本 + 列表缩略图 + 名字 + 收藏时间 + 蓝图类型 */
interface PreviewFavoriteRecord {
  id: string
  name: string
  createdAt: number
  /** 最近打开时间戳 */
  lastOpenedAt?: number
  /** 重新编码后的蓝图文本 */
  code: string
  /** 从预览画布导出的缩略图；3D 构建失败时为 null */
  thumbnail: Blob | null
  typeId: number
}

export interface PreviewFavoriteItem {
  id: string
  name: string
  createdAt: number
  /** 列表缩略图地址；无缩略图时为空串 */
  thumbUrl: string
  /** 蓝图类型 */
  typeName: string
}

export interface PreviewFavoriteResult {
  ok: boolean
  message: string
}

export const PREVIEW_FAVORITE_LIMIT = 20

const FAVORITE_DB: IdbConfig = {
  dbName: 'dsp-blueprint-favorites',
  version: 1,
  storeName: 'favorites',
  keyPath: 'id',
}

export const previewFavorites = reactive({
  loaded: false,
  loading: false,
  error: '',
  /** 按收藏时间倒序 */
  items: [] as PreviewFavoriteItem[],
  /** 正在删除的收藏 id；空 = 空闲 */
  busyId: '',
})

/** 原始记录（含蓝图文本与缩略图 Blob；不进响应式） */
const recordMap = new Map<string, PreviewFavoriteRecord>()

function isValidRecord(value: unknown): value is PreviewFavoriteRecord {
  if (!value || typeof value !== 'object') return false
  const record = value as Partial<PreviewFavoriteRecord>
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.createdAt === 'number' &&
    (record.lastOpenedAt === undefined || typeof record.lastOpenedAt === 'number') &&
    typeof record.code === 'string' &&
    record.code.length > 0 &&
    (record.thumbnail === null || record.thumbnail instanceof Blob) &&
    typeof record.typeId === 'number'
  )
}

function sortTime(record: Pick<PreviewFavoriteRecord, 'createdAt' | 'lastOpenedAt'>): number {
  return record.lastOpenedAt ?? record.createdAt
}

function itemOf(record: PreviewFavoriteRecord): PreviewFavoriteItem {
  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    thumbUrl: record.thumbnail ? URL.createObjectURL(record.thumbnail) : '',
    typeName: blueprintTypeName(record.typeId),
  }
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

let loadPromise: Promise<void> | null = null

/** 读取全部收藏（成功一次后不再重复读） */
export function loadPreviewFavorites(): Promise<void> {
  if (previewFavorites.loaded) return Promise.resolve()
  if (!loadPromise) {
    previewFavorites.loading = true
    loadPromise = (async () => {
      try {
        const list = await idbGetAll<unknown>(FAVORITE_DB)
        const records = list.filter(isValidRecord)
        if (records.length < list.length) {
          void idbCleanInvalid(FAVORITE_DB, isValidRecord).catch((error) => console.warn('清理无效收藏失败', error))
        }
        records.sort((a, b) => sortTime(b) - sortTime(a))
        const items: PreviewFavoriteItem[] = []
        for (const record of records) {
          recordMap.set(record.id, record)
          items.push(itemOf(record))
        }
        previewFavorites.items = items
        previewFavorites.loaded = true
        previewFavorites.error = ''
      } catch (error) {
        previewFavorites.error = `读取收藏记录失败：${(error as Error)?.message || error}`
      } finally {
        previewFavorites.loading = false
        loadPromise = null
      }
    })()
  }
  return loadPromise
}

/** 收藏当前蓝图；名字必填，code 为重新编码后的蓝图文本 */
export async function savePreviewFavorite(
  rawName: string,
  thumbnail: Blob | null,
  typeId: number,
  code: string,
): Promise<PreviewFavoriteResult> {
  const name = rawName.trim()
  if (!name) return { ok: false, message: '请输入收藏名称' }
  if (!typeId) return { ok: false, message: '请先解析并预览蓝图' }
  if (!code) return { ok: false, message: '蓝图编码为空' }

  await loadPreviewFavorites()
  if (!previewFavorites.loaded) {
    return { ok: false, message: previewFavorites.error || '读取收藏记录失败' }
  }
  if (previewFavorites.items.length >= PREVIEW_FAVORITE_LIMIT) {
    return { ok: false, message: `最多收藏 ${PREVIEW_FAVORITE_LIMIT} 个，请先删除不需要的收藏` }
  }

  const record: PreviewFavoriteRecord = {
    id: createId(),
    name,
    createdAt: Date.now(),
    code,
    thumbnail,
    typeId,
  }
  try {
    await idbWrite(FAVORITE_DB, (store) => { store.put(record) })
  } catch (error) {
    return { ok: false, message: `收藏失败：${(error as Error)?.message || error}` }
  }

  recordMap.set(record.id, record)
  previewFavorites.items.unshift(itemOf(record))
  previewFavorites.loaded = true
  previewFavorites.error = ''
  return { ok: true, message: `已收藏「${name}」` }
}

/** 读取一条收藏的蓝图文本 */
export function getPreviewFavoriteCode(id: string): string | null {
  return recordMap.get(id)?.code ?? null
}

/** 记录最近打开时间并置顶 */
export async function touchPreviewFavorite(id: string): Promise<void> {
  const record = recordMap.get(id)
  if (!record) return
  record.lastOpenedAt = Date.now()
  const index = previewFavorites.items.findIndex((item) => item.id === id)
  if (index > 0) previewFavorites.items.unshift(...previewFavorites.items.splice(index, 1))
  try {
    await idbWrite(FAVORITE_DB, (store) => { store.put(record) })
  } catch (error) {
    console.warn('保存收藏最近打开时间失败', error)
  }
}

/** 删除一条收藏 */
export async function removePreviewFavorite(id: string): Promise<PreviewFavoriteResult> {
  const record = recordMap.get(id)
  if (!record) return { ok: false, message: '这条收藏已不存在' }
  if (previewFavorites.busyId) return { ok: false, message: '正在删除其他收藏，请稍候' }

  previewFavorites.busyId = id
  try {
    await idbWrite(FAVORITE_DB, (store) => { store.delete(id) })
  } catch (error) {
    return { ok: false, message: `删除收藏失败：${(error as Error)?.message || error}` }
  } finally {
    previewFavorites.busyId = ''
  }

  recordMap.delete(id)
  const index = previewFavorites.items.findIndex((item) => item.id === id)
  if (index >= 0) {
    const [item] = previewFavorites.items.splice(index, 1)
    if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl)
  }
  return { ok: true, message: `已删除收藏「${record.name}」` }
}