const GAME_GALAXY_SEED = 898
const TWO_PI = Math.PI * 2
const DEG_TO_RAD = 0.01745329238474369
const RANDOM_BIG = 2147483647
const RANDOM_SEED = 161803398

class LegacyRandom {
  constructor(seed) {
    this.seedArray = new Int32Array(56)
    this.reset(seed)
  }

  reset(seed) {
    const signedSeed = seed | 0
    const subtraction = signedSeed === -2147483648 ? RANDOM_BIG : Math.abs(signedSeed)
    let mj = RANDOM_SEED - subtraction
    this.seedArray[55] = mj
    let mk = 1

    for (let i = 1; i < 55; i += 1) {
      const index = (21 * i) % 55
      this.seedArray[index] = mk
      mk = (mj - mk) | 0
      if (mk < 0) mk += RANDOM_BIG
      mj = this.seedArray[index]
    }

    for (let pass = 0; pass < 4; pass += 1) {
      for (let i = 1; i < 56; i += 1) {
        this.seedArray[i] -= this.seedArray[1 + (i + 30) % 55]
        if (this.seedArray[i] < 0) this.seedArray[i] += RANDOM_BIG
      }
    }

    this.nextIndex = 0
    this.nextPairIndex = 21
    return this
  }

  nextInt() {
    let next = this.nextIndex + 1
    if (next >= 56) next = 1
    let pair = this.nextPairIndex + 1
    if (pair >= 56) pair = 1
    let value = (this.seedArray[next] - this.seedArray[pair]) | 0
    if (value === RANDOM_BIG) value -= 1
    if (value < 0) value += RANDOM_BIG
    this.seedArray[next] = value
    this.nextIndex = next
    this.nextPairIndex = pair
    return value
  }

  nextDouble() {
    return this.nextInt() / RANDOM_BIG
  }

  nextRange(min, max) {
    return Math.floor(this.nextDouble() * (max - min)) + min
  }
}

const randomOrbit = new LegacyRandom(0)
const randomLocalSeed = new LegacyRandom(0)
const randomCluster = new LegacyRandom(0)
const randomOffset = new LegacyRandom(0)
const galaxyRandom = new LegacyRandom(GAME_GALAXY_SEED)
const galaxyValues = Float64Array.from({ length: 96 }, () => galaxyRandom.nextInt())
const galaxyStream = { nextDouble: nextGalaxyDouble, nextInt: nextGalaxyInt }
let galaxyCursor = 0

function resetGalaxyRandom() {
  galaxyCursor = 0
}

function nextGalaxyInt() {
  return galaxyValues[galaxyCursor++]
}

function nextGalaxyDouble() {
  return nextGalaxyInt() / RANDOM_BIG
}

function nextGalaxyRange(min, max) {
  return Math.floor(nextGalaxyDouble() * (max - min)) + min
}

const PERMUTATION = [
  151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225,
  140, 36, 103, 30, 69, 142, 8, 99, 37, 240, 21, 10, 23, 190, 6, 148,
  247, 120, 234, 75, 0, 26, 197, 62, 94, 252, 219, 203, 117, 35, 11, 32,
  57, 177, 33, 88, 237, 149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175,
  74, 165, 71, 134, 139, 48, 27, 166, 77, 146, 158, 231, 83, 111, 229, 122,
  60, 211, 133, 230, 220, 105, 92, 41, 55, 46, 245, 40, 244, 102, 143, 54,
  65, 25, 63, 161, 1, 216, 80, 73, 209, 76, 132, 187, 208, 89, 18, 169,
  200, 196, 135, 130, 116, 188, 159, 86, 164, 100, 109, 198, 173, 186, 3, 64,
  52, 217, 226, 250, 124, 123, 5, 202, 38, 147, 118, 126, 255, 82, 85, 212,
  207, 206, 59, 227, 47, 16, 58, 17, 182, 189, 28, 42, 223, 183, 170, 213,
  119, 248, 152, 2, 44, 154, 163, 70, 221, 153, 101, 155, 167, 43, 172, 9,
  129, 22, 39, 253, 19, 98, 108, 110, 79, 113, 224, 232, 178, 185, 112, 104,
  218, 246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12, 191, 179, 162, 241,
  81, 51, 145, 235, 249, 14, 239, 107, 49, 192, 214, 31, 181, 199, 106, 157,
  184, 84, 204, 176, 115, 121, 50, 45, 127, 4, 150, 254, 138, 236, 205, 93,
  222, 114, 67, 29, 24, 72, 243, 141, 128, 195, 78, 66, 215, 61, 156, 180,
]

const NOISE_PERM = new Int32Array(512)
for (let i = 0; i < 512; i += 1) NOISE_PERM[i] = PERMUTATION[i & 255]

const NOISE_BIAS = Math.fround(0.69)
const NOISE_SCALE = Math.fround(1.483)

function noiseFade(t) {
  let curved = Math.fround(t * 6)
  const squared = Math.fround(t * t)
  const cubed = Math.fround(squared * t)
  curved = Math.fround(curved - 15)
  curved = Math.fround(curved * t)
  curved = Math.fround(curved + 10)
  return Math.fround(curved * cubed)
}

function noiseGrad(hash, dx, dy) {
  const h = hash & 15
  let first
  let second
  if (h < 8) {
    first = dx
    second = h < 4 ? dy : 0
  } else {
    first = dy
    second = h === 12 || h === 14 ? dx : 0
  }
  if (h & 1) first = -first
  if (h & 2) second = -second
  return Math.fround(first + second)
}

function rawPerlinNoise(x, y) {
  const absX = Math.abs(x)
  const absY = Math.abs(y)
  const cellX = Math.trunc(absX)
  const cellY = Math.trunc(absY)
  const localX = Math.fround(absX - Math.fround(cellX))
  const localY = Math.fround(absY - Math.fround(cellY))
  const latticeX = cellX & 255
  const latticeY = cellY & 255
  const u = noiseFade(localX)
  const v = noiseFade(localY)
  const innerX = Math.fround(localX - 1)
  const innerY = Math.fround(localY - 1)
  const g00 = noiseGrad(NOISE_PERM[NOISE_PERM[NOISE_PERM[latticeX] + latticeY]], localX, localY)
  const g10 = noiseGrad(NOISE_PERM[NOISE_PERM[NOISE_PERM[latticeX + 1] + latticeY]], innerX, localY)
  const g01 = noiseGrad(NOISE_PERM[NOISE_PERM[NOISE_PERM[latticeX] + latticeY + 1]], localX, innerY)
  const g11 = noiseGrad(NOISE_PERM[NOISE_PERM[NOISE_PERM[latticeX + 1] + latticeY + 1]], innerX, innerY)
  const rowLow = Math.fround(g00 + Math.fround(Math.fround(g10 - g00) * u))
  const rowHigh = Math.fround(g01 + Math.fround(Math.fround(g11 - g01) * u))
  return Math.fround(rowLow + Math.fround(Math.fround(rowHigh - rowLow) * v))
}

function enginePerlinApprox(x, y) {
  const value = rawPerlinNoise(Math.fround(x), Math.fround(y))
  return Math.fround(Math.fround(value + NOISE_BIAS) / NOISE_SCALE)
}

function asInt32(value) {
  return value | 0
}

function sign(value) {
  return value < 0 ? -1 : value > 0 ? 1 : 0
}

function initialNoise(radius, innerRadius, outerRadius, angle, spiralCount, xOffset, yOffset, armCount) {
  const x = ((radius - innerRadius) / (outerRadius - innerRadius)) * spiralCount + xOffset
  const y = angle / 360 * spiralCount * armCount + yOffset
  return enginePerlinApprox(x, y)
}

function applySpiralLayer(state, layer, random, clusterRandom, phaseAngles) {
  const { angle, radius, minRadius, height, thickness } = state
  const radians = angle * DEG_TO_RAD
  const verticalRatio = Math.abs(height / thickness)
  let radialRatio = radius / minRadius
  const [a, b, c, d] = phaseAngles

  if (layer === 0) {
    const f1 = random.nextDouble() * 2 + 1.5
    const f2 = random.nextDouble() * 2 + 2.5
    const f3 = random.nextDouble() * 3 + 4
    const f4 = random.nextDouble() * 3 + 6
    const wave = (
      Math.sin(f1 * (radians + a)) + Math.cos(f2 * (radians + b))
      + Math.sin(f3 * (radians + c)) + Math.cos(f4 * (radians + d))
    ) / 10 + 0.7 + 0.8 * (1 - verticalRatio ** 2)
    radialRatio *= wave
    state.radius = radialRatio * minRadius
    state.outerRadius *= 1.9
  } else if (layer === 1) {
    const f1 = random.nextDouble() * 4 + 4
    const f2 = random.nextDouble() * 4 + 8
    const f3 = random.nextDouble() * 6 + 15
    const f4 = random.nextDouble() * 6 + 20
    const wave = (
      Math.sin(f1 * (radians + a)) + Math.cos(f2 * (radians + b))
      + Math.sin(f3 * (radians + c)) + Math.cos(f4 * (radians + d))
    ) / 20 + 0.8 + 0.6 * (1 - verticalRatio ** 3)
    radialRatio *= wave
    state.radius = radialRatio * minRadius
    state.outerRadius *= 1.6
  } else if (layer === 2) {
    const f1 = random.nextDouble() * 6 + 15
    const f2 = random.nextDouble() * 6 + 22
    const f3 = random.nextDouble() * 10 + 38
    const f4 = random.nextDouble() * 10 + 48
    const wave = (
      Math.sin(f1 * (radians + a)) + Math.cos(f2 * (radians + b))
      + Math.sin(f3 * (radians + c)) + Math.cos(f4 * (radians + d))
    ) / 50 + 0.8 + 0.2 * (1 - verticalRatio ** 4)
    radialRatio *= wave
    state.radius = radialRatio * minRadius
    state.outerRadius *= 1.08
  } else if (layer === 3) {
    // 这里用的是逐星区随机流，不是银河级的。
    state.radius += Math.cos(Math.floor(clusterRandom.nextInt() / 2)) * 500
    state.outerRadius += 500
    state.minRadius -= 500
  } else {
    const f1 = random.nextDouble() * 1.5 + 2.5
    const f2 = random.nextDouble() * 1.5 + 3.5
    const f3 = random.nextDouble() * 2 + 9
    const f4 = random.nextDouble() * 2 + 11
    const wave = (
      Math.sin(f1 * (radians + a)) + Math.cos(f2 * (radians + b))
      + Math.sin(f3 * (radians + c)) + Math.cos(f4 * (radians + d))
    ) / 100 + 0.8 + 0.1 * (1 - verticalRatio ** 4)
    radialRatio *= wave
    state.radius = radialRatio * minRadius
    state.minRadius *= 0.9
    state.outerRadius *= 0.95
  }
}

/** 浏览器端的星系坐标生成器。 */
export function generateGameCompatiblePosition(seed) {
  const orbit = seed / 100000000n
  const localSeed = Number(seed % 100000000n)
  const randomA = randomOrbit.reset(Number(BigInt.asIntN(32, orbit)))
  const randomB = randomLocalSeed.reset(localSeed)
  const random = randomCluster.reset(randomA.nextRange(0, 1073741822) + randomB.nextRange(0, 1073741822))
  resetGalaxyRandom()
  const orbitIndex = Number(orbit % 3600n)
  let angle = orbitIndex * 0.1
  let minRadius = nextGalaxyRange(3000, 6000)
  let radius = Number(orbit) / 3600 + minRadius
  let outerRadius = 100000000 / 3600 + minRadius
  angle += (random.nextDouble() - 0.5) / 10
  let height = outerRadius / 100 * Math.cos(Number(seed) / 100000000)
  let thickness = outerRadius / 100
  const spiralCount = nextGalaxyRange(5, 10)
  const noiseX = nextGalaxyRange(0, 10000)
  const noiseY = nextGalaxyRange(0, 10000)
  const armCount = nextGalaxyRange(1, 4)
  let noise = initialNoise(radius, minRadius, outerRadius, angle, spiralCount, noiseX, noiseY, armCount)
  const noiseThreshold = Math.fround(nextGalaxyDouble() / 4 + 0.1)

  if (noise > noiseThreshold) {
    angle %= 360
    const sectorValue = angle / 90
    const sector = Math.trunc(sectorValue)
    let sectorFraction = sectorValue - sector - 0.5
    const flattening = Math.sqrt((1 - (height / (thickness + 1)) ** 2) / 3 + 0.01)
    sectorFraction = sectorFraction * flattening * flattening + 0.5
    angle = (sector + sectorFraction) * 90
    const offset = (nextGalaxyDouble() * 2 + 1) * 10
    angle += (noise - 0.5) * offset
    height += (random.nextDouble() + noise - 1) * 1000
    thickness += 1000
  }

  const baseRadius = radius / minRadius
  const radians = angle * DEG_TO_RAD
  const waveA = nextGalaxyDouble() * 2 + 6
  const waveB = nextGalaxyDouble() * 2 + 15
  const waveC = nextGalaxyDouble() * 4 + 17
  const phaseA = nextGalaxyDouble() * TWO_PI
  const phaseB = nextGalaxyDouble() * TWO_PI
  const phaseC = nextGalaxyDouble() * TWO_PI
  const radialWave = (
    Math.cos(waveA * (radians + phaseA))
    + Math.sin(waveB * (radians + phaseB))
    + Math.cos(waveC * (radians + phaseC))
  ) / 6 + 1.5
  radius = baseRadius / radialWave * minRadius
  minRadius /= 2
  outerRadius /= 2
  const offsetRandom = randomOffset.reset(asInt32((angle + height) * 1000))
  const innerRadius = nextGalaxyRange(800, asInt32(minRadius - 500))
  radius -= offsetRandom.nextDouble() * (minRadius - innerRadius)
  minRadius = innerRadius

  for (let layer = 0; layer < 5; layer += 1) {
    angle += Math.sqrt(radius) / 2.1
    const phases = [
      nextGalaxyDouble() * TWO_PI,
      nextGalaxyDouble() * TWO_PI,
      nextGalaxyDouble() * TWO_PI,
      nextGalaxyDouble() * TWO_PI,
    ]
    const state = { angle, radius, minRadius, outerRadius, height, thickness }
    applySpiralLayer(state, layer, galaxyStream, random, phases)
    radius = state.radius
    minRadius = state.minRadius
    outerRadius = state.outerRadius
  }

  if (random.nextDouble() < 0.2) {
    radius *= Math.sqrt(random.nextDouble())
    const ratio = radius / outerRadius
    const offset = 5000 * (1 - ratio * ratio) ** 4 * random.nextDouble() ** 2
    height += offset * sign(height)
  }

  noise = initialNoise(radius, minRadius, outerRadius, angle, spiralCount, noiseX, noiseY, armCount)
  height += sign(height) * (Math.abs(height) / 3) * (noise + random.nextDouble())
  const x = radius * Math.cos(angle * DEG_TO_RAD)
  const z = radius * Math.sin(angle * DEG_TO_RAD)
  const radialLength = Math.hypot(x, z)
  const density = Math.max(0, Math.min(1, Math.fround(1 - Math.abs(height) / 5000)))
  const offsetY = random.nextDouble() * 0.2 - 0.1
  const offsetLength = random.nextDouble() * 300 + Math.fround(4000 * density) + 200
  return [
    (x + x / radialLength * offsetLength) * 0.001,
    (height + offsetY * offsetLength) * 0.001,
    (z + z / radialLength * offsetLength) * 0.001,
  ]
}
