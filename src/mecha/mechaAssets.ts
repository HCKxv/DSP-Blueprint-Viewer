/** 机甲预览的 3D 资源（经 IndexedDB 缓存）；model/armor 基础数据随工具打包，不走 IndexedDB */
import * as THREE from 'three'
import modelJson from '../assets/mecha/model.json'
import armorJson from '../assets/mecha/armor.json'
import rigUrl from '../assets/mecha/rig.json?url'
import voxelShapeUrl from '../assets/mecha/voxelshape.json?url'
import voxtexUrl from '../assets/mecha/voxtex.json?url'
import rigBinUrl from '../assets/mecha/rig.bin?url'
import texArmorA from '../assets/mecha/tex/armor-a.png?url'
import texArmorChannel from '../assets/mecha/tex/armor-channel.png?url'
import texArmorN from '../assets/mecha/tex/armor-n.png?url'
import texArmorPbr from '../assets/mecha/tex/armor-pbr.png?url'
import texSkeletonA from '../assets/mecha/tex/skeleton-a.png?url'
import texSkeletonN from '../assets/mecha/tex/skeleton-n.png?url'
import texSkeletonPbr from '../assets/mecha/tex/skeleton-pbr.png?url'
import texArmorLightE from '../assets/mecha/tex/armor-light-e.png?url'
import texArmorLightN from '../assets/mecha/tex/armor-light-n.png?url'
import texArmorLightPbr from '../assets/mecha/tex/armor-light-pbr.png?url'
import sampleIcarusIUrl from '../assets/mecha/samples/Icarus-I.mecha?url'
import sampleIcarusIIUrl from '../assets/mecha/samples/Icarus-II.mecha?url'
import sampleIcarusIIIUrl from '../assets/mecha/samples/Icarus-III.mecha?url'
import type { VoxelShapeTable } from './voxel'
import type { MechaBlueprint } from './mechaParser'
import { loadMechaAssetBuffer } from './mechaAssetStore'

export interface PartRendererMeta {
  materialIndex: number
  vertexCount: number
  indexCount: number
  offsets: { pos: number; nrm: number; uv: number; idx: number }
  bounds: [number[], number[]]
}

export interface PartMeta {
  partId: number
  name: string
  /** 部件键名 */
  key?: string
  /** 主渲染器材质槽：0 armor / 1 skeleton / 2 armor-light / 3 skeleton-light */
  materialIndex: number
  paletteUse: number[]
  mirrorId: number
  vertexCount: number
  indexCount: number
  offsets: { pos: number; nrm: number; uv: number; idx: number }
  bounds: [number[], number[]]
  hasMorph: boolean
  /** 同一部件下的附加渲染器（发光条等） */
  extraRenderers?: PartRendererMeta[]
}

export interface BoneMeta {
  boneId: number
  name: string
  key: string
  subIdx: number
  voxelSize: number
  durability: number
  defBox: [number, number, number]
  maxBox: [number, number, number]
  mirrorId: number
  /** 0 = LeftHanded，1 = RightHanded */
  chirality: number
  /** 列主序 4×4（可直接 matrix.fromArray） */
  matrix: number[]
  go: string
}

export interface ModelData {
  parts: PartMeta[]
  bones: BoneMeta[]
}

export interface RigMeshMeta {
  vertexCount: number
  indexCount: number
  offsets: { pos: number; nrm: number; uv: number; skinIndex: number; skinWeight: number; idx: number }
}

export interface RigClipMeta {
  offset: number
  frames: number
  fps: number
  duration: number
  boneCount: number
}

export interface RigData {
  bones: { path: string }[]
  /** 每根骨骼的列主序绑定姿势逆矩阵（three 坐标） */
  bindInverses: number[][]
  meshes: Record<string, RigMeshMeta>
  clips: Record<string, RigClipMeta>
  voxelAnchors: Record<string, { bone: number; local: number[] }>
}

export interface ArmorMaterialSetting {
  protoId: number
  name: string
  itemId: number
  colors: number[][]
  canModifyColor: boolean
  transparent: boolean
  cost: number
  durability: number
  density: number
}

export interface ArmorConfig {
  materials: ArmorMaterialSetting[]
  properties: { x: number; y: number }[]
}

/** 机甲基础数据 */
export const MECHA_MODEL: ModelData = modelJson as unknown as ModelData
/** 装甲材质配置与部件停用修正 */
export const MECHA_ARMOR: ArmorConfig = armorJson as unknown as ArmorConfig
/** 默认部件 ID 列表（蓝图显隐计算用） */
export const MECHA_PART_IDS: number[] = MECHA_MODEL.parts.map((p) => p.partId)

export const TEXTURE_NAMES = [
  'armor-a',
  'armor-channel',
  'armor-n',
  'armor-pbr',
  'skeleton-a',
  'skeleton-n',
  'skeleton-pbr',
  'armor-light-e',
  'armor-light-n',
  'armor-light-pbr',
] as const

export type TextureName = (typeof TEXTURE_NAMES)[number]

/** 贴图 → 打包后的 URL */
const TEXTURE_URLS: Record<TextureName, string> = {
  'armor-a': texArmorA,
  'armor-channel': texArmorChannel,
  'armor-n': texArmorN,
  'armor-pbr': texArmorPbr,
  'skeleton-a': texSkeletonA,
  'skeleton-n': texSkeletonN,
  'skeleton-pbr': texSkeletonPbr,
  'armor-light-e': texArmorLightE,
  'armor-light-n': texArmorLightN,
  'armor-light-pbr': texArmorLightPbr,
}

/** 以 sRGB 编码读取的颜色贴图；其余为线性数据贴图（遮罩 / 法线 / PBR） */
function isColorTexture(name: TextureName): boolean {
  return name === 'armor-a' || name === 'skeleton-a' || name === 'armor-light-e'
}

export interface MechaAssets {
  model: ModelData
  rig: RigData
  armor: ArmorConfig
  shapes: VoxelShapeTable
  rigBin: ArrayBuffer
  textures: Record<TextureName, THREE.Texture>
}

let assetsPromise: Promise<MechaAssets> | null = null
const textDecoder = new TextDecoder()

function parseJsonAsset<T>(buffer: ArrayBuffer, label: string): T {
  try {
    return JSON.parse(textDecoder.decode(buffer)) as T
  } catch {
    throw new Error(`资源解析失败：${label}`)
  }
}

function bufferToTexture(
  buffer: ArrayBuffer,
  name: string,
  configure: (tex: THREE.Texture) => void,
): Promise<THREE.Texture> {
  const blobUrl = URL.createObjectURL(new Blob([buffer], { type: 'image/png' }))
  const loader = new THREE.TextureLoader()
  return new Promise((resolve, reject) => {
    loader.load(
      blobUrl,
      (tex) => {
        URL.revokeObjectURL(blobUrl)
        configure(tex)
        resolve(tex)
      },
      undefined,
      () => {
        URL.revokeObjectURL(blobUrl)
        reject(new Error(`贴图加载失败：${name}`))
      },
    )
  })
}

function loadTexture(name: TextureName): Promise<THREE.Texture> {
  return loadMechaAssetBuffer(`tex/${name}.png`, TEXTURE_URLS[name], 'image/png', `${name}.png`).then(
    (buffer) =>
      bufferToTexture(buffer, name, (tex) => {
        tex.colorSpace = isColorTexture(name) ? THREE.SRGBColorSpace : THREE.NoColorSpace
        tex.anisotropy = 8
        tex.wrapS = THREE.RepeatWrapping
        tex.wrapT = THREE.RepeatWrapping
      }),
  )
}

/** 加载 3D 预览所需的静态资源（优先读 IndexedDB 缓存，只加载一次） */
export function loadMechaAssets(): Promise<MechaAssets> {
  if (!assetsPromise) {
    assetsPromise = (async () => {
      const [
        rigBuf,
        shapesBuf,
        voxtexBuf,
        rigBin,
        texEntries,
      ] = await Promise.all([
        loadMechaAssetBuffer('rig.json', rigUrl, 'application/json'),
        loadMechaAssetBuffer('voxelshape.json', voxelShapeUrl, 'application/json'),
        loadMechaAssetBuffer('voxtex.json', voxtexUrl, 'application/json'),
        loadMechaAssetBuffer('rig.bin', rigBinUrl, 'application/octet-stream'),
        Promise.all(TEXTURE_NAMES.map(async (n) => [n, await loadTexture(n)] as const)),
      ])
      const textures = Object.fromEntries(texEntries) as Record<TextureName, THREE.Texture>
      const rig = parseJsonAsset<RigData>(rigBuf, 'rig.json')
      const shapes = parseJsonAsset<VoxelShapeTable>(shapesBuf, 'voxelshape.json')
      const voxtex = parseJsonAsset<VoxelMaterialTexMeta[]>(voxtexBuf, 'voxtex.json')
      VOXEL_MATERIAL_TEX.splice(0, VOXEL_MATERIAL_TEX.length, ...voxtex)
      return {
        model: MECHA_MODEL,
        armor: MECHA_ARMOR,
        rig,
        shapes,
        rigBin,
        textures,
      }
    })()
    // 失败后允许重试
    assetsPromise.catch(() => { assetsPromise = null })
  }
  return assetsPromise
}

/** 内置示例 .mecha */
export const SAMPLE_MECHAS = [
  { file: 'Icarus-I', label: 'Icarus I', url: sampleIcarusIUrl },
  { file: 'Icarus-II', label: 'Icarus II', url: sampleIcarusIIUrl },
  { file: 'Icarus-III', label: 'Icarus III', url: sampleIcarusIIIUrl },
]

/** 加载内置示例 .mecha（同样走 IndexedDB 资源缓存） */
export async function loadSampleMecha(name: string): Promise<ArrayBuffer> {
  const entry = SAMPLE_MECHAS.find((s) => s.file === name)
  if (!entry) throw new Error(`未知示例：${name}`)
  return await loadMechaAssetBuffer(
    `samples/${entry.file}.mecha`,
    entry.url,
    'application/octet-stream',
    `${name}.mecha`,
  )
}

// ── 体素材质贴图 ──

export interface VoxelMaterialTexMeta {
  protoId: number
  glass: boolean
  /** 玻璃透明度 */
  colorAlpha: number
  albedoMult: number
  normalMult: number
  metalMult: number
  smoothMult: number
  paintK: number
  emissionMult: number
  /** UV 缩放 */
  tileSize: number
  /** 贴图文件名；缺省使用白/平法线/黑占位 */
  a?: string
  n?: string
  s?: string
  pa?: string
  pn?: string
}

/** 体素材质贴图与着色参数（随机甲静态资源一起加载后填充） */
export const VOXEL_MATERIAL_TEX: VoxelMaterialTexMeta[] = []

export interface VoxelTextureSet {
  main: THREE.Texture
  normal: THREE.Texture
  ms: THREE.Texture
  paint: THREE.Texture
  paintNormal: THREE.Texture
}

const VOXEL_TEX_URLS = import.meta.glob('../assets/mecha/voxtex/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

function voxelTexUrl(file: string): string | undefined {
  return VOXEL_TEX_URLS[`../assets/mecha/voxtex/${file}`]
}

let voxelFallbackTextures: Omit<VoxelTextureSet, 'paint' | 'paintNormal'> & { paint: THREE.Texture; paintNormal: THREE.Texture } | null = null

function makeDataTexture(data: Uint8Array, colorSpace: THREE.ColorSpace): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat)
  tex.colorSpace = colorSpace
  tex.needsUpdate = true
  return tex
}

function getVoxelFallbackTextures() {
  if (!voxelFallbackTextures) {
    // 默认贴图：白 / 平法线 / 黑
    const white = makeDataTexture(new Uint8Array([255, 255, 255, 255]), THREE.SRGBColorSpace)
    const flatNormal = makeDataTexture(new Uint8Array([128, 128, 255, 255]), THREE.NoColorSpace)
    const black = makeDataTexture(new Uint8Array([0, 0, 0, 255]), THREE.NoColorSpace)
    voxelFallbackTextures = { main: white, normal: flatNormal, ms: black, paint: white, paintNormal: flatNormal }
  }
  return voxelFallbackTextures
}

const voxelTexSets = new Map<number, VoxelTextureSet>()
const voxelTexPromises = new Map<number, Promise<VoxelTextureSet>>()

/** 已加载完成的体素材质贴图（未加载时返回 null） */
export function getVoxelTextures(protoId: number): VoxelTextureSet | null {
  return voxelTexSets.get(protoId) ?? null
}

function loadVoxelTexFile(
  file: string,
  url: string,
  colorSpace: THREE.ColorSpace,
): Promise<THREE.Texture> {
  return loadMechaAssetBuffer(`voxtex/${file}`, url, 'image/png', file).then((buffer) =>
    bufferToTexture(buffer, file, (tex) => {
      tex.colorSpace = colorSpace
      tex.anisotropy = 8
      tex.wrapS = THREE.RepeatWrapping
      tex.wrapT = THREE.RepeatWrapping
    }),
  )
}

/** 按需加载体素材质贴图并缓存（配置了文件的贴图必须加载成功，未配置的用默认贴图） */
export function loadVoxelTextures(protoId: number): Promise<VoxelTextureSet> {
  const cached = voxelTexSets.get(protoId)
  if (cached) return Promise.resolve(cached)
  const pending = voxelTexPromises.get(protoId)
  if (pending) return pending
  const meta = VOXEL_MATERIAL_TEX.find((m) => m.protoId === protoId) ?? VOXEL_MATERIAL_TEX[0]
  const fb = getVoxelFallbackTextures()
  const load = (file: string | undefined, colorSpace: THREE.ColorSpace, fallback: THREE.Texture) => {
    if (!file) return Promise.resolve(fallback)
    const url = voxelTexUrl(file)
    return url ? loadVoxelTexFile(file, url, colorSpace) : Promise.reject(new Error(`体素材质贴图不存在：${file}`))
  }
  const promise = Promise.all([
    load(meta?.a, THREE.SRGBColorSpace, fb.main),
    load(meta?.n, THREE.NoColorSpace, fb.normal),
    load(meta?.s, THREE.NoColorSpace, fb.ms),
    load(meta?.pa, THREE.SRGBColorSpace, fb.paint),
    load(meta?.pn, THREE.NoColorSpace, fb.paintNormal),
  ]).then(
    ([main, normal, ms, paint, paintNormal]) => {
      const set: VoxelTextureSet = { main, normal, ms, paint, paintNormal }
      voxelTexSets.set(protoId, set)
      voxelTexPromises.delete(protoId)
      return set
    },
    (error) => {
      voxelTexPromises.delete(protoId)
      throw error
    },
  )
  voxelTexPromises.set(protoId, promise)
  return promise
}

/** 根据蓝图加载并缓存用到的体素材质贴图 */
export async function loadBlueprintVoxelTextures(bp: MechaBlueprint): Promise<void> {
  if (!bp.bones.some((bone) => bone.voxelCount > 0)) return
  const matCount = MECHA_ARMOR.materials.length || 30
  const protoIds = new Set<number>()
  for (const mat of bp.materials) protoIds.add(Math.abs(mat?.protoId ?? 0) % matCount)
  await Promise.all([...protoIds].map((protoId) => loadVoxelTextures(protoId)))
}