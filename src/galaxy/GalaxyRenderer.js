import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { GalaxyCameraRig } from './GalaxyCameraRig.js'
import { SHOW_MODE_ALL } from './galaxyModes.js'
import flareUrl from '../assets/galaxy/flare2.png'
import gradientUrl from '../assets/galaxy/star-colors.png'
import nebula1Url from '../assets/galaxy/milky-way-nebula-1.png'
import nebula2Url from '../assets/galaxy/milky-way-nebula-2.png'
import nebula3Url from '../assets/galaxy/milky-way-nebula-3.png'
import nebula4Url from '../assets/galaxy/milky-way-nebula-4.png'
import coreFlareUrl from '../assets/galaxy/vfx-flare-04.png'
import noiseUrl from '../assets/galaxy/noise-t2.png'
import nebulaMesh1 from '../assets/galaxy/milky-way-nebula-1.json'
import nebulaMesh2 from '../assets/galaxy/milky-way-nebula-2.json'
import nebulaMesh3 from '../assets/galaxy/milky-way-nebula-3.json'
import nebulaMesh4 from '../assets/galaxy/milky-way-nebula-4.json'
import nebulaMesh5 from '../assets/galaxy/milky-way-nebula-5.json'
import nebulaMesh6 from '../assets/galaxy/milky-way-nebula-6.json'
import nebulaMesh7 from '../assets/galaxy/milky-way-nebula-7.json'
import nebulaMesh8 from '../assets/galaxy/milky-way-nebula-8.json'

const MULTIPLIER = 6.0
const TINT = [0.6586489081382751, 0.25098031759262085, 1.0, 0.09803921729326248]
const SIZE = 0.12
const ENTER_TIME = 2.0
const BLOOM_INTENSITY = 0.25
const BLOOM_RADIUS = 0.5
const BLOOM_THRESHOLD = 1.4
const NEBULA_PARAMS = {
  tint: [1, 1, 1, 1], multiplier: 0.4, colorPower: 1.6, alphaMultiplier: 1,
  zMin: 0, zMax: 1, zNear: 400, sideMin: 0.05, sideMax: 0.8, sidePow: 2, yMin: 0.6, yMax: 1, yPow: 0.8,
}
const NEBULA_MATERIALS = [
  { mesh: nebulaMesh1, tex: 0 },
  { mesh: nebulaMesh2, tex: 1 },
  { mesh: nebulaMesh3, tex: 2 },
  { mesh: nebulaMesh4, tex: 3 },
  { mesh: nebulaMesh5, tex: 0 },
  { mesh: nebulaMesh6, tex: 1 },
  { mesh: nebulaMesh7, tex: 2 },
  { mesh: nebulaMesh8, tex: 3 },
].map((entry) => ({ ...entry, ...NEBULA_PARAMS }))
const FLARE_MATERIAL = {
  url: coreFlareUrl,
  tint: [1.0, 0.7638, 0.3632, 1.0], multiplier: 0.4, colorPower: 1.0, alphaMultiplier: 1,
  zMin: 0, zMax: 1, zNear: 500, sideMin: 0.0, sideMax: 1.0, sidePow: 2.5, yMin: 0.4, yMax: 1.0, yPow: 0.6,
}
const FLARE_AZIMUTH = 3.4075
const FLARE_TRANSFORMS = [
  { euler: new THREE.Euler(-Math.PI / 2, FLARE_AZIMUTH, 0, 'YXZ'), scale: [110, 60, 40] },
  { euler: new THREE.Euler(-Math.PI / 2, FLARE_AZIMUTH, 0, 'YXZ'), scale: [40, 30, 20] },
]

const nebulaVertexShader = `
attribute vec4 tangent;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vWorldTangent;
varying float vTangentSign;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  // 内置 Quad 没有切线（TANGENT = 0），这里保留退化切线语义，只避免 normalize(0) 出 NaN。
  float tangentLength = length(tangent.xyz);
  vWorldTangent = tangentLength > 1e-6 ? normalize(mat3(modelMatrix) * tangent.xyz) : vec3(0.0);
  vTangentSign = tangentLength > 1e-6 ? tangent.w : 0.0;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const nebulaFragmentShader = `
uniform sampler2D uMainTex;
uniform sampler2D uDisplaceTex;
uniform vec4 uTint;
uniform float uMultiplier;
uniform float uColorPower;
uniform float uAlphaMultiplier;
uniform float uZMin;
uniform float uZMax;
uniform float uZNear;
uniform float uSideMin;
uniform float uSideMax;
uniform float uSidePow;
uniform float uYMin;
uniform float uYMax;
uniform float uYPow;
uniform float uTime;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vWorldTangent;
varying float vTangentSign;

void main() {
  vec3 toCamera = cameraPosition - vWorldPos;
  // 场景单位是游戏单位的 1/100，换算回去再套 shader 公式。
  float depthGame = length(toCamera) * 100.0;
  vec3 viewDir = normalize(toCamera);
  vec3 normalDir = normalize(vWorldNormal);

  // ps 12-17：近距淡出 saturate((depth-10)/_ZNear)²。
  float nearFade = uZNear > 0.0 ? clamp((depthGame - 10.0) / uZNear, 0.0, 1.0) : 1.0;
  nearFade *= nearFade;

  // ps 25-34：侧面淡出（|N·V| 归一化后取 _SidePow 次幂）。
  float sideSpan = uSideMax - uSideMin;
  float sideTerm = abs(dot(normalDir, viewDir));
  float sideFade = sideSpan != 0.0 ? clamp((sideTerm - uSideMin) / sideSpan, 0.0, 1.0) : (sideTerm > uSideMin ? 1.0 : 0.0);
  sideFade = pow(sideFade, uSidePow);

  // ps 35-44：相机高度淡出。
  float camLength = max(length(cameraPosition), 0.0001);
  float heightTerm = pow(min(abs(cameraPosition.y) / camLength, 1.0), uYPow);
  float heightFade = heightTerm * (uYMax - uYMin) + uYMin;

  float fade = nearFade * sideFade * heightFade;

  // ps 47-56：位移贴图滚动 + 切线视差（无切线的物体视差为 0）。
  float displace = texture2D(uDisplaceTex, vUv + uTime * 0.1).x - 0.5;
  vec2 uv = vUv;
  float tangentLength2 = dot(vWorldTangent, vWorldTangent);
  if (tangentLength2 > 1e-12) {
    vec3 tangentDir = normalize(vWorldTangent - normalDir * dot(normalDir, vWorldTangent));
    vec3 bitangentDir = normalize(cross(normalDir, tangentDir)) * vTangentSign;
    vec2 tangentView = vec2(dot(viewDir, tangentDir), dot(viewDir, bitangentDir));
    uv = vUv + tangentView * (displace * 0.02);
  }

  vec4 texel = texture2D(uMainTex, uv);
  // 顶点色按 (1,1,1,1) 处理（mesh 没有该通道）。
  vec3 rgb = pow(max(texel.rgb, vec3(1e-5)), vec3(uColorPower)) * uTint.rgb * uMultiplier;
  float alpha = pow(max(texel.a, 1e-5), uColorPower) * uTint.a * uAlphaMultiplier;
  alpha = clamp(alpha, 0.0, 1.0) * fade;
  gl_FragColor = vec4(rgb, alpha);
}
`

// 顶点着色器
const starVertexShader = `
attribute vec3 iPos;
attribute float iCaps;
attribute float iNum;
attribute float iPhase;
attribute float iModeDiff;
uniform sampler2D uGradTex;
uniform vec4 uTint;
uniform float uSize;
uniform float uTop10Cap;
uniform float uTop100Cap;
uniform float uTop1000Cap;
uniform float uShowMode;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vParams;
varying float vDist;

float playerScale(float number) {
  float value = log(number * 0.5 + 0.5) + 1.0;
  if (value > 5.0) {
    value = (log(value * 0.2) + 1.0) * 5.0;
  }
  return clamp(value, 0.1, 5.0);
}

void main() {
  vUv = uv;
  vec4 mvPosition = viewMatrix * vec4(iPos, 1.0);
  float dist = max(-mvPosition.z * 100.0, 0.001);   // game world units

  // 战斗模式：先按星区难度重缩放容量/人数，再参与分档。
  float caps = iCaps;
  float number = iNum;
  if (uShowMode > 1.5 && uShowMode < 2.5) {
    caps = caps * (iModeDiff * 0.1 + 1.0) * 0.1;
    number = number * max(iModeDiff * 0.2 + 0.5, 1.0);
  }

  float scale = playerScale(number);

  float ratio = log(caps + 1000.0) / log(uTop10Cap);
  float q = ratio - 0.45;

  float colorCoord;
  float sizeClass;
  float flagX;
  float flagY;

  if (caps >= uTop10Cap) {
    colorCoord = 2.0 * q + 0.7;
    sizeClass = 2.0;
    flagX = 1.0;
    flagY = 1.0;
  } else if (caps >= uTop100Cap) {
    colorCoord = 2.0 * q + 0.1 / scale;
    sizeClass = 1.0;
    flagX = 1.0;
    flagY = 1.0;
  } else if (caps >= uTop1000Cap) {
    colorCoord = 2.0 * q + 0.02 / scale;
    sizeClass = 0.7;
    flagX = 1.0;
    flagY = 3.0;
  } else {
    colorCoord = 2.0 * q;
    if (caps >= 0.1 * uTop1000Cap) {
      sizeClass = 0.2;
      flagX = 3.0;
    } else {
      sizeClass = 0.0;
      flagX = 2.0;
    }
    flagY = 1.0;
  }

  float boost = caps > 0.9 * uTop10Cap ? 1.0 + 0.7 / (scale * scale) : 1.0;
  float distFactor = pow(dist / 6.0, dist > 6.0 ? 0.82 : 1.2);
  float sizeWorld = (1.0 + 0.8 * sizeClass) * uSize * scale * distFactor * boost * 0.01;
  mvPosition.xy += position.xy * sizeWorld;
  gl_Position = projectionMatrix * mvPosition;

  vec3 grad = texture2D(uGradTex, vec2(pow(max(colorCoord, 0.0), 0.7), 0.5)).rgb;
  grad += uTint.rgb * uTint.a;

  float camLength = max(length(cameraPosition), 0.001);
  float camCos = pow(abs(cameraPosition.y / camLength), 0.7);
  float attenuation = pow(dist / 6.0, 0.9 - 0.24 * camCos);

  // 亮度 o3.x（跟踪第 130-148 条指令得到的闭式）：
  //   alpha = flagX * flagY * glow * (0.8*g + 0.2) / scale^0.7，注意 0.8*g+0.2 不 clamp。
  float shape = colorCoord * 0.8 + 0.2;
  float glow = max((colorCoord - 0.85) * 17.0, 1.0);
  float alpha = flagX * flagY * glow * shape / pow(scale, 0.7);

  vColor = vec4(grad / attenuation, 1.0);
  vParams = vec3(alpha, sizeClass, iPhase);
  vDist = dist;
}
`

// 像素着色器
const starFragmentShader = `
uniform sampler2D uMainTex;
uniform float uMultiplier;
uniform float uTotalCount;
uniform float uEnterTime;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vParams;
varying float vDist;

void main() {
  float sizeClass = vParams.y;
  float dist = vDist;
  float exponent = (sizeClass * 2.0 + 1.0) * 4.0;
  vec2 delta = vUv - 0.5;
  float radial = length(delta);
  float nearFade = clamp((dist - 10.0) * 0.003333, 0.0, 1.0);
  float farFade = clamp((dist + 5.0) * 0.01, 0.0, 1.0);

  // sizeClass 先过 clamp(ln(s)+1 | s, 0.1, 5)，ring/edge 用这个 f。
  float f = sizeClass > 1.0 ? log(sizeClass) + 1.0 : sizeClass;
  f = clamp(f, 0.1, 5.0);

  float core = pow(max((sizeClass * 0.03 + 2.03) * max(0.5 - radial, 0.0), 1e-6), exponent) * vParams.x;
  // 高光压缩：core > 3 时压成 (log2(core/3)+1)*3。
  if (core > 3.0) {
    core = (log2(core / 3.0) + 1.0) * 3.0;
  }
  core = core - max(core - 0.25, 0.0) * (1.0 - clamp(dist * 0.01, 0.0, 1.0));

  float ring = max(f * 0.1 - radial, 0.0) * 10.0 / f;
  ring = ring * ring * ring * clamp(sizeClass, 0.0, 1.0);
  core += ring * nearFade;

  float edge = pow(clamp(25.0 / max(dist, 1e-3), 0.0, 1.0), 2.0) * 0.5
             + clamp(f - 0.3, 0.0, 1.0) * 0.4;
  edge = min(edge, 0.3) * farFade;

  vec4 texel = texture2D(uMainTex, vUv);
  // 星芒强度用 sqrt(saturate(亮度))，不是 sqrt(sizeClass)。
  float flare = edge * sqrt(clamp(vParams.x, 0.0, 1.0));
  // 径向窗口只挡四边形边缘，不影响公式。
  float window = smoothstep(0.5, 0.3, radial);
  vec4 color4 = vec4(texel.rgb * flare * window + core, texel.a * flare + core);
  color4 *= vColor;
  color4 *= clamp(pow(80000.0 / uTotalCount, 0.3), 1.0, 3.0);
  color4 *= uMultiplier;

  float fade = clamp((uEnterTime - vParams.z) * 10.0, 0.0, 1.0);
  color4 *= fade;
  if (color4.w - 0.001 < 0.0) discard;
  gl_FragColor = color4;
}
`

export class GalaxyRenderer {
  constructor(canvas) {
    this.canvas = canvas
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    // composer 输出前会把线性色编码成 sRGB，清屏色要先转线性空间，否则会被再编码一次。
    this.renderer.setClearColor(new THREE.Color(0x02040a).convertSRGBToLinear())

    this.scene = new THREE.Scene()
    this.timer = new THREE.Timer()
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 1000)
    this.camera.position.set(0, 10, 40)
    this.rig = new GalaxyCameraRig(this.camera, canvas, { distance: 40, pitch: -0.6, yaw: 0 })
    this.rig.onRender = () => this.render()

    this.textures = this.createTextures()
    this.material = this.createMaterial()
    this.quadIndex = new Uint16Array([0, 2, 1, 2, 3, 1])
    this.quadPosition = new Float32Array([-0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0])
    this.quadUv = new Float32Array([0, 1, 1, 1, 0, 0, 1, 0])
    this.data = null
    this.mode = SHOW_MODE_ALL
    this.geometries = new Map()
    this.starMesh = null
    this.enterStart = 0
    this.frame = 0
    this.radius = 1

    const hdrTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
    this.composer = new EffectComposer(this.renderer, hdrTarget)
    this.renderPass = new RenderPass(this.scene, this.camera)
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM_INTENSITY, BLOOM_RADIUS, BLOOM_THRESHOLD)
    this.outputPass = new OutputPass()
    this.composer.addPass(this.renderPass)
    this.composer.addPass(this.bloomPass)
    this.composer.addPass(this.outputPass)

    this.resizeObserver = new ResizeObserver(this.resize)
    this.resizeObserver.observe(canvas.parentElement)
    this.resize()
  }

  createTextures() {
    const loader = new THREE.TextureLoader()
    const flare = loader.load(flareUrl)
    const gradient = loader.load(gradientUrl)
    const coreFlare = loader.load(coreFlareUrl)
    const noise = loader.load(noiseUrl)
    noise.colorSpace = THREE.NoColorSpace
    noise.wrapS = THREE.RepeatWrapping
    noise.wrapT = THREE.RepeatWrapping
    noise.generateMipmaps = false
    noise.minFilter = THREE.LinearFilter
    noise.magFilter = THREE.LinearFilter
    const nebulae = [nebula1Url, nebula2Url, nebula3Url, nebula4Url].map((url) => loader.load(url))
    for (const texture of [flare, gradient, coreFlare, ...nebulae]) {
      texture.colorSpace = THREE.SRGBColorSpace
      texture.wrapS = THREE.ClampToEdgeWrapping
      texture.wrapT = THREE.ClampToEdgeWrapping
      texture.magFilter = THREE.LinearFilter
      texture.minFilter = THREE.LinearFilter
      texture.generateMipmaps = false
    }
    for (const texture of [flare, coreFlare, ...nebulae]) {
      texture.generateMipmaps = true
      texture.minFilter = THREE.LinearMipmapLinearFilter
    }
    return { flare, gradient, coreFlare, noise, nebulae }
  }

  createMaterial() {
    return new THREE.ShaderMaterial({
      uniforms: {
        uGradTex: { value: this.textures.gradient },
        uMainTex: { value: this.textures.flare },
        uTint: { value: new THREE.Vector4(...TINT) },
        uMultiplier: { value: MULTIPLIER },
        uSize: { value: SIZE },
        uTotalCount: { value: 1 },
        uEnterTime: { value: 0 },
        uShowMode: { value: SHOW_MODE_ALL },
        uTop10Cap: { value: 1 },
        uTop100Cap: { value: 1 },
        uTop1000Cap: { value: 1 },
      },
      vertexShader: starVertexShader,
      fragmentShader: starFragmentShader,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
  }

  /** 该模式非空时返回容器数据。 */
  modeInfo(mode) {
    const info = this.data?.modes?.[mode]
    return info && info.count > 0 ? info : null
  }

  setMode(mode) {
    if (mode === this.mode) return true
    if (!this.modeInfo(mode)) return false
    this.mode = mode
    this.applyMode()
    this.render()
    return true
  }

  applyMode() {
    const info = this.modeInfo(this.mode)
    if (!info) return
    const uniforms = this.material.uniforms
    uniforms.uShowMode.value = this.mode
    uniforms.uTotalCount.value = info.count
    uniforms.uTop10Cap.value = info.top10Cap
    uniforms.uTop100Cap.value = info.top100Cap
    uniforms.uTop1000Cap.value = info.top1000Cap
    if (this.starMesh) this.starMesh.geometry = this.geometryFor(this.mode)
  }

  /** 按模式切出实例缓冲子视图，三套模式共用主缓冲。 */
  geometryFor(mode) {
    let geometry = this.geometries.get(mode)
    if (!geometry) {
      geometry = this.buildStarGeometry(mode)
      this.geometries.set(mode, geometry)
    }
    return geometry
  }

  buildStarGeometry(mode) {
    const info = this.data.modes[mode]
    const { start, count } = info
    const geometry = new THREE.InstancedBufferGeometry()
    // 四边形角点各持一份，避免 dispose 时释放共享 attribute。
    geometry.setIndex(new THREE.BufferAttribute(this.quadIndex.slice(), 1))
    geometry.setAttribute('position', new THREE.BufferAttribute(this.quadPosition.slice(), 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(this.quadUv.slice(), 2))
    const instance = (array, itemSize) => new THREE.InstancedBufferAttribute(
      array.subarray(start * itemSize, (start + count) * itemSize),
      itemSize,
    )
    geometry.setAttribute('iPos', instance(this.data.positions, 3))
    geometry.setAttribute('iCaps', instance(this.data.capacities, 1))
    geometry.setAttribute('iNum', instance(this.data.players, 1))
    geometry.setAttribute('iPhase', instance(this.data.phases, 1))
    geometry.setAttribute('iModeDiff', instance(this.data.modeDiff, 1))
    geometry.instanceCount = count
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
    return geometry
  }

  setData(data) {
    this.clearScene()
    this.data = data
    // 空的模式容器退回“全部”。
    if (!this.modeInfo(this.mode)) this.mode = SHOW_MODE_ALL

    this.radius = Math.max(measureRadius(data.positions), 1)
    this.createBackdrop()
    this.rig.distanceMin = this.radius * 0.02
    this.rig.distanceMax = 12000 * 0.01 * 20
    this.rig.setFocus(new THREE.Vector3(0, 0, 0))
    this.rig.pitch = -1.2
    this.rig.pitchWanted = -1.2
    this.rig.yaw = Math.atan2(2213, 1381)
    this.rig.yawWanted = this.rig.yaw
    this.rig.setDistance(this.radius * 1.5)
    this.camera.far = this.radius * 60
    this.camera.updateProjectionMatrix()

    this.starMesh = new THREE.Mesh(this.geometryFor(this.mode), this.material)
    this.starMesh.frustumCulled = false
    this.scene.add(this.starMesh)
    this.applyMode()

    this.timer.update()
    this.enterStart = this.timer.getElapsed()
    this.material.uniforms.uEnterTime.value = 0
    this.startEnterAnimation()
  }

  createNebulaMaterial(config, texture) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uMainTex: { value: texture },
        uDisplaceTex: { value: this.textures.noise },
        uTint: { value: new THREE.Vector4(...config.tint) },
        uMultiplier: { value: config.multiplier },
        uColorPower: { value: config.colorPower },
        uAlphaMultiplier: { value: config.alphaMultiplier },
        uZMin: { value: config.zMin },
        uZMax: { value: config.zMax },
        uZNear: { value: config.zNear },
        uSideMin: { value: config.sideMin },
        uSideMax: { value: config.sideMax },
        uSidePow: { value: config.sidePow },
        uYMin: { value: config.yMin },
        uYMax: { value: config.yMax },
        uYPow: { value: config.yPow },
        uTime: { value: 0 },
      },
      vertexShader: nebulaVertexShader,
      fragmentShader: nebulaFragmentShader,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
  }

  buildNebulaGeometry(source) {
    const geometry = new THREE.BufferGeometry()
    const positions = new Float32Array(source.positions.length)
    const normals = new Float32Array(source.normals.length)
    const tangents = new Float32Array(source.tangents.length)
    // 场景做了 Z 轴镜像，顶点/法线/切线同样翻转 Z（切线 w 是手性符号，不变）。
    for (let i = 0; i < source.positions.length; i += 3) {
      positions[i] = source.positions[i]
      positions[i + 1] = source.positions[i + 1]
      positions[i + 2] = -source.positions[i + 2]
      normals[i] = source.normals[i]
      normals[i + 1] = source.normals[i + 1]
      normals[i + 2] = -source.normals[i + 2]
    }
    for (let i = 0; i < source.tangents.length; i += 4) {
      tangents[i] = source.tangents[i]
      tangents[i + 1] = source.tangents[i + 1]
      tangents[i + 2] = -source.tangents[i + 2]
      tangents[i + 3] = source.tangents[i + 3]
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
    geometry.setAttribute('tangent', new THREE.BufferAttribute(tangents, 4))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(source.uvs, 2))
    geometry.setIndex(source.indices)
    return geometry
  }

  createQuadGeometry() {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3),
    )
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2))
    geometry.setIndex([0, 3, 1, 3, 0, 2])
    return geometry
  }

  createBackdrop() {
    this.clearBackdrop()
    this.backdrop = new THREE.Group()

    NEBULA_MATERIALS.forEach((config, index) => {
      const geometry = this.buildNebulaGeometry(config.mesh)
      const material = this.createNebulaMaterial(config, this.textures.nebulae[config.tex])
      const mesh = new THREE.Mesh(geometry, material)
      mesh.scale.setScalar(0.01)
      mesh.frustumCulled = false
      this.backdrop.add(mesh)
    })

    FLARE_TRANSFORMS.forEach((transform) => {
      const geometry = this.createQuadGeometry()
      const material = this.createNebulaMaterial(FLARE_MATERIAL, this.textures.coreFlare)
      const mesh = new THREE.Mesh(geometry, material)
      mesh.quaternion.setFromEuler(transform.euler)
      mesh.scale.fromArray(transform.scale)
      mesh.frustumCulled = false
      this.backdrop.add(mesh)
    })

    this.scene.add(this.backdrop)
  }

  clearBackdrop() {
    if (!this.backdrop) return
    for (const mesh of this.backdrop.children) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    this.scene.remove(this.backdrop)
    this.backdrop = null
  }

  updateBackdrop() {
    if (!this.backdrop) return
    const time = this.timer.getElapsed() / 20
    for (const mesh of this.backdrop.children) {
      mesh.material.uniforms.uTime.value = time
    }
  }

  startEnterAnimation() {
    if (this.frame) cancelAnimationFrame(this.frame)
    const step = () => {
      this.timer.update()
      const progress = Math.min(1, (this.timer.getElapsed() - this.enterStart) / ENTER_TIME)
      this.material.uniforms.uEnterTime.value = progress * ENTER_TIME
      this.render()
      this.frame = progress < 1 ? requestAnimationFrame(step) : 0
    }
    this.frame = requestAnimationFrame(step)
  }

  clearScene() {
    this.clearBackdrop()
    if (this.starMesh) {
      this.scene.remove(this.starMesh)
      this.starMesh = null
    }
    for (const geometry of this.geometries.values()) geometry.dispose()
    this.geometries.clear()
    this.data = null
  }

  resize = () => {
    const width = this.canvas.clientWidth
    const height = this.canvas.clientHeight
    if (!width || !height) return
    this.renderer.setSize(width, height, false)
    this.composer.setSize(width, height)
    this.bloomPass.setSize(width * 2, height * 2)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.render()
  }

  render = () => {
    // 本类只用 elapsed，重复 update 只会把 delta 摊小，不会让 elapsed 失真
    this.timer.update()
    this.updateBackdrop()
    this.composer.render()
  }

  dispose() {
    if (this.frame) cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    this.rig.dispose()
    this.clearScene()
    this.material.dispose()
    const textures = [this.textures.flare, this.textures.gradient, this.textures.coreFlare, this.textures.noise]
    textures.push(...this.textures.nebulae)
    for (const texture of textures) texture.dispose()
    this.bloomPass.dispose()
    this.outputPass.dispose()
    this.composer.dispose()
    this.renderer.dispose()
  }
}

function measureRadius(positions) {
  let radiusSq = 0
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]
    const y = positions[i + 1]
    const z = positions[i + 2]
    const distanceSq = x * x + y * y + z * z
    if (distanceSq > radiusSq) radiusSq = distanceSq
  }
  return Math.sqrt(radiusSq)
}
