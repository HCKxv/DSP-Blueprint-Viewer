import { parseGalaxyFile } from './galaxyData.js'

self.onmessage = (event) => {
  try {
    const result = parseGalaxyFile(new Uint8Array(event.data))
    self.postMessage(result, [
      result.positions.buffer,
      result.capacities.buffer,
      result.players.buffer,
      result.phases.buffer,
      result.modeDiff.buffer,
    ])
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : '银河系数据解析失败',
    })
  }
}
