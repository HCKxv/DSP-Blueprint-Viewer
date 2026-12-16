/** 机甲性能参数与耗材统计 */
import type { MechaBlueprint } from './mechaParser'
import type { ArmorConfig, ModelData } from './mechaAssets'

export interface MechaStats {
  /** kg */
  weight: number
  /** 0..1 左右，界面按 ×100% 显示 */
  consumption: number
  durability: number
  costItems: { itemId: number; count: number }[]
  /** 已启用的自定义体素装甲件数 */
  activeVoxelBones: number
  totalVoxels: number
}

export const DEFAULT_MECHA_NAME = '伊卡洛斯'

export function displayMechaName(bp: MechaBlueprint | null): string {
  if (!bp) return DEFAULT_MECHA_NAME
  return bp.name.trim() || DEFAULT_MECHA_NAME
}

export function calcMechaStats(bp: MechaBlueprint, model: ModelData, cfg: ArmorConfig): MechaStats {
  const boneModelById = new Map<number, (typeof model.bones)[number]>()
  for (const b of model.bones) boneModelById.set(b.boneId, b)

  const itemIds: number[] = new Array(8)
  const costs: number[] = new Array(8)
  const durabilities: number[] = new Array(8)
  const densities: number[] = new Array(8)
  for (let i = 0; i < 8; i++) {
    const protoId = bp.materials[i]?.protoId ?? 0
    const setting = cfg.materials[protoId] ?? cfg.materials[0]
    itemIds[i] = setting.itemId
    costs[i] = setting.cost
    durabilities[i] = setting.durability
    densities[i] = setting.density
  }

  const costAccum = new Array(8).fill(0)
  let weight = 0
  let durability = 0
  let activeVoxelBones = 0
  let totalVoxels = 0

  for (const bone of bp.bones) {
    if (bone.hide) continue
    const bm = boneModelById.get(bone.boneId)
    if (!bm) continue
    const defVol = bm.defBox[0] * bm.defBox[1] * bm.defBox[2]
    let num2 = 0
    let num3 = 0
    let num4 = 0
    const voxels = bone.voxels
    for (let k = 0; k < voxels.length - 1; k += 2) {
      const shape = voxels[k]
      if (shape === 0) continue
      const matSlot = voxels[k + 1]
      const ch = bone.matIds[matSlot] ?? 0
      const chIdx = ch >= 0 && ch < 8 ? ch : 0
      costAccum[chIdx] += costs[chIdx]
      if (shape === 1) {
        num2 += 1
        num3 += durabilities[chIdx]
        num4 += densities[chIdx]
      } else {
        num2 += 0.5
        num3 += durabilities[chIdx] * 0.5
        num4 += densities[chIdx] * 0.5
      }
    }
    if (num2 > 0) activeVoxelBones++
    totalVoxels += bone.voxelCount
    const num7 = num2 / defVol / 1.5
    let num8 = num7
    if (num8 > 1) {
      num8 = Math.log(num8) + 1
      num8 = Math.log(num8) + 1
    }
    const num9 = num7 === 0 ? 1 : num8 / num7
    durability += num3 * num9 * bm.durability
    weight += (num4 * (bm.voxelSize * bm.voxelSize * bm.voxelSize)) / 1e6
  }

  const costMap = new Map<number, number>()
  for (let l = 0; l < 8; l++) {
    const count = Math.trunc(costAccum[l] + 0.5)
    if (count > 0) costMap.set(itemIds[l], (costMap.get(itemIds[l]) ?? 0) + count)
  }

  let num10 = 1500
  let num11 = 2000
  for (let m = 0; m < 63 && m < cfg.properties.length; m++) {
    if (((bp.partHideMask >> BigInt(m)) & 1n) !== 0n) {
      num10 -= cfg.properties[m].x
      num11 -= cfg.properties[m].y
    }
  }

  durability /= 22
  durability += num10
  durability /= 2500
  if (durability > 1) durability = Math.log(durability) + 1
  durability *= 250000
  if (durability < 1) durability = 1

  weight += num11
  let consumption = weight / 2000
  consumption = consumption * 0.5 + 0.5
  if (consumption > 1) {
    consumption = Math.log(consumption) + 1
    consumption = Math.log(consumption) + 1
  }
  if (weight < 0.01) weight = 0.01

  const costItems = [...costMap.entries()]
    .map(([itemId, count]) => ({ itemId, count }))
    .sort((a, b) => b.count - a.count || a.itemId - b.itemId)

  return { weight, consumption, durability, costItems, activeVoxelBones, totalVoxels }
}

/** 重量（kg） */
export function formatWeight(weight: number): string {
  return `${weight.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`
}

export function formatConsumption(consumption: number): string {
  return `${(consumption * 100).toFixed(2)} %`
}

export function formatDurability(durability: number): string {
  return `${(durability / 100).toFixed(2)} hp`
}

export function rgbaToCss(c: number[] | undefined): string {
  if (!c) return 'transparent'
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(c[3] ?? 255) / 255})`
}