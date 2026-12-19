/**
 * PWA 状态：caching 首次缓存 · ready 离线可用 · updating 下载更新 · updated 新版本就绪
 */
import { ref } from 'vue'

export type PwaPhase = 'unsupported' | 'caching' | 'ready' | 'updating' | 'updated'

const enabled =
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.PROD

/** 本次会话是否已由 SW 接管过 */
let controlled = enabled && !!navigator.serviceWorker.controller

export const phase = ref<PwaPhase>(!enabled ? 'unsupported' : controlled ? 'ready' : 'caching')

export async function registerPwa() {
  if (!enabled) return

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (controlled) {
      phase.value = 'updated'
      showUpdateNotice()
      return
    }
    controlled = true
    phase.value = 'ready'
  })

  let registration: ServiceWorkerRegistration
  try {
    registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
  } catch {
    phase.value = controlled ? 'ready' : 'unsupported'
    return
  }

  const watchInstalling = () => {
    const worker = registration.installing
    if (!worker) return

    phase.value = controlled ? 'updating' : 'caching'

    worker.addEventListener('statechange', () => {
      if (worker.state !== 'redundant') return
      phase.value = controlled ? 'ready' : 'unsupported'
    })
  }

  registration.addEventListener('updatefound', watchInstalling)
  watchInstalling() // updatefound 可能已先触发
}

function showUpdateNotice() {
  if (document.getElementById('sw-update-notice')) return
  const notice = document.createElement('div')
  notice.id = 'sw-update-notice'
  notice.style.cssText = [
    'position: fixed',
    'left: 50%',
    'bottom: 20px',
    'transform: translateX(-50%)',
    'display: flex',
    'align-items: center',
    'gap: 10px',
    'padding: 10px',
    'background: var(--bg-panel)',
    'border: 1px solid var(--line)',
    'border-radius: var(--radius-sm)',
    'color: var(--fg)',
    'font-size: 0.9rem',
    'box-shadow: 0 6px 24px rgba(0, 0, 0, 0.45)',
    'z-index: 10000',
  ].join(';')
  notice.textContent = '检测到更新'

  const ignoreBtn = document.createElement('button')
  ignoreBtn.textContent = '忽略'
  ignoreBtn.style.cssText =
    'padding: 5px 14px; border-radius: var(--radius-xs); background: var(--bg-component); color: var(--fg-secondary);'
  ignoreBtn.addEventListener('click', () => notice.remove())
  ignoreBtn.addEventListener('mouseenter', () => (ignoreBtn.style.background = 'var(--state-hover)'))
  ignoreBtn.addEventListener('mouseleave', () => (ignoreBtn.style.background = 'var(--bg-component)'))

  const refreshBtn = document.createElement('button')
  refreshBtn.textContent = '刷新'
  refreshBtn.style.cssText = 'padding: 5px 14px; border-radius: var(--radius-xs);'
  refreshBtn.addEventListener('click', () => window.location.reload())

  notice.append(ignoreBtn, refreshBtn)
  document.body.appendChild(notice)
}
