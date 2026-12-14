/**
 * shellGridAssets — 壳面网格精确数据（geo20/geo8/geo4）
 *
 * 数据存为 .bin 资产，文件头 8 字节:
 *   0  u32  顶点数 v
 *   4  u32  三角形数 t
 * 之后: Int16Array(v×3, 位置×0.0001) + Uint16Array(t×3, 索引)，小端
 */

// 地址用 new URL(import.meta.url): 开发态直链源文件、构建态换成带 hash 的产物，Worker 里同样可解析
const ASSETS = {
  1: { name: 'dyson-grid-geo20', url: new URL('../assets/dyson/dyson-grid-geo20.bin', import.meta.url).href },
  2: { name: 'dyson-grid-geo8', url: new URL('../assets/dyson/dyson-grid-geo8.bin', import.meta.url).href },
  3: { name: 'dyson-grid-geo4', url: new URL('../assets/dyson/dyson-grid-geo4.bin', import.meta.url).href },
};

// 每个资产只取一次，并发调用共用同一个 Promise
const loads = new Map();

/**
 * 载入并解码某类网格的资产
 * @param {number} gridType - 1=geo20 / 2=geo8 / 3=geo4
 * @returns {Promise<{ positions: Float32Array, indices: Uint16Array } | null>} 该类型不带资产（如 0）时返回 null
 */
export function loadGridAsset(gridType) {
  let load = loads.get(gridType);
  if (!load) {
    load = fetchGridAsset(gridType);
    loads.set(gridType, load);
    // 失败不缓存，下次调用可重试
    load.catch(() => loads.delete(gridType));
  }
  return load;
}

async function fetchGridAsset(gridType) {
  const HEADER_BYTES = 8;
  const entry = ASSETS[gridType];
  if (!entry) return null;

  const res = await fetch(entry.url);
  if (!res.ok) throw new Error(`网格资产加载失败: ${entry.name} (HTTP ${res.status})`);

  const buf = await res.arrayBuffer();
  const [v, t] = new Uint32Array(buf, 0, 2);
  const expected = HEADER_BYTES + (v * 3 + t * 3) * 2;
  if (buf.byteLength !== expected) throw new Error(`网格资产长度不符: ${entry.name} ${buf.byteLength} != ${expected}`);

  const q = new Int16Array(buf, HEADER_BYTES, v * 3);
  const positions = new Float32Array(q.length);
  for (let i = 0; i < q.length; i += 1) positions[i] = q[i] * 0.0001;
  const indices = new Uint16Array(buf, HEADER_BYTES + q.length * 2, t * 3);
  return { positions, indices };
}