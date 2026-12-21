/** 机甲蓝图文件（.mecha）解析 */

export type RGBA = [number, number, number, number]

export interface FilterCurve {
  kind: 1
  axis: number
  size: number
  states: number[]
  points: [number, number][]
}

export interface FilterFan {
  kind: 2
  axis: number
  size: number
  length: number
  angle: number
}

export interface FilterExtrude {
  kind: 3
  axis: number
  size: number
  length: number
  states: number[]
  points: [number, number][]
}

export type BoneFilter = FilterCurve | FilterFan | FilterExtrude

export interface BoneArmorData {
  boneId: number
  sizeX: number
  sizeY: number
  sizeZ: number
  /** 存档中的体素尺寸字节（1..255），实际米制尺寸 = voxelSize * 0.001 */
  voxelSize: number
  hide: boolean
  position: [number, number, number]
  /** x, y, z, w */
  rotation: [number, number, number, number]
  scale: [number, number, number]
  /** 每体素 2 字节：[shape, materialIndex]，索引 = ((y+1)*xzStride + (z+1)*xStride + x + 1) * 2 */
  voxels: Uint8Array
  filters: BoneFilter[]
  /** 8 个体素材质槽 → materials 下标 */
  matIds: number[]
  /** 非空体素数量（shape != 0） */
  voxelCount: number
}

export interface MechaMaterialData {
  id: number
  protoId: number
  colors: RGBA[]
}

export interface MechaBlueprint {
  name: string
  description: string
  thumbnail: Uint8Array | null
  mainColors: RGBA[]
  /** [partId][0..7] */
  partColors: RGBA[][]
  partHideMask: bigint
  partCustomMask: bigint
  bones: BoneArmorData[]
  materials: MechaMaterialData[]
}

const DEFAULT_MAIN_COLORS: RGBA[] = [
  [209, 151, 76, 255],
  [184, 90, 72, 255],
  [94, 92, 92, 255],
  [123, 234, 255, 255],
  [229, 155, 94, 255],
  [255, 243, 235, 255],
  [255, 248, 245, 255],
  [255, 255, 255, 255],
]

class Reader {
  private view: DataView
  private pos = 0
  private text: TextDecoder

  constructor(private buf: ArrayBuffer) {
    this.view = new DataView(buf)
    this.text = new TextDecoder('utf-8')
  }

  get offset() {
    return this.pos
  }

  get length() {
    return this.buf.byteLength
  }

  private ensure(n: number) {
    if (this.pos + n > this.buf.byteLength) throw new Error('文件数据不完整')
  }

  u8(): number {
    this.ensure(1)
    return this.view.getUint8(this.pos++)
  }

  bool(): boolean {
    return this.u8() !== 0
  }

  i32(): number {
    this.ensure(4)
    const v = this.view.getInt32(this.pos, true)
    this.pos += 4
    return v
  }

  f32(): number {
    this.ensure(4)
    const v = this.view.getFloat32(this.pos, true)
    this.pos += 4
    return v
  }

  u64(): bigint {
    this.ensure(8)
    const v = this.view.getBigUint64(this.pos, true)
    this.pos += 8
    return v
  }

  bytes(n: number): Uint8Array {
    this.ensure(n)
    const out = new Uint8Array(this.buf, this.pos, n)
    this.pos += n
    return out
  }

  color(): RGBA {
    return [this.u8(), this.u8(), this.u8(), this.u8()]
  }

  /** BinaryWriter.Write(string)：7bit 编码长度 + UTF-8 字节 */
  string(): string {
    let len = 0
    let shift = 0
    for (let i = 0; i < 5; i++) {
      const b = this.u8()
      len |= (b & 0x7f) << shift
      if ((b & 0x80) === 0) break
      shift += 7
    }
    if (len === 0) return ''
    const raw = this.bytes(len)
    return this.text.decode(raw)
  }
}

function parseBoneArmor(r: Reader, boneId: number): BoneArmorData {
  const version = r.u8() // 版本号
  const sizeX = r.u8()
  const sizeY = r.u8()
  const sizeZ = r.u8()
  const voxelSize = r.u8()
  const hide = r.bool()
  const position: [number, number, number] = [r.f32(), r.f32(), r.f32()]
  const rotation: [number, number, number, number] = [r.f32(), r.f32(), r.f32(), r.f32()]
  const scale: [number, number, number] = [r.f32(), r.f32(), r.f32()]
  const voxelLen = r.i32()
  const voxels = r.bytes(Math.max(0, voxelLen)).slice()
  const filterCount = r.i32()
  if (filterCount < 0 || filterCount > 16) throw new Error('体素过滤器数量异常')
  const filters: BoneFilter[] = []
  for (let f = 0; f < filterCount; f++) {
    const cid = r.i32()
    r.u8() // 过滤器内部版本字节（VoxelFilter_*.Import 的首个 ReadByte）
    const axis = r.u8()
    if (cid === 1) {
      // Curve: byte 版本(已由 cid 说明), byte axis, byte size, (size+1) × (int state, float x, float y)
      const size = r.u8()
      const states: number[] = []
      const points: [number, number][] = []
      for (let i = 0; i <= size; i++) {
        states.push(r.i32())
        points.push([r.f32(), r.f32()])
      }
      filters.push({ kind: 1, axis, size, states, points })
    } else if (cid === 2) {
      // Fan: byte axis, byte size, byte length, int angle
      const size = r.u8()
      const length = r.u8()
      const angle = r.i32()
      filters.push({ kind: 2, axis, size, length, angle })
    } else if (cid === 3) {
      // Extrude: byte axis, byte size, byte length, (size+1) × (int state, float x, float y)
      const size = r.u8()
      const length = r.u8()
      const states: number[] = []
      const points: [number, number][] = []
      for (let i = 0; i <= size; i++) {
        states.push(r.i32())
        points.push([r.f32(), r.f32()])
      }
      filters.push({ kind: 3, axis, size, length, states, points })
    } else {
      throw new Error(`未知的体素过滤器类型 ${cid}`)
    }
  }
  const matIds: number[] = []
  // 版本 >= 1 才带 8 个材质槽
  if (version >= 1) {
    for (let i = 0; i < 8; i++) matIds.push(r.i32())
  }
  const endFrame = r.i32()
  const expected = 1048231936 + boneId
  if (Math.abs(endFrame - expected) > 256) {
    throw new Error(`体素装甲 ${boneId} 尾部校验失败（${endFrame} ≠ ${expected}）`)
  }
  let voxelCount = 0
  const count = voxels.length >> 1
  for (let i = 0; i < count; i++) {
    if (voxels[i * 2] !== 0) voxelCount++
  }
  return {
    boneId,
    sizeX,
    sizeY,
    sizeZ,
    voxelSize,
    hide,
    position,
    rotation,
    scale,
    voxels,
    filters,
    matIds,
    voxelCount,
  }
}

export interface MechaHeader {
  name: string
  description: string
  thumbnail: Uint8Array | null
}

/** 读取文件头（签名、版本、名称 / 描述 / 缩略图） */
function readMechaHeader(r: Reader): MechaHeader {
  const sig = r.string()
  if (sig !== 'DSPMechaAppearance') {
    throw new Error(sig.startsWith('DSP') ? `不是机甲蓝图文件（${sig}）` : '不是有效的 .mecha 文件')
  }
  r.i32()
  r.i32()
  r.i32()
  r.i32()
  const version = r.i32()
  let name = ''
  let description = ''
  let thumbnail: Uint8Array | null = null
  if (version >= 1) {
    name = r.string()
    description = r.string()
    const thumbLen = r.i32()
    if (thumbLen > 0) {
      if (thumbLen > 20 * 1024 * 1024) throw new Error('缩略图数据过大')
      thumbnail = r.bytes(thumbLen).slice()
    }
  }
  return { name, description, thumbnail }
}

/** 只解析 .mecha 文件头（名称 / 描述 / 缩略图），用于列表预览 */
export function parseMechaHeader(buffer: ArrayBuffer): MechaHeader {
  return readMechaHeader(new Reader(buffer))
}

export function parseMecha(buffer: ArrayBuffer): MechaBlueprint {
  const r = new Reader(buffer)
  const { name, description, thumbnail } = readMechaHeader(r)
  const mainCount = r.i32()
  if (mainCount < 0 || mainCount > 1024) throw new Error('颜色数量异常')
  const mainColors: RGBA[] = DEFAULT_MAIN_COLORS.map((c) => [...c] as RGBA)
  for (let i = 0; i < mainCount; i++) {
    const c = r.color()
    if (i < 8) mainColors[i] = c
  }
  const partColors: RGBA[][] = []
  for (let j = 0; j < 64; j++) {
    const row: RGBA[] = DEFAULT_MAIN_COLORS.map((c) => [...c] as RGBA)
    for (let k = 0; k < mainCount; k++) {
      const c = r.color()
      if (k < 8) row[k] = c
    }
    partColors.push(row)
  }
  const partHideMask = r.u64()
  const partCustomMask = r.u64()

  // 材质表
  const armorVersion = r.i32()
  const boneArrayLength = r.i32()
  if (boneArrayLength < 0 || boneArrayLength > 512) throw new Error('骨骼装甲数量异常')
  const bones: BoneArmorData[] = []
  for (let i = 1; i < boneArrayLength; i++) {
    if (r.i32() !== 0) {
      const bone = parseBoneArmor(r, i)
      if (
        bone.sizeX > 1 ||
        bone.sizeY > 1 ||
        bone.sizeZ > 1 ||
        bone.voxelCount > 0
      ) {
        bones.push(bone)
      }
    }
  }
  const materials: MechaMaterialData[] = []
  for (let i = 0; i < 8; i++) materials.push({ id: 0, protoId: 0, colors: [] })
  if (armorVersion >= 1) {
    const matCount = r.i32()
    for (let j = 0; j < matCount; j++) {
      const id = r.i32()
      const protoId = r.i32()
      const colorCount = r.i32()
      if (colorCount < 0 || colorCount > 64) throw new Error('材质颜色数量异常')
      const colors: RGBA[] = []
      for (let i = 0; i < colorCount; i++) colors.push(r.color())
      if (j < 8) materials[j] = { id, protoId, colors }
    }
  }

  return {
    name,
    description,
    thumbnail,
    mainColors,
    partColors,
    partHideMask,
    partCustomMask,
    bones,
    materials,
  }
}

class Writer {
  private chunks: Uint8Array[] = []
  private tmp = new ArrayBuffer(8)
  private view = new DataView(this.tmp)
  private text = new TextEncoder()

  u8(v: number) {
    this.view.setUint8(0, v & 0xff)
    this.chunks.push(new Uint8Array(this.tmp, 0, 1).slice())
  }

  i32(v: number) {
    this.view.setInt32(0, v, true)
    this.chunks.push(new Uint8Array(this.tmp, 0, 4).slice())
  }

  u64(v: bigint) {
    this.view.setBigUint64(0, v, true)
    this.chunks.push(new Uint8Array(this.tmp, 0, 8).slice())
  }

  f32(v: number) {
    this.view.setFloat32(0, v, true)
    this.chunks.push(new Uint8Array(this.tmp, 0, 4).slice())
  }

  bytes(v: Uint8Array) {
    this.chunks.push(v)
  }

  string(v: string) {
    const raw = this.text.encode(v)
    let n = raw.length
    do {
      let b = n & 0x7f
      n >>>= 7
      if (n) b |= 0x80
      this.u8(b)
    } while (n)
    this.bytes(raw)
  }

  color(c: RGBA) {
    this.bytes(new Uint8Array([c[0], c[1], c[2], c[3]]))
  }

  finish(): ArrayBuffer {
    let total = 0
    for (const c of this.chunks) total += c.length
    const out = new Uint8Array(total)
    let offset = 0
    for (const c of this.chunks) {
      out.set(c, offset)
      offset += c.length
    }
    return out.buffer
  }
}

function writeBoneArmor(w: Writer, bone: BoneArmorData) {
  w.u8(1)
  w.u8(bone.sizeX)
  w.u8(bone.sizeY)
  w.u8(bone.sizeZ)
  w.u8(bone.voxelSize)
  w.u8(bone.hide ? 1 : 0)
  for (const v of bone.position) w.f32(v)
  for (const v of bone.rotation) w.f32(v)
  for (const v of bone.scale) w.f32(v)
  w.i32(bone.voxels.length)
  w.bytes(bone.voxels)
  w.i32(bone.filters.length)
  for (const f of bone.filters) {
    w.i32(f.kind)
    w.u8(0)
    w.u8(f.axis)
    w.u8(f.size)
    if (f.kind === 2) {
      w.u8(f.length)
      w.i32(f.angle)
    } else {
      if (f.kind === 3) w.u8(f.length)
      for (let i = 0; i <= f.size; i++) {
        const p = f.points[i] ?? [0, 0]
        w.i32(f.states[i] ?? 0)
        w.f32(p[0])
        w.f32(p[1])
      }
    }
  }
  for (let i = 0; i < 8; i++) w.i32(bone.matIds[i] ?? 0)
  w.i32(1048231936 + bone.boneId)
}

/** 写出 .mecha 二进制 */
export function serializeMecha(bp: MechaBlueprint): ArrayBuffer {
  const w = new Writer()
  w.string('DSPMechaAppearance')
  w.i32(0)
  w.i32(0)
  w.i32(0)
  w.i32(0)
  w.i32(1)
  w.string(bp.name ?? '')
  w.string(bp.description ?? '')
  if (bp.thumbnail && bp.thumbnail.length > 0) {
    w.i32(bp.thumbnail.length)
    w.bytes(bp.thumbnail)
  } else {
    w.i32(0)
  }
  const mainCount = bp.mainColors.length
  w.i32(mainCount)
  for (const c of bp.mainColors) w.color(c)
  for (let j = 0; j < 64; j++) {
    const row = bp.partColors[j] ?? bp.mainColors
    for (let k = 0; k < mainCount; k++) w.color(row[k] ?? bp.mainColors[k])
  }
  w.u64(bp.partHideMask)
  w.u64(bp.partCustomMask)
  w.i32(1)
  const boneArrayLength = 256
  const boneById = new Map(bp.bones.map((b) => [b.boneId, b]))
  w.i32(boneArrayLength)
  for (let i = 1; i < boneArrayLength; i++) {
    const bone = boneById.get(i)
    if (!bone) {
      w.i32(0)
    } else {
      w.i32(i)
      writeBoneArmor(w, bone)
    }
  }
  w.i32(8)
  for (let i = 0; i < 8; i++) {
    const mat = bp.materials[i]
    const colors = mat?.colors ?? []
    w.i32(mat?.id ?? 0)
    w.i32(mat?.protoId ?? 0)
    w.i32(colors.length)
    for (const c of colors) w.color(c)
  }
  return w.finish()
}

/** 默认机甲外观：启用全部部件、使用默认主色板，无自定义颜色与体素装甲 */
export function createDefaultMechaBlueprint(defaultMaterialColors?: number[][]): MechaBlueprint {
  const mainColors: RGBA[] = DEFAULT_MAIN_COLORS.map((c) => [c[0], c[1], c[2], c[3]] as RGBA)
  const partColors: RGBA[][] = []
  for (let i = 0; i < 64; i++) partColors.push(mainColors.map((c) => [c[0], c[1], c[2], c[3]] as RGBA))
  const materials: MechaMaterialData[] = []
  const protoColors: RGBA[] = (defaultMaterialColors ?? []).map((c) => [c[0], c[1], c[2], c[3] ?? 255] as RGBA)
  for (let i = 0; i < 8; i++) materials.push({ id: 0, protoId: 0, colors: protoColors.map((c) => [...c] as RGBA) })
  return {
    name: '',
    description: '',
    thumbnail: null,
    mainColors,
    partColors,
    partHideMask: 0n,
    partCustomMask: 0n,
    bones: [],
    materials,
  }
}