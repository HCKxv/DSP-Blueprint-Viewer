import { gunzipSync } from 'fflate'
import { generateGameCompatiblePosition } from './gameGalaxyPosition.js'

const RECORD_BYTES = 20
const MAX_RECORDS = 5_000_000
// 计算容量档位阈值时保留的头部记录数。
const CAPACITY_SAMPLE = 4096

function readTopTen(reader) {
  reader.skip(4)
  const count = reader.readInt32()
  if (count < 0 || count > 1000) throw new Error('银河系榜单记录数无效')
  for (let i = 0; i < count; i += 1) {
    reader.skip(16)
    reader.skip(1)
    reader.skip(reader.read7BitLength())
    reader.skip(8)
    reader.skip(1)
  }
}

function createReader(buffer) {
  const view = new DataView(buffer)
  let offset = 0
  const requireBytes = (length) => {
    if (length < 0 || offset + length > view.byteLength) {
      throw new Error('银河系数据文件已截断')
    }
  }
  return {
    get offset() { return offset },
    get remaining() { return view.byteLength - offset },
    readInt32() {
      requireBytes(4)
      const value = view.getInt32(offset, true)
      offset += 4
      return value
    },
    readInt64() {
      requireBytes(8)
      const value = view.getBigInt64(offset, true)
      offset += 8
      return value
    },
    readFloat32() {
      requireBytes(4)
      const value = view.getFloat32(offset, true)
      offset += 4
      return value
    },
    read7BitLength() {
      let result = 0
      for (let shift = 0; shift < 35; shift += 7) {
        requireBytes(1)
        const byte = view.getUint8(offset++)
        result |= (byte & 0x7f) << shift
        if ((byte & 0x80) === 0) {
          if (result < 0) throw new Error('银河系榜单字符串长度无效')
          return result
        }
      }
      throw new Error('银河系榜单字符串长度编码无效')
    },
    skip(length) {
      requireBytes(length)
      offset += length
    },
  }
}

function readHeader(reader) {
  reader.readInt32()
  readTopTen(reader)
  reader.readInt32()
  reader.readInt64()
  reader.readInt64()
  reader.readInt32()
  reader.readInt32()
  reader.readInt32()
  const recordCount = reader.readInt32()
  if (recordCount < 0 || recordCount > MAX_RECORDS) {
    throw new Error(`银河系星区记录数超出支持范围：${recordCount}`)
  }
  if (reader.remaining !== recordCount * RECORD_BYTES) {
    throw new Error(`银河系星区记录长度与文件内容不一致`)
  }
  return recordCount
}

function readRecord(reader) {
  const seed = reader.readInt64()
  const capacity = reader.readFloat32()
  // 星区人数：银河系视图用它参与星点档位计算。
  const players = reader.readInt32()
  reader.readInt32()
  return { seed, capacity, players }
}

function isValidRecord(record) {
  return record.seed > 0n && record.seed <= 9999999999999999n
    && Number.isFinite(record.capacity) && record.capacity > 0
    && record.players > 0
}

/** 记录按容量降序，档位阈值取该档最后一个与下一档第一个的中点。 */
function capacityTiers(validCount, headCaps, headCount) {
  const capOf = (order) => {
    if (order < 1 || order > headCount) return 0
    return headCaps[order - 1]
  }
  const midpoint = (order) => {
    const high = capOf(order)
    const low = capOf(order - 1) || high
    return high > 0 ? (high + low) / 2 : capOf(headCount) || 1
  }
  const base = Math.min(validCount, 10000)
  if (base < 2) return { top10Cap: 1, top100Cap: 1, top1000Cap: 1 }
  return {
    top10Cap: midpoint(Math.ceil(base * 0.002) + 1),
    top100Cap: midpoint(Math.ceil(base * 0.02) + 1),
    top1000Cap: midpoint(Math.ceil(base * 0.15) + 1),
  }
}

/** 解压本地银河文件，输出星点 shader 用的缓冲。 */
export function parseGalaxyFile(compressed) {
  const bytes = gunzipSync(compressed)
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const reader = createReader(buffer)
  const recordCount = readHeader(reader)
  const dataOffset = reader.offset

  const headCaps = new Float64Array(CAPACITY_SAMPLE)
  let headCount = 0
  let validCount = 0

  for (let i = 0; i < recordCount; i += 1) {
    const record = readRecord(reader)
    if (!isValidRecord(record)) continue
    if (headCount < CAPACITY_SAMPLE) headCaps[headCount++] = record.capacity
    validCount += 1
  }

  if (validCount === 0) throw new Error('银河系数据中没有有效的星区记录')

  const { top10Cap, top100Cap, top1000Cap } = capacityTiers(validCount, headCaps, headCount)

  const positions = new Float32Array(validCount * 3)
  const capacities = new Float32Array(validCount)
  const players = new Float32Array(validCount)
  const phases = new Float32Array(validCount)

  const secondReader = createReader(buffer)
  secondReader.skip(dataOffset)
  let outputIndex = 0

  for (let i = 0; i < recordCount; i += 1) {
    const record = readRecord(secondReader)
    if (!isValidRecord(record)) continue

    const [x, y, z] = generateGameCompatiblePosition(record.seed)
    const index = outputIndex * 3
    positions[index] = x
    positions[index + 1] = y
    // Unity 的左手坐标系转 Three.js 时反转 Z 轴。
    positions[index + 2] = -z
    capacities[outputIndex] = record.capacity
    players[outputIndex] = record.players
    // 逐星区淡入相位
    phases[outputIndex] = (outputIndex * 0.001) % 1
    outputIndex += 1
  }

  return {
    positions,
    capacities,
    players,
    phases,
    count: validCount,
    top10Cap,
    top100Cap,
    top1000Cap,
  }
}
