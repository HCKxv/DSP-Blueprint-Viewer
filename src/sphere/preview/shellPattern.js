/** shellPattern — 壳面图案（贴图与着色器补丁） */
import * as THREE from 'three';
import { getShellCellGridScale } from './shellCellsCompute.js';
// 图案线蒙版贴图
import tex0 from '../../assets/dyson/dyson-shell-unlit-0.png';
import tex1 from '../../assets/dyson/dyson-shell-unlit-1.png';
import tex2 from '../../assets/dyson/dyson-shell-unlit-2.png';
import tex3 from '../../assets/dyson/dyson-shell-unlit-3.png';
import tex4 from '../../assets/dyson/dyson-shell-unlit-4.png';
import tex5 from '../../assets/dyson/dyson-shell-unlit-5.png';
import tex6 from '../../assets/dyson/dyson-shell-unlit-6.png';

const PATTERN_TEXTURES = [tex0, tex1, tex2, tex3, tex4, tex5, tex6];

// 图案线
// 每个图案一张线蒙版: 中性灰、峰值 1.0，边缘过渡比发光图更细腻
const PATTERN_COUNT = 7;
// 图案线覆盖率差别大（2.75%~16.32%），按覆盖率补增益把各图案平均亮度拉平
const PATTERN_GAIN = [1.67, 2.5, 2.5, 0.83, 2.17, 1.67, 0.93];
const WALL_GAIN = 2.0;    // 线提亮倍数（漫反射部分）
const PATTERN_GLOW = 1.1; // 线另加的自发光
const MASK_LOW = 0.155;   // 蒙版贴图 → 线蒙版的归一化窗口（贴图线是软边，窗口窄一点线才清楚）
const MASK_HIGH = 1.0;    // 该贴图峰值 = 1.0，所以上界就是 1

// 细胞点细网
const FINE_MASK_LOW = 0.1;
const FINE_MASK_HIGH = 0.28;
const FINE_GAIN = 1.6;    // 细网线亮度倍数
const FINE_GLOW = 1.0;    // 细网线自发光强度（图案线是 PATTERN_GLOW）

// 细胞内部底色亮度系数（与相机距离无关）
const INNER_DIM = 0.3;

// 涂色染色比例
const PAINT_SIGNAL_GAIN = 2.5;   // 信号增益
const PAINT_BODY_GAIN = 0.1;    // 细胞内部（信号弱）的涂色亮度
const PAINT_LINE_GAIN = 1.0;     // 图案线（信号强）的涂色亮度
const PAINT_SUPER_BRIGHT = 2.0;  // 超亮档倍数

// 图案/细网 mip 偏置：距离 10k 内为 0，之后每远一倍 +ln2 级，上限 4
const LOD_BIAS_DIST_REF = 10000; // 参考距离（游戏世界单位，场景单位 × 1/scale）
const LOD_BIAS_MAX = 4.0;        // 上限 4 级
// 远场软光：mip 下图案线会变宽变柔，按偏置从硬阈值过渡到贴图均值（近处保持清晰线）
const LOD_SOFT_START = 0.0;
const LOD_SOFT_END = 1.5;

const dummyBlack = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
dummyBlack.needsUpdate = true;

// 涂色遮罩：preview 每帧把本层涂色网格渲到一张屏幕大小的贴图，细胞按屏幕坐标采样（每层一张）
export const PAINT_MASK_LAYER = 2; // 涂色网格专用 layer，主渲染不含它
const dummyPaintMask = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
dummyPaintMask.needsUpdate = true;
// 只有屏幕尺寸共用，uPaintMask 每层各自一份
const paintScreenUniforms = {
  uScreenSize: { value: new THREE.Vector2(1, 1) },
};

/** 更新屏幕尺寸（所有细胞材质共用） */
export function setShellPaintScreenSize(width, height) {
  paintScreenUniforms.uScreenSize.value.set(Math.max(1, width | 0), Math.max(1, height | 0));
}

/** 给该层细胞挂上它自己的涂色遮罩（每层一张，避免多层互相影响） */
export function setLayerPaintMask(cellRoot, texture) {
  if (!cellRoot) return;
  cellRoot.traverse((obj) => {
    const u = obj.material?.userData?.shellPatternUniforms;
    if (!u || !u.uPaintMask) return;
    u.uPaintMask.value = texture || dummyPaintMask;
  });
}

const textures = new Map();      // pattern → Texture（线蒙版）
let fineTexture = null;          // 细网贴图（复用图案 0）
const pendingMaterials = new Set();
const readyCallbacks = new Set();
let state = 'idle';              // idle | loading | done

function loadTexture(url) {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(
      url,
      (tex) => {
        tex.colorSpace = THREE.NoColorSpace;  // 蒙版/发光按原始数值采样
        // 上下方向
        tex.flipY = true;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = 16;                  // 壳面多为斜视，没有各向异性过滤会糊成条状
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null),
    );
  });
}

async function loadPatternTextures(pattern) {
  const url = PATTERN_TEXTURES[pattern];
  return url ? loadTexture(url) : null;
}

/** 开始（或已完成时立即回调）加载图案贴图 */
export function ensureShellPatternTextures(onReady) {
  if (typeof document === 'undefined') { state = 'done'; if (onReady) onReady(); return; }
  if (state === 'done') { if (onReady) onReady(); return; }
  if (state === 'loading') return;
  state = 'loading';
  const jobs = [];
  for (let p = 0; p < PATTERN_COUNT; p += 1) {
    jobs.push(loadPatternTextures(p).then((tex) => { if (tex) textures.set(p, tex); }));
  }
  Promise.all(jobs).then(() => {
    state = 'done';
    // 细网复用图案 0 的贴图（同形，只是采样尺度不同）
    fineTexture = textures.get(0) || null;
    for (const mat of pendingMaterials) {
      const pat = mat.userData.shellPatternId ?? 0;
      if (textures.get(pat)) bindPatternTexture(mat, pat);
    }
    pendingMaterials.clear();
    for (const cb of readyCallbacks) { try { cb(); } catch { /* 忽略回调异常 */ } }
    readyCallbacks.clear();
    if (onReady) onReady();
  });
}

/** 注册"贴图加载完成"回调（预览用它强制重画一帧） */
export function onShellPatternReady(cb) {
  if (state === 'done') { cb(); return; }
  readyCallbacks.add(cb);
}

function bindPatternTexture(material, pattern) {
  const u = material.userData.shellPatternUniforms;
  if (!u) return;
  const tex = textures.get(pattern);
  u.uPatternEmis.value = tex || dummyBlack;
  u.uHasPattern.value = tex ? 1 : 0;
  u.uMaskLow.value = MASK_LOW;
  u.uMaskHigh.value = MASK_HIGH;
  u.uFineTex.value = fineTexture || dummyBlack;
  u.uHasFine.value = (fineTexture && material.userData.shellUseFine !== false) ? 1 : 0;
  material.needsUpdate = true;
}

/** 1/scale（非法值按 1） */
function _worldScaleOf(scale) {
  const s = Number(scale);
  return Number.isFinite(s) && s > 0 ? 1 / s : 1;
}

/**
 * 给细胞材质挂上壳面图案（贴图 + 着色器补丁）
 *
 * 需要的顶点属性（由 buildShell 的 assembleShellCells 写入）:
 *   aPatternUV vec2 — 该顶点在细胞内的图案 uv（已含格坐标偏移，可直接采样）
 *   aPatternMN vec2 — 该细胞所属格点系数 (m,n)
 *
 * @param {THREE.Material} material 细胞材质（会就地打补丁）
 * @param {object} [options]
 * @param {number} [options.pattern] 图案 id（0~6），决定用哪张线蒙版贴图
 * @param {number} [options.gridScale] 细网在一格细胞里的重复次数（= 细胞格距 / 基础格距）
 * @param {boolean} [options.useFine] 是否画细胞点细网，默认 true；背面传 false
 * @param {boolean} [options.usePaint] 是否参与涂色染色，默认 true；背面层传 false
 * @param {number} [options.worldScale] 场景单位 → 游戏世界单位（= 1/scale），用于 mip 偏置
 */
export function applyShellPattern(material, options = {}) {
  if (!material || material.userData.shellPattern) return material;
  const pattern = options.pattern ?? 0;
  material.userData.shellPattern = true;
  material.userData.shellPatternId = pattern;
  // 是否画细胞点细网（背面不画，只有图案）
  material.userData.shellUseFine = options.useFine !== false;

  const uniforms = {
    uPatternEmis: { value: dummyBlack },
    uHasPattern: { value: 0 },
    uMaskLow: { value: MASK_LOW },
    uMaskHigh: { value: MASK_HIGH },
    // 细胞点细网: 共有贴图 + gridScale（决定细网在一个细胞里重复几次）
    uFineTex: { value: dummyBlack },
    uHasFine: { value: 0 },
    uGridScale: { value: 1 },
    uPatternGain: { value: 1 },
    // 场景单位 → 游戏世界单位（= 1/scale）
    uWorldScale: { value: 1 },
    // 本层涂色遮罩（每层一张，由 setLayerPaintMask 挂上）
    uPaintMask: { value: dummyPaintMask },
    // 是否参与涂色（背面层传 0）
    uUsePaint: { value: 1 },
  };
  material.userData.shellPatternUniforms = uniforms;
  uniforms.uGridScale.value = options.gridScale || 1;
  uniforms.uPatternGain.value = PATTERN_GAIN[pattern] ?? 1;
  uniforms.uUsePaint.value = options.usePaint === false ? 0 : 1;
  const worldScale = Number(options.worldScale);
  uniforms.uWorldScale.value = Number.isFinite(worldScale) && worldScale > 0 ? worldScale : 1;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, paintScreenUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 aPatternUV;
attribute vec2 aPatternMN;
varying vec2 vPatternUV;
varying vec2 vPatternMN;
varying vec3 vWorldPos;
`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vPatternUV = aPatternUV;
vPatternMN = aPatternMN;
// 世界坐标（算 mip 偏置用）
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vPatternUV;
varying vec2 vPatternMN;
varying vec3 vWorldPos;
uniform sampler2D uPatternEmis;
uniform float uHasPattern;
uniform float uMaskLow;
uniform float uMaskHigh;
uniform sampler2D uFineTex;
uniform float uHasFine;
uniform float uGridScale;
uniform float uPatternGain;
uniform float uWorldScale;
uniform sampler2D uPaintMask;
uniform vec2 uScreenSize;
uniform float uUsePaint;
// 图案线蒙版与线颜色（在 <color_fragment> 里算）
float gPatternMask = 0.0;
float gFineMask = 0.0;
vec3 gPatternLineColor = vec3(0.0);
vec3 gFineLineColor = vec3(0.0);
// 屏幕空间 UV 步长 → 隐式 mip 级别（画布越小、透视越斜越大）
float shellImplicitLod(vec2 uv, float texSize) {
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  float uvStep = max(max(abs(dx.x), abs(dx.y)), max(abs(dy.x), abs(dy.y)));
  return clamp(log2(max(uvStep * texSize, 1e-6)), 0.0, 12.0);
}
`)
      .replace('#include <color_fragment>', `#include <color_fragment>
// 涂色遮罩：rgb = 涂色原色，a = 涂色状态（0.5 普通 / 1 超亮）
vec4 paint = texture2D(uPaintMask, gl_FragCoord.xy / uScreenSize);
float paintOn = smoothstep(0.04, 0.40, paint.a) * uUsePaint;
float paintBright = smoothstep(0.60, 0.90, paint.a);
vec3 paintColor = paint.rgb;
// 细胞局部 uv（±1/3 对应一个细胞），去掉格坐标偏移即得
vec2 localUV = vPatternUV - vec2((-2.0 * vPatternMN.x + vPatternMN.y) / 3.0,
                                 -(vPatternMN.x + vPatternMN.y) / 3.0);
// 线色以压暗前的底色为基准，INNER_DIM 只影响细胞内部
vec3 baseColor = diffuseColor.rgb;
// 距离偏置：按到相机的游戏世界距离
float distGame = distance(cameraPosition, vWorldPos) * uWorldScale;
float cellLod = clamp(log(max(distGame / ${LOD_BIAS_DIST_REF.toFixed(1)}, 1e-6)), 0.0, ${LOD_BIAS_MAX.toFixed(1)});
float patPixelLod = shellImplicitLod(vPatternUV, float(textureSize(uPatternEmis, 0).x));
// 取大而非相加，避免画面已糊时二次降级
float patLod = max(cellLod, patPixelLod);
// 细胞内部底色（与距离无关）
vec3 innerColor = baseColor * ${INNER_DIM.toFixed(4)};
// 图案信号（涂色染色要用）
float patternInk = 0.0;
if (uHasPattern > 0.5) {
  float ink = texture2D(uPatternEmis, vPatternUV, patLod - patPixelLod).r;
  patternInk = ink;
  // 近场硬阈值线，远场用 mip 均值（亮度守恒）
  float hardMask = smoothstep(uMaskLow, uMaskHigh, ink);
  float farK = smoothstep(${LOD_SOFT_START.toFixed(4)}, ${LOD_SOFT_END.toFixed(4)}, patLod);
  // 远场用 ink 兜底，避免硬阈值削掉覆盖率导致整片发暗
  float patternMask = mix(hardMask, max(hardMask, ink), farK);
  vec3 lineColor = baseColor * ${WALL_GAIN.toFixed(4)} * uPatternGain;
  diffuseColor.rgb = mix(innerColor, min(lineColor, vec3(1.0)), patternMask);
  gPatternMask = patternMask;
  gPatternLineColor = lineColor;
}
// 细胞点细网: 采样 uv = 局部 uv × gridScale
if (uHasFine > 0.5) {
  // 细网同理，UV 步长大 gridScale 倍
  vec2 fineUV = localUV * uGridScale;
  float finePixelLod = shellImplicitLod(fineUV, float(textureSize(uFineTex, 0).x));
  float fineLod = max(cellLod, finePixelLod);
  float fineInk = texture2D(uFineTex, fineUV, fineLod - finePixelLod).r;
  float fineHard = smoothstep(${FINE_MASK_LOW.toFixed(4)}, ${FINE_MASK_HIGH.toFixed(4)}, fineInk);
  float fineFar = smoothstep(${LOD_SOFT_START.toFixed(4)}, ${LOD_SOFT_END.toFixed(4)}, fineLod);
  float fineMask = mix(fineHard, max(fineHard, fineInk), fineFar);
  vec3 fineLine = baseColor * ${FINE_GAIN.toFixed(4)};
  diffuseColor.rgb = mix(diffuseColor.rgb, min(fineLine, vec3(1.0)), fineMask);
  gFineMask = fineMask;
  gFineLineColor = fineLine;
}
// 涂色：乘图案信号（不乘壳面亮度，黑壳也可见），图案结构保留
if (paintOn > 0.001) {
  float sig = clamp(patternInk * ${PAINT_SIGNAL_GAIN.toFixed(4)}, 0.0, 1.0);
  vec3 paintTone = paintColor * mix(1.0, ${PAINT_SUPER_BRIGHT.toFixed(4)}, paintBright);
  vec3 painted = paintTone * mix(${PAINT_BODY_GAIN.toFixed(4)}, ${PAINT_LINE_GAIN.toFixed(4)}, sig);
  diffuseColor.rgb = mix(diffuseColor.rgb, painted, paintOn);
  gPatternLineColor = mix(gPatternLineColor, paintTone, paintOn);
  gFineLineColor = mix(gFineLineColor, paintTone, paintOn);
  gPatternMask = mix(gPatternMask, sig, paintOn);
}
`)
// 线再叠一层自发光，注入在 <opaque_fragment> 之前
      .replace('#include <opaque_fragment>', `outgoingLight += gPatternLineColor * (gPatternMask * ${PATTERN_GLOW.toFixed(4)})
              + gFineLineColor * (gFineMask * ${FINE_GLOW.toFixed(4)});
#include <opaque_fragment>`);
  };

  if (textures.get(pattern)) bindPatternTexture(material, pattern);
  else if (state !== 'done') { pendingMaterials.add(material); ensureShellPatternTextures(); }
  material.needsUpdate = true;
  return material;
}

/**
 * 给一层的细胞材质打图案补丁（按各 mesh 的 userData.shellPattern 取图案）
 *
 * 由 preview 在 buildShellLayer 之后调用: 装配层（buildShell.js）只建几何与材质，
 * 不 import 本模块（贴图），这样装配层保持可在 Node 中单测。
 * @param {THREE.Object3D|null} cells buildShellLayer 返回的 cells
 * @param {{radius:number}} orbit
 * @param {number} [scale] 缩放系数（= 1/最大轨道半径），用于 mip 偏置
 */
export function applyCellPatterns(cells, orbit, scale) {
  if (!cells) return;
  const gridScale = getShellCellGridScale(orbit.radius);
  const worldScale = _worldScaleOf(scale);
  cells.children.forEach((cell) => {
    const pattern = cell.userData?.shellPattern ?? 0;
    applyShellPattern(cell.material, { pattern, gridScale, worldScale });
  });
}

/**
 * 建背面的图案层: 按图案克隆恒星色背板材质并挂图案补丁（几何与正面共用）
 *
 * 只画图案、不画细胞点细网；涂色也不挂背面。克隆材质带
 * userData.shellSharedBack 标记，preview 的 setSunColor 会顺着它一起换色。
 * @param {THREE.Object3D|null} cells
 * @param {THREE.Group} shellGroup 该层的 Group（背面层加到这里）
 * @param {THREE.Material|null} sharedBackMaterial
 * @param {{radius:number}} orbit
 * @param {number} [scale] 缩放系数（= 1/最大轨道半径）
 */
export function buildBackCells(cells, shellGroup, sharedBackMaterial, orbit, scale) {
  if (!cells || !sharedBackMaterial) return;
  const gridScale = getShellCellGridScale(orbit.radius);
  const worldScale = _worldScaleOf(scale);
  cells.children.forEach((cell, i) => {
    const pattern = cell.userData.shellPattern ?? 0;
    const backMat = sharedBackMaterial.clone();
    backMat.color.copy(sharedBackMaterial.color);
    applyShellPattern(backMat, { pattern, gridScale, useFine: false, usePaint: false, worldScale });
    const backCells = new THREE.Mesh(cell.geometry, backMat);
    backCells.name = `shellBackCells${i ? ':' + i : ''}`;
    backCells.userData.shellBackPattern = pattern;
    backCells.userData.shellSharedBack = sharedBackMaterial;
    // 与正面块共享同一几何（含已算好的包围球），默认 frustumCulled = true，同样逐块剔除
    shellGroup.add(backCells);
  });
}
