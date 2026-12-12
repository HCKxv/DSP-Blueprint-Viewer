<script setup lang="ts">
/** 设置: 预览显示（store 管理）+ 建筑外观（先放在本组件） */
import { computed, onBeforeUnmount, ref } from 'vue'
import { FACTORY_TIPS, factorySettings, setTargetLatitude } from '../../stores/factory'
import ToolSlider from '../ToolSlider.vue'

/** 当前半球的文案 */
const hemisphere = computed(() => (factorySettings.targetNorth === 'N' ? '北纬' : '南纬'))

/** 建筑外观档位 */
const appearanceItems = [
  { value: 'collision', label: '建造碰撞箱' },
  { value: 'model', label: '建筑模型\u3000' },
]

/** 建筑外观: 建筑模型还没实现，先只在本组件里占个位 */
const appearance = ref<'collision' | 'model'>('collision')
let appearanceRevertTimer: number | undefined
function onAppearanceChange(value: string) {
  window.clearTimeout(appearanceRevertTimer)
  if (value !== 'model') {
    appearance.value = 'collision'
    return
  }
  appearance.value = 'model'
  appearanceRevertTimer = window.setTimeout(() => {
    if (appearance.value === 'model') appearance.value = 'collision'
  }, 280)
}
/** 切走设置页时把还没执行的回退计时器清掉 */
onBeforeUnmount(() => window.clearTimeout(appearanceRevertTimer))

/**
 * 提交纬度: 夹到 0~90、取整，非数字按 0。
 * 夹取后的值再写回输入框，不然输入 100 会一直停在 100。
 */
function onLatitudeChange(event: Event) {
  const input = event.target as HTMLInputElement
  setTargetLatitude(Number(input.value))
  input.value = String(factorySettings.targetLatitude)
}
</script>

<template>
  <div class="factory-settings">
    <h2 class="factory-settings-heading">设置</h2>

    <div class="factory-settings-card">
      <div class="factory-settings-head">
        <span class="factory-settings-title">显示网格线</span>
        <label class="factory-settings-toggle">
          <input v-model="factorySettings.showGrid" type="checkbox" />
          <span>{{ factorySettings.showGrid ? '开' : '关' }}</span>
        </label>
      </div>
      <p class="factory-settings-hint">在地面上显示经纬网格线。</p>
    </div>

    <div class="factory-settings-card">
      <div class="factory-settings-head">
        <span class="factory-settings-title">目标纬度</span>
        <span class="factory-settings-current">{{ hemisphere }} {{ factorySettings.targetLatitude }}°</span>
      </div>
      <div class="factory-settings-latitude">
        <select
          v-model="factorySettings.targetNorth"
          class="factory-settings-select"
          aria-label="目标半球"
        >
          <option value="N">北</option>
          <option value="S">南</option>
        </select>
        <input
          class="factory-settings-lat"
          type="number"
          min="0"
          max="90"
          step="1"
          :value="factorySettings.targetLatitude"
          aria-label="目标纬度"
          @change="onLatitudeChange"
          @keyup.enter="onLatitudeChange"
        />
        <span class="factory-settings-unit">°</span>
      </div>
      <p class="factory-settings-hint">单区域会把区域中心移到该纬度附近，多区域则吸附到最近的可用位置。可输入 0~90 度。</p>
    </div>

    <div class="factory-settings-card">
      <div class="factory-settings-head">
        <span class="factory-settings-title">建筑外观</span>
      </div>
      <ToolSlider
        :model-value="appearance"
        class="factory-appearance-switch"
        :items="appearanceItems"
        @update:model-value="onAppearanceChange"
      />
      <p class="factory-settings-hint">正在开发中 ：)</p>
    </div>

    <div class="factory-settings-card">
      <div class="factory-settings-head">
        <span class="factory-settings-title">操作</span>
      </div>
      <dl class="factory-settings-tips">
        <template v-for="tip in FACTORY_TIPS" :key="tip.action">
          <dt>{{ tip.action }}</dt>
          <dd>{{ tip.keys }}</dd>
        </template>
      </dl>
    </div>
  </div>
</template>

<style scoped>
.factory-settings {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px 0;
  min-width: 0;
}

/* 面板标题: 盖掉 layout.css 给 .panel h2 的默认下边距，间距交给上面的 gap */
.factory-settings-heading {
  margin: 0;
  font-size: 1rem;
  font-weight: bold;
  color: var(--fg);
  flex-shrink: 0;
}

.factory-settings-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
}

.factory-settings-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.factory-settings-title {
  font-size: 13px;
  font-weight: bold;
  color: var(--fg);
}

/* 当前值: 等宽数字，切换南北 / 输入时别左右抖 */
.factory-settings-current {
  font-size: 12px;
  color: var(--fg-muted);
  font-variant-numeric: tabular-nums;
}

.factory-settings-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--fg-secondary);
  cursor: pointer;
}

.factory-settings-toggle input {
  margin: 0;
  accent-color: var(--accent);
  cursor: pointer;
}

.factory-settings-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--fg-muted);
}

.factory-settings-latitude {
  display: flex;
  align-items: center;
  gap: 6px;
}

.factory-settings-select,
.factory-settings-lat {
  padding: 3px 6px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--line-strong);
  background: var(--bg-component);
  color: var(--fg-secondary);
  font-family: inherit;
  font-size: 13px;
}

.factory-settings-select {
  cursor: pointer;
}

.factory-settings-select:focus,
.factory-settings-lat:focus {
  outline: none;
  border-color: var(--accent);
}

.factory-settings-lat {
  width: 56px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.factory-settings-unit {
  color: var(--fg-muted);
}

/* 建筑外观: 跟别的设置项一样靠左，滑块不要被卡片拉满 */
.factory-appearance-switch {
  align-self: flex-start;
}

/* 选项已经用全角空格补成等宽，这里只调字号与内边距 */
.factory-appearance-switch :deep(.tool-slider-btn) {
  padding: 4px 10px;
  font-size: 12px;
}

/* 操作提示: 两列，长句允许换行 */
.factory-settings-tips {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  column-gap: 10px;
  row-gap: 5px;
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
}

.factory-settings-tips dt {
  color: var(--fg-accent);
  white-space: nowrap;
}

.factory-settings-tips dd {
  margin: 0;
  color: var(--fg-secondary);
  overflow-wrap: anywhere;
}
</style>
