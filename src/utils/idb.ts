/** IndexedDB 通用封装：连接复用、请求与事务 Promise 化 */

export interface IdbConfig {
  dbName: string
  version: number
  storeName: string
  /** 对象仓库主键字段；不传则使用外置主键 */
  keyPath?: string
}

const connections = new Map<string, Promise<IDBDatabase>>()

/** 打开（或复用）数据库连接；其他页升级版本时关闭当前连接 */
export function openIdb({ dbName, version, storeName, keyPath }: IdbConfig): Promise<IDBDatabase> {
  const cacheKey = `${dbName}@${version}`
  const existing = connections.get(cacheKey)
  if (existing) return existing

  let blocked = false
  const current = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'))
      return
    }
    const request = indexedDB.open(dbName, version)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName, keyPath ? { keyPath } : undefined)
      }
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('数据库被占用'))
    }
    request.onsuccess = () => {
      const db = request.result
      if (blocked) {
        db.close()
        return
      }
      db.onversionchange = () => {
        db.close()
        if (connections.get(cacheKey) === current) connections.delete(cacheKey)
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? new Error('无法打开数据库'))
  })
  current.catch(() => {
    if (connections.get(cacheKey) === current) connections.delete(cacheKey)
  })
  connections.set(cacheKey, current)
  return current
}

/** IDBRequest → Promise */
export function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 操作失败'))
  })
}

/** 等待事务提交完成 */
export function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 事务失败'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 事务中止'))
  })
}

/** 读取单条记录 */
export async function idbGet<T>(config: IdbConfig, key: IDBValidKey): Promise<T | undefined> {
  const db = await openIdb(config)
  const request = db.transaction(config.storeName, 'readonly').objectStore(config.storeName).get(key)
  return await idbRequest(request as IDBRequest<T | undefined>)
}

/** 读取仓库内全部记录 */
export async function idbGetAll<T>(config: IdbConfig): Promise<T[]> {
  const db = await openIdb(config)
  const request = db.transaction(config.storeName, 'readonly').objectStore(config.storeName).getAll()
  return await idbRequest(request as IDBRequest<T[]>)
}

/** 清理仓库中的无效记录 */
export async function idbCleanInvalid<T>(
  config: IdbConfig,
  isValid: (value: unknown) => value is T,
): Promise<void> {
  const list = await idbGetAll<unknown>(config)
  if (list.every(isValid)) return

  const db = await openIdb(config)
  const tx = db.transaction(config.storeName, 'readwrite')
  const request = tx.objectStore(config.storeName).openCursor()
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) return
    if (!isValid(cursor.value)) cursor.delete()
    cursor.continue()
  }
  await idbTransactionDone(tx)
}

/** 在读写事务里执行操作，等待事务提交 */
export async function idbWrite(config: IdbConfig, operate: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openIdb(config)
  const tx = db.transaction(config.storeName, 'readwrite')
  operate(tx.objectStore(config.storeName))
  await idbTransactionDone(tx)
}