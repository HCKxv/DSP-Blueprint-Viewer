/** 机甲蓝图加载历史（IndexedDB 持久化） */
import { idbCleanInvalid, idbGetAll, idbWrite } from '../utils/idb'
import type { IdbConfig } from '../utils/idb'

export const MECHA_HISTORY_LIMIT = 10

const DB: IdbConfig = {
  dbName: 'dyson-preview-mecha-history',
  version: 1,
  storeName: 'records',
  keyPath: 'id',
}

export interface MechaHistoryRecord {
  /** 内容哈希，同时作为主键 */
  id: string
  /** 加载时的文件名（用于当前文件行显示） */
  name: string
  /** 机甲名（用于历史记录标题显示） */
  mechaName: string
  /** 文件字节数 */
  size: number
  /** 最近一次加载时间戳 */
  loadedAt: number
  /** 原始 .mecha 文件内容 */
  buffer: ArrayBuffer
}

function isValidRecord(value: unknown): value is MechaHistoryRecord {
  if (!value || typeof value !== 'object') return false
  const record = value as Partial<MechaHistoryRecord>
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.mechaName === 'string' &&
    typeof record.size === 'number' &&
    typeof record.loadedAt === 'number' &&
    record.buffer instanceof ArrayBuffer
  )
}

/** 读取全部历史记录（按最近加载时间倒序） */
export async function readMechaHistoryRecords(): Promise<MechaHistoryRecord[]> {
  const list = await idbGetAll<unknown>(DB)
  const records = list.filter(isValidRecord)
  if (records.length < list.length) {
    void idbCleanInvalid(DB, isValidRecord).catch((error) => console.warn('清理无效机甲历史记录失败', error))
  }
  return records.sort((a, b) => b.loadedAt - a.loadedAt)
}

/** 写入新记录并删除被挤出的旧记录 */
export async function writeMechaHistoryChanges(
  records: MechaHistoryRecord[],
  removeIds: string[] = [],
): Promise<void> {
  if (records.length === 0 && removeIds.length === 0) return
  await idbWrite(DB, (store) => {
    for (const id of removeIds) store.delete(id)
    for (const record of records) store.put(record)
  })
}

/** 删除指定历史记录 */
export function deleteMechaHistoryRecords(ids: string[]): Promise<void> {
  return writeMechaHistoryChanges([], ids)
}

/** 清空全部历史记录 */
export async function clearMechaHistoryRecords(): Promise<void> {
  await idbWrite(DB, (store) => store.clear())
}

/** 计算蓝图内容标识：优先 SHA-256，不支持时退回双 FNV-1a */
export async function mechaContentId(buffer: ArrayBuffer): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (subtle?.digest) {
    try {
      const digest = await subtle.digest('SHA-256', buffer)
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
    } catch {
      /* 非安全上下文等情况下走下面的回退 */
    }
  }
  const bytes = new Uint8Array(buffer)
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    h1 = Math.imul(h1 ^ b, 0x01000193)
    h2 = Math.imul(h2 ^ b, 0x85ebca6b)
  }
  return `f-${bytes.length.toString(16)}-${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}`
}