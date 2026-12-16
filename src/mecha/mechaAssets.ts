/** 机甲预览静态资源 */
import * as THREE from 'three'
import modelJson from '../assets/mecha/model.json'
import rigJson from '../assets/mecha/rig.json'
import armorJson from '../assets/mecha/armor.json'
import voxelShapeJson from '../assets/mecha/voxelshape.json'
import voxtexJson from '../assets/mecha/voxtex.json'
import partsBinUrl from '../assets/mecha/parts.bin?url'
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
  partsBin: ArrayBuffer
  rigBin: ArrayBuffer
  textures: Record<TextureName, THREE.Texture>
}

let assetsPromise: Promise<MechaAssets> | null = null

async function fetchBinary(url: string, label: string): Promise<ArrayBuffer> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`资源加载失败：${label}（${res.status}）`)
  return await res.arrayBuffer()
}

function loadTexture(name: TextureName): Promise<THREE.Texture> {
  const loader = new THREE.TextureLoader()
  return new Promise((resolve, reject) => {
    loader.load(
      TEXTURE_URLS[name],
      (tex) => {
        tex.colorSpace = isColorTexture(name) ? THREE.SRGBColorSpace : THREE.NoColorSpace
        tex.anisotropy = 8
        tex.wrapS = THREE.RepeatWrapping
        tex.wrapT = THREE.RepeatWrapping
        resolve(tex)
      },
      undefined,
      () => reject(new Error(`贴图加载失败：${name}`)),
    )
  })
}

/** 加载机甲静态资源（只加载一次，全局缓存） */
export function loadMechaAssets(): Promise<MechaAssets> {
  if (!assetsPromise) {
    assetsPromise = (async () => {
      const [partsBin, rigBin, texEntries] = await Promise.all([
        fetchBinary(partsBinUrl, 'parts.bin'),
        fetchBinary(rigBinUrl, 'rig.bin'),
        Promise.all(TEXTURE_NAMES.map(async (n) => [n, await loadTexture(n)] as const)),
      ])
      const textures = Object.fromEntries(texEntries) as Record<TextureName, THREE.Texture>
      const model = modelJson as unknown as ModelData
      const rig = rigJson as unknown as RigData
      const armor = armorJson as unknown as ArmorConfig
      const shapes = voxelShapeJson as unknown as VoxelShapeTable
      return { model, rig, armor, shapes, partsBin, rigBin, textures }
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

/** 加载内置示例 .mecha */
export async function loadSampleMecha(name: string): Promise<ArrayBuffer> {
  const entry = SAMPLE_MECHAS.find((s) => s.file === name)
  if (!entry) throw new Error(`未知示例：${name}`)
  return await fetchBinary(entry.url, `${name}.mecha`)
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

/** 体素材质贴图与着色参数 */
export const VOXEL_MATERIAL_TEX = voxtexJson as unknown as VoxelMaterialTexMeta[]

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

/** 已加载返回真实贴图，否则返回占位贴图 */
export function getVoxelTexturesOrDefault(protoId: number): VoxelTextureSet {
  return voxelTexSets.get(protoId) ?? getVoxelFallbackTextures()
}

function loadVoxelTexFile(url: string, colorSpace: THREE.ColorSpace): Promise<THREE.Texture> {
  const loader = new THREE.TextureLoader()
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = colorSpace
        tex.anisotropy = 8
        tex.wrapS = THREE.RepeatWrapping
        tex.wrapT = THREE.RepeatWrapping
        resolve(tex)
      },
      undefined,
      () => reject(new Error(`体素贴图加载失败：${url}`)),
    )
  })
}

/** 按需加载体素材质贴图并缓存 */
export function loadVoxelTextures(protoId: number): Promise<VoxelTextureSet> {
  const cached = voxelTexSets.get(protoId)
  if (cached) return Promise.resolve(cached)
  const pending = voxelTexPromises.get(protoId)
  if (pending) return pending
  const meta = VOXEL_MATERIAL_TEX.find((m) => m.protoId === protoId) ?? VOXEL_MATERIAL_TEX[0]
  const fb = getVoxelFallbackTextures()
  const load = (file: string | undefined, colorSpace: THREE.ColorSpace, fallback: THREE.Texture) => {
    const url = file ? voxelTexUrl(file) : undefined
    return url ? loadVoxelTexFile(url, colorSpace).catch(() => fallback) : Promise.resolve(fallback)
  }
  const promise = Promise.all([
    load(meta.a, THREE.SRGBColorSpace, fb.main),
    load(meta.n, THREE.NoColorSpace, fb.normal),
    load(meta.s, THREE.NoColorSpace, fb.ms),
    load(meta.pa, THREE.SRGBColorSpace, fb.paint),
    load(meta.pn, THREE.NoColorSpace, fb.paintNormal),
  ]).then(([main, normal, ms, paint, paintNormal]) => {
    const set: VoxelTextureSet = { main, normal, ms, paint, paintNormal }
    voxelTexSets.set(protoId, set)
    voxelTexPromises.delete(protoId)
    return set
  })
  voxelTexPromises.set(protoId, promise)
  return promise
}