/** 机甲预览静态资源缓存（IndexedDB 持久化） */
import { idbGet, idbWrite } from '../utils/idb'
import type { IdbConfig } from '../utils/idb'

const DB: IdbConfig = {
  dbName: 'dyson-preview-mecha-assets',
  version: 1,
  storeName: 'assets',
  keyPath: 'key',
}

export interface MechaAssetRecord {
  /** 逻辑资源路径，同时作为主键 */
  key: string
  /** 资源地址（生产构建带内容哈希，用于判断资源是否更新） */
  url: string
  /** MIME 类型 */
  type: string
  /** 原始字节 */
  data: ArrayBuffer
  /** 字节数 */
  size: number
  /** 写入时间戳 */
  savedAt: number
}

let persistWarned = false

function warnPersist(error: unknown) {
  if (persistWarned) return
  persistWarned = true
  console.warn('[mecha] 机甲资源缓存不可用，将直接加载资源', error)
}

function isValidRecord(value: unknown): value is MechaAssetRecord {
  if (!value || typeof value !== 'object') return false
  const record = value as Partial<MechaAssetRecord>
  return (
    typeof record.key === 'string' &&
    typeof record.url === 'string' &&
    typeof record.type === 'string' &&
    typeof record.size === 'number' &&
    record.data instanceof ArrayBuffer &&
    record.data.byteLength > 0 &&
    record.size === record.data.byteLength
  )
}

async function readRecord(key: string): Promise<MechaAssetRecord | null> {
  try {
    const record = await idbGet<unknown>(DB, key)
    return isValidRecord(record) ? record : null
  } catch (error) {
    warnPersist(error)
    return null
  }
}

async function writeRecord(record: MechaAssetRecord): Promise<void> {
  try {
    await idbWrite(DB, (store) => store.put(record))
  } catch (error) {
    warnPersist(error)
  }
}

async function fetchAsset(url: string, label: string): Promise<ArrayBuffer> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`资源加载失败：${label}（${res.status}）`)
  return await res.arrayBuffer()
}

const pendingLoads = new Map<string, Promise<ArrayBuffer>>()

/**
 * 读取机甲静态资源：优先用 IndexedDB 缓存，缺失或地址变化时下载并写回。
 * url 在生产构建中带内容哈希，因此地址变化即代表资源内容更新。
 */
export function loadMechaAssetBuffer(
  key: string,
  url: string,
  type: string,
  label = key,
): Promise<ArrayBuffer> {
  const pendingKey = `${key}\n${url}`
  const existing = pendingLoads.get(pendingKey)
  if (existing) return existing

  const task = (async () => {
    const cached = await readRecord(key)
    if (cached && cached.url === url) return cached.data

    let buffer: ArrayBuffer
    try {
      buffer = await fetchAsset(url, label)
    } catch (error) {
      // 资源地址变化但当前离线时，退回旧缓存
      if (cached) return cached.data
      throw error
    }
    await writeRecord({
      key,
      url,
      type,
      data: buffer,
      size: buffer.byteLength,
      savedAt: Date.now(),
    })
    return buffer
  })()

  pendingLoads.set(pendingKey, task)
  const cleanup = () => {
    if (pendingLoads.get(pendingKey) === task) pendingLoads.delete(pendingKey)
  }
  task.then(cleanup, cleanup)
  return task
}