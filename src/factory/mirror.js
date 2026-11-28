/** 蓝图镜像 */
import { isBelt, isInserter, isStation } from '../data/itemsData.js';

/* ── 镜像用的插槽表 ─────────────────────────────────────── */

/**
 * 带分拣器插槽的建筑
 *
 * axis: 模型不旋转（yaw = 0）时的对称轴方向（x 纬线 / y 经线）—— x 对称的模型镜像后要再转 180°
 * alterSlot: 镜像时成对调换的分拣器插槽索引（y 轴对称插槽）
 */
const INSERTER_SLOT_FLIP = {
  2101: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 小型储物仓
  2102: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 大型储物仓
  2204: { axis: 'y', alterSlot: [[0, 4], [1, 3]] }, // 火力发电厂（2 不对称）
  2211: { axis: 'y', alterSlot: [[0, 4], [1, 3]] }, // 微型聚变发电站（2 不对称）
  2302: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 电弧熔炉
  2315: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 位面熔炉
  2319: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 负熵熔炉
  2303: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 制造台 Mk.I
  2304: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 制造台 Mk.II
  2305: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 制造台 Mk.III
  2318: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 重组式制造台
  2308: { axis: 'y', alterSlot: [[0, 5], [1, 4], [2, 3], [6, 8]] }, // 原油精炼厂
  2309: { axis: 'x', alterSlot: [[0, 6], [1, 5], [2, 4], [3, 7]] }, // 化工厂
  2317: { axis: 'x', alterSlot: [[0, 6], [1, 5], [2, 4], [3, 7]] }, // 量子化工厂
  2310: { axis: 'x', alterSlot: [[0, 8], [1, 7], [2, 6], [3, 5]] }, // 微型粒子对撞机
  2311: { axis: 'y', alterSlot: [[0, 1]] }, // 电磁轨道弹射器
  2210: { axis: 'y', alterSlot: [[1, 3]] }, // 人造恒星
  2312: { axis: 'y', alterSlot: [[1, 2]] }, // 垂直发射井
  2901: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 矩阵研究站
  2902: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 自演化研究站
  3009: { axis: 'y', alterSlot: [[0, 8], [1, 7], [2, 6], [3, 5]] }, // 战场分析基站
};

/**
 * 带传送带插槽的建筑
 *
 * 字段含义同 INSERTER_SLOT_FLIP；四向分流器要按模型分开看
 */
const BELT_SLOT_FLIP = {
  2020: { // 四向分流器
    models: {
      38: { axis: 'y', alterSlot: [[1, 3]] }, // 十字单层
      39: { axis: 'y', alterSlot: [] }, // 一字双层
      40: { axis: 'y', alterSlot: [[1, 3]] }, // 十字双层
    },
  },
  2103: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 行星内物流运输站
  2104: { axis: 'y', alterSlot: [[0, 2], [3, 11], [4, 10], [5, 9], [6, 8]] }, // 星际物流运输站
  2316: { axis: 'y', alterSlot: [[0, 2], [3, 8], [4, 7], [5, 6]] }, // 大型采矿机
};

/* ── 工具函数 ───────────────────────────────────────────── */

/** 传送带插槽建筑的镜像信息（四向分流器按 modelIndex 取）；不带插槽的建筑给 undefined */
function beltSlotFlipInfo(itemId, modelIndex) {
  const info = BELT_SLOT_FLIP[itemId];
  return info?.models ? info.models[modelIndex] : info;
}

/** 镜像后某个插槽索引换成哪一个；不在对换表里返回 null（保持原索引） */
function flipSlotIndex(alterSlot, slot) {
  if (Array.isArray(alterSlot)) {
    for (const [a, b] of alterSlot) {
      if (a === slot) return b;
      if (b === slot) return a;
    }
  }
  return null;
}

/** 绕自身竖轴转 deg 度（两个端点一起转） */
function turnBuilding(building, deg) {
  const yaw = building?.yaw;
  if (!Array.isArray(yaw)) return;
  for (let i = 0; i < yaw.length; i += 1) yaw[i] += deg;
}

/** 建筑第 index 个端点的朝向（弧度） */
function endpointAngle(building, index) {
  const yaw = building?.yaw;
  const deg = Array.isArray(yaw) ? (yaw[index] ?? yaw[0] ?? 0) : 0;
  return (deg * Math.PI) / 180;
}

/** 带传送带插槽的建筑: 把自己身上的插槽参数成对调换（四向分流器的 priority / 运输站的 slots） */
function swapSlotParameters(building, alterSlot) {
  if (!Array.isArray(alterSlot) || alterSlot.length === 0) return;
  const parameters = building?.parameters;
  if (!parameters) return;
  let slots = null;
  if (building.itemId === 2020) slots = parameters.priority;
  else if (isStation(building.itemId)) slots = parameters.slots;
  if (!Array.isArray(slots)) return;
  for (const [a, b] of alterSlot) {
    if (a < slots.length && b < slots.length) [slots[a], slots[b]] = [slots[b], slots[a]];
  }
}

/** 区域的宽 / 高（格）: 镜像后按 尺寸 − 1 − 坐标 摆回区域里 */
function areaSizeOf(areas, index) {
  const size = areas?.[index]?.size;
  return {
    width: Math.max(1, Math.trunc(size?.x ?? 1)),
    height: Math.max(1, Math.trunc(size?.y ?? 1)),
  };
}

/* ── 镜像 ───────────────────────────────────────────────── */

/**
 * 镜像蓝图
 *
 * @param {object} blueprint
 * @param {'x'|'y'} direction x = 左右镜像，y = 上下镜像
 */
function mirrorBlueprint(blueprint, direction) {
  if (direction !== 'x' && direction !== 'y') return;
  const flipX = direction === 'x';
  const buildings = Array.isArray(blueprint?.buildings) ? blueprint.buildings : [];
  const areas = Array.isArray(blueprint?.areas) ? blueprint.areas : [];
  /** 活着的建筑（index < 0 是删除留下的墓碑） */
  const alive = (building) => building && !(Number(building.index) < 0);

  // 第一遍: x 对称的模型先绕自身转 180°；带插槽的建筑顺手把插槽参数成对换掉
  const beltSlotBuilds = new Set();
  const inserterSlotBuilds = new Set();
  for (const building of buildings) {
    if (!alive(building)) continue;

    const beltInfo = beltSlotFlipInfo(building.itemId, building.modelIndex);
    if (beltInfo) {
      if (beltInfo.axis === 'x') turnBuilding(building, -180);
      swapSlotParameters(building, beltInfo.alterSlot);
      beltSlotBuilds.add(building.index);
    }

    const inserterInfo = INSERTER_SLOT_FLIP[building.itemId];
    if (inserterInfo) {
      if (inserterInfo.axis === 'x') turnBuilding(building, -180);
      inserterSlotBuilds.add(building.index);
    }
  }

  // 第二遍: 坐标、朝向，以及跟着朝向走的偏心接口偏移 / 传送带插槽
  for (const building of buildings) {
    if (!alive(building)) continue;
    const offsets = Array.isArray(building.localOffset) ? building.localOffset : [];
    const size = areaSizeOf(areas, building.areaIndex);
    for (const offset of offsets) {
      if (!offset) continue;
      if (flipX) offset.x = size.width - 1 - offset.x;
      else offset.y = size.height - 1 - offset.y;
    }

    const yaw = Array.isArray(building.yaw) ? building.yaw : [];
    for (let i = 0; i < yaw.length; i += 1) {
      yaw[i] = flipX ? -yaw[i] : 180 - yaw[i];
    }

    if (building.itemId === 2204 || building.itemId === 2211) {
      // 火力发电厂 / 微型聚变发电站: 分拣器接口不对称，按镜像后的朝向补偏移
      for (let i = 0; i < offsets.length; i += 1) {
        if (!offsets[i]) continue;
        const angle = endpointAngle(building, i);
        offsets[i].x += Math.cos(angle);
        offsets[i].y -= Math.sin(angle);
      }
    } else if (building.itemId === 2309 || building.itemId === 2317) {
      // 化工厂 / 量子化工厂: 接口同样不对称
      for (let i = 0; i < offsets.length; i += 1) {
        if (!offsets[i]) continue;
        const angle = endpointAngle(building, i);
        offsets[i].x -= Math.sin(angle);
        offsets[i].y -= Math.cos(angle);
      }
    } else if (isBelt(building.itemId)) {
      // 传送带: 倾斜方向跟着翻，接到带插槽建筑上的插槽索引跟着换
      building.tilt = -building.tilt;
      building.tilt2 = -building.tilt2;

      if (beltSlotBuilds.has(building.inputObjIdx)) {
        const target = buildings[building.inputObjIdx];
        const slot = flipSlotIndex(beltSlotFlipInfo(target?.itemId, target?.modelIndex)?.alterSlot, building.inputFromSlot);
        if (slot !== null) building.inputFromSlot = slot;
      }
      if (beltSlotBuilds.has(building.outputObjIdx)) {
        const target = buildings[building.outputObjIdx];
        const slot = flipSlotIndex(beltSlotFlipInfo(target?.itemId, target?.modelIndex)?.alterSlot, building.outputToSlot);
        if (slot !== null) building.outputToSlot = slot;
      }
    } else if (isInserter(building.itemId)) {
      // 分拣器: 接到带分拣器插槽建筑上的插槽索引跟着换
      if (inserterSlotBuilds.has(building.inputObjIdx)) {
        const target = buildings[building.inputObjIdx];
        const slot = flipSlotIndex(INSERTER_SLOT_FLIP[target?.itemId]?.alterSlot, building.inputFromSlot);
        if (slot !== null) building.inputFromSlot = slot;
      }
      if (inserterSlotBuilds.has(building.outputObjIdx)) {
        const target = buildings[building.outputObjIdx];
        const slot = flipSlotIndex(INSERTER_SLOT_FLIP[target?.itemId]?.alterSlot, building.outputToSlot);
        if (slot !== null) building.outputToSlot = slot;
      }
    }
  }

  // 地基: 矩形跟着镜像（矩形按区域尺寸翻回区域里）
  const rects = blueprint?.reformData?.rects;
  if (Array.isArray(rects)) {
    for (const rect of rects) {
      if (!rect) continue;
      const size = areaSizeOf(areas, rect.areaIndex);
      if (flipX) rect.x = size.width - (Number(rect.w) || 0) - rect.x;
      else rect.y = size.height - (Number(rect.h) || 0) - rect.y;
    }
  }
}

export { mirrorBlueprint };
