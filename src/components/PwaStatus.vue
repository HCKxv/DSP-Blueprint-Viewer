<script setup lang="ts">
import { computed } from 'vue'
import { phase, type PwaPhase } from '../stores/pwaStatus'

const LABELS: Record<PwaPhase, string> = {
  unsupported: 'PWA 未启用',
  caching: '缓存中…',
  ready: '离线可用',
  updating: '更新中…',
  updated: '新版本就绪',
}

const label = computed(() => LABELS[phase.value])

const TITLES: Partial<Record<PwaPhase, string>> = {
  caching: '正在缓存离线资源，完成后即可离线使用',
  updating: '正在后台下载新版本，完成后刷新即可启用',
}

const title = computed(() => TITLES[phase.value])
const reload = () => window.location.reload()
</script>

<template>
  <button
    v-if="phase === 'updated'"
    type="button"
    class="pwa-status"
    :class="`pwa-${phase}`"
    title="点击刷新以载入新版本"
    @click="reload"
  >
    <span class="pwa-dot" aria-hidden="true" />
    {{ label }}
  </button>
  <span v-else class="pwa-status" :class="`pwa-${phase}`" :title="title" role="status">
    <span class="pwa-dot" aria-hidden="true" />
    {{ label }}
  </span>
</template>

<style scoped>
.pwa-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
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
  cursor: default;
}

button.pwa-status {
  cursor: pointer;
}

button.pwa-status:hover {
  background: var(--state-hover);
  color: var(--fg);
}

.pwa-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--fg-muted);
  box-shadow: 0 0 6px var(--fg-muted);
}

.pwa-caching .pwa-dot,
.pwa-updating .pwa-dot {
  background: var(--warn);
  box-shadow: 0 0 6px var(--warn);
}

.pwa-ready .pwa-dot {
  background: var(--ok);
  box-shadow: 0 0 6px var(--ok);
}

.pwa-updated .pwa-dot {
  background: var(--fg-accent);
  box-shadow: 0 0 6px var(--fg-accent);
}
</style>
