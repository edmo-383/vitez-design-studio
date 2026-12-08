import {
  designCustomAPIType,
  designCustomBaseURL,
  designCustomModelID,
  designModelID,
  designProviderID,
} from '@/app/ai/models'
import { refreshAIProviderStatus, setAPIKey } from '@/app/ai/chat/storage'
import { applyPageTheme, THEME_STORAGE_KEY } from '@/app/settings/theme'

function applyVitezModel(modelId?: string): void {
  const baseURL = window.location.origin + '/api/design-studio/v1'
  designProviderID.value = 'openai-compatible'
  designCustomBaseURL.value = baseURL
  designCustomAPIType.value = 'chat'
  if (modelId && modelId.trim()) {
    designCustomModelID.value = modelId.trim()
    designModelID.value = modelId.trim()
  }
  void setAPIKey('vitez-session')
    .then(() => refreshAIProviderStatus())
    .catch(() => undefined)
}

export function initVitezBridge(): void {
  const savedModel = localStorage.getItem('vitez:design-studio:model') || undefined
  applyVitezModel(savedModel)

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return
    const data = event.data as Record<string, unknown> | null
    if (!data || typeof data !== 'object') return

    if (data.type === 'vitez:set-theme' && (data.theme === 'dark' || data.theme === 'light')) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, data.theme)
      } catch {
        void 0
      }
      applyPageTheme(data.theme)
    } else if (data.type === 'vitez:set-model' && typeof data.modelId === 'string') {
      applyVitezModel(data.modelId)
    }
  })

  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'vitez:studio-ready' }, window.location.origin)
  }
}
