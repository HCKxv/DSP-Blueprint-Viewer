<script setup lang="ts">
import { computed, ref } from 'vue'
import ToolSlider from './ToolSlider.vue'
import PwaStatus from './PwaStatus.vue'
import ChangelogModal from './ChangelogModal.vue'
import { TOOLS, activeTool, switchTool } from '../stores/tool'

const showPwaStatus = import.meta.env.VITE_ENABLE_PWA === 'true'

const version = import.meta.env.VITE_APP_VERSION || '0.0'
const changelogModal = ref<InstanceType<typeof ChangelogModal> | null>(null)

const logo = 'data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0idXRmLTgiPz4NCjxzdmcgdmVyc2lvbj0iMS4xIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHg9IjBweCIgeT0iMHB4IiB2aWV3Qm94PSIwIDAgNTY2LjkzIDU2Ni45MyIgZmlsbD0iI2U3ZWJmZiI+DQo8bWV0YWRhdGE+DQogICAgPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIg0KICAgICAgICAgICAgIHhtbG5zOmRjPSJodHRwOi8vcHVybC5vcmcvZGMvZWxlbWVudHMvMS4xLyI+DQogICAgICAgIDxyZGY6RGVzY3JpcHRpb24gYWJvdXQ9IiI+DQogICAgICAgICAgICA8ZGM6Y3JlYXRvcj7msKLnorPpkr54djwvZGM6Y3JlYXRvcj4NCiAgICAgICAgICAgIDxkYzpyaWdodHM+wqkgMjAyNiDmsKLnorPpkr54di4g5L+d55WZ5omA5pyJ5p2D5Yip44CC5pyq57uP6K645Y+v77yM5Lil56aB5aSN5Yi244CB5YiG5Y+R44CB5L+u5pS55oiW55So5LqO5Lu75L2V5ZWG5Lia55uu55qE44CCPC9kYzpyaWdodHM+DQogICAgICAgIDwvcmRmOkRlc2NyaXB0aW9uPg0KICAgIDwvcmRmOlJERj4NCjwvbWV0YWRhdGE+DQo8cGF0aCBkPSJNMjgyLjQ3LDQ5My44OGMtMzQuOTYsMC02Ni43Ni0xNC4wMi05MC41MS0zNi45NEwyOC4zNSw1MDAuNzdsMTIxLjMtMTM3LjgyYy0wLjEyLTIuNDItMC4xOC00Ljg1LTAuMTgtNy4zDQoJYzAtNTYuMTgsMzIuMjUtMTA0LjUzLDc4LjU3LTEyNi4xNWw1NS4wMS0xOTEuN2w1NS4xOSwxOTIuMzNjNDUuNiwyMS45Miw3Ny4yNSw2OS44Nyw3Ny4yNSwxMjUuNTJjMCwxLjY4LTAuMDQsMy4zNS0wLjEsNS4wMQ0KCWwxMjMuMiwxNDAuMTFsLTE2NS4xOC00NC4yNkMzNDkuNjIsNDc5LjY4LDMxNy42NCw0OTMuODgsMjgyLjQ3LDQ5My44OHogTTM1MS45Myw0MjguNTdsMTI0LjA5LDMzLjI1TDM4Mi44OSwzNTUuOQ0KCWMwLjA5LTEuMTksMC4xNi0yLjM5LDAuMjItMy42MWMtMS41Ni00OC4xNi0yNi40Ny03OS45My01OC4yNS05NC41NmwtNDEuNzEtMTQ1LjM1bC00MS40NywxNDQuNQ0KCWMtMzEuNzMsMTQuMDEtNTYuOSw0NS41Ni01OS4zNiw5NS40MWMwLjA2LDEuODEsMC4xNiwzLjU5LDAuMjgsNS4zNUw5MC45LDQ2MS44MmwxMjMuMTItMzIuOTkNCglDMjUxLjc3LDQ2NC45MywzMTQuMzYsNDY1LjYzLDM1MS45Myw0MjguNTd6Ii8+DQo8cGF0aCBkPSJNMzM2LjEsNDExbDk1LjM5LDI1LjU2bC03MS42LTgxLjQzYzAuMDctMC45MiwwLjEzLTEuODQsMC4xNy0yLjc3Yy0xLjItMzcuMDItMjAuMzUtNjEuNDUtNDQuNzgtNzIuNjlsLTMyLjA3LTExMS43Mw0KCWwtMzEuODgsMTExLjA4Yy0yNC4zOSwxMC43Ny00My43NCwzNS4wMi00NS42Myw3My4zNWMwLjA1LDEuMzksMC4xMiwyLjc2LDAuMjIsNC4xMWwtNzAuNDksODAuMDlsOTQuNjQtMjUuMzYNCglDMjU5LjEsNDM4Ljk1LDMwNy4yMSw0MzkuNDgsMzM2LjEsNDExeiIvPg0KPC9zdmc+DQo='

// 顶栏滑块
const toolItems = computed(() => TOOLS.map((t) => ({ value: t.id, label: t.label })))

// 顶栏标题
const titleTool = computed(() => {
  const tool = TOOLS.find((t) => t.id === activeTool.value) ?? TOOLS[0]
  return tool.title ?? tool.label
})

function selectTool(value: string) {
  const found = TOOLS.find((t) => t.id === value)
  if (found) void switchTool(found.id)
}

function onToolSelect(event: Event) {
  selectTool((event.target as HTMLSelectElement).value)
}
</script>

<template>
  <div class="app-header">
    <span><img class="app-logo" :src="logo" /></span>
    <span>戴森球计划<span class="header-title-tool">·{{ titleTool }}</span></span>
    <ToolSlider
      :model-value="activeTool"
      class="header-tool-switch"
      :items="toolItems"
      @update:model-value="selectTool"
    />
    <select
      class="header-tool-select"
      :value="activeTool"
      @change="onToolSelect"
    >
      <option v-for="item in toolItems" :key="item.value" :value="item.value">
        {{ item.label }}
      </option>
    </select>

    <span class="header-right">
      <button
        type="button"
        class="header-version"
        :title="`查看更新日志`"
        @click="changelogModal?.open()"
      >
        V{{ version }}
      </button>
      <PwaStatus v-if="showPwaStatus" />
      <a class="header-author" href="https://github.com/HCKxv/DSP-Blueprint-Viewer" target="_blank">by.氢碳钾xv</a>
    </span>
  </div>
  <ChangelogModal ref="changelogModal" />
</template>

<style scoped>
.app-header {
  grid-column: 1 / -1;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 7px 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 1.2rem;
  font-weight: bold;
  flex-shrink: 0;
  flex-wrap: wrap;
  min-width: 0;
}

.app-logo {
  height: 28px;
  width: auto;
  display: block;
}

.header-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.header-version {
  flex: none;
  padding: 1px 6px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--fg-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: normal;
  line-height: 1.6;
  white-space: nowrap;
}

.header-version:hover {
  background: var(--state-hover);
  color: var(--fg);
}

.header-author {
  font-weight: normal;
  font-size: 12px;
  opacity: 0.55;
  color: var(--fg-secondary);
  text-decoration: none;
  white-space: nowrap;
}

.header-author:hover {
  opacity: 1;
}

.header-tool-switch {
  margin-left: 5px;
}

.header-tool-switch :deep(.tool-slider-btn) {
  flex: 1 1 0;
  justify-content: center;
}

/* 宽屏隐藏，窄屏才出来顶替滑块 */
.header-tool-select {
  display: none;
  min-width: 0;
  max-width: 100%;
  padding: 5px 22px 5px 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background-color: var(--bg-stage);
  color: var(--fg);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  cursor: pointer;
  /* 箭头用背景画，避开各浏览器默认样式差异 */
  appearance: none;
  -webkit-appearance: none;
  background-image:
    linear-gradient(45deg, transparent 50%, var(--fg-secondary) 50%),
    linear-gradient(135deg, var(--fg-secondary) 50%, transparent 50%);
  background-position: calc(100% - 11px) center, calc(100% - 7px) center;
  background-size: 5px 5px, 5px 5px;
  background-repeat: no-repeat;
}

.header-tool-select option {
  background: var(--bg-secondary);
  color: var(--fg);
}

.header-tool-select:focus-visible {
  outline: none;
  border-color: var(--accent);
}

@media (max-width: 960px) {
  .header-version {
    display: none;
  }

  .header-author {
    display: none;
  }
}

@media (max-width: 720px) {
  .header-title-tool {
    display: none;
  }

  .header-tool-switch {
    display: none;
  }

  .header-tool-select {
    display: block;
    margin-left: 0;
  }
}

@media (max-width: 400px) {
  .header-right {
    display: none;
  }
}
</style>
