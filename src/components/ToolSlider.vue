<script setup lang="ts">
import { computed } from 'vue'

/** 一档: value 是身份（选中值就是它），label 是默认文字 */
export interface SliderItem {
  value: string
  label: string
}

/**
 * 滑动指示块的档位切换。
 * 尺寸与位置由外面的 class 给；要图标就用 #item 槽覆盖默认的 label。
 */
const props = defineProps<{
  /** 档位表，顺序就是显示顺序 */
  items: SliderItem[]
  modelValue: string
  /** 撑满父容器宽度，各档位等宽 */
  fill?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [string] }>()

/** 值不在表里时给 -1，指示块就不显示 */
const activeIndex = computed(() => props.items.findIndex((item) => item.value === props.modelValue))

const sliderStyle = computed(() => ({ '--tool-count': String(Math.max(1, props.items.length)) }))

const thumbStyle = computed(() => ({ transform: `translateX(${Math.max(0, activeIndex.value) * 100}%)` }))
</script>

<template>
  <div class="tool-slider" :class="{ 'tool-slider--fill': fill }" :style="sliderStyle">
    <span v-if="activeIndex >= 0" class="tool-slider-thumb" :style="thumbStyle"></span>
    <button
      v-for="(item, i) in items"
      :key="item.value"
      type="button"
      class="tool-slider-btn"
      :class="{ active: item.value === modelValue }"
      @click="emit('update:modelValue', item.value)"
    >
      <slot name="item" :item="item" :index="i">{{ item.label }}</slot>
    </button>
  </div>
</template>

<style scoped>
.tool-slider {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-stage);
  gap: 0;
  flex-shrink: 0;
  min-width: 0;
}

/* 撑满容器：按档位数等分成网格，每档占满一格 */
.tool-slider--fill {
  display: grid;
  grid-template-columns: repeat(var(--tool-count, 2), minmax(0, 1fr));
  align-items: stretch;
  width: 100%;
}

.tool-slider--fill .tool-slider-btn {
  width: 100%;
  justify-content: center;
}

.tool-slider-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  /* 由本组件按档位数注入，缺省 2 档 */
  width: calc(100% / var(--tool-count, 2) - 4px / var(--tool-count, 2));
  height: calc(100% - 4px);
  border-radius: var(--radius-xs);
  background: linear-gradient(180deg, var(--accent), var(--accent-hover));
  box-shadow: 0 2px 10px color-mix(in srgb, var(--accent) 40%, transparent);
  transition: transform 0.28s cubic-bezier(0.4, 0.9, 0.3, 1);
  pointer-events: none;
}

.tool-slider-btn {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--fg-secondary);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
  transition: color 0.25s ease;
}

.tool-slider-btn:hover {
  background: transparent;
  color: var(--fg);
}

.tool-slider-btn.active,
.tool-slider-btn.active:hover {
  background: transparent;
  color: var(--fg);
  font-weight: bold;
}
</style>
