/**
 * statsTree — 左侧蓝图信息面板的数据树构建
 *
 * 节点类型:
 *   { kind:'stat',    label, value: string[], toggle{...}, button{...} }
 *   { kind:'section', title, count, children: StatNode[] }
 */
import { blueprintTypeName, quaternionToOrbitParams, gridTypeName, countPaintedCells } from '../blueprint/sphere/sphereUtils.js'
import { ticksTime } from '../blueprint/utils.js'

/** 信息卡片标题行右侧按钮 */
export interface StatNodeAction {
  label: string
  title?: string
  onClick: () => void
}

/** 信息卡片标题行左侧开关 */
export interface StatNodeToggle {
  checked: boolean
  onChange: (checked: boolean) => void
}

export interface StatNode {
  kind: 'stat' | 'section'
  label?: string
  value?: string[]
  title?: string
  count?: number
  children?: StatNode[]
  button?: StatNodeAction
  contextMenuActions?: StatNodeAction[]
  toggle?: StatNodeToggle
}

/** 可选回调 */
export interface BuildStatsTreeHandlers {
  onExportShell?: (orbitId: number) => void
  onPreviewShell?: (orbitId: number) => void
  onExportStructure?: (type:'shell'|'cloud') => void
  onPreviewStructure?: (type:'shell'|'cloud') => void
  onCopyBlueprint?: () => void
  onCopyToMultiLayer?: () => void
  onLayerVisible?: (type: 'shell' | 'cloud', id: number, checked: boolean) => void
  onChangeColor?: () => void
}

/** 轨道 */
interface OrbitLike {
  id: number
  radius: number
  x: number
  y: number
  z: number
  w: number
}

interface HSVColorLike {
  h: number
  s: number
  v: number
  a?: number
}

function countComponents(list: unknown[] | null | undefined): number {
  return list ? list.filter(Boolean).length : 0
}

// 轨道参数行（半径/倾角/升交点）
function fmtOrbitLine(orbit: OrbitLike): string {
  const op = quaternionToOrbitParams(orbit)
  return '半径 ' + orbit.radius.toFixed(0) + ' / 倾角 ' + op.inclination.toFixed(1) + '° / 升交点 ' + op.ascendingNode.toFixed(1) + '°'
}

// 可见性行
function fmtVisibilityLine(ed: boolean, gv: boolean): string {
  return '编辑器' + (ed ? '显示' : '不显示') + ' / 游戏内' + (gv ? '显示' : '不显示')
}

// 云轨道颜色行（HSV 值均为 0-1）
function fmtHSVLine(color: HSVColorLike): string {
  return 'H ' + Math.round(color.h * 360)
    + ' / S ' + Math.round(color.s * 100)
    + ' / V ' + Math.round(color.v * 100)
}

// 壳层统计内容（单层壳/多层壳共用）
function fmtShellLines(shData: any, layerData: any): string[] {
  const nodeCnt = countComponents(shData?.nodes)
  const frameCnt = countComponents(shData?.frames)
  const faceCnt = countComponents(shData?.faces)
  const paintCnt = countPaintedCells(shData?.fillGrid?.colors)
  const structPts = (layerData?.nodeSpMax || 0) + (layerData?.frameSpMax || 0)
  const cellPts = layerData?.cpMax || 0
  return [
    '节点 ' + nodeCnt + ' / 框架 ' + frameCnt + ' / 壳面 ' + faceCnt,
    ... layerData ? ['结构点数 ' + structPts + ' / 细胞点数 ' + cellPts]
                  : [],
    ... paintCnt ? ['网格涂色：' + (gridTypeName(shData.fillGrid.gridType) + ' / ' + paintCnt)]
                 : [],
  ]
}

/**
 * 构建信息面板节点树
 * @param parsed - 解析结果
 * @param powerResult - computePoints 的结果，可为 null
 */
export function buildStatsTree(
  parsed: Record<string, any>,
  powerResult: Record<string, any> | null,
  handlers: BuildStatsTreeHandlers = {},
): StatNode[] {
  const nodes: StatNode[] = []
  const singleShell = parsed.singleShell
  const cloud = parsed.dysonCloud
  const shell = parsed.dysonShell
  const onExportShell = handlers.onExportShell
  const onPreviewShell = handlers.onPreviewShell
  const onExportStructure = handlers.onExportStructure
  const onPreviewStructure = handlers.onPreviewStructure
  const onLayerVisible = handlers.onLayerVisible
  const onCopyBlueprint = handlers.onCopyBlueprint
  const onCopyToMultiLayer = handlers.onCopyToMultiLayer
  const onChangeColor = handlers.onChangeColor

  if (parsed?.validFlag === false) {
    nodes.push({
      kind: 'stat', label: '⚠该蓝图校验未通过',
      value: ['蓝图被修改过，无法在游戏内粘贴'],
    })
  }

  // ── 蓝图信息 ──
  nodes.push({
    kind: 'stat', label: '蓝图信息',
    value: [
      '蓝图类型：' + blueprintTypeName(parsed.typeId),
      '游戏版本：' + parsed.gameVersion,
      '创建时间：' + ticksTime(parsed.timeTicks),
      '应力系统等级需求：等级 ' + (Math.min(6, Math.max(0, Math.ceil((parsed.latLimit || 0) / 15)))),
    ],
    button: onCopyBlueprint
      ? {
          label: '复制到剪贴板',
          onClick: () => onCopyBlueprint(),
        }
      : undefined,
  })

  // ── 建造总量 ──
  if (powerResult && [1, 2, 4].includes(parsed.typeId)) {
    const structPts = (powerResult?.nodeSpMax || 0) + (powerResult?.frameSpMax || 0)
    const cellPts = powerResult?.cpMax || 0
    const radiusMax = (powerResult?.radiusMax || 0).toFixed(0)
    const radiusMin = (powerResult?.radiusMin || 0).toFixed(0)
    nodes.push({
      kind: 'stat', label: '戴森壳建造量',
      value: [
        '小型运载火箭 约 ' + structPts,
        '太阳帆 约 ' + cellPts,
        parsed.typeId !== 1
          ? '最大半径 ' + radiusMax + ' / 最小半径 ' + radiusMin
          : '半径 ' + radiusMax,
      ],
    })
  }

  // ── 云轨道 ──
  if (cloud?.orbits) {
    const orbits = cloud.orbits.filter(Boolean).sort((a: any, b: any) => a.id - b.id)
    nodes.push({
      kind: 'section', title: '云轨道', count: orbits.length,
      children: orbits.map((orb: any): StatNode => {
        const ed = cloud.visibility ? cloud.visibility.editor[orb.id] : true
        const gv = cloud.visibility ? cloud.visibility.inGame[orb.id] : true
        const color = cloud.colors?.[orb.id]
        return {
          kind: 'stat', label: '云轨道 ' + orb.id,
          value: [
            fmtOrbitLine(orb),
            ...(color?.a > 0.5 ? [fmtHSVLine(color)] : []),
            fmtVisibilityLine(ed, gv),
          ],
          toggle: onLayerVisible
            ? { checked: gv, onChange: (checked: boolean) => onLayerVisible('cloud', orb.id, checked) }
            : undefined,
        }
      }),
      contextMenuActions: (onExportStructure || onPreviewStructure) && shell
        ? [
            ...(onExportStructure
              ? [{
                  label: '提取戴森云',
                  onClick: () => onExportStructure('cloud'),
                }]
              : []),
            ...(onPreviewStructure
              ? [{
                  label: '提取并预览',
                  onClick: () => onPreviewStructure('cloud'),
                }]
              : []),
          ]
        : undefined,
    })
  }

  // ── 壳层 ──
  if (singleShell) {
    const multiLayerAction: StatNodeAction | undefined = onCopyToMultiLayer
      ? {
          label: '生成多层壳',
          onClick: () => onCopyToMultiLayer(),
        }
      : undefined
    const contextMenuActions: StatNodeAction[] = [
      ...(onChangeColor
        ? [{
            label: '更改颜色',
            onClick: () => onChangeColor(),
          }]
        : []),
      ...(multiLayerAction ? [multiLayerAction] : []),
    ]
    nodes.push({
      kind: 'stat', label: '单层壳',
      value: fmtShellLines(singleShell, powerResult?.layers?.[0] ?? null),
      button: multiLayerAction,
      contextMenuActions: contextMenuActions.length ? contextMenuActions : undefined,
    })
  } else if (shell?.orbitList) {
    const orbits = shell.orbitList.filter(Boolean).sort((a: any, b: any) => a.id - b.id)
    const items: StatNode[] = orbits.map((orbit: any): StatNode => {
      const shData = shell.shells?.[orbit.id] ?? null
      const layerData = powerResult?.layers?.find((l: any) => l.orbitId === orbit.id) ?? null
      const ed = shell.visibility ? shell.visibility.editor[orbit.id] : true
      const gv = shell.visibility ? shell.visibility.inGame[orbit.id] : true
      return {
        kind: 'stat', label: '壳层 ' + orbit.id,
        value: [
          fmtOrbitLine(orbit),
          ...fmtShellLines(shData, layerData),
          fmtVisibilityLine(ed, gv),
        ],
        toggle: onLayerVisible
          ? { checked: gv, onChange: (checked: boolean) => onLayerVisible('shell', orbit.id, checked) }
          : undefined,
        contextMenuActions: onExportShell || onPreviewShell
          ? [
              ...(onExportShell
                ? [{
                    label: '提取壳层 #' + orbit.id,
                    onClick: () => onExportShell(orbit.id),
                  }]
                : []),
              ...(onPreviewShell
                ? [{
                    label: '提取并预览',
                    onClick: () => onPreviewShell(orbit.id),
                  }]
                : []),
            ]
          : undefined,
      }
    })
    nodes.push({
      kind: 'section',
      title: '壳层',
      count: orbits.length,
      children: items,
      contextMenuActions: [
        ...(onChangeColor
          ? [{
              label: '更改颜色',
              onClick: () => onChangeColor(),
            }]
          : []),
        ...(onExportStructure && cloud
          ? [{
              label: '提取戴森壳',
              onClick: () => onExportStructure('shell'),
            }]
          : []),
        ...(onPreviewStructure && cloud
          ? [{
              label: '提取并预览',
              onClick: () => onPreviewStructure('shell'),
            }]
          : []),
      ],
    })
  }

  return nodes
}
