import { watch } from 'vue'
import type { UIMessage } from 'ai'

import { documentChat } from '@/app/ai/chat/document'
import { showChatPanel, toggleChatPanel } from '@/app/ai/chat/panel'
import { refreshAIProviderStatus, setAPIKey } from '@/app/ai/chat/storage'
import {
  designCustomAPIType,
  designCustomBaseURL,
  designCustomModelID,
  designModelID,
  designProviderID,
} from '@/app/ai/models'
import { getActiveEditorStoreOrNull } from '@/app/editor/active-store'
import { applyPageTheme, THEME_STORAGE_KEY } from '@/app/settings/theme'
import { fitPageToViewport } from '@/app/document/io/browser'
import { activeTab, createDocumentTab } from '@/app/tabs/state'

function applyVitezModel(modelId?: string): void {
  const baseURL = window.location.origin + '/api/design-studio/v1'
  designProviderID.value = 'openai-compatible'
  designCustomBaseURL.value = baseURL
  designCustomAPIType.value = 'completions'
  if (modelId && modelId.trim()) {
    designCustomModelID.value = modelId.trim()
    designModelID.value = modelId.trim()
  }
  void setAPIKey('vitez-session')
    .then(() => refreshAIProviderStatus())
    .catch(() => undefined)
}

function postParent(payload: Record<string, unknown>): void {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage(payload, window.location.origin)
  }
}

function summarizeAssistantMessage(msg: UIMessage | undefined): { text: string; tools: string[] } {
  if (!msg || !Array.isArray(msg.parts)) return { text: '', tools: [] }
  const texts: string[] = []
  const tools: string[] = []
  for (const part of msg.parts as Array<Record<string, unknown>>) {
    if (part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
      texts.push(part.text)
    } else if (typeof part.type === 'string' && (part.type.startsWith('tool-') || part.type === 'dynamic-tool')) {
      const name = typeof part.toolName === 'string' ? part.toolName : part.type.replace(/^tool-/, '')
      if (name && !tools.includes(name)) tools.push(name)
    }
  }
  return { text: texts.join('\n\n'), tools }
}

let activeStopWatcher: (() => void) | null = null
let activeStopChat: (() => void) | null = null

async function driveCanvas(prompt: string, requestId: string): Promise<void> {
  try {
    if (!activeTab.value || activeTab.value.kind !== 'document') {
      createDocumentTab('design')
      await new Promise((r) => setTimeout(r, 200))
    }
    let store = getActiveEditorStoreOrNull()
    if (!store) {
      createDocumentTab('design')
      await new Promise((r) => setTimeout(r, 150))
      store = getActiveEditorStoreOrNull()
    }
    if (!store) {
      postParent({
        type: 'vitez:canvas-update',
        requestId,
        status: 'error',
        error: 'Could not open a canvas tab.',
      })
      return
    }
    const docChat = documentChat(store)
    let chat = docChat.chat.value
    if (!chat) {
      chat = await docChat.session.ensureChat()
      if (chat) docChat.chat.value = chat
    }
    if (!chat) {
      postParent({
        type: 'vitez:canvas-update',
        requestId,
        status: 'error',
        error: 'Canvas AI session could not initialize. Try reloading Design Studio.',
      })
      return
    }

    activeStopWatcher?.()
    activeStopChat = () => void chat.stop().catch(() => undefined)

    const emitSnapshot = (overrideStatus?: string) => {
      const msgs = chat.messages
      const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant')
      const { text, tools } = summarizeAssistantMessage(lastAssistant)
      postParent({
        type: 'vitez:canvas-update',
        requestId,
        status: overrideStatus ?? chat.status,
        text,
        tools,
        error: chat.error ? String(chat.error.message || chat.error) : undefined,
      })
    }

    activeStopWatcher = watch(
      () => [chat.status, chat.messages.length, JSON.stringify(chat.messages.at(-1)?.parts ?? [])],
      () => emitSnapshot(),
      { flush: 'post' },
    )

    postParent({ type: 'vitez:canvas-update', requestId, status: 'submitted', text: '', tools: [] })
    await chat.sendMessage({ text: prompt })
    try { fitPageToViewport(store) } catch { void 0 }
    emitSnapshot(chat.status === 'error' ? 'error' : 'ready')
  } catch (err) {
    postParent({
      type: 'vitez:canvas-update',
      requestId,
      status: 'error',
      error: err instanceof Error ? err.message : String(err),
    })
  }
}

function ensureSidebarCollapseStyle(): void {
  if (document.getElementById('vitez-studio-sidebar-style')) return
  const style = document.createElement('style')
  style.id = 'vitez-studio-sidebar-style'
  style.textContent = 'html.vitez-studio-sidebar-collapsed [data-studio-sidebar] { display: none !important; }'
  document.head.appendChild(style)
}

function toggleStudioSidebar(forceCollapsed?: boolean): void {
  ensureSidebarCollapseStyle()
  const store = getActiveEditorStoreOrNull()
  if (store) {
    store.state.showUI = typeof forceCollapsed === 'boolean' ? !forceCollapsed : !store.state.showUI
    return
  }
  const root = document.documentElement
  const next = typeof forceCollapsed === 'boolean' ? forceCollapsed : !root.classList.contains('vitez-studio-sidebar-collapsed')
  root.classList.toggle('vitez-studio-sidebar-collapsed', next)
}

export function initVitezBridge(): void {
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.getRegistrations().then((regs) => {
      for (const r of regs) void r.unregister()
    }).catch(() => undefined)
  }

  ensureSidebarCollapseStyle()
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
    } else if (data.type === 'vitez:drive-canvas' && typeof data.prompt === 'string') {
      const reqId = typeof data.requestId === 'string' ? data.requestId : String(Date.now())
      void driveCanvas(data.prompt, reqId)
    } else if (data.type === 'vitez:stop-canvas') {
      activeStopChat?.()
    } else if (data.type === 'vitez:toggle-studio-sidebar') {
      toggleStudioSidebar(typeof data.collapsed === 'boolean' ? data.collapsed : undefined)
    } else if (data.type === 'vitez:toggle-designer-panel') {
      if (!activeTab.value || activeTab.value.kind !== 'document') {
        createDocumentTab('design')
        setTimeout(() => showChatPanel(), 150)
      } else {
        const store = getActiveEditorStoreOrNull()
        if (store) toggleChatPanel(store, false)
      }
    } else if (data.type === 'vitez:new-canvas') {
      createDocumentTab('design')
      setTimeout(() => showChatPanel(), 150)
    }
  })

  postParent({ type: 'vitez:studio-ready' })
}
