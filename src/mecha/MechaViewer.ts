/** 机甲外观 3D 预览器 */
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import type { MechaBlueprint } from './mechaParser'
import { computeVoxelMesh } from './voxel'
import type { BoneMeta, MechaAssets, PartMeta, RigData, RigMeshMeta } from './mechaAssets'
import {
  VOXEL_MATERIAL_TEX,
  getVoxelTextures,
  getVoxelTexturesOrDefault,
  loadVoxelTextures,
  type VoxelTextureSet,
} from './mechaAssets'

function srgbColor(c: number[] | undefined, fallback = '#808080'): THREE.Color {
  if (!c) return new THREE.Color(fallback)
  return new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace)
}

function makeConjZ(): THREE.Matrix4 {
  return new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)
}

const CONJ_Z = makeConjZ()

/** C·m·C（C = diag(1,1,-1,1)）：Unity 局部变换换算到 three 坐标（z 取反） */
function conjZ(m: THREE.Matrix4): THREE.Matrix4 {
  return new THREE.Matrix4().multiplyMatrices(CONJ_Z, m).multiply(CONJ_Z)
}

function trsMatrix(pos: ArrayLike<number>, quat: ArrayLike<number> | null, scale: ArrayLike<number>): THREE.Matrix4 {
  const p = new THREE.Vector3(pos[0], pos[1], pos[2])
  const q = quat
    ? new THREE.Quaternion(quat[0], quat[1], quat[2], quat[3]).normalize()
    : new THREE.Quaternion()
  const s = new THREE.Vector3(scale[0], scale[1], scale[2])
  return new THREE.Matrix4().compose(p, q, s)
}

/** 与 .mecha-stage-wrap 一致的径向渐变背景 */
function createStageBackground(): THREE.CanvasTexture {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const cx = size * 0.5
  const cy = size * 0.66
  const rx = size * 0.9
  const ry = size * 0.7
  ctx.save()
  ctx.translate(0, cy)
  ctx.scale(1, ry / rx)
  ctx.translate(0, -cy)
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx)
  g.addColorStop(0, '#1a3159')
  g.addColorStop(0.38, '#10203c')
  g.addColorStop(0.7, '#0a1223')
  g.addColorStop(1, '#060a14')
  ctx.fillStyle = g
  ctx.fillRect(0, -size * 2, size, size * 5)
  ctx.restore()
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 金属反射用的高对比灯箱环境 */
function createMechaEnvScene(): THREE.Scene {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x05070c)

  const panel = (
    w: number, h: number,
    color: number, intensity: number,
    pos: [number, number, number],
    lookAt: [number, number, number] = [0, 1.6, 0],
  ) => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(color),
      emissiveIntensity: intensity,
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat)
    mesh.position.set(pos[0], pos[1], pos[2])
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2])
    scene.add(mesh)
  }

  panel(4.2, 3.2, 0xffffff, 7.5, [-3.2, 4.6, -3.4])
  panel(2.6, 4.0, 0xffffff, 4.2, [-5.2, 2.4, -1.2])
  panel(1.0, 3.6, 0xfff2e2, 4.5, [4.6, 2.2, -2.8])
  panel(2.4, 3.4, 0xb8d4ff, 4.0, [3.4, 3.0, 3.8])
  panel(5.0, 0.7, 0xffffff, 3.2, [0.4, 5.6, 0.8])
  panel(4.0, 2.0, 0x2a3a55, 0.8, [0, -1.8, -1.5])

  return scene
}

const STAGE_GROUND_COLOR = 0x2e333c
const STAGE_GRID_LINE_COLOR = 0x6b7c96
const STAGE_GRID_STEP = 0.5
/** 网格线半宽（米），用于解析滤波抗闪烁 */
const STAGE_GRID_HALF_WIDTH = 0.008
/** 地板尺寸，延伸至地平线 */
const STAGE_FLOOR_SIZE = 14000

interface VoxelPaletteMaterial {
  material: THREE.MeshStandardMaterial
  color: THREE.Color
  transparent: boolean
  /** 带自发光（矩阵类），需要进入泛光通道 */
  glow: boolean
}

/** 自发光 HDR 增益 */
const VOXEL_EMISSIVE_SCALE = 1.0

/** 自发光进入 Bloom 的最低峰值亮度 */
const VOXEL_MIN_EMISSION_BRIGHTNESS = 3.0

/** Bloom 与色彩分级参数 */
const PPS_BLOOM_THRESHOLD_LINEAR = 1.4
const PPS_BLOOM_SOFT_KNEE = 0.4
const PPS_BLOOM_STRENGTH = 0.15
const PPS_BLOOM_RADIUS = 0.55
const PPS_GRADE_SATURATION = 1.0
const PPS_GRADE_CONTRAST = 1.0
/** 整体曝光补偿 */
const PPS_EXPOSURE = 1.35

interface PartRendererSlot {
  mesh: THREE.Mesh
  materialIndex: number
}

export type MechaAction = 'default' | 'walk' | 'fly' | 'mining'

const ACTION_CLIP: Record<Exclude<MechaAction, 'default'>, string> = {
  walk: 'run',
  fly: 'fly',
  mining: 'mining',
}

interface RigAnchorEntry {
  boneId: number
  bone: number
  local: THREE.Matrix4
  matrix: THREE.Matrix4
}

/** 部件材质槽 */
const MAT_ARMOR = 0
const MAT_SKELETON = 1
const MAT_ARMOR_LIGHT = 2
const MAT_SKELETON_LIGHT = 3

/** ACEScc 对数空间的饱和度/对比度分级 */
const PpsColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    saturation: { value: PPS_GRADE_SATURATION },
    contrast: { value: PPS_GRADE_CONTRAST },
    exposure: { value: PPS_EXPOSURE },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float saturation;
    uniform float contrast;
    uniform float exposure;
    varying vec2 vUv;

    vec3 acesccEncode(vec3 c) {
      vec3 hi = (log2(max(c, vec3(1.0e-6))) + 9.72) / 17.52;
      vec3 lo = (log2(c * 0.5 + 0.000015) + 9.72) / 17.52;
      return mix(hi, lo, step(c, vec3(0.000031)));
    }
    vec3 acesccDecode(vec3 x) {
      vec3 e = exp2(x * 17.52 - 9.72);
      vec3 hi = e;
      vec3 lo = 2.0 * (e - 0.000015);
      return max(mix(hi, lo, step(x, vec3(-0.301370))), vec3(0.0));
    }

    vec3 compressHdr(vec3 c) {
      // 保色高光压缩：超过 1.0 时按最大通道等比压到渐近线 1.3
      float m = max(c.r, max(c.g, c.b));
      if (m > 1.0) {
        const float A = 0.15;
        float m2 = 1.0 + A * (1.0 - exp(-(m - 1.0) / A));
        return c * (m2 / m);
      }
      return c;
    }

    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 hdr = compressHdr(max(src.rgb * exposure, vec3(0.0)));
      vec3 logc = acesccEncode(hdr);
      float luma = dot(logc, vec3(0.2126, 0.7152, 0.0722));
      logc = mix(vec3(luma), logc, saturation);
      logc = (logc - 0.413588) * contrast + 0.413588;
      vec3 graded = acesccDecode(logc);
      gl_FragColor = vec4(graded, src.a);
    }
  `,
}

/** 以 max(r,g,b) 和 softKnee 替换 UnrealBloomPass 的预过滤 */
function applyPpsBloomPrefilter(pass: UnrealBloomPass, thresholdLinear: number, softKnee: number) {
  const knee = thresholdLinear * softKnee + 1e-5
  const internal = pass as unknown as {
    highPassUniforms: Record<string, THREE.IUniform>
    materialHighPassFilter: THREE.ShaderMaterial
  }
  internal.highPassUniforms['ppsThreshold'] = { value: thresholdLinear }
  internal.highPassUniforms['ppsKnee'] = { value: knee }
  internal.highPassUniforms['ppsCurveZ'] = { value: 0.25 / knee }
  internal.materialHighPassFilter.fragmentShader = /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float ppsThreshold;
    uniform float ppsKnee;
    uniform float ppsCurveZ;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 color = min(texel.rgb, vec3(65504.0));
      float brightness = max(color.r, max(color.g, color.b));
      float soft = clamp(brightness - ppsThreshold + ppsKnee, 0.0, 2.0 * ppsKnee);
      soft = soft * soft * ppsCurveZ;
      float contribution = max(soft, brightness - ppsThreshold);
      contribution /= max(brightness, 1e-4);
      gl_FragColor = vec4(color * contribution, 1.0);
    }
  `
  internal.materialHighPassFilter.needsUpdate = true
}

interface PaletteUniformOptions {
  /** 调色板遮罩贴图 */
  maskTexture?: THREE.Texture
  /** 单一调色板颜色 */
  solidPalette?: THREE.Color
  pal0?: THREE.Color
  pal1?: THREE.Color
  pal2?: THREE.Color
  /** 底色倍率 */
  albedoMultiplier: number
  /** 高光色（调色板 1/2 通道） */
  spec12: THREE.Color
  /** 高光色（调色板 3 通道） */
  spec3: THREE.Color
  /** 纯色遮罩使用的高光通道 */
  solidSpec?: 'spec3' | 'spec12'
  /** 发光件高亮时向亮白偏移，并压出暗部对比 */
  hotEmission?: boolean
  /** 发光遮罩对比指数 */
  emissionGamma?: number
  cacheKey: string
}

export class MechaViewer {
  private container: HTMLElement
  private renderer: THREE.WebGLRenderer
  private canvas: HTMLCanvasElement
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private composer: EffectComposer
  private bloomPass: UnrealBloomPass
  private gradingPass: ShaderPass
  private stageBg: THREE.Texture
  private pmrem: THREE.PMREMGenerator
  private envRT: THREE.WebGLRenderTarget | null = null
  private resizeObserver: ResizeObserver | null = null
  private raf = 0
  private disposed = false
  private assets: MechaAssets | null = null
  private whiteTexture: THREE.DataTexture
  private keyLight: THREE.DirectionalLight | null = null
  private readonly lightFwd = new THREE.Vector3()
  private readonly lightRight = new THREE.Vector3()
  private readonly lightDir = new THREE.Vector3()

  private root = new THREE.Group()
  private originalGroup = new THREE.Group()
  private voxelGroup = new THREE.Group()

  private partGeoms: THREE.BufferGeometry[] = []
  private partGroups = new Map<number, THREE.Group>()
  private partRenderers = new Map<number, PartRendererSlot[]>()
  private partMats: THREE.Material[] = []
  private voxelMats: VoxelPaletteMaterial[] = []
  private boneGroups = new Map<number, THREE.Group>()
  private boneMatrixCache = new Map<number, THREE.Matrix4>()

  // 骨骼蒙皮动画
  private rig: RigData | null = null
  private rigBones: THREE.Bone[] = []
  private rigSkeleton: THREE.Skeleton | null = null
  private rigClipTracks = new Map<string, { pos: Float32Array; quat: Float32Array }>()
  private rigAnchors: RigAnchorEntry[] = []
  private readonly rigBindIdentity = new THREE.Matrix4()
  private readonly flyLiftMatrix = new THREE.Matrix4().makeTranslation(0, 0.9, 0)
  private readonly rigTmpPos = new THREE.Vector3()
  private readonly rigTmpQuat = new THREE.Quaternion()
  private readonly rigTmpScale = new THREE.Vector3(1, 1, 1)
  private readonly rigTmpQuatArr = new Float32Array(4)
  private mechaAction: MechaAction = 'default'
  private actionTime = 0

  private readonly defaultCamPos = new THREE.Vector3(2.55, 2.35, -6.05)
  private readonly defaultTarget = new THREE.Vector3(0, 1.58, 0)

  // 相机状态
  private camYaw = 0
  private camYawWanted = 0
  private camPitch = 0
  private camPitchWanted = 0
  private camDist = 6
  private camDistWanted = 6
  private readonly camTarget = new THREE.Vector3()
  private readonly camTargetWanted = new THREE.Vector3()
  private readonly camDefault = {
    yaw: 0,
    pitch: 0,
    dist: 6,
    target: new THREE.Vector3(),
  }
  private camAutoRotate = false
  private camLastTime = 0
  private dragButtons = new Set<number>()
  private dragLastX = 0
  private dragLastY = 0
  private dragAccumX = 0
  private dragAccumY = 0
  private wheelAccum = 0
  private touchPanning = false
  private touchRotating = false
  private touchLastX = 0
  private touchLastY = 0
  private readonly panRight = new THREE.Vector3()
  private readonly panUp = new THREE.Vector3()
  private readonly camTargetDesired = new THREE.Vector3()

  constructor(container: HTMLElement) {
    this.container = container
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    // 自发光在线性 HDR 下做泛光与分级，不经过色调映射
    this.renderer.toneMapping = THREE.NoToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    const canvas = this.renderer.domElement
    this.canvas = canvas
    canvas.style.display = 'block'
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    canvas.style.touchAction = 'none'
    container.appendChild(canvas)

    // skeleton-light 无贴图，用 1×1 白色贴图
    const white = new Uint8Array([255, 255, 255, 255])
    this.whiteTexture = new THREE.DataTexture(white, 1, 1, THREE.RGBAFormat)
    this.whiteTexture.colorSpace = THREE.SRGBColorSpace
    this.whiteTexture.needsUpdate = true

    this.scene = new THREE.Scene()
    const stageBg = createStageBackground()
    this.stageBg = stageBg
    this.scene.background = stageBg
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.05, 9000)
    const initialOffset = this.defaultCamPos.clone().sub(this.defaultTarget)
    this.camDist = this.camDistWanted = initialOffset.length()
    this.camPitch = this.camPitchWanted = THREE.MathUtils.radToDeg(
      Math.asin(initialOffset.y / initialOffset.length()),
    )
    this.camYaw = this.camYawWanted = THREE.MathUtils.radToDeg(Math.atan2(initialOffset.x, -initialOffset.z))
    this.camTarget.copy(this.defaultTarget)
    this.camTargetWanted.copy(this.defaultTarget)
    this.camDefault.yaw = this.camYaw
    this.camDefault.pitch = this.camPitch
    this.camDefault.dist = this.camDist
    this.camDefault.target.copy(this.defaultTarget)
    this.updateCameraTransform()
    this.bindCameraInput()

    this.pmrem = new THREE.PMREMGenerator(this.renderer)
    const envScene = createMechaEnvScene()
    this.envRT = this.pmrem.fromScene(envScene, 0.03)
    this.scene.environment = this.envRT.texture
    this.scene.environmentIntensity = 0.34

    const hemi = new THREE.HemisphereLight(0xfff2e2, 0x14100e, 0.055)
    this.scene.add(hemi)

    const key = new THREE.DirectionalLight(0xffffff, 1.25)
    this.keyLight = key
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.camera.near = 0.5
    key.shadow.camera.far = 14
    key.shadow.camera.left = -3.6
    key.shadow.camera.right = 3.6
    key.shadow.camera.top = 3.6
    key.shadow.camera.bottom = -3.6
    key.shadow.bias = -0.0004
    key.shadow.normalBias = 0.03
    key.target.position.set(0, 1.4, 0)
    this.scene.add(key, key.target)
    this.updateKeyLight()

    const fill = new THREE.DirectionalLight(0xf0f5ff, 0.36)
    fill.position.set(3.4, 2.2, -2.2)
    this.scene.add(fill)

    const rim = new THREE.DirectionalLight(0xcfe4ff, 0.22)
    rim.position.set(1.6, 3.4, 3.8)
    this.scene.add(rim)

    const under = new THREE.DirectionalLight(0x2a3a55, 0.018)
    under.position.set(-1.5, 0.4, -2.8)
    this.scene.add(under)

    this.buildStage()

    this.root.add(this.originalGroup, this.voxelGroup)
    this.scene.add(this.root)

    // 后处理：HDR 泛光 + 色彩分级
    // 先按最大通道阈值泛光，再分级，最后线性→sRGB 输出
    this.composer = new EffectComposer(this.renderer)
    this.composer.setPixelRatio(this.renderer.getPixelRatio())
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(1, 1),
      PPS_BLOOM_STRENGTH,
      PPS_BLOOM_RADIUS,
      PPS_BLOOM_THRESHOLD_LINEAR,
    )
    applyPpsBloomPrefilter(this.bloomPass, PPS_BLOOM_THRESHOLD_LINEAR, PPS_BLOOM_SOFT_KNEE)
    this.composer.addPass(this.bloomPass)
    this.gradingPass = new ShaderPass(PpsColorGradingShader)
    this.gradingPass.uniforms.saturation.value = PPS_GRADE_SATURATION
    this.gradingPass.uniforms.contrast.value = PPS_GRADE_CONTRAST
    this.composer.addPass(this.gradingPass)
    this.composer.addPass(new OutputPass())

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()
    this.tick()
  }

  private buildStage() {
    // 纯色地面加单色网格线，按屏幕覆盖宽度滤波以避免远处摩尔纹
    // 后处理会统一乘曝光，这里先除以曝光
    const exposureComp = 1 / PPS_EXPOSURE
    const floorMat = new THREE.ShaderMaterial({
      uniforms: {
        uBaseColor: { value: new THREE.Color(STAGE_GROUND_COLOR).multiplyScalar(exposureComp) },
        uLineColor: { value: new THREE.Color(STAGE_GRID_LINE_COLOR).multiplyScalar(exposureComp) },
        uGridStep: { value: STAGE_GRID_STEP },
        uLineHalfWidth: { value: STAGE_GRID_HALF_WIDTH },
        uLineOpacity: { value: 0.28 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uBaseColor;
        uniform vec3 uLineColor;
        uniform float uGridStep;
        uniform float uLineHalfWidth;
        uniform float uLineOpacity;
        varying vec3 vWorldPos;

        /** 周期脉冲的积分 */
        float pulseTrainIntegral(float x, float h) {
          float n = floor(x);
          float f = x - n;
          float shape;
          if (f < h) {
            shape = f;
          } else if (f <= 1.0 - h) {
            shape = h;
          } else {
            shape = f + 2.0 * h - 1.0;
          }
          return n * 2.0 * h + shape;
        }

        /** 覆盖宽度 fw 内的盒式滤波 */
        float filteredGridLine(float x, float h, float fw) {
          float x0 = x - 0.5 * fw;
          float x1 = x + 0.5 * fw;
          return clamp((pulseTrainIntegral(x1, h) - pulseTrainIntegral(x0, h)) / fw, 0.0, 1.0);
        }

        void main() {
          vec2 coord = vWorldPos.xz / uGridStep;
          vec2 fwCoord = max(fwidth(coord), vec2(1e-5));
          float hCoord = uLineHalfWidth / uGridStep;
          float gx = filteredGridLine(coord.x, hCoord, fwCoord.x);
          float gy = filteredGridLine(coord.y, hCoord, fwCoord.y);
          float gridLine = gx + gy - gx * gy;

          vec3 color = mix(uBaseColor, uLineColor, gridLine * uLineOpacity);
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    })
    // 细分降低投影精度抖动
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(STAGE_FLOOR_SIZE, STAGE_FLOOR_SIZE, 128, 128), floorMat)
    floor.rotation.x = -Math.PI / 2
    this.scene.add(floor)

    // 阴影承接面
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.ShadowMaterial({ color: 0x02040a, opacity: 0.5, depthWrite: false }),
    )
    shadowPlane.rotation.x = -Math.PI / 2
    shadowPlane.position.y = 0.001
    shadowPlane.receiveShadow = true
    this.scene.add(shadowPlane)
  }

  private bindCameraInput() {
    this.canvas.addEventListener('mousedown', this.onMouseDown)
    window.addEventListener('mousemove', this.onMouseMove)
    window.addEventListener('mouseup', this.onMouseUp)
    window.addEventListener('blur', this.onWindowBlur)
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false })
    this.canvas.addEventListener('contextmenu', this.onContextMenu)
    this.canvas.addEventListener('touchstart', this.onTouchStart, { passive: false })
    this.canvas.addEventListener('touchmove', this.onTouchMove, { passive: false })
    this.canvas.addEventListener('touchend', this.onTouchEnd, { passive: false })
    this.canvas.addEventListener('touchcancel', this.onTouchEnd, { passive: false })
  }

  private unbindCameraInput() {
    this.canvas.removeEventListener('mousedown', this.onMouseDown)
    window.removeEventListener('mousemove', this.onMouseMove)
    window.removeEventListener('mouseup', this.onMouseUp)
    window.removeEventListener('blur', this.onWindowBlur)
    this.canvas.removeEventListener('wheel', this.onWheel)
    this.canvas.removeEventListener('contextmenu', this.onContextMenu)
    this.canvas.removeEventListener('touchstart', this.onTouchStart)
    this.canvas.removeEventListener('touchmove', this.onTouchMove)
    this.canvas.removeEventListener('touchend', this.onTouchEnd)
    this.canvas.removeEventListener('touchcancel', this.onTouchEnd)
  }

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault()
  }

  private onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0 && e.button !== 1) return
    e.preventDefault()
    this.dragButtons.add(e.button)
    this.dragLastX = e.clientX
    this.dragLastY = e.clientY
  }

  private onMouseMove = (e: MouseEvent) => {
    if (this.dragButtons.size === 0) return
    this.dragAccumX += e.clientX - this.dragLastX
    this.dragAccumY += e.clientY - this.dragLastY
    this.dragLastX = e.clientX
    this.dragLastY = e.clientY
  }

  private onMouseUp = (e: MouseEvent) => {
    this.dragButtons.delete(e.button)
  }

  private onWindowBlur = () => {
    this.dragButtons.clear()
    this.dragAccumX = 0
    this.dragAccumY = 0
    this.wheelAccum = 0
    this.touchPanning = false
    this.touchRotating = false
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 100
    // 滚轮一格约 0.1
    this.wheelAccum += (-e.deltaY / unit) * 0.1
  }

  /** 同步触点：单指平移，双指按中点位移旋转 */
  private syncTouchState(e: TouchEvent, resetAccum: boolean) {
    if (resetAccum) {
      this.dragAccumX = 0
      this.dragAccumY = 0
    }
    if (e.touches.length >= 2) {
      const a = e.touches[0]
      const b = e.touches[1]
      this.touchLastX = (a.clientX + b.clientX) * 0.5
      this.touchLastY = (a.clientY + b.clientY) * 0.5
      this.touchRotating = true
      this.touchPanning = false
    } else if (e.touches.length === 1) {
      const t = e.touches[0]
      this.touchLastX = t.clientX
      this.touchLastY = t.clientY
      this.touchPanning = true
      this.touchRotating = false
    } else {
      this.touchPanning = false
      this.touchRotating = false
    }
  }

  private onTouchStart = (e: TouchEvent) => {
    e.preventDefault()
    this.syncTouchState(e, true)
  }

  private onTouchMove = (e: TouchEvent) => {
    if (!this.touchPanning && !this.touchRotating) return
    e.preventDefault()
    if (this.touchRotating && e.touches.length >= 2) {
      const a = e.touches[0]
      const b = e.touches[1]
      const x = (a.clientX + b.clientX) * 0.5
      const y = (a.clientY + b.clientY) * 0.5
      this.dragAccumX += x - this.touchLastX
      this.dragAccumY += y - this.touchLastY
      this.touchLastX = x
      this.touchLastY = y
    } else if (this.touchPanning && e.touches.length === 1) {
      const t = e.touches[0]
      this.dragAccumX += t.clientX - this.touchLastX
      this.dragAccumY += t.clientY - this.touchLastY
      this.touchLastX = t.clientX
      this.touchLastY = t.clientY
    }
  }

  private onTouchEnd = (e: TouchEvent) => {
    e.preventDefault()
    this.syncTouchState(e, true)
  }

  private updateCamera(dt: number) {
    const touching = this.touchPanning || this.touchRotating
    if ((this.dragButtons.size > 0 || touching) && (this.dragAccumX !== 0 || this.dragAccumY !== 0)) {
      const mouseX = this.dragAccumX * 0.1
      const mouseY = -this.dragAccumY * 0.1
      const rotating = this.dragButtons.has(1) || this.touchRotating
      const panning = this.dragButtons.has(0) || this.touchPanning
      if (rotating) {
        const rotScale = THREE.MathUtils.clamp(this.camDist * 0.16 + 0.5, 0.6, 1)
        this.camYawWanted += mouseX * 6 * rotScale // camRotSensX = 1
        this.camPitchWanted += mouseY * -4 * rotScale // camRotSensY = 1
      }
      if (panning) {
        // 换算像素位移，使画面近似 1:1 跟随
        const viewHeight = Math.max(1, this.canvas.clientHeight)
        const worldPerPixel =
          (2 * this.camDist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5))) / viewHeight
        this.panRight.setFromMatrixColumn(this.camera.matrixWorld, 0)
        this.panUp.setFromMatrixColumn(this.camera.matrixWorld, 1)
        this.camTargetWanted.addScaledVector(this.panRight, -this.dragAccumX * worldPerPixel)
        this.camTargetWanted.addScaledVector(this.panUp, this.dragAccumY * worldPerPixel)
      }
    }
    this.dragAccumX = 0
    this.dragAccumY = 0

    if (this.wheelAccum !== 0) {
      const p = -this.wheelAccum * 1.5 // camZoomSens = 1
      this.camDistWanted *= Math.pow(2, p)
      this.wheelAccum = 0
    }
    if (this.camAutoRotate) {
      // 自动旋转角速度
      this.camYawWanted += 6 * 1.35 * dt
    }

    this.camTargetWanted.x = THREE.MathUtils.clamp(this.camTargetWanted.x, -3.5, 3.5)
    this.camTargetWanted.y = THREE.MathUtils.clamp(this.camTargetWanted.y, 0.1, 4)
    this.camTargetWanted.z = THREE.MathUtils.clamp(this.camTargetWanted.z, -2, 2)
    this.camPitchWanted = THREE.MathUtils.clamp(this.camPitchWanted, -20, 80)
    this.camDistWanted = THREE.MathUtils.clamp(this.camDistWanted, 0.1, 20)

    // 防止相机低于地面
    let targetWantedRise = 0
    let ratio = (this.camTargetWanted.y - 0.1) / this.camDistWanted
    let pitchFloorLimit = -90
    if (ratio < 1) pitchFloorLimit = -Math.asin(ratio) * THREE.MathUtils.RAD2DEG
    if (this.camPitchWanted < pitchFloorLimit) {
      targetWantedRise =
        (Math.sin(pitchFloorLimit * THREE.MathUtils.DEG2RAD) -
          Math.sin(this.camPitchWanted * THREE.MathUtils.DEG2RAD)) *
        this.camDistWanted *
        1.01
      ratio = (this.camTargetWanted.y - 0.1 + targetWantedRise) / this.camDistWanted
      pitchFloorLimit = -90
      if (ratio < 1) pitchFloorLimit = -Math.asin(ratio) * THREE.MathUtils.RAD2DEG
    }
    this.camPitchWanted = THREE.MathUtils.clamp(
      this.camPitchWanted,
      Math.max(pitchFloorLimit, -20),
      80,
    )

    // 帧率无关的平滑系数
    const alpha = 1 - Math.pow(0.8, Math.min(dt, 0.1) * 50)
    this.camTargetDesired.set(
      this.camTargetWanted.x,
      this.camTargetWanted.y + targetWantedRise,
      this.camTargetWanted.z,
    )
    this.camTarget.lerp(this.camTargetDesired, alpha)
    this.camYaw += (this.camYawWanted - this.camYaw) * alpha
    this.camPitch += (this.camPitchWanted - this.camPitch) * alpha
    this.camDist += (this.camDistWanted - this.camDist) * alpha
    this.updateCameraTransform()
  }

  private updateCameraTransform() {
    const yaw = this.camYaw * THREE.MathUtils.DEG2RAD
    const pitch = this.camPitch * THREE.MathUtils.DEG2RAD
    const cp = Math.cos(pitch)
    this.camera.position.set(
      this.camTarget.x + Math.sin(yaw) * cp * this.camDist,
      this.camTarget.y + Math.sin(pitch) * this.camDist,
      this.camTarget.z - Math.cos(yaw) * cp * this.camDist,
    )
    this.camera.lookAt(this.camTarget)
    this.camera.updateMatrixWorld()
    this.updateKeyLight()
  }

  /** 主光跟随相机水平朝向偏右 20°，并向下倾斜 */
  private updateKeyLight() {
    const light = this.keyLight
    if (!light) return
    this.camera.getWorldDirection(this.lightFwd)
    this.lightFwd.y = 0
    if (this.lightFwd.lengthSq() < 1e-8) this.lightFwd.set(0, 0, -1)
    this.lightFwd.normalize()
    this.lightRight.setFromMatrixColumn(this.camera.matrixWorld, 0)
    this.lightRight.y = 0
    if (this.lightRight.lengthSq() < 1e-8) this.lightRight.set(1, 0, 0)
    this.lightRight.normalize()
    const a = 20 * THREE.MathUtils.DEG2RAD
    const c = Math.cos(a)
    const s = Math.sin(a)
    this.lightDir
      .set(
        this.lightFwd.x * c + this.lightRight.x * s,
        -1.2,
        this.lightFwd.z * c + this.lightRight.z * s,
      )
      .normalize()
    light.position.copy(light.target.position).addScaledVector(this.lightDir, -8)
    light.target.updateMatrixWorld()
    light.updateMatrixWorld()
  }

  private resize() {
    if (this.disposed) return
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    if (w <= 0 || h <= 0) return
    this.renderer.setSize(w, h, false)
    this.composer?.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private tick = (now = performance.now()) => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.tick)
    const dt = this.camLastTime > 0 ? Math.min((now - this.camLastTime) / 1000, 0.1) : 0
    this.camLastTime = now
    this.updateCamera(dt)
    this.updateRigAnimation(dt)
    this.composer.render()
  }

  /** 初始化部件网格 */
  setAssets(assets: MechaAssets) {
    if (this.assets) return
    this.assets = assets
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy()
    for (const name of Object.keys(assets.textures)) {
      assets.textures[name as keyof typeof assets.textures].anisotropy = Math.min(8, maxAniso)
    }
    this.setupRig(assets)
    const model = assets.model
    for (const part of model.parts) {
      const group = new THREE.Group()
      group.visible = false
      group.userData.partId = part.partId
      const slots: PartRendererSlot[] = []

      const addRenderer = (
        materialIndex: number,
        geom: THREE.BufferGeometry,
        renderOrder: number,
      ) => {
        let mesh: THREE.Mesh
        if (this.rigSkeleton) {
          const skinned = new THREE.SkinnedMesh(geom, new THREE.MeshBasicMaterial())
          skinned.bind(this.rigSkeleton, this.rigBindIdentity)
          mesh = skinned
        } else {
          mesh = new THREE.Mesh(geom)
        }
        mesh.visible = true
        mesh.castShadow = true
        mesh.receiveShadow = false
        mesh.frustumCulled = false
        mesh.renderOrder = renderOrder
        mesh.userData.partId = part.partId
        mesh.userData.materialIndex = materialIndex
        group.add(mesh)
        slots.push({ mesh, materialIndex })
        this.partGeoms.push(geom)
      }

      if (this.rig) {
        const mainMesh = this.rig.meshes[`${part.partId}:0`]
        if (mainMesh) {
          addRenderer(part.materialIndex, this.buildSkinnedGeometry(mainMesh, assets.rigBin), part.materialIndex >= 2 ? 1 : 0)
        }
        const extras = part.extraRenderers ?? []
        for (let i = 0; i < extras.length; i++) {
          const extraMeta = this.rig.meshes[`${part.partId}:${i + 1}`]
          if (!extraMeta) continue
          const extra = extras[i]
          addRenderer(extra.materialIndex, this.buildSkinnedGeometry(extraMeta, assets.rigBin), extra.materialIndex >= 2 ? 1 : 0)
        }
      } else {
        addRenderer(part.materialIndex, this.buildGeometry(part.offsets, part.vertexCount, part.indexCount, assets.partsBin), part.materialIndex >= 2 ? 1 : 0)
        for (const extra of part.extraRenderers ?? []) {
          addRenderer(extra.materialIndex, this.buildGeometry(extra.offsets, extra.vertexCount, extra.indexCount, assets.partsBin), extra.materialIndex >= 2 ? 1 : 0)
        }
      }

      this.originalGroup.add(group)
      this.partGroups.set(part.partId, group)
      this.partRenderers.set(part.partId, slots)
    }

    const boneById = new Map<number, BoneMeta>()
    for (const b of model.bones) {
      boneById.set(b.boneId, b)
      // 默认挂点矩阵
      if (!this.boneMatrixCache.has(b.boneId)) this.boneMatrixCache.set(b.boneId, new THREE.Matrix4().fromArray(b.matrix))
    }
    this.assetBoneById = boneById
  }

  private setupRig(assets: MechaAssets) {
    const rig = assets.rig
    if (!rig) return
    this.rig = rig
    this.rigBones = rig.bones.map(() => {
      const bone = new THREE.Bone()
      bone.matrixAutoUpdate = false
      return bone
    })
    this.rigSkeleton = new THREE.Skeleton(
      this.rigBones,
      rig.bindInverses.map((m) => new THREE.Matrix4().fromArray(m)),
    )
    this.rigClipTracks.clear()
    const tmpM = new THREE.Matrix4()
    const tmpP = new THREE.Vector3()
    const tmpQ = new THREE.Quaternion()
    const tmpS = new THREE.Vector3()
    for (const [name, meta] of Object.entries(rig.clips)) {
      const floatCount = meta.frames * meta.boneCount * 16
      if (meta.offset + floatCount * 4 > assets.rigBin.byteLength) continue
      const frames = new Float32Array(assets.rigBin, meta.offset, floatCount)
      const count = meta.frames * meta.boneCount
      const pos = new Float32Array(count * 3)
      const quat = new Float32Array(count * 4)
      for (let k = 0; k < count; k++) {
        tmpM.fromArray(frames, k * 16)
        tmpM.decompose(tmpP, tmpQ, tmpS)
        tmpP.toArray(pos, k * 3)
        tmpQ.toArray(quat, k * 4)
      }
      this.rigClipTracks.set(name, { pos, quat })
    }
    this.boneMatrixCache.clear()
    this.rigAnchors = []
    for (const b of assets.model.bones) {
      const anchor = rig.voxelAnchors[String(b.boneId)]
      if (!anchor) {
        this.boneMatrixCache.set(b.boneId, new THREE.Matrix4().fromArray(b.matrix))
        continue
      }
      const entry: RigAnchorEntry = {
        boneId: b.boneId,
        bone: anchor.bone,
        local: new THREE.Matrix4().fromArray(anchor.local),
        matrix: new THREE.Matrix4(),
      }
      this.rigAnchors.push(entry)
      this.boneMatrixCache.set(b.boneId, entry.matrix)
    }
    this.applyRigFrame('idle', 0)
  }

  private applyRigFrame(clipName: string, frameA: number, frameB = frameA, alpha = 0) {
    const rig = this.rig
    const meta = rig?.clips[clipName]
    const track = this.rigClipTracks.get(clipName)
    if (!rig || !meta || !track) return
    const boneCount = Math.min(meta.boneCount, this.rigBones.length)
    const baseA = frameA * meta.boneCount
    const baseB = frameB * meta.boneCount
    const doLerp = alpha > 1e-5 && frameB !== frameA
    for (let i = 0; i < boneCount; i++) {
      const bone = this.rigBones[i]
      const a = baseA + i
      if (doLerp) {
        const b = baseB + i
        const a3 = a * 3
        const b3 = b * 3
        this.rigTmpPos.set(
          track.pos[a3] + (track.pos[b3] - track.pos[a3]) * alpha,
          track.pos[a3 + 1] + (track.pos[b3 + 1] - track.pos[a3 + 1]) * alpha,
          track.pos[a3 + 2] + (track.pos[b3 + 2] - track.pos[a3 + 2]) * alpha,
        )
        const a4 = a * 4
        const b4 = b * 4
        THREE.Quaternion.slerpFlat(this.rigTmpQuatArr, 0, track.quat, a4, track.quat, b4, alpha)
        this.rigTmpQuat.set(
          this.rigTmpQuatArr[0],
          this.rigTmpQuatArr[1],
          this.rigTmpQuatArr[2],
          this.rigTmpQuatArr[3],
        )
      } else {
        const a3 = a * 3
        this.rigTmpPos.set(track.pos[a3], track.pos[a3 + 1], track.pos[a3 + 2])
        const a4 = a * 4
        this.rigTmpQuat.set(track.quat[a4], track.quat[a4 + 1], track.quat[a4 + 2], track.quat[a4 + 3])
      }
      bone.matrix.compose(this.rigTmpPos, this.rigTmpQuat, this.rigTmpScale)
      bone.matrixWorld.copy(bone.matrix)
      // 飞行姿态抬离地面
      if (clipName === 'fly') bone.matrixWorld.premultiply(this.flyLiftMatrix)
      bone.matrixWorldNeedsUpdate = false
    }
    for (const anchor of this.rigAnchors) {
      if (anchor.bone >= 0 && anchor.bone < boneCount) {
        anchor.matrix.multiplyMatrices(this.rigBones[anchor.bone].matrixWorld, anchor.local)
      } else {
        anchor.matrix.copy(anchor.local)
      }
    }
    for (const [boneId, group] of this.boneGroups) {
      const bm = this.boneMatrixCache.get(boneId)
      if (!bm) continue
      group.matrix.copy(bm)
      group.matrixWorldNeedsUpdate = true
    }
    this.rigSkeleton?.update()
  }

  private updateRigAnimation(dt: number) {
    const rig = this.rig
    if (!rig || !this.rigSkeleton) return
    if (this.mechaAction === 'default') return
    const clipName = ACTION_CLIP[this.mechaAction]
    const meta = rig.clips[clipName]
    if (!meta || !this.rigClipTracks.has(clipName)) return
    this.actionTime += dt * (clipName === 'mining' ? 1.1 : 1)
    const duration = meta.duration > 0 ? meta.duration : meta.frames / meta.fps
    let t = this.actionTime % duration
    if (t < 0) t += duration
    const phase = t * meta.fps
    const fi = Math.floor(phase)
    const alpha = phase - fi
    const f0 = fi % meta.frames
    const f1 = (f0 + 1) % meta.frames
    this.applyRigFrame(clipName, f0, f1, alpha)
  }

  /** 切换动作：默认待机、行走、飞行、采矿 */
  setAction(action: MechaAction) {
    this.mechaAction = action
    this.actionTime = 0
    if (!this.rigSkeleton) return
    if (action === 'default') this.applyRigFrame('idle', 0)
    else this.applyRigFrame(ACTION_CLIP[action], 0)
  }

  private buildSkinnedGeometry(meta: RigMeshMeta, bin: ArrayBuffer): THREE.BufferGeometry {
    const geom = new THREE.BufferGeometry()
    const vc = meta.vertexCount
    const o = meta.offsets
    const pos = new Float32Array(bin, o.pos, vc * 3)
    const nrm = new Float32Array(bin, o.nrm, vc * 3)
    const uv = new Float32Array(bin, o.uv, vc * 2)
    const skinIndex = new Uint16Array(bin, o.skinIndex, vc * 4)
    const skinWeight = new Float32Array(bin, o.skinWeight, vc * 4)
    const idx = new Uint32Array(bin, o.idx, meta.indexCount)
    geom.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3))
    geom.setAttribute('normal', new THREE.BufferAttribute(nrm.slice(), 3))
    geom.setAttribute('uv', new THREE.BufferAttribute(uv.slice(), 2))
    geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex.slice(), 4))
    geom.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight.slice(), 4))
    geom.setIndex(new THREE.BufferAttribute(idx.slice(), 1))
    geom.computeBoundingSphere()
    geom.computeBoundingBox()
    return geom
  }

  private assetBoneById: Map<number, BoneMeta> | null = null

  private buildGeometry(
    offsets: { pos: number; nrm: number; uv: number; idx: number },
    vc: number,
    ic: number,
    bin: ArrayBuffer,
  ): THREE.BufferGeometry {
    const geom = new THREE.BufferGeometry()
    const pos = new Float32Array(bin, offsets.pos, vc * 3)
    const nrm = new Float32Array(bin, offsets.nrm, vc * 3)
    const uv = new Float32Array(bin, offsets.uv, vc * 2)
    const idx = new Uint32Array(bin, offsets.idx, ic)
    geom.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3))
    geom.setAttribute('normal', new THREE.BufferAttribute(nrm.slice(), 3))
    geom.setAttribute('uv', new THREE.BufferAttribute(uv.slice(), 2))
    geom.setIndex(new THREE.BufferAttribute(idx.slice(), 1))
    geom.computeBoundingSphere()
    geom.computeBoundingBox()
    return geom
  }

  /**
   * 向 MeshStandardMaterial 注入调色板与倍率：
   *   albedo = _MainTex.rgb × (mask.r·_Color + mask.g·_Color2 + mask.b·_Color3) × _AlbedoMultiplier
   *   specTint = (mask.r+mask.g)·_SpecularColor + mask.b·_SpecularColor3
   */
  private applyPaletteShader(mat: THREE.MeshStandardMaterial, opts: PaletteUniformOptions) {
    const uMaskMap = { value: opts.maskTexture ?? null }
    const uPal0 = { value: opts.pal0 ?? opts.solidPalette ?? new THREE.Color(1, 1, 1) }
    const uPal1 = { value: opts.pal1 ?? new THREE.Color(1, 1, 1) }
    const uPal2 = { value: opts.pal2 ?? opts.solidPalette ?? new THREE.Color(1, 1, 1) }
    const uAlbedoMult = { value: opts.albedoMultiplier }
    const uSpec12 = { value: opts.spec12 }
    const uSpec3 = { value: opts.spec3 }
    const maskMode = !!opts.maskTexture

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uMaskMap = uMaskMap
      shader.uniforms.uPal0 = uPal0
      shader.uniforms.uPal1 = uPal1
      shader.uniforms.uPal2 = uPal2
      shader.uniforms.uAlbedoMult = uAlbedoMult
      shader.uniforms.uSpec12 = uSpec12
      shader.uniforms.uSpec3 = uSpec3
      // 遮罩 rgb 按通道和归一化；和 < 0.01 时回退到白色
      const palExpr = maskMode
        ? `vec4 palMaskTexel = texture2D( uMaskMap, vMapUv );
           float palMaskSum = palMaskTexel.r + palMaskTexel.g + palMaskTexel.b;
           bool palFallback = palMaskSum < 0.01;
           vec3 palW = palFallback ? vec3( 0.0 ) : palMaskTexel.rgb / palMaskSum;
           vec3 pal = palFallback ? vec3( 1.0 ) : palW.r * uPal0 + palW.g * uPal1 + palW.b * uPal2;
           vec3 palSpec = palFallback ? vec3( 1.0 ) : ( palW.r + palW.g ) * uSpec12 + palW.b * uSpec3;`
        : `vec3 pal = uPal2;
           vec3 palSpec = ${opts.solidSpec === 'spec12' ? 'uSpec12' : 'uSpec3'};`
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          vec3 mechaHueClamp( vec3 c ) {
            float m = max( c.r, max( c.g, c.b ) );
            return m > 1.0 ? c / m : c;
          }
          uniform sampler2D uMaskMap;
          uniform vec3 uPal0;
          uniform vec3 uPal1;
          uniform vec3 uPal2;
          uniform float uAlbedoMult;
          uniform vec3 uSpec12;
          uniform vec3 uSpec3;
          vec3 gMechaSpecTint = vec3( 1.0 );`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          {
            ${palExpr}
            diffuseColor.rgb *= pal * uAlbedoMult;
            // 保留 >1 的 HDR 底色给漫反射与直接光；three 会把 diffuseColor 当作金属 F0，
            // F0>1 会让多散射项产生彩噪，因此只限制进入镜面/多散射的 F0 副本。
            gMechaSpecTint = palSpec;
          }`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          // *-pbr 贴图 G 通道为 1 - smoothness，换算为 0.03 + 0.97 × G
          roughnessFactor = clamp( 0.03 + 0.97 * roughnessFactor, 0.0, 1.0 );`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
          metalnessFactor = min( metalnessFactor, 1.0 );`,
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
          material.diffuseContribution = diffuseColor.rgb * ( 1.0 - material.metalness );
          material.diffuseColor = mechaHueClamp( material.diffuseColor );
          material.specularColorBlended = mechaHueClamp( material.specularColorBlended * gMechaSpecTint );
          material.specularColor = mechaHueClamp( material.specularColor * gMechaSpecTint );`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          // 统一提亮光照结果
          reflectedLight.directDiffuse *= 1.12;
          reflectedLight.directSpecular *= 1.12;
          reflectedLight.indirectDiffuse *= 1.12;
          reflectedLight.indirectSpecular *= 1.12;`,
        )
      if (opts.hotEmission) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            vec3 coreWarm = emissive;
            float coreMax = max( coreWarm.r, max( coreWarm.g, coreWarm.b ) );
            float coreMin = min( coreWarm.r, min( coreWarm.g, coreWarm.b ) );
            vec3 coreHue = coreMax > 0.0 ? coreWarm / coreMax : vec3( 1.0 );
            float hotAmount = smoothstep( 0.08, 0.28, ( coreMax - coreMin ) / max( coreMax, 1e-4 ) );
            vec3 warmHot = coreHue.r >= coreHue.b ? vec3( 1.0, 0.44, 0.11 ) : vec3( 0.12, 0.78, 1.0 );
            vec3 whiteHot = coreHue.r >= coreHue.b ? vec3( 1.0, 0.84, 0.46 ) : vec3( 0.45, 0.93, 1.0 );
            float corePeak = max( emissiveColor.r, max( emissiveColor.g, emissiveColor.b ) );
            vec3 coreTint = mix( coreHue, warmHot, smoothstep( 0.3, 0.75, corePeak ) * hotAmount );
            coreTint = mix( coreTint, whiteHot, smoothstep( 0.94, 1.0, corePeak ) * 0.9 * hotAmount );
            totalEmissiveRadiance = coreTint * coreMax * pow( clamp( corePeak, 0.0, 1.0 ), ${(opts.emissionGamma ?? 4).toFixed(2)} );
          }`,
        )
      }
    }
    mat.customProgramCacheKey = () => opts.cacheKey
  }

  /** 按材质槽与色板创建部件材质 */
  private createPartMaterial(
    materialIndex: number,
    colors: number[][],
    bp: MechaBlueprint,
    assets: MechaAssets,
  ): THREE.Material {
    const tex = assets.textures
    const c = (i: number) => srgbColor(colors[i] ?? bp.mainColors[i])

    if (materialIndex === MAT_ARMOR) {
      const mat = new THREE.MeshStandardMaterial({
        map: tex['armor-a'],
        normalMap: tex['armor-n'],
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: tex['armor-pbr'],
        metalnessMap: tex['armor-pbr'],
        roughness: 1.0,
        metalness: 1.25,
        envMapIntensity: 1.0,
      })
      this.applyPaletteShader(mat, {
        maskTexture: tex['armor-channel'],
        pal0: c(0), pal1: c(1), pal2: c(2),
        albedoMultiplier: 4.0,
        spec12: c(5), spec3: c(6),
        cacheKey: 'mecha-armor-palette',
      })
      return mat
    }

    if (materialIndex === MAT_SKELETON) {
      const mat = new THREE.MeshStandardMaterial({
        map: tex['skeleton-a'],
        normalMap: tex['skeleton-n'],
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: tex['skeleton-pbr'],
        metalnessMap: tex['skeleton-pbr'],
        roughness: 1.0,
        metalness: 1.0,
        envMapIntensity: 1.0,
      })
      // 只使用调色板第 3 色
      this.applyPaletteShader(mat, {
        solidPalette: c(2),
        albedoMultiplier: 8.0,
        spec12: c(5), spec3: c(6),
        cacheKey: 'mecha-skeleton-palette',
      })
      return mat
    }

    if (materialIndex === MAT_ARMOR_LIGHT) {
      // 发光色取调色板第 4 色
      const mat = new THREE.MeshStandardMaterial({
        color: 0x000000,
        normalMap: tex['armor-light-n'],
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: tex['armor-light-pbr'],
        metalnessMap: tex['armor-light-pbr'],
        roughness: 1.0,
        metalness: 1.0,
        emissive: c(3),
        emissiveMap: tex['armor-light-e'],
        emissiveIntensity: 8.0,
        envMapIntensity: 1.0,
      })
      this.applyPaletteShader(mat, {
        solidPalette: c(0),
        albedoMultiplier: 1.0,
        spec12: c(5), spec3: c(6),
        solidSpec: 'spec12',
        hotEmission: true,
        emissionGamma: 1.8,
        cacheKey: 'mecha-armor-light-palette',
      })
      return mat
    }

    // 核心发光件：发光色取调色板第 5 色
    const mat = new THREE.MeshStandardMaterial({
      map: this.whiteTexture,
      normalMap: tex['armor-light-n'],
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: tex['armor-light-pbr'],
      metalnessMap: tex['armor-light-pbr'],
      roughness: 1.0,
      metalness: 1.0,
      // 发光色使用部件自己的色板行
      emissive: srgbColor(colors[4] ?? bp.mainColors[4]),
      emissiveMap: tex['armor-light-e'],
      emissiveIntensity: 18.0,
      envMapIntensity: 1.0,
    })
    this.applyPaletteShader(mat, {
      solidPalette: c(2),
      albedoMultiplier: 2.0,
      spec12: c(5), spec3: c(6),
      hotEmission: true,
      cacheKey: 'mecha-skeleton-light-palette',
    })
    return mat
  }

  /**
   * 体素材质：按涂装遮罩混合主体/涂装贴图与金属度、光滑度、法线，玻璃输出透明度，
   * 自发光取 C2 × emissionMult，UV 按 tileSize 缩放。
   */
  private buildVoxelMaterials(bp: MechaBlueprint, assets: MechaAssets): VoxelPaletteMaterial[] {
    const out: VoxelPaletteMaterial[] = []
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    for (let ch = 0; ch < 8; ch++) {
      const bm = bp.materials[ch]
      const rawProto = bm?.protoId ?? 0
      // 负 protoId 取绝对值并对材质表长度取模
      const matCount = assets.armor.materials.length || 30
      const proto = Math.abs(rawProto) % matCount
      const cfgMat = assets.armor.materials[proto] ?? assets.armor.materials[0]
      const meta = VOXEL_MATERIAL_TEX.find((m) => m.protoId === proto) ?? VOXEL_MATERIAL_TEX[0]
      // 先用配置默认色填充，再由蓝图颜色覆盖
      const rawColors = bm?.colors ?? []
      const colors = cfgMat.colors.map((fallback, i) => rawColors[i] ?? fallback)
      const colAt = (i: number): number[] => colors[i] ?? [255, 255, 255, 0]
      const c0Raw = colAt(0)
      const c1Raw = colAt(1)
      const c2Raw = colAt(2)
      const c0a = Math.min(1, Math.max(0, (c0Raw[3] ?? 0) / 255))
      const c2a = Math.min(1, Math.max(0, (c2Raw[3] ?? 0) / 255))
      const c0 = srgbColor(c0Raw)
      const c1 = srgbColor(c1Raw)
      const c2 = srgbColor(c2Raw)
      const glass = meta.glass
      const glow = c2a > 0.001 && (c2.r + c2.g + c2.b) > 0.001
      const texSet = getVoxelTexturesOrDefault(proto)
      const c2Max = Math.max(c2.r, c2.g, c2.b)
      const rawEmissionPeak = c2Max * c2a * meta.emissionMult * VOXEL_EMISSIVE_SCALE
      const glowBoost = glow
        ? Math.max(1, VOXEL_MIN_EMISSION_BRIGHTNESS / Math.max(rawEmissionPeak, 1e-4))
        : 1

      const uniforms = {
        uVoxMain: { value: texSet.main as THREE.Texture },
        uVoxPaint: { value: texSet.paint as THREE.Texture },
        uVoxMS: { value: texSet.ms as THREE.Texture },
        uVoxNormal: { value: texSet.normal as THREE.Texture },
        uVoxPaintNormal: { value: texSet.paintNormal as THREE.Texture },
        uVoxC0: { value: c0 },
        uVoxC1: { value: c1 },
        uVoxC0a: { value: c0a },
        uVoxPaintK: { value: meta.paintK },
        uVoxAlbedoMult: { value: meta.albedoMult },
        uVoxNormalMult: { value: meta.normalMult },
        uVoxMetalMult: { value: meta.metalMult },
        uVoxSmoothMult: { value: meta.smoothMult },
        uVoxColorAlpha: { value: meta.colorAlpha },
        uVoxIsGlass: { value: glass ? 1 : 0 },
        uVoxGlow: { value: glow ? 1 : 0 },
        uVoxTileSize: { value: meta.tileSize },
      }

      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        // map / normalMap 仅用于启用 UV 与切线空间 define，片元中会整段替换
        map: texSet.main,
        normalMap: texSet.normal,
        normalScale: new THREE.Vector2(1, 1),
        roughness: 1.0,
        metalness: 1.0,
        emissive: glow ? c2.clone() : new THREE.Color(0, 0, 0),
        emissiveIntensity: glow ? c2a * meta.emissionMult * VOXEL_EMISSIVE_SCALE * glowBoost : 0,
        transparent: glass,
        depthWrite: !glass,
        side: THREE.FrontSide,
        envMapIntensity: glass ? 0.8 : (glow ? 0.0 : 0.62),
      })

      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms)
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform sampler2D uVoxMain;
            uniform sampler2D uVoxPaint;
            uniform sampler2D uVoxMS;
            uniform sampler2D uVoxNormal;
            uniform sampler2D uVoxPaintNormal;
            uniform vec3 uVoxC0;
            uniform vec3 uVoxC1;
            uniform float uVoxC0a;
            uniform float uVoxPaintK;
            uniform float uVoxAlbedoMult;
            uniform float uVoxNormalMult;
            uniform float uVoxMetalMult;
            uniform float uVoxSmoothMult;
            uniform float uVoxColorAlpha;
            uniform float uVoxIsGlass;
            uniform float uVoxGlow;
            uniform float uVoxTileSize;
            float gVoxP = 0.0;
            float gVoxSmooth = 0.0;
            float gVoxMetal = 0.0;
            vec3 gVoxSpecTint = vec3( 1.0 );
            vec3 voxHueClamp( vec3 c ) {
              float m = max( c.r, max( c.g, c.b ) );
              return m > 1.0 ? c / m : c;
            }`,
          )
          .replace(
            '#include <map_fragment>',
            `{
              vec2 voxUv = vMapUv / max( uVoxTileSize, 0.001 );
              vec4 voxMainTex = texture2D( uVoxMain, voxUv );
              vec4 voxPaintTex = texture2D( uVoxPaint, voxUv );
              vec4 voxMsTex = texture2D( uVoxMS, voxUv );
              gVoxP = clamp( voxPaintTex.a * uVoxPaintK * uVoxC0a, 0.0, 1.0 );
              vec3 voxTint = mix( uVoxC0, vec3( 1.0 ), sqrt( clamp( uVoxC0a, 0.0, 1.0 ) ) );
              vec3 voxBase = voxMainTex.rgb * voxTint;
              vec3 voxPainted = voxPaintTex.rgb * uVoxPaintK * uVoxC0;
              vec3 voxAlbedo = mix( voxBase, voxPainted, gVoxP );
              diffuseColor.rgb = voxAlbedo * uVoxAlbedoMult;
              if ( uVoxIsGlass > 0.5 ) {
                diffuseColor.a = clamp( mix( voxMainTex.a, voxPaintTex.a * uVoxC0a, gVoxP ) * uVoxColorAlpha, 0.0, 1.0 );
              } else {
                diffuseColor.a = 1.0;
              }
              gVoxMetal = clamp( mix( voxMsTex.r, voxMsTex.g, gVoxP ) * uVoxMetalMult, 0.001, 0.995 );
              gVoxSmooth = clamp( mix( voxMsTex.a, voxMsTex.b, gVoxP ) * uVoxSmoothMult, 0.001, 0.995 );
              // 自发光材质只保留发光色，压低漫反射与高光冲淡
              if ( uVoxGlow > 0.5 ) {
                diffuseColor.rgb *= 0.0;
                gVoxMetal = 0.0;
                gVoxSmooth = 0.05;
              } else {
                // 不压暗 albedo，在光照阶段限制进入多散射的 F0 副本
                gVoxMetal = min( gVoxMetal, 0.85 );
                gVoxSmooth = min( gVoxSmooth, 0.68 );
              }
              gVoxSpecTint = uVoxGlow > 0.5 ? vec3( 0.0 ) : uVoxC1;
            }`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `float roughnessFactor = clamp( 1.0 - 0.97 * gVoxSmooth, 0.0, 1.0 );`,
          )
          .replace(
            '#include <metalnessmap_fragment>',
            `float metalnessFactor = gVoxMetal;`,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `vec2 voxNuv = vMapUv / max( uVoxTileSize, 0.001 );
            vec3 voxNMain = texture2D( uVoxNormal, voxNuv ).xyz * 2.0 - 1.0;
            vec3 voxNPaint = texture2D( uVoxPaintNormal, voxNuv ).xyz * 2.0 - 1.0;
            vec3 mapN = mix( voxNMain, voxNPaint, gVoxP );
            mapN.xy *= uVoxNormalMult;
            normal = normalize( tbn * normalize( mapN ) );`,
          )
          .replace(
            '#include <lights_physical_fragment>',
            `#include <lights_physical_fragment>
            material.diffuseContribution = diffuseColor.rgb * ( 1.0 - material.metalness );
            material.diffuseColor = voxHueClamp( material.diffuseColor );
            material.specularColorBlended = voxHueClamp( material.specularColorBlended * gVoxSpecTint );
            material.specularColor = voxHueClamp( material.specularColor * gVoxSpecTint );`,
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            reflectedLight.directDiffuse *= 1.12;
            reflectedLight.directSpecular *= 1.12;
            reflectedLight.indirectDiffuse *= 1.12;
            reflectedLight.indirectSpecular *= 1.12;`,
          )
          .replace(
            '#include <opaque_fragment>',
            `if (uVoxGlow < 0.5) {
              // 对非自发光体素做保色肩部压缩，避免高亮部分泛光
              vec3 voxOut = outgoingLight;
              float voxOutMax = max( voxOut.r, max( voxOut.g, voxOut.b ) );
              if ( voxOutMax > 1.10) {
                float voxOutMapped = 1.10 + 0.25 * ( 1.0 - exp( -( voxOutMax - 1.10 ) / 0.25 ) );
                outgoingLight = voxOut * ( voxOutMapped / voxOutMax );
              }
            }
            #include <opaque_fragment>`,
          )
      }
      mat.customProgramCacheKey = () => 'mecha-voxel-pbr-v2'

      if (!getVoxelTextures(proto)) {
        loadVoxelTextures(proto).then((set) => {
          if (this.disposed) return
          for (const t of [set.main, set.normal, set.ms, set.paint, set.paintNormal]) t.anisotropy = maxAniso
          uniforms.uVoxMain.value = set.main
          uniforms.uVoxPaint.value = set.paint
          uniforms.uVoxMS.value = set.ms
          uniforms.uVoxNormal.value = set.normal
          uniforms.uVoxPaintNormal.value = set.paintNormal
        })
      } else {
        for (const t of [texSet.main, texSet.normal, texSet.ms, texSet.paint, texSet.paintNormal]) t.anisotropy = maxAniso
      }

      out.push({ material: mat, color: c0, transparent: glass, glow })
    }
    return out
  }

  private clearVoxelArmor() {
    for (const g of this.boneGroups.values()) {
      for (const child of g.children) {
        const m = child as THREE.Mesh
        m.geometry.dispose()
      }
    }
    this.voxelGroup.clear()
    this.boneGroups.clear()
    for (const vm of this.voxelMats) vm.material.dispose()
    this.voxelMats = []
  }

  private clearPartMaterials() {
    for (const m of this.partMats) m.dispose()
    this.partMats = []
  }

  /** 加载机甲蓝图：更新部件材质/显隐并重建体素装甲 */
  setBlueprint(bp: MechaBlueprint) {
    const assets = this.assets
    if (!assets) return
    const model = assets.model

    // 部件材质
    this.clearPartMaterials()
    for (const part of model.parts) {
      const slots = this.partRenderers.get(part.partId)
      const group = this.partGroups.get(part.partId)
      if (!slots || !group) continue
      // partCustomMask 置位的部件使用自己的颜色行，否则共用主色板
      const isCustom = ((bp.partCustomMask >> BigInt(part.partId)) & 1n) !== 0n
      const colors = isCustom ? (bp.partColors[part.partId] ?? bp.mainColors) : bp.mainColors
      for (const slot of slots) {
        const mat = this.createPartMaterial(slot.materialIndex, colors, bp, assets)
        slot.mesh.material = mat
        this.partMats.push(mat)
      }
      const hidden = ((bp.partHideMask >> BigInt(part.partId)) & 1n) !== 0n
      group.visible = !hidden
    }

    // 体素装甲
    this.clearVoxelArmor()
    this.voxelMats = this.buildVoxelMaterials(bp, assets)
    const boneById = this.assetBoneById
    if (!boneById) return
    for (const bone of bp.bones) {
      if (bone.voxelCount <= 0) continue
      const bm = boneById.get(bone.boneId)
      if (!bm) continue
      const submeshes = computeVoxelMesh(bone, assets.shapes)
      if (submeshes.length === 0) continue
      const group = new THREE.Group()
      group.userData.boneId = bone.boneId
      group.matrixAutoUpdate = false

      // 挂点矩阵：boneMatrix(three) × conj(A_local) × conj(L_local)
      const num = bm.chirality === 1 ? -1 : 1
      const vs = bone.voxelSize * 0.001
      const localPos = new THREE.Vector3(
        bone.sizeX * (-0.5 * vs * num),
        bone.sizeY * (-0.5 * vs),
        bone.sizeZ * (-0.5 * vs),
      )
      const localScale = new THREE.Vector3(num * vs, vs, vs)
      const A3 = conjZ(trsMatrix(bone.position, bone.rotation, bone.scale))
      const L3 = conjZ(trsMatrix(localPos.toArray(), null, localScale.toArray()))
      const attachLocal = new THREE.Matrix4().multiplyMatrices(A3, L3)
      const boneM = this.boneMatrixCache.get(bone.boneId) ?? new THREE.Matrix4().fromArray(bm.matrix)
      group.matrix.copy(boneM)
      group.matrixWorldNeedsUpdate = true

      for (const sub of submeshes) {
        const ch = bone.matIds[sub.materialIndex] ?? 0
        const vm = this.voxelMats[ch] ?? this.voxelMats[0]
        const count = sub.positions.length / 3
        // Unity 体素坐标 → three（z 取反），并反转三角形绕序
        const pos = new Float32Array(count * 3)
        const nrm = new Float32Array(count * 3)
        for (let i = 0; i < count; i++) {
          pos[i * 3] = sub.positions[i * 3]
          pos[i * 3 + 1] = sub.positions[i * 3 + 1]
          pos[i * 3 + 2] = -sub.positions[i * 3 + 2]
          nrm[i * 3] = sub.normals[i * 3]
          nrm[i * 3 + 1] = sub.normals[i * 3 + 1]
          nrm[i * 3 + 2] = -sub.normals[i * 3 + 2]
        }
        const triCount = Math.floor(count / 3)
        const idx = new Uint32Array(triCount * 3)
        for (let t = 0; t < triCount; t++) {
          idx[t * 3] = t * 3
          idx[t * 3 + 1] = t * 3 + 2
          idx[t * 3 + 2] = t * 3 + 1
        }
        const geom = new THREE.BufferGeometry()
        geom.setAttribute('position', new THREE.BufferAttribute(pos, 3))
        geom.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
        geom.setAttribute('uv', new THREE.BufferAttribute(sub.uvs, 2))
        geom.setIndex(new THREE.BufferAttribute(idx, 1))
        geom.computeBoundingSphere()
        geom.computeBoundingBox()
        const mesh = new THREE.Mesh(geom, vm.material)
        mesh.matrixAutoUpdate = false
        mesh.matrix.copy(attachLocal)
        mesh.castShadow = !vm.transparent
        mesh.receiveShadow = !vm.transparent
        mesh.userData.boneId = bone.boneId
        group.add(mesh)
      }
      group.visible = !bone.hide
      this.voxelGroup.add(group)
      this.boneGroups.set(bone.boneId, group)
    }
  }

  setPartVisible(partId: number, visible: boolean) {
    const group = this.partGroups.get(partId)
    if (group) group.visible = visible
  }

  setBoneVisible(boneId: number, visible: boolean) {
    const g = this.boneGroups.get(boneId)
    if (g) g.visible = visible
  }

  setAutoRotate(v: boolean) {
    this.camAutoRotate = v
  }

  resetView() {
    this.camYaw = this.camYawWanted = this.camDefault.yaw
    this.camPitch = this.camPitchWanted = this.camDefault.pitch
    this.camDist = this.camDistWanted = this.camDefault.dist
    this.camTarget.copy(this.camDefault.target)
    this.camTargetWanted.copy(this.camDefault.target)
    this.dragAccumX = 0
    this.dragAccumY = 0
    this.wheelAccum = 0
    this.updateCameraTransform()
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    this.clearVoxelArmor()
    this.clearPartMaterials()
    for (const g of this.partGeoms) g.dispose()
    this.partGeoms = []
    for (const g of this.partGroups.values()) this.originalGroup.remove(g)
    this.partGroups.clear()
    this.partRenderers.clear()
    this.rigSkeleton?.dispose()
    this.rigSkeleton = null
    this.rig = null
    this.rigBones = []
    this.rigClipTracks.clear()
    this.rigAnchors = []
    this.boneMatrixCache.clear()
    this.whiteTexture.dispose()
    if (this.scene.background instanceof THREE.Texture) this.scene.background.dispose()
    // 贴图为全局缓存，不随实例销毁
    this.envRT?.dispose()
    this.composer?.dispose()
    this.pmrem.dispose()
    this.unbindCameraInput()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}



