<script setup lang="ts">
withDefaults(defineProps<{
  show: boolean
  text?: string
}>(), {
  text: '正在加载蓝图…',
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="show"
      class="url-load-overlay"
      role="status"
      aria-live="polite"
      :aria-label="text"
    >
      <span class="url-load-spinner" aria-hidden="true"></span>
      <div class="url-load-text">{{ text }}</div>
    </div>
  </Teleport>
</template>

<style scoped>
.url-load-overlay {
  position: fixed;
  inset: 0;
  z-index: 9990;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: rgba(7, 12, 24, 0.62);
  backdrop-filter: blur(2px);
  cursor: progress;
  user-select: none;
  touch-action: none;
  animation: url-load-fade-in 0.15s ease-out;
}

.url-load-spinner {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 3px solid rgba(110, 168, 255, 0.25);
  border-top-color: var(--fg-accent);
  animation: url-load-spin 0.85s linear infinite;
}

.url-load-text {
  font-size: 14px;
  font-weight: bold;
  color: var(--fg);
  letter-spacing: 0.02em;
}

@keyframes url-load-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes url-load-fade-in {
  from {
    opacity: 0;
  }
}
</style>