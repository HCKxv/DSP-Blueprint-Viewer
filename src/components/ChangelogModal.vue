<script setup lang="ts">
import { ref } from 'vue'
import BaseModal from './BaseModal.vue'

const version = `V${import.meta.env.VITE_APP_VERSION || '0.0'}`

interface ChangelogEntry {
  version: string
  changes: string[]
}

const open = ref(false)
const entries = ref<ChangelogEntry[]>([])
const loaded = ref<boolean | null>(null)
let requested = false

async function loadChangelog() {
  if (requested) return
  requested = true
  try {
    const url = new URL('./changelog.json', document.baseURI)
    const res = await fetch(url, { cache: 'no-cache' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    entries.value = await res.json()
    loaded.value = true
  } catch {
    loaded.value = false
  }
}

function openModal() {
  open.value = true
  loadChangelog()
}

function closeModal() {
  open.value = false
}

defineExpose({ open: openModal })
</script>

<template>
  <BaseModal :open="open" :title="`更新日志 ${version}`" @close="closeModal">
    <div v-if="loaded === null" class="changelog-entry">加载中…</div>
    <div v-for="(entry, i) in entries" :key="i" class="changelog-entry">
      <h3>{{ entry.version }}</h3>
      <ul>
        <li v-for="(line, j) in entry.changes" :key="j">{{ line }}</li>
      </ul>
    </div>
    <div v-if="loaded === false" class="changelog-entry">更新日志加载失败</div>
  </BaseModal>
</template>

<style scoped>
.changelog-entry {
  margin-bottom: 14px;
}

.changelog-entry h3 {
  margin: 0 0 6px;
  font-size: 14px;
  color: var(--warn);
}

.changelog-entry ul {
  margin: 0;
  padding-left: 18px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--fg-secondary);
}
</style>
