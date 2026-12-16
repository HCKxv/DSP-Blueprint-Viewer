import { computed, nextTick, ref, watch } from 'vue'

/**
 * 顶部工具切换（标题栏滑动按钮）
 *   preview — 球体预览（球体蓝图预览）
 *   paint   — 彩绘生成（图片投影到涂色网格）
 *   factory — 工厂预览（工厂蓝图信息）
 *   mecha   — 机甲预览（机甲外观 .mecha 3D 预览）
 */
export type ToolId = 'preview' | 'paint' | 'factory' | 'mecha'

export interface ToolItem {
  id: ToolId
  /** 按钮文字 */
  label: string
  /** 顶栏标题文字，缺省与 label 相同 */
  title?: string
}

export const TOOLS: ToolItem[] = [
  { id: 'factory', label: '工厂预览', title: '蓝图预览' },
  { id: 'preview', label: '球体预览', title: '蓝图预览' },
  { id: 'paint', label: '彩绘生成' },
]

export const experimentalFeatures = new URLSearchParams(window.location.search).get('mode') === 'exp'

if (experimentalFeatures) {
  TOOLS.push(
    { id: 'mecha', label: '机甲蓝图' }
  )
}

const TOOL_KEY = 'dyson-preview-tool'

function loadTool(): ToolId {
  try {
    const raw = localStorage.getItem(TOOL_KEY)
    const found = TOOLS.find((t) => t.id === raw)
    if (found) return found.id
  } catch {
    /* localStorage 不可用（隐私模式等）时忽略 */
  }
  return 'preview'
}

const activeToolRef = ref<ToolId>(loadTool())

/** 当前工具（只读） */
export const activeTool = computed(() => activeToolRef.value)

// 落盘: 换工具就记住
watch(activeToolRef, (v) => {
  try {
    localStorage.setItem(TOOL_KEY, v)
  } catch {
    /* 同上 */
  }
})

/** 工具视图的异步组件加载器 */
const viewLoaders: Partial<Record<ToolId, () => Promise<unknown>>> = {}

/** 登记工具视图加载器 */
export function registerToolViewLoaders(loaders: Partial<Record<ToolId, () => Promise<unknown>>>) {
  Object.assign(viewLoaders, loaders)
}

/** 等浏览器完成一帧绘制（双 rAF） */
function waitForPaint(): Promise<void> {
  // 页面不可见时 rAF 不触发
  if (document.visibilityState === 'hidden') return Promise.resolve()
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}

/** 切换工具并等界面绘制出来 */
export async function switchTool(tool: ToolId): Promise<void> {
  if (activeToolRef.value === tool) return
  activeToolRef.value = tool
  // 等视图组件代码就绪
  try {
    await viewLoaders[tool]?.()
  } catch {
    /* 由异步组件自身处理 */
  }
  await nextTick()
  await waitForPaint()
}
