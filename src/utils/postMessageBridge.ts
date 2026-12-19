/**
 * 跨页蓝图投递（postMessage）
 *
 * 宿主流程：监听 message → 打开 / 嵌入本页 → 收到 ready 后发送
 * { type: 'dsp-blueprint:load', data }（文本 / ArrayBuffer / TypedArray），
 * 本页处理完回 { type: 'dsp-blueprint:result', ok, message, kind }。
 * 只处理 request-ready 与 load；load 内容为空或类型不支持时回 ok: false。
 */

/** 本页 → 宿主：页面已就绪 */
export const READY_MESSAGE_TYPE = 'dsp-blueprint:ready'
/** 宿主 → 本页：投递蓝图文 */
export const LOAD_MESSAGE_TYPE = 'dsp-blueprint:load'
/** 本页 → 宿主：投递处理结果 */
export const RESULT_MESSAGE_TYPE = 'dsp-blueprint:result'
/** 宿主 → 本页：请求重新握手（重新发送 ready） */
export const REQUEST_READY_MESSAGE_TYPE = 'dsp-blueprint:request-ready'

export interface BridgeResult {
  ok: boolean
  message: string
  /** 识别出的类型：sphere / factory / mecha；内容不合法时为空 */
  kind?: string
}

/** 宿主发来的消息 */
export type HostMessage =
  | { kind: 'ignore' }
  | { kind: 'request-ready' }
  | { kind: 'load'; data: string | ArrayBuffer }
  | { kind: 'load-error' }

/** 解析宿主消息；load 按 data（优先）或旧版 text 取内容 */
export function parseHostMessage(data: unknown): HostMessage {
  if (!data || typeof data !== 'object') return { kind: 'ignore' }
  const record = data as Record<string, unknown>

  if (record.type === REQUEST_READY_MESSAGE_TYPE) return { kind: 'request-ready' }
  if (record.type !== LOAD_MESSAGE_TYPE) return { kind: 'ignore' }

  const payload = record.data !== undefined ? record.data : record.text
  if (!payload) return { kind: 'load-error' }
  if (typeof payload === 'string') return { kind: 'load', data: payload }
  if (payload instanceof ArrayBuffer) return { kind: 'load', data: payload }
  if (ArrayBuffer.isView(payload)) {
    const bytes = new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength)
    return { kind: 'load', data: bytes.slice().buffer as ArrayBuffer }
  }
  return { kind: 'load-error' }
}

export interface StartBridgeOptions {
  onLoad: (data: string | ArrayBuffer) => BridgeResult | Promise<BridgeResult>
}

/** 往指定窗口发消息，窗口已关闭时忽略 */
function postTo(target: Window | null, message: Record<string, unknown>, targetOrigin: string) {
  try {
    target?.postMessage(message, targetOrigin)
  } catch {
    /* 忽略 */
  }
}

/**
 * 挂上 message 监听，并向宿主宣告就绪
 * @returns 解绑函数
 */
export function startBlueprintMessageBridge(options: StartBridgeOptions): () => void {
  let tail: Promise<unknown> = Promise.resolve()

  async function runLoad(data: string | ArrayBuffer): Promise<BridgeResult> {
    try {
      return await options.onLoad(data)
    } catch (error) {
      return { ok: false, message: (error as Error)?.message || String(error) }
    }
  }

  function onMessage(event: MessageEvent) {
    const incoming = parseHostMessage(event.data)
    if (incoming.kind === 'ignore') return

    const source = event.source as Window | null
    // 不透明来源（沙箱 iframe、file://）没法当 targetOrigin，只能写 *
    const targetOrigin = event.origin && event.origin !== 'null' ? event.origin : '*'

    if (incoming.kind === 'request-ready') {
      postTo(source, { type: READY_MESSAGE_TYPE }, targetOrigin)
      return
    }

    // 串行处理，避免多条蓝图同时解析、互相覆盖
    tail = tail.then(async () => {
      const result = incoming.kind === 'load-error'
        ? { ok: false, message: '蓝图内容是空的' }
        : await runLoad(incoming.data)
      postTo(source, { type: RESULT_MESSAGE_TYPE, ...result }, targetOrigin)
    })
  }

  window.addEventListener('message', onMessage)
  announceReady()

  return () => window.removeEventListener('message', onMessage)
}

/** 向 opener / 父窗口宣告就绪 */
function announceReady() {
  const message = { type: READY_MESSAGE_TYPE }
  const targets = [window.opener as Window | null, window.parent as Window | null]
  for (const target of targets) {
    if (!target || target === window) continue
    postTo(target, message, '*')
  }
}
