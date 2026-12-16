/** 蓝图统一导入入口 */
import { switchTool } from './tool'
import { show } from './toast'
import {
  FACTORY_BLUEPRINT_PREFIX,
  SPHERE_BLUEPRINT_PREFIX,
} from '../blueprint/prefixes.js'

/** 蓝图种类 */
export type BlueprintKind = 'sphere' | 'factory' | 'mecha'

/** 蓝图的开头标记 */
const PREFIXES: ReadonlyArray<{ prefix: string, kind: BlueprintKind }> = [
  { prefix: SPHERE_BLUEPRINT_PREFIX, kind: 'sphere' },
  { prefix: FACTORY_BLUEPRINT_PREFIX, kind: 'factory' },
]

/** 按开头标记判断文本蓝图种类；不是蓝图文本时返回 null */
function detectBlueprintKind(text: string): BlueprintKind | null {
  const value = (text || '').trim()
  const matched = PREFIXES.find(({ prefix }) => value.startsWith(prefix))
  return matched ? matched.kind : null
}

export interface ImportResult {
  ok: boolean
  message: string
  /** 识别出的蓝图种类；内容不合法时为空 */
  kind?: BlueprintKind
}

async function applyMechaBlueprint(buffer: ArrayBuffer, label: string): Promise<ImportResult> {
  try {
    const { loadMechaBlueprint, MAX_MECHA_BYTES } = await import('./mecha')
    if (buffer.byteLength > MAX_MECHA_BYTES) throw new Error('文件过大，无法作为机甲蓝图加载')
    await switchTool('mecha')
    await loadMechaBlueprint(buffer, label)
    show('已加载机甲蓝图')
    return { ok: true, message: '已加载机甲蓝图', kind: 'mecha' }
  } catch (e) {
    const message = (e as Error)?.message || String(e)
    show(`加载机甲蓝图失败：\n${message}`)
    return { ok: false, message }
  }
}

/**
 * 导入蓝图；文本按开头标记判断种类，ArrayBuffer 作为 .mecha 机甲蓝图解析
 * @param raw 蓝图原文（`DYBP:` / `BLUEPRINT:` 开头）或机甲外观二进制
 * @param label 来源文件名（机甲蓝图显示名 / 工厂蓝图保存时的默认文件名）
 */
export async function applyBlueprint(raw: string | ArrayBuffer, label = ''): Promise<ImportResult> {
  if (raw instanceof ArrayBuffer) return await applyMechaBlueprint(raw, label)

  const text = (raw || '').trim()
  if (!text) {
    const message = '蓝图内容是空的'
    show(`加载蓝图失败：\n${message}`)
    return { ok: false, message }
  }

  const type = detectBlueprintKind(text)
  if (!type) {
    const message = '内容不是有效的蓝图代码'
    show(`加载蓝图失败：\n${message}`)
    return { ok: false, message }
  }

  if (type === 'factory') {
    await switchTool('factory')
    const { loadBlueprintText } = await import('./factory')
    const res = await loadBlueprintText(text, null, label)
    show(res.ok ? res.message : `加载蓝图失败：\n${res.message}`)
    return { ok: res.ok, message: res.message, kind: type }
  }

  await switchTool('preview')
  const { parseBlueprint, store } = await import('./preview')
  store.input = text
  // 球体预览的「解析中 / 成功 / 失败」提示由 parseBlueprint 自己弹出
  await parseBlueprint()
  return store.errorMessage
    ? { ok: false, message: store.errorMessage, kind: type }
    : { ok: true, message: '成功解析蓝图', kind: type }
}
