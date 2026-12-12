import { gunzipSync } from 'fflate'
import { generateGameCompatiblePosition } from './gameGalaxyPosition.js'
import { SHOW_MODE_ALL, SHOW_MODE_COMBAT, SHOW_MODE_PEACE } from './galaxyModes.js'

const RECORD_BYTES = 20
const MAX_RECORDS = 5_000_000
// 档位最多用到容量榜第 1501 名。
const TIER_SAMPLE = 1501
const DEFAULT_TOP_CAPS = { top10Cap: 6e10, top100Cap: 2e10, top1000Cap: 6e9 }

const CLASS_INVALID = 0
const CLASS_PEACE = 1
const CLASS_COMBAT = 2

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
  const players = reader.readInt32()
  reader.readInt32()
  return { seed, capacity, players }
}

function isValidRecord(record) {
  return record.seed > 0n && record.seed <= 9999999999999999n
    && Number.isFinite(record.capacity) && record.capacity > 0
    && record.players > 0
}

/** 种子低 3 位落在 100~199 即战斗星区。 */
function isCombatSeed(seed) {
  const tail = Number(seed % 1000n)
  return tail >= 100 && tail <= 199
}

/** 战斗星区的难度档位 0~99，其余为 0。 */
function combatDifficulty(seed) {
  const tail = Number(seed % 1000n)
  return tail >= 100 && tail <= 199 ? tail - 100 : 0
}

function classifySeed(seed) {
  return isCombatSeed(seed) ? CLASS_COMBAT : CLASS_PEACE
}

/** 档位阈值取容量榜该名次与下一名的中点。 */
function capacityTiers(count, sample) {
  const cCursor = count + 1
  const base = Math.min(cCursor, 10000)
  const top10Num = Math.ceil(base * 0.002) + 1
  const top100Num = Math.ceil(base * 0.02) + 1
  const top1000Num = Math.ceil(base * 0.15) + 1
  // 名次从 1 开始，caps[order - 1] 即第 order 名。
  const capAt = (order) => sample.caps[order - 1]
  const midpoint = (order) => (capAt(order) + capAt(order - 1)) / 2
  return {
    top10Cap: cCursor > top10Num ? midpoint(top10Num) : DEFAULT_TOP_CAPS.top10Cap,
    top100Cap: cCursor > top100Num ? midpoint(top100Num) : DEFAULT_TOP_CAPS.top100Cap,
    top1000Cap: cCursor > top1000Num ? midpoint(top1000Num) : DEFAULT_TOP_CAPS.top1000Cap,
  }
}

function createHeadSample() {
  return { caps: new Float64Array(TIER_SAMPLE), count: 0 }
}

function pushHead(sample, capacity) {
  if (sample.count < TIER_SAMPLE) sample.caps[sample.count++] = capacity
}

/**
 * 解压并解析银河数据。星区按容器分组（和平在前、战斗在后），
 * 三套模式共用这批缓冲：全部 = [0, count)、和平 = [0, peaceCount)、战斗 = [peaceCount, count)。
 */
export function parseGalaxyFile(compressed) {
  const bytes = gunzipSync(compressed)
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const reader = createReader(buffer)
  const recordCount = readHeader(reader)
  const dataOffset = reader.offset

  const classes = new Uint8Array(recordCount)
  const allHead = createHeadSample()
  const peaceHead = createHeadSample()
  const combatHead = createHeadSample()
  let validCount = 0
  let peaceCount = 0

  for (let i = 0; i < recordCount; i += 1) {
    const record = readRecord(reader)
    if (!isValidRecord(record)) continue
    const cls = classifySeed(record.seed)
    classes[i] = cls
    validCount += 1
    pushHead(allHead, record.capacity)
    if (cls === CLASS_COMBAT) {
      pushHead(combatHead, record.capacity)
    } else {
      pushHead(peaceHead, record.capacity)
      peaceCount += 1
    }
  }

  if (validCount === 0) throw new Error('银河系数据中没有有效的星区记录')

  const combatCount = validCount - peaceCount
  const positions = new Float32Array(validCount * 3)
  const capacities = new Float32Array(validCount)
  const players = new Float32Array(validCount)
  const phases = new Float32Array(validCount)
  const modeDiff = new Float32Array(validCount)

  const secondReader = createReader(buffer)
  secondReader.skip(dataOffset)
  let peaceCursor = 0
  let combatCursor = peaceCount

  for (let i = 0; i < recordCount; i += 1) {
    const record = readRecord(secondReader)
    const cls = classes[i]
    if (cls === CLASS_INVALID) continue

    const isCombat = cls === CLASS_COMBAT
    const index = isCombat ? combatCursor++ : peaceCursor++
    const [x, y, z] = generateGameCompatiblePosition(record.seed)
    const offset = index * 3
    positions[offset] = x
    positions[offset + 1] = y
    // Unity 的左手坐标系转 Three.js 时反转 Z 轴。
    positions[offset + 2] = -z
    capacities[index] = record.capacity
    players[index] = record.players
    phases[index] = (index * 0.001) % 1
    modeDiff[index] = isCombat ? combatDifficulty(record.seed) : 0
  }

  return {
    positions,
    capacities,
    players,
    phases,
    modeDiff,
    count: validCount,
    modes: [
      { mode: SHOW_MODE_ALL, start: 0, count: validCount, ...capacityTiers(validCount, allHead) },
      { mode: SHOW_MODE_PEACE, start: 0, count: peaceCount, ...capacityTiers(peaceCount, peaceHead) },
      { mode: SHOW_MODE_COMBAT, start: peaceCount, count: combatCount, ...capacityTiers(combatCount, combatHead) },
    ],
  }
}
