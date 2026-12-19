// URL 参数（?src= / 旧版 ?txt=）加载器

const DEFAULT_WHITELIST = [
  'raw.githubusercontent.com/HCKxv/',
  'raw.githubusercontent.com/DSPBluePrints/',
]

/** 默认下载超时时间（毫秒） */
export const DEFAULT_URL_LOAD_TIMEOUT_MS = 20_000

export interface UrlLoadCallbacks {
  onLoadStart?: () => void
  onLoaded?: (data: string | ArrayBuffer, label?: string) => void
  onError?: (e: Error) => void
  /** 下载超时时间（毫秒）；传 0 表示不限制 */
  timeoutMs?: number
}

/** 把毫秒数格式化成提示文案里的时长 */
function formatTimeout(ms: number): string {
  return ms % 1000 === 0 ? `${ms / 1000} 秒` : `${ms} 毫秒`
}

/** 带超时的下载：超时同时覆盖建立连接与读取响应体，返回响应体二进制；timeoutMs 为 0 表示不限制 */
async function fetchBufferWithTimeout(url: string, timeoutMs: number): Promise<ArrayBuffer> {
  const controller = new AbortController()
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
  }

  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.arrayBuffer()
  } catch (e) {
    if (timedOut) throw new Error(`下载超时（${formatTimeout(timeoutMs)}）`)
    throw e
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** 去掉地址栏上的 ?src= / ?txt= 参数（保留其他参数与 hash） */
export function clearUrlLoadParams(): boolean {
  const url = new URL(window.location.href)
  let changed = false
  for (const name of ['src', 'txt']) {
    if (url.searchParams.has(name)) {
      url.searchParams.delete(name)
      changed = true
    }
  }
  if (!changed) return false
  try {
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    return true
  } catch {
    /* 特殊环境下 replaceState 不可用时忽略 */
    return false
  }
}

function fileNameFromUrl(url: URL): string {
  const segment = url.pathname.split('/').filter(Boolean).pop()
  if (!segment) return ''
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** 按文件头判断是否为 .mecha 二进制（varint 长度 + "DSPMechaAppearance"） */
function isMechaBuffer(buffer: ArrayBuffer): boolean {
  const sigLength = 1 + 18
  if (buffer.byteLength < sigLength) return false
  const bytes = new Uint8Array(buffer, 0, sigLength)
  if (bytes[0] !== 0x12) return false
  return new TextDecoder().decode(bytes.subarray(1)) === 'DSPMechaAppearance'
}

const ensureSlash = (s: string): string => s.endsWith('/') ? s : `${s}/`

function isUrlAllowed(url: URL, list: string[] = DEFAULT_WHITELIST): boolean {
  const dirPath = ensureSlash(url.hostname + url.pathname)
  return list.some(
    (prefix) => dirPath.startsWith(ensureSlash(prefix))
  )
}

export async function loadBlueprintFromUrl({
  onLoadStart,
  onLoaded,
  onError,
  timeoutMs = DEFAULT_URL_LOAD_TIMEOUT_MS,
}: UrlLoadCallbacks): Promise<boolean> {
  const params = new URLSearchParams(window.location.search)

  try {
    const source = params.get('src') || params.get('txt')
    if (!source) return false

    onLoadStart?.()
    const resolved = new URL(source, window.location.href)
    // const isSameOrigin = resolved.origin === window.location.origin
    // if (!isSameOrigin && !isUrlAllowed(resolved)) {
    //   throw new Error('未知的蓝图链接')
    // }

    const buffer = await fetchBufferWithTimeout(resolved.href, timeoutMs)

    const fileName = fileNameFromUrl(resolved)
    if (isMechaBuffer(buffer)) {
      onLoaded?.(buffer, fileName)
    } else {
      onLoaded?.(new TextDecoder().decode(buffer), fileName)
    }
    return true
  } catch (e) {
    onError?.(e as Error)
    return false
  } finally {
    clearUrlLoadParams()
  }
}
