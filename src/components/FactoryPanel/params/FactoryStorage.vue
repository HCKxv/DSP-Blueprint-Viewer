<script setup lang="ts">
/**
 * 储物仓（2101 / 2102）与战场分析基站（3009）的参数
 */
import { computed } from 'vue'
import { iconUrl } from '../../../factory/icon/iconUrls'

const props = defineProps<{
  /** 建筑 id: 2101 小型储物仓 / 2102 大型储物仓 / 3009 战场分析基站 */
  type: number
  parameters: Record<string, any>
}>()

/** 战场分析基站 */
const isBattleBase = computed(() => Number(props.type) === 3009)

/** 格子数: 2101 是 30，2102 与 3009 是 60 */
const gridNum = computed(() => (Number(props.type) === 2101 ? 30 : 60))

/** 受限格子的框色: 战场分析基站（3009）蓝框，储物仓红框 */
const bannedColor = computed(() => (Number(props.type) === 3009 ? 'var(--accent)' : 'var(--danger)'))

/** 是否启用了过滤: storageType 为 9（存在过滤器） */
const filterOn = computed(() => Number(props.parameters?.storageType) === 9)

/** 每个格子: item 是过滤物品（0 = 没设），banned = 自动化输入限制 */
const slots = computed(() => {
  const list = props.parameters?.filters
  const bans = Number(props.parameters?.bans ?? 0)
  const n = gridNum.value
  // filters 定长；长度对不上当作没有筛选数据
  const items = filterOn.value && Array.isArray(list) && list.length === n ? list : []
  return Array.from({ length: n }, (_, i) => ({
    item: Number(items[i] ?? 0),
    banned: i >= n - bans,
  }))
})

/** 开关的显示文字: 开启 / 关闭 + 参数名 */
function toggleText(field: string, name: string) {
  return `${props.parameters?.[field] ? '开启' : '关闭'}${name}`
}

/*** 建设无人机模式（dronesPriority） */
const DRONE_PRIORITY_NAMES = ['均衡模式', '优先建造', '优先修理']

/** 前 3 行的只读状态，每行两项 */
const statusRows = computed(() => {
  const priority = Number(props.parameters?.dronesPriority ?? 0)
  return [
    [toggleText('autoPickEnabled', '自动拾取'), toggleText('autoReconstruct', '自动标记重建')],
    [toggleText('droneEnabled', '建设无人机'), DRONE_PRIORITY_NAMES[priority] ?? '---'],
    [toggleText('moduleEnabled', '战斗无人机'), toggleText('autoReplenishFleet', '自动补充编队')],
  ]
})

/** 战斗无人机编队: 12 个槽位 */
const fighters = computed(() => Array.from(
  { length: 12 },
  (_, i) => Number(props.parameters?.fighters?.[i] ?? 0),
))

/** 最大充能功率（MW） */
const power = computed(() => Number(props.parameters?.workEnergyPerTick ?? 0))
</script>

<template>
  <div class="factory-storage-info">
    <template v-if="isBattleBase">
      <div class="factory-battle-status">
        <template v-for="(row, i) in statusRows" :key="i">
          <span v-for="(text, j) in row" :key="j" class="factory-battle-status-item">{{ text }}</span>
        </template>
      </div>

      <div class="factory-storage-grid factory-battle-fighters">
        <span
          v-for="(item, i) in fighters"
          :key="i"
          class="factory-storage-slot"
        >
          <img v-if="item > 0" class="factory-icon" :src="iconUrl(item)" />
        </span>
      </div>
    </template>

    <div
      class="factory-storage-grid"
      :style="{ '--factory-storage-banned': bannedColor }"
    >
      <span
        v-for="(slot, i) in slots"
        :key="i"
        class="factory-storage-slot"
        :class="{ 'factory-storage-slot-banned': slot.banned }"
      >
        <img v-if="slot.item > 0" class="factory-icon" :src="iconUrl(slot.item)" />
      </span>
    </div>

    <div v-if="isBattleBase" class="factory-selection-row factory-selection-param">
      <span class="factory-selection-label">最大充能功率</span>
      <span class="factory-selection-value">{{ power }} MW</span>
    </div>
  </div>
</template>

<style scoped>
.factory-storage-info {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

/* 战场分析基站的开关 / 模式状态: 两列一行 */
.factory-battle-status {
  display: grid;
  grid-template-columns: max-content max-content;
  gap: 4px 24px;
  font-size: 14px;
  color: var(--fg-secondary);
}

.factory-battle-status-item {
  white-space: nowrap;
}

/* 每行 10 格（2101 → 3 行，2102 与 3009 的储物槽位 → 6 行） */
.factory-storage-grid {
  display: grid;
  grid-template-columns: repeat(10, 24px);
  gap: 3px;
}

/* 无人机编队: 12 格，每行 6 格 */
.factory-battle-fighters {
  grid-template-columns: repeat(6, 24px);
}

.factory-storage-slot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--line-strong);
  background: var(--bg-component);
}

/* 被 bans 限制的格子: 框色由 --factory-storage-banned 给（储物仓红 / 基站蓝） */
.factory-storage-slot-banned {
  border-color: var(--factory-storage-banned, var(--danger));
}

.factory-storage-slot .factory-icon {
  width: 80%;
  height: 80%;
}
</style>
