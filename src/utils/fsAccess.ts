/**
 * File System Access API 的目录句柄公共封装：目录选择、读取授权、遍历条目，
 * 以及把目录句柄存进 IndexedDB。
 */
import { idbGet, idbWrite } from './idb'
import type { IdbConfig } from './idb'

export type PermissionHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>
}

export type DirectoryPicker = (options?: {
  id?: string
  mode?: 'read' | 'readwrite'
  startIn?: FileSystemHandle | string
}) => Promise<FileSystemDirectoryHandle>

export const UNSUPPORTED_MESSAGE = '当前浏览器不支持访问本地文件夹，请使用 Chrome 或 Edge 桌面版打开本页面'

export function getDirectoryPicker(): DirectoryPicker | null {
  const picker = (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker
  return typeof picker === 'function' ? (picker as DirectoryPicker) : null
}

export async function queryReadPermission(handle: FileSystemDirectoryHandle): Promise<PermissionState> {
  const query = (handle as PermissionHandle).queryPermission
  if (typeof query !== 'function') return 'granted'
  try {
    return await query.call(handle, { mode: 'read' })
  } catch {
    return 'prompt'
  }
}

/** 请求授权：必须在用户手势里调用；没有手势时浏览器会拒绝，返回 denied 让界面出「授权访问」按钮 */
export async function requestReadPermission(handle: FileSystemDirectoryHandle): Promise<PermissionState> {
  const request = (handle as PermissionHandle).requestPermission
  if (typeof request !== 'function') return 'granted'
  try {
    return await request.call(handle, { mode: 'read' })
  } catch {
    return 'denied'
  }
}

export function describeDirectoryError(error: unknown, folderName: string): string {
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

export async function listChildren(dir: FileSystemDirectoryHandle): Promise<FileSystemHandle[]> {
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

const HANDLE_DB: IdbConfig = {
  dbName: 'dsp-blueprint-viewer',
  version: 1,
  storeName: 'file-handles',
}

/** 取回上次保存的目录句柄；没有或读不了返回 null */
export async function loadStoredDirectoryHandle(key: string): Promise<FileSystemDirectoryHandle | null> {
  try {
    return (await idbGet<FileSystemDirectoryHandle>(HANDLE_DB, key)) ?? null
  } catch {
    return null
  }
}

/** 保存目录句柄；存不了（隐私模式等）只影响下次打开，不影响本次使用 */
export async function storeDirectoryHandle(key: string, handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    await idbWrite(HANDLE_DB, (store) => store.put(handle, key))
  } catch {
    /* 持久化失败不提示：本次仍用内存里的句柄 */
  }
}