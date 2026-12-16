/** 体素装甲网格生成 */
import type { BoneFilter, FilterCurve, FilterExtrude, FilterFan, BoneArmorData } from './mechaParser'

export interface VoxelShape {
  v: number[][]
  n: number[][]
  uv: number[][]
  t: number[][]
  a: number[]
}

export interface VoxelShapeTable {
  vertexCount: number[]
  /** match[shape][attr] = 64bit 位掩码（十六进制字符串） */
  match: string[][]
  shapes: VoxelShape[]
}

interface V3 {
  x: number
  y: number
  z: number
}

const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z })
const copy3 = (a: V3): V3 => ({ x: a.x, y: a.y, z: a.z })
const sub3 = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const add3 = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const dot3 = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z
const mag3 = (a: V3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z)
const norm3 = (a: V3): V3 => {
  const m = mag3(a)
  if (m < 1e-9) return v3(0, 0, 0)
  return { x: a.x / m, y: a.y / m, z: a.z / m }
}
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

const AXIS = { X: 1, Z: 3, YZ: 5, ZX: 6, YX: 7, XZ: 9 }

function tangentToNormalXY(t: V3): V3 {
  return norm3(v3(-t.y, t.x, 0))
}

/** 纵向/横向弯折（VoxelFilter_Curve） */
class CurveFilter {
  axis: number
  size: number
  private stateSet: number[] = new Array(256).fill(0)
  private pointSet: V3[] = []
  private keySet: { x: number; y: number; z: number; w: number }[] = []
  private keyCount = 0
  private vert_map: V3[] = []
  private norm_l_map: V3[] = []
  private norm_r_map: V3[] = []
  private norm_map: V3[] = []
  private tgnt_map: V3[] = []

  constructor(f: FilterCurve) {
    this.axis = f.axis
    this.size = f.size
    for (let i = 0; i < 256; i++) {
      this.pointSet.push(v3())
      this.keySet.push({ x: 0, y: 0, z: 0, w: 0 })
      this.vert_map.push(v3())
      this.norm_l_map.push(v3())
      this.norm_r_map.push(v3())
      this.norm_map.push(v3())
      this.tgnt_map.push(v3())
    }
    for (let i = 0; i <= f.size && i < 256; i++) {
      this.stateSet[i] = f.states[i]
      this.pointSet[i].x = f.points[i][0]
      this.pointSet[i].y = f.points[i][1]
    }
    this.normalize()
  }

  private normalize() {
    const { stateSet, pointSet, keySet } = this
    const size = this.size
    let keyCount = 0
    for (let i = 0; i <= size; i++) {
      if (stateSet[i] > 0) {
        keySet[keyCount].x = pointSet[i].x
        keySet[keyCount].y = pointSet[i].y
        keySet[keyCount].w = i
        keyCount++
      }
    }
    if (keyCount === 0) {
      keySet[0].x = 0
      keySet[0].y = 0
      keySet[0].w = 0
      keySet[1].x = size
      keySet[1].y = 0
      keySet[1].w = size
      keyCount = 2
    }
    for (let j = 0; j < keyCount - 1; j++) {
      const a = keySet[j]
      const b = keySet[j + 1]
      if (Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2 + (b.z - a.z) ** 2) < 0.0001) {
        b.x = a.x + 0.0005
        b.y = a.y
        b.z = a.z
      }
    }
    for (let k = 0; k < keyCount - 2; k++) {
      const a = v3(keySet[k].x, keySet[k].y, keySet[k].z)
      const b = v3(keySet[k + 1].x, keySet[k + 1].y, keySet[k + 1].z)
      let c = v3(keySet[k + 2].x, keySet[k + 2].y, keySet[k + 2].z)
      const ab = sub3(a, b)
      const cb = sub3(c, b)
      const na = norm3(ab)
      const nb = norm3(cb)
      let cos = dot3(na, nb)
      if (cos > 1) cos = 1
      else if (cos < -1) cos = -1
      if (Math.acos(cos) < 0.0005000000237487257) {
        const tn = tangentToNormalXY(cb)
        c = { x: c.x + tn.x * 0.003000000026077032, y: c.y + tn.y * 0.003000000026077032, z: c.z + tn.z * 0.003000000026077032 }
        keySet[k + 2].x = c.x
        keySet[k + 2].y = c.y
        keySet[k + 2].z = c.z
      }
    }
    if (keySet[0].w > 0) {
      for (let i = keyCount - 1; i >= 0; i--) {
        keySet[i + 1].x = keySet[i].x
        keySet[i + 1].y = keySet[i].y
        keySet[i + 1].z = keySet[i].z
        keySet[i + 1].w = keySet[i].w
      }
      keyCount++
      keySet[0].w = 0
      if (keyCount === 2) {
        keySet[0].x = keySet[1].x - keySet[1].w
        keySet[0].y = keySet[1].y
      } else {
        const d = {
          x: keySet[2].x - keySet[1].x,
          y: keySet[2].y - keySet[1].y,
          z: keySet[2].z - keySet[1].z,
          w: keySet[2].w - keySet[1].w,
        }
        if (d.x === 0 && d.y === 0) d.x = d.w
        keySet[0].x = keySet[1].x - (d.x / d.w) * keySet[1].w
        keySet[0].y = keySet[1].y - (d.y / d.w) * keySet[1].w
      }
    }
    if (keySet[keyCount - 1].w < size - 1e-5) {
      keyCount++
      const last = keySet[keyCount - 1]
      last.w = size
      const num = size - keySet[keyCount - 2].w
      if (keyCount === 2) {
        last.x = keySet[keyCount - 2].x + num
        last.y = keySet[keyCount - 2].y
      } else {
        const d = {
          x: keySet[keyCount - 2].x - keySet[keyCount - 3].x,
          y: keySet[keyCount - 2].y - keySet[keyCount - 3].y,
          z: keySet[keyCount - 2].z - keySet[keyCount - 3].z,
          w: keySet[keyCount - 2].w - keySet[keyCount - 3].w,
        }
        if (d.x * d.x + d.y * d.y < 1.0000001e-6) d.x = d.w
        last.x = keySet[keyCount - 2].x + (d.x / d.w) * num
        last.y = keySet[keyCount - 2].y + (d.y / d.w) * num
      }
    }
    let k2 = 0
    for (let l = 0; l <= size; l++) {
      if (l >= keySet[k2 + 1].w + 1e-5) k2++
      const a = keySet[k2]
      const d = {
        x: keySet[k2 + 1].x - a.x,
        y: keySet[k2 + 1].y - a.y,
        z: keySet[k2 + 1].z - a.z,
        w: keySet[k2 + 1].w - a.w,
      }
      const t = (l - a.w) / d.w
      pointSet[l].x = a.x + d.x * t
      pointSet[l].y = a.y + d.y * t
    }
    this.keyCount = keyCount
    this.generateMapping()
  }

  private generateMapping() {
    const { pointSet, stateSet, vert_map, norm_l_map, norm_r_map, norm_map, tgnt_map } = this
    const size = this.size
    for (let i = 0; i <= size; i++) {
      vert_map[i].x = pointSet[i].x
      vert_map[i].y = pointSet[i].y
      vert_map[i].z = 0
    }
    const v0 = vert_map[0]
    const vs = vert_map[size]
    const flag = (v0.x - vs.x) ** 2 + (v0.y - vs.y) ** 2 + (v0.z - vs.z) ** 2 < 0.001
    for (let j = 0; j <= size; j++) {
      const flag2 = j === 0
      const flag3 = j === size
      const isZero = size === 0
      let flag4 = stateSet[j] === 0 || stateSet[j] === 1
      if (!flag && (flag2 || flag3)) flag4 = false
      if (isZero) {
        norm_l_map[j] = v3(0, 1, 0)
        norm_r_map[j] = v3(0, 1, 0)
        norm_map[j] = v3(0, 1, 0)
        tgnt_map[j] = v3(1, 0, 0)
        break
      }
      let vector: V3
      let vector2: V3
      if (flag2) {
        vector = sub3(vert_map[j + 1], vert_map[j])
        norm_r_map[j] = tangentToNormalXY(vector)
        if (flag4) {
          vector2 = sub3(vert_map[size], vert_map[size - 1])
          norm_l_map[j] = tangentToNormalXY(vector2)
        } else {
          vector2 = vector
          norm_l_map[j] = copy3(norm_r_map[j])
        }
      } else if (flag3) {
        vector2 = sub3(vert_map[j], vert_map[j - 1])
        norm_l_map[j] = tangentToNormalXY(vector2)
        if (flag4) {
          vector = sub3(vert_map[1], vert_map[0])
          norm_r_map[j] = tangentToNormalXY(vector)
        } else {
          vector = vector2
          norm_r_map[j] = copy3(norm_l_map[j])
        }
      } else {
        vector2 = sub3(vert_map[j], vert_map[j - 1])
        vector = sub3(vert_map[j + 1], vert_map[j])
        norm_l_map[j] = tangentToNormalXY(vector2)
        norm_r_map[j] = tangentToNormalXY(vector)
      }
      norm_map[j] = norm3(add3(norm_l_map[j], norm_r_map[j]))
      if (flag4) {
        norm_l_map[j].x = norm_map[j].x
        norm_l_map[j].y = norm_map[j].y
        norm_l_map[j].z = norm_map[j].z
        norm_r_map[j].x = norm_map[j].x
        norm_r_map[j].y = norm_map[j].y
        norm_r_map[j].z = norm_map[j].z
      }
      tgnt_map[j] = norm3(add3(vector2, vector))
      if (!flag4) {
        const num2 = 1 / Math.max(0.5, dot3(norm_l_map[j], norm_map[j]))
        const num3 = 1 / Math.max(0.5, dot3(norm_r_map[j], norm_map[j]))
        norm_map[j] = {
          x: (num2 + num3) * 0.5 * norm_map[j].x,
          y: (num2 + num3) * 0.5 * norm_map[j].y,
          z: (num2 + num3) * 0.5 * norm_map[j].z,
        }
      }
    }
    if (this.axis === AXIS.Z) {
      for (let k = 0; k <= size; k++) {
        for (const map of [vert_map, norm_l_map, norm_r_map, norm_map, tgnt_map]) {
          const p = map[k]
          p.z = p.x
          p.x = 0
        }
      }
    }
    for (const map of [vert_map, norm_l_map, norm_r_map, norm_map, tgnt_map]) {
      map[size + 1] = copy3(map[size])
      map[size + 2] = copy3(map[size])
    }
  }

  apply(x: number, y: number, z: number, vertex: V3, normal: V3) {
    const { vert_map, norm_l_map, norm_r_map, norm_map, tgnt_map } = this
    const size = this.size
    const num = 1
    if (this.axis === AXIS.X) {
      const x2 = vertex.x
      const num2 = vertex.y - num
      const x3 = normal.x
      const y2 = normal.y
      if (x2 < 0) {
        vertex.x = vert_map[0].x + norm_l_map[0].x * num2 + tgnt_map[0].x * x2
        vertex.y = vert_map[0].y + norm_l_map[0].y * num2 + num + tgnt_map[0].y * x2
        normal.x = x3 * tgnt_map[0].x + y2 * norm_l_map[0].x
        normal.y = x3 * tgnt_map[0].y + y2 * norm_l_map[0].y
        return
      }
      if (x2 > size) {
        vertex.x = vert_map[size].x + norm_r_map[size].x * num2 + tgnt_map[size].x * (x2 - size)
        vertex.y = vert_map[size].y + norm_r_map[size].y * num2 + num + tgnt_map[size].y * (x2 - size)
        normal.x = x3 * tgnt_map[size].x + y2 * norm_r_map[size].x
        normal.y = x3 * tgnt_map[size].y + y2 * norm_r_map[size].y
        return
      }
      const num3 = Math.trunc(x2 + 0.0001)
      const num4 = x2 - num3
      if (num4 < 0.001) {
        vertex.x = vert_map[num3].x + norm_map[num3].x * num2
        vertex.y = vert_map[num3].y + norm_map[num3].y * num2 + num
        const nm = num3 === x ? norm_r_map[num3] : norm_l_map[num3]
        normal.x = x3 * tgnt_map[num3].x + y2 * nm.x
        normal.y = x3 * tgnt_map[num3].y + y2 * nm.y
      } else {
        const num5 = num3 + 1
        vertex.x = lerp(vert_map[num3].x + norm_map[num3].x * num2, vert_map[num5].x + norm_map[num5].x * num2, num4)
        vertex.y = lerp(vert_map[num3].y + norm_map[num3].y * num2, vert_map[num5].y + norm_map[num5].y * num2, num4) + num
        normal.x = lerp(x3 * tgnt_map[num3].x + y2 * norm_r_map[num3].x, x3 * tgnt_map[num5].x + y2 * norm_l_map[num5].x, num4)
        normal.y = lerp(x3 * tgnt_map[num3].y + y2 * norm_r_map[num3].y, x3 * tgnt_map[num5].y + y2 * norm_l_map[num5].y, num4)
      }
      return
    }
    const z2 = vertex.z
    const num6 = vertex.y - num
    const z3 = normal.z
    const y4 = normal.y
    if (z2 < 0) {
      vertex.z = vert_map[0].z + norm_l_map[0].z * num6 + tgnt_map[0].z * z2
      vertex.y = vert_map[0].y + norm_l_map[0].y * num6 + num + tgnt_map[0].y * z2
      normal.z = z3 * tgnt_map[0].z + y4 * norm_l_map[0].z
      normal.y = z3 * tgnt_map[0].y + y4 * norm_l_map[0].y
      return
    }
    if (z2 > size) {
      vertex.z = vert_map[size].z + norm_r_map[size].z * num6 + tgnt_map[size].z * (z2 - size)
      vertex.y = vert_map[size].y + norm_r_map[size].y * num6 + num + tgnt_map[size].y * (z2 - size)
      normal.z = z3 * tgnt_map[size].z + y4 * norm_r_map[size].z
      normal.y = z3 * tgnt_map[size].y + y4 * norm_r_map[size].y
      return
    }
    const num7 = Math.trunc(z2 + 0.0001)
    const num8 = z2 - num7
    if (num8 < 0.001) {
      vertex.z = vert_map[num7].z + norm_map[num7].z * num6
      vertex.y = vert_map[num7].y + norm_map[num7].y * num6 + num
      const nm = num7 === z ? norm_r_map[num7] : norm_l_map[num7]
      normal.z = z3 * tgnt_map[num7].z + y4 * nm.z
      normal.y = z3 * tgnt_map[num7].y + y4 * nm.y
    } else {
      const num9 = num7 + 1
      vertex.z = lerp(vert_map[num7].z + norm_map[num7].z * num6, vert_map[num9].z + norm_map[num9].z * num6, num8)
      vertex.y = lerp(vert_map[num7].y + norm_map[num7].y * num6, vert_map[num9].y + norm_map[num9].y * num6, num8) + num
      normal.z = lerp(z3 * tgnt_map[num7].z + y4 * norm_r_map[num7].z, z3 * tgnt_map[num9].z + y4 * norm_l_map[num9].z, num8)
      normal.y = lerp(z3 * tgnt_map[num7].y + y4 * norm_r_map[num7].y, z3 * tgnt_map[num9].y + y4 * norm_l_map[num9].y, num8)
    }
  }
}

/** 挤压（VoxelFilter_Extrude）：仅 XZ / ZX 轴 */
class ExtrudeFilter {
  axis: number
  size: number
  length: number
  halfLength: number
  private stateSet: number[] = new Array(256).fill(0)
  private pointSet: V3[] = []
  private keySet: { x: number; y: number; z: number; w: number }[] = []
  private keyCount = 0
  private vert_map: V3[] = []
  private norm_l_map: V3[] = []
  private norm_r_map: V3[] = []
  private norm_map: V3[] = []
  private tgnt_map: V3[] = []

  constructor(f: FilterExtrude) {
    this.axis = f.axis
    this.size = f.size
    this.length = f.length
    this.halfLength = 0.5 * f.length
    for (let i = 0; i < 256; i++) {
      this.pointSet.push(v3())
      this.keySet.push({ x: 0, y: 0, z: 0, w: 0 })
      this.vert_map.push(v3())
      this.norm_l_map.push(v3())
      this.norm_r_map.push(v3())
      this.norm_map.push(v3())
      this.tgnt_map.push(v3())
    }
    for (let i = 0; i <= f.size && i < 256; i++) {
      this.stateSet[i] = f.states[i]
      this.pointSet[i].x = f.points[i][0]
      this.pointSet[i].y = f.points[i][1]
    }
    this.normalize()
  }

  private static tangentToNormal(t: V3): V3 {
    return v3((0 - t.z) / t.x, 0, 1)
  }

  private normalize() {
    const { stateSet, pointSet, keySet } = this
    const size = this.size
    let keyCount = 0
    this.halfLength = 0.5 * this.length
    for (let i = 0; i <= size; i++) {
      pointSet[i].x = i
      pointSet[i].y = clamp(pointSet[i].y, 0.1, 1.5)
      if (stateSet[i] > 0) {
        keySet[keyCount].x = pointSet[i].x
        keySet[keyCount].y = pointSet[i].y
        keySet[keyCount].w = i
        keyCount++
      }
    }
    if (keyCount === 0) {
      keySet[0].x = 0
      keySet[0].y = 1
      keySet[0].w = 0
      keySet[1].x = size
      keySet[1].y = 1
      keySet[1].w = size
      keyCount = 2
    }
    for (let j = 0; j < keyCount; j++) {
      keySet[j].x = keySet[j].w
      keySet[j].y = clamp(keySet[j].y, 0.1, 1.5)
    }
    if (keySet[0].w > 0) {
      for (let i = keyCount - 1; i >= 0; i--) {
        keySet[i + 1].x = keySet[i].x
        keySet[i + 1].y = keySet[i].y
        keySet[i + 1].z = keySet[i].z
        keySet[i + 1].w = keySet[i].w
      }
      keyCount++
      keySet[0].w = 0
      if (keyCount === 2) {
        keySet[0].x = keySet[1].x - keySet[1].w
        keySet[0].y = keySet[1].y
      } else {
        const d = {
          x: keySet[2].x - keySet[1].x,
          y: keySet[2].y - keySet[1].y,
          z: keySet[2].z - keySet[1].z,
          w: keySet[2].w - keySet[1].w,
        }
        if (d.x === 0 && d.y === 0) d.x = d.w
        keySet[0].x = keySet[1].x - (d.x / d.w) * keySet[1].w
        keySet[0].y = keySet[1].y - (d.y / d.w) * keySet[1].w
      }
    }
    if (keySet[keyCount - 1].w < size - 1e-5) {
      keyCount++
      const last = keySet[keyCount - 1]
      last.w = size
      const num = size - keySet[keyCount - 2].w
      if (keyCount === 2) {
        last.x = keySet[keyCount - 2].x + num
        last.y = keySet[keyCount - 2].y
      } else {
        const d = {
          x: keySet[keyCount - 2].x - keySet[keyCount - 3].x,
          y: keySet[keyCount - 2].y - keySet[keyCount - 3].y,
          z: keySet[keyCount - 2].z - keySet[keyCount - 3].z,
          w: keySet[keyCount - 2].w - keySet[keyCount - 3].w,
        }
        if (d.x * d.x + d.y * d.y < 1.0000001e-6) d.x = d.w
        last.x = keySet[keyCount - 2].x + (d.x / d.w) * num
        last.y = keySet[keyCount - 2].y + (d.y / d.w) * num
      }
    }
    for (let k = 0; k < keyCount; k++) {
      keySet[k].x = keySet[k].w
      keySet[k].y = clamp(keySet[k].y, 0.1, 1.5)
    }
    let k2 = 0
    for (let l = 0; l <= size; l++) {
      if (l >= keySet[k2 + 1].w + 1e-5) k2++
      const a = keySet[k2]
      const d = {
        x: keySet[k2 + 1].x - a.x,
        y: keySet[k2 + 1].y - a.y,
        z: keySet[k2 + 1].z - a.z,
        w: keySet[k2 + 1].w - a.w,
      }
      const t = (l - a.w) / d.w
      pointSet[l].x = a.x + d.x * t
      pointSet[l].y = a.y + d.y * t
    }
    this.keyCount = keyCount
    this.generateMapping()
  }

  private generateMapping() {
    const { pointSet, stateSet, vert_map, norm_l_map, norm_r_map, norm_map, tgnt_map } = this
    const size = this.size
    for (let i = 0; i <= size; i++) {
      vert_map[i].x = pointSet[i].x
      vert_map[i].y = 0
      vert_map[i].z = pointSet[i].y
    }
    for (let j = 0; j <= size; j++) {
      const isFirst = j === 0
      const isLast = j === size
      const isZero = size === 0
      let flag3 = stateSet[j] === 0 || stateSet[j] === 1
      if (isFirst || isLast) flag3 = false
      if (isZero) {
        norm_l_map[j] = v3(0, 0, 1)
        norm_r_map[j] = v3(0, 0, 1)
        norm_map[j] = v3(0, 0, 1)
        tgnt_map[j] = v3(1, 0, 0)
        break
      }
      let vector: V3
      let vector2: V3
      if (isFirst) {
        vector = sub3(vert_map[j + 1], vert_map[j])
        norm_r_map[j] = ExtrudeFilter.tangentToNormal(vector)
        vector2 = vector
        norm_l_map[j] = copy3(norm_r_map[j])
      } else if (isLast) {
        vector2 = sub3(vert_map[j], vert_map[j - 1])
        norm_l_map[j] = ExtrudeFilter.tangentToNormal(vector2)
        vector = vector2
        norm_r_map[j] = copy3(norm_l_map[j])
      } else {
        vector2 = sub3(vert_map[j], vert_map[j - 1])
        vector = sub3(vert_map[j + 1], vert_map[j])
        norm_l_map[j] = ExtrudeFilter.tangentToNormal(vector2)
        norm_r_map[j] = ExtrudeFilter.tangentToNormal(vector)
      }
      norm_map[j] = {
        x: (norm_l_map[j].x + norm_r_map[j].x) / 2,
        y: (norm_l_map[j].y + norm_r_map[j].y) / 2,
        z: (norm_l_map[j].z + norm_r_map[j].z) / 2,
      }
      if (flag3) {
        norm_l_map[j] = copy3(norm_map[j])
        norm_r_map[j] = copy3(norm_map[j])
      }
      tgnt_map[j] = {
        x: (vector2.x + vector.x) / 2,
        y: (vector2.y + vector.y) / 2,
        z: (vector2.z + vector.z) / 2,
      }
    }
    for (const map of [vert_map, norm_l_map, norm_r_map, norm_map, tgnt_map]) {
      map[size + 1] = copy3(map[size])
      map[size + 2] = copy3(map[size])
    }
  }

  apply(x: number, y: number, z: number, vertex: V3, normal: V3) {
    const { vert_map, norm_l_map, norm_r_map, norm_map, tgnt_map } = this
    const size = this.size
    const half = this.halfLength
    if (this.axis === AXIS.XZ) {
      const x2 = vertex.x
      const num = vertex.z - half
      const x3 = normal.x
      const z2 = normal.z
      if (x2 < 0) {
        vertex.z = vert_map[0].z * num + half
        return
      }
      if (x2 > size) {
        vertex.z = vert_map[size].z * num + half
        return
      }
      const num2 = Math.trunc(x2 + 0.0001)
      const num3 = x2 - num2
      if (num3 < 0.001) {
        vertex.z = vert_map[num2].z * num + half
        const nm = num2 === x ? norm_r_map[num2] : norm_l_map[num2]
        normal.x = x3 * tgnt_map[num2].x + z2 * nm.x * num
        normal.z = x3 * tgnt_map[num2].z * num + z2 * nm.z
      } else {
        const num4 = num2 + 1
        vertex.z = lerp(vert_map[num2].z, vert_map[num4].z, num3) * num + half
        normal.x = lerp(x3 * tgnt_map[num2].x + z2 * norm_r_map[num2].x * num, x3 * tgnt_map[num4].x + z2 * norm_l_map[num4].x * num, num3)
        normal.z = lerp(x3 * tgnt_map[num2].z * num + z2 * norm_r_map[num2].z, x3 * tgnt_map[num4].z * num + z2 * norm_l_map[num4].z, num3)
      }
      const l = Math.sqrt(normal.x * normal.x + normal.y * normal.y + normal.z * normal.z)
      normal.x /= l
      normal.y /= l
      normal.z /= l
      return
    }
    // ZX
    const z4 = vertex.z
    const num7 = vertex.x - half
    const z5 = normal.z
    const x5 = normal.x
    if (z4 < 0) {
      vertex.x = vert_map[0].z * num7 + half
      return
    }
    if (z4 > size) {
      vertex.x = vert_map[size].z * num7 + half
      return
    }
    const num8 = Math.trunc(z4 + 0.0001)
    const num9 = z4 - num8
    if (num9 < 0.001) {
      vertex.x = vert_map[num8].z * num7 + half
      const nm = num8 === z ? norm_r_map[num8] : norm_l_map[num8]
      normal.z = z5 * tgnt_map[num8].x + x5 * nm.x * num7
      normal.x = z5 * tgnt_map[num8].z * num7 + x5 * nm.z
    } else {
      const num10 = num8 + 1
      vertex.x = lerp(vert_map[num8].z, vert_map[num10].z, num9) * num7 + half
      normal.z = lerp(z5 * tgnt_map[num8].x + x5 * norm_r_map[num8].x * num7, z5 * tgnt_map[num10].x + x5 * norm_l_map[num10].x * num7, num9)
      normal.x = lerp(z5 * tgnt_map[num8].z * num7 + x5 * norm_r_map[num8].z, z5 * tgnt_map[num10].z * num7 + x5 * norm_l_map[num10].z, num9)
    }
    const l = Math.sqrt(normal.x * normal.x + normal.y * normal.y + normal.z * normal.z)
    normal.x /= l
    normal.y /= l
    normal.z /= l
  }
}

/** 扇形扭曲（VoxelFilter_Fan）：ZX / XZ / YX / YZ 轴 */
class FanFilter {
  axis: number
  size: number
  length: number
  angle: number
  private rad = 0
  private zero_map: V3[] = []
  private tgx_map: V3[] = []
  private tgz_map: V3[] = []

  constructor(f: FilterFan) {
    this.axis = f.axis
    this.size = f.size
    this.length = f.length
    this.angle = f.angle
    for (let i = 0; i < 256; i++) {
      this.zero_map.push(v3())
      this.tgx_map.push(v3())
      this.tgz_map.push(v3())
    }
    this.normalize()
  }

  private normalize() {
    let angle = this.angle
    if (angle >= 3600) angle = 3600
    else if (angle < -3600) angle = -3600
    this.angle = angle
    let rad = angle * 0.1 * (Math.PI / 180)
    if (rad < 0) rad = -rad
    this.rad = rad
    this.generateMapping()
  }

  private generateMapping() {
    const { zero_map, tgx_map, tgz_map, length, size, rad, angle } = this
    if (angle > 0) {
      const num2base = (1 - rad / 6.2831854820251465) * 2
      const num = Math.max(length / rad - size * 0.5, num2base)
      const cx = length * 0.5
      const cz = -num
      const num3 = rad / length
      for (let i = 0; i <= length; i++) {
        const a = -rad / 2 + num3 * i
        zero_map[i] = v3(cx + num * Math.sin(a), 0, cz + num * Math.cos(a))
        tgx_map[i] = v3(Math.cos(a), 0, -Math.sin(a))
        tgz_map[i] = v3(Math.sin(a), 0, Math.cos(a))
      }
    } else if (angle < 0) {
      const num6 = (1 - rad / 6.2831854820251465) * 2 + size
      const num5 = Math.max(length / rad + size * 0.5, num6)
      const cx = length * 0.5
      const cz = num5
      const num7 = rad / length
      for (let j = 0; j <= length; j++) {
        const a = -rad / 2 + num7 * j
        zero_map[j] = v3(cx + num5 * Math.sin(a), 0, cz - num5 * Math.cos(a))
        tgx_map[j] = v3(Math.cos(a), 0, Math.sin(a))
        tgz_map[j] = v3(-Math.sin(a), 0, Math.cos(a))
      }
    }
  }

  apply(x: number, y: number, z: number, vertex: V3, normal: V3) {
    if (this.angle === 0) return
    const { zero_map, tgx_map, tgz_map } = this
    const length = this.length
    if (this.axis === AXIS.ZX) {
      const x2 = vertex.x
      const z2 = vertex.z
      const x3 = normal.x
      const z3 = normal.z
      if (x2 <= 0) {
        vertex.x = zero_map[0].x + tgz_map[0].x * z2 + tgx_map[0].x * x2
        vertex.z = zero_map[0].z + tgz_map[0].z * z2 + tgx_map[0].z * x2
        normal.x = x3 * tgx_map[0].x + z3 * tgz_map[0].x
        normal.z = x3 * tgx_map[0].z + z3 * tgz_map[0].z
        return
      }
      if (x2 >= length) {
        vertex.x = zero_map[length].x + tgz_map[length].x * z2 + tgx_map[length].x * (x2 - length)
        vertex.z = zero_map[length].z + tgz_map[length].z * z2 + tgx_map[length].z * (x2 - length)
        normal.x = x3 * tgx_map[length].x + z3 * tgz_map[length].x
        normal.z = x3 * tgx_map[length].z + z3 * tgz_map[length].z
        return
      }
      const num = Math.trunc(x2 + 0.0001)
      const num2 = x2 - num
      if (num2 < 0.001) {
        vertex.x = zero_map[num].x + tgz_map[num].x * z2
        vertex.z = zero_map[num].z + tgz_map[num].z * z2
        normal.x = x3 * tgx_map[num].x + z3 * tgz_map[num].x
        normal.z = x3 * tgx_map[num].z + z3 * tgz_map[num].z
      } else {
        const num3 = num + 1
        vertex.x = lerp(zero_map[num].x + tgz_map[num].x * z2, zero_map[num3].x + tgz_map[num3].x * z2, num2)
        vertex.z = lerp(zero_map[num].z + tgz_map[num].z * z2, zero_map[num3].z + tgz_map[num3].z * z2, num2)
        normal.x = lerp(x3 * tgx_map[num].x + z3 * tgz_map[num].x, x3 * tgx_map[num3].x + z3 * tgz_map[num3].x, num2)
        normal.z = lerp(x3 * tgx_map[num].z + z3 * tgz_map[num].z, x3 * tgx_map[num3].z + z3 * tgz_map[num3].z, num2)
      }
      return
    }
    if (this.axis === AXIS.XZ) {
      const z5 = vertex.z
      const x5 = vertex.x
      const z6 = normal.z
      const x6 = normal.x
      if (z5 <= 0) {
        vertex.z = zero_map[0].x + tgz_map[0].x * x5 + tgx_map[0].x * z5
        vertex.x = zero_map[0].z + tgz_map[0].z * x5 + tgx_map[0].z * z5
        normal.z = z6 * tgx_map[0].x + x6 * tgz_map[0].x
        normal.x = z6 * tgx_map[0].z + x6 * tgz_map[0].z
        return
      }
      if (z5 >= length) {
        vertex.z = zero_map[length].x + tgz_map[length].x * x5 + tgx_map[length].x * (z5 - length)
        vertex.x = zero_map[length].z + tgz_map[length].z * x5 + tgx_map[length].z * (z5 - length)
        normal.z = z6 * tgx_map[length].x + x6 * tgz_map[length].x
        normal.x = z6 * tgx_map[length].z + x6 * tgz_map[length].z
        return
      }
      const num4 = Math.trunc(z5 + 0.0001)
      const num5 = z5 - num4
      if (num5 < 0.001) {
        vertex.z = zero_map[num4].x + tgz_map[num4].x * x5
        vertex.x = zero_map[num4].z + tgz_map[num4].z * x5
        normal.z = z6 * tgx_map[num4].x + x6 * tgz_map[num4].x
        normal.x = z6 * tgx_map[num4].z + x6 * tgz_map[num4].z
      } else {
        const num6 = num4 + 1
        vertex.z = lerp(zero_map[num4].x + tgz_map[num4].x * x5, zero_map[num6].x + tgz_map[num6].x * x5, num5)
        vertex.x = lerp(zero_map[num4].z + tgz_map[num4].z * x5, zero_map[num6].z + tgz_map[num6].z * x5, num5)
        normal.z = lerp(z6 * tgx_map[num4].x + x6 * tgz_map[num4].x, z6 * tgx_map[num6].x + x6 * tgz_map[num6].x, num5)
        normal.x = lerp(z6 * tgx_map[num4].z + x6 * tgz_map[num4].z, z6 * tgx_map[num6].z + x6 * tgz_map[num6].z, num5)
      }
      return
    }
    if (this.axis === AXIS.YX) {
      const x8 = vertex.x
      const y2 = vertex.y
      const x9 = normal.x
      const y3 = normal.y
      if (x8 <= 0) {
        vertex.x = zero_map[0].x + tgz_map[0].x * y2 + tgx_map[0].x * x8
        vertex.y = zero_map[0].z + tgz_map[0].z * y2 + tgx_map[0].z * x8
        normal.x = x9 * tgx_map[0].x + y3 * tgz_map[0].x
        normal.y = x9 * tgx_map[0].z + y3 * tgz_map[0].z
        return
      }
      if (x8 >= length) {
        vertex.x = zero_map[length].x + tgz_map[length].x * y2 + tgx_map[length].x * (x8 - length)
        vertex.y = zero_map[length].z + tgz_map[length].z * y2 + tgx_map[length].z * (x8 - length)
        normal.x = x9 * tgx_map[length].x + y3 * tgz_map[length].x
        normal.y = x9 * tgx_map[length].z + y3 * tgz_map[length].z
        return
      }
      const num7 = Math.trunc(x8 + 0.0001)
      const num8 = x8 - num7
      if (num8 < 0.001) {
        vertex.x = zero_map[num7].x + tgz_map[num7].x * y2
        vertex.y = zero_map[num7].z + tgz_map[num7].z * y2
        normal.x = x9 * tgx_map[num7].x + y3 * tgz_map[num7].x
        normal.y = x9 * tgx_map[num7].z + y3 * tgz_map[num7].z
      } else {
        const num9 = num7 + 1
        vertex.x = lerp(zero_map[num7].x + tgz_map[num7].x * y2, zero_map[num9].x + tgz_map[num9].x * y2, num8)
        vertex.y = lerp(zero_map[num7].z + tgz_map[num7].z * y2, zero_map[num9].z + tgz_map[num9].z * y2, num8)
        normal.x = lerp(x9 * tgx_map[num7].x + y3 * tgz_map[num7].x, x9 * tgx_map[num9].x + y3 * tgz_map[num9].x, num8)
        normal.y = lerp(x9 * tgx_map[num7].z + y3 * tgz_map[num7].z, x9 * tgx_map[num9].z + y3 * tgz_map[num9].z, num8)
      }
      return
    }
    if (this.axis !== AXIS.YZ) return
    const z8 = vertex.z
    const y5 = vertex.y
    const z9 = normal.z
    const y6 = normal.y
    if (z8 <= 0) {
      vertex.z = zero_map[0].x + tgz_map[0].x * y5 + tgx_map[0].x * z8
      vertex.y = zero_map[0].z + tgz_map[0].z * y5 + tgx_map[0].z * z8
      normal.z = z9 * tgx_map[0].x + y6 * tgz_map[0].x
      normal.y = z9 * tgx_map[0].z + y6 * tgz_map[0].z
      return
    }
    if (z8 >= length) {
      vertex.z = zero_map[length].x + tgz_map[length].x * y5 + tgx_map[length].x * (z8 - length)
      vertex.y = zero_map[length].z + tgz_map[length].z * y5 + tgx_map[length].z * (z8 - length)
      normal.z = z9 * tgx_map[length].x + y6 * tgz_map[length].x
      normal.y = z9 * tgx_map[length].z + y6 * tgz_map[length].z
      return
    }
    const num10 = Math.trunc(z8 + 0.0001)
    const num11 = z8 - num10
    if (num11 < 0.001) {
      vertex.z = zero_map[num10].x + tgz_map[num10].x * y5
      vertex.y = zero_map[num10].z + tgz_map[num10].z * y5
      normal.z = z9 * tgx_map[num10].x + y6 * tgz_map[num10].x
      normal.y = z9 * tgx_map[num10].z + y6 * tgz_map[num10].z
    } else {
      const num12 = num10 + 1
      vertex.z = lerp(zero_map[num10].x + tgz_map[num10].x * y5, zero_map[num12].x + tgz_map[num12].x * y5, num11)
      vertex.y = lerp(zero_map[num10].z + tgz_map[num10].z * y5, zero_map[num12].z + tgz_map[num12].z * y5, num11)
      normal.z = lerp(z9 * tgx_map[num10].x + y6 * tgz_map[num10].x, z9 * tgx_map[num12].x + y6 * tgz_map[num12].x, num11)
      normal.y = lerp(z9 * tgx_map[num10].z + y6 * tgz_map[num10].z, z9 * tgx_map[num12].z + y6 * tgz_map[num12].z, num11)
    }
  }
}

interface FilterInstance {
  apply(x: number, y: number, z: number, vertex: V3, normal: V3): void
}

function createFilter(f: BoneFilter): FilterInstance {
  if (f.kind === 1) return new CurveFilter(f)
  if (f.kind === 3) return new ExtrudeFilter(f)
  return new FanFilter(f)
}

export interface VoxelSubmesh {
  /** 材质下标 0..7 */
  materialIndex: number
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
}

/** 生成局部空间的体素网格（单位为体素，顶点为三角形列表顺序） */
export function computeVoxelMesh(armor: BoneArmorData, table: VoxelShapeTable): VoxelSubmesh[] {
  const { sizeX, sizeY, sizeZ, voxels, filters } = armor
  if (!voxels || voxels.length < 2) return []
  const strideX = sizeX + 2
  const strideXZ = strideX * (sizeZ + 2)
  const filterInstances = filters.slice(0, 4).map(createFilter)
  const match = table.match
  const shapes = table.shapes
  const out: VoxelSubmesh[] = []

  for (let mat = 0; mat < 8; mat++) {
    let pos: number[] = []
    let nrm: number[] = []
    let uv: number[] = []
    let num5 = strideXZ
    for (let j = 0; j < sizeY; j++) {
      num5 += strideX
      for (let k = 0; k < sizeZ; k++) {
        num5++
        for (let l = 0; l < sizeX; l++) {
          const shape = voxels[num5 << 1]
          const material = voxels[(num5 << 1) + 1]
          if (shape !== 0 && material === mat) {
            const nei = [num5 + 1, num5 - 1, num5 + strideXZ, num5 - strideXZ, num5 + strideX, num5 - strideX]
            const neiShape = [
              voxels[nei[0] << 1],
              voxels[nei[1] << 1],
              voxels[nei[2] << 1],
              voxels[nei[3] << 1],
              voxels[nei[4] << 1],
              voxels[nei[5] << 1],
            ]
            const s = shapes[shape]
            const count = table.vertexCount[shape]
            const attrs = s.a
            const mask = match[shape].map((h) => BigInt('0x' + h))
            for (let m = 0; m < count; m++) {
              const attr = attrs[m]
              let hidden = false
              if (attr !== 255) {
                const neighbor = neiShape[attr]
                if ((mask[attr] & (1n << BigInt(neighbor))) !== 0n) hidden = true
              }
              if (hidden) continue
              const sv = s.v[m]
              const sn = s.n[m]
              const su = s.uv[m]
              const v = v3(sv[0] + l, sv[1] + j, sv[2] + k)
              const n = v3(sn[0], sn[1], sn[2])
              let ux = su[0]
              let uy = su[1]
              if (su[2] === 0) {
                ux += j
                uy += k
              } else if (su[2] === 1) {
                ux += l
                uy += k
              } else {
                ux += l
                uy += j
              }
              if (filterInstances.length > 0) {
                filterInstances[0].apply(l, j, k, v, n)
                if (filterInstances.length > 1) {
                  filterInstances[1].apply(l, j, k, v, n)
                  if (filterInstances.length > 2) {
                    filterInstances[2].apply(l, j, k, v, n)
                    if (filterInstances.length > 3) filterInstances[3].apply(l, j, k, v, n)
                  }
                }
              }
              pos.push(v.x, v.y, v.z)
              nrm.push(n.x, n.y, n.z)
              uv.push(ux, uy)
            }
          }
          num5++
        }
        num5++
      }
      num5 += strideX
    }
    num5 += strideXZ
    if (pos.length > 0) {
      out.push({
        materialIndex: mat,
        positions: new Float32Array(pos),
        normals: new Float32Array(nrm),
        uvs: new Float32Array(uv),
      })
    }
  }
  return out
}