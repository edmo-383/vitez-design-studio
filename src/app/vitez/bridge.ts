import * as v from "valibot"

import { showChatPanel, toggleChatPanel } from "@/app/ai/chat/panel"
import { useCollabIdentity } from "@/app/collab/identity"
import { refreshAIProviderStatus } from "@/app/ai/chat/storage"
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  aiModelSettings,
  modelSettingsSnapshot,
  replaceAIModelSettings,
  setModelConnectionAPIKey,
  type AIModelConnection,
  type AIModelProfile,
  type AIModelProfileId,
  type AIModelRoleAssignment,
} from "@/app/ai/models"
import { fitPageToViewport } from "@/app/document/io/browser"
import { getActiveEditorStoreOrNull } from "@/app/editor/active-store"
import { applyPageTheme } from "@/app/settings/theme"
import { openFileInNewTab } from "@/app/tabs"
import { activeTab, createDocumentTab } from "@/app/tabs/state"
import { loadVitezCoworker, setVitezCoworkerSession, vitezCoworkerSessionId } from "@/app/vitez/coworker"

const VITEZ_CONNECTION_ID = "connection-vitez"
const PANEL_OPEN_AFTER_TAB_CREATE_MS = 150

const vitezModelsResponseSchema = v.object({
  data: v.optional(
    v.array(
      v.object({
        id: v.string(),
        name: v.optional(v.string()),
      }),
    ),
  ),
  defaultModel: v.optional(v.string()),
})

const vitezMessageSchema = v.object({
  type: v.string(),
  theme: v.optional(v.picklist(["dark", "light"])),
  collapsed: v.optional(v.boolean()),
  sessionId: v.optional(v.string()),
})

function vitezProfileId(modelId: string): AIModelProfileId {
  const slug = modelId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return `model-vitez-${slug || "default"}`
}

function resolveAssignment(
  current: AIModelRoleAssignment,
  validIds: Set<string>,
  fallback: AIModelRoleAssignment,
): AIModelRoleAssignment {
  if (current === "design" || current === null) return current
  return validIds.has(current) ? current : fallback
}

async function syncVitezModels(): Promise<void> {
  try {
    const res = await fetch(`${window.location.origin}/api/design-studio/v1/models`, {
      credentials: "include",
    })
    if (!res.ok) return
    const text = await res.text()
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), vitezModelsResponseSchema), text)
    if (!parsed.success) return
    const items = (parsed.output.data ?? []).filter((m) => m.id.trim().length > 0)
    if (!items.length) return

    const snapshot = modelSettingsSnapshot()
    const vitezBaseURL = `${window.location.origin}/api/design-studio/v1`
    const vitezConnection: AIModelConnection = {
      id: VITEZ_CONNECTION_ID,
      providerID: "openai-compatible",
      customBaseURL: vitezBaseURL,
      customAPIType: "completions",
      credentialProfileId: VITEZ_CONNECTION_ID,
    }

    const existingById = new Map(snapshot.models.map((p) => [p.id, p]))
    const vitezProfiles: AIModelProfile[] = items.map((item) => {
      const id = vitezProfileId(item.id)
      const prev = existingById.get(id)
      return {
        id,
        name: (item.name && item.name.trim()) || item.id,
        connectionId: VITEZ_CONNECTION_ID,
        modelID: item.id,
        customModelID: item.id,
        maxOutputTokens: prev?.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
        thinkingLevel: prev?.thinkingLevel ?? "default",
        capabilities: ["tools", "vision"],
      }
    })

    const vitezIds = new Set(vitezProfiles.map((p) => p.id))
    const customProfiles = snapshot.models.filter((p) => {
      if (vitezIds.has(p.id)) return false
      if (p.connectionId === VITEZ_CONNECTION_ID) return false
      if (p.id === "model-default") return false
      const conn = snapshot.connections.find((c) => c.id === p.connectionId)
      if (conn && conn.customBaseURL === vitezBaseURL) return false
      return true
    })

    const allModels = [...vitezProfiles, ...customProfiles]
    const usedConnectionIds = new Set(allModels.map((p) => p.connectionId))
    const preservedConnections = snapshot.connections.filter(
      (c) => c.id !== VITEZ_CONNECTION_ID && usedConnectionIds.has(c.id),
    )
    const connections = [vitezConnection, ...preservedConnections]

    const allModelIds = new Set(allModels.map((p) => p.id))
    const defaultModel = parsed.output.defaultModel
    const defaultId =
      defaultModel && allModelIds.has(vitezProfileId(defaultModel))
        ? vitezProfileId(defaultModel)
        : vitezProfiles[0].id
    const currentDesign = aiModelSettings.value.assignments.design
    const designId = allModelIds.has(currentDesign) ? currentDesign : defaultId

    replaceAIModelSettings({
      version: 1,
      connections,
      models: allModels,
      assignments: {
        design: designId,
        review: resolveAssignment(snapshot.assignments.review, allModelIds, "design"),
        fast: resolveAssignment(snapshot.assignments.fast, allModelIds, "design"),
        vision: resolveAssignment(snapshot.assignments.vision, allModelIds, "design") ?? "design",
      },
    })

    await setModelConnectionAPIKey(VITEZ_CONNECTION_ID, "vitez-session")
    await refreshAIProviderStatus()
  } catch {
    void 0
  }
}

function postParent(payload: { type: string }): void {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage(payload, window.location.origin)
  }
}

function ensureVitezStyles(): void {
  if (!document.getElementById("vitez-studio-sidebar-style")) {
    const style = document.createElement("style")
    style.id = "vitez-studio-sidebar-style"
    style.textContent = "html.vitez-studio-sidebar-collapsed [data-studio-sidebar] { display: none !important; }"
    document.head.appendChild(style)
  }
  if (!document.getElementById("vitez-design-parity-style")) {
    const style = document.createElement("style")
    style.id = "vitez-design-parity-style"
    style.textContent = `
      :root {
        --color-accent: #25408f;
        --accent: #25408f;
      }
      .dark {
        --color-accent: #4c6ef5;
        --accent: #4c6ef5;
      }
      [data-test-id="chat-panel"] {
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      [data-test-id="chat-panel"] form > div {
        border-radius: 16px !important;
        border-color: color-mix(in srgb, var(--color-accent) 18%, var(--color-border, #d8dee9)) !important;
        box-shadow: 0 2px 10px rgb(15 23 42 / 0.06) !important;
        transition: border-color 140ms ease, box-shadow 140ms ease;
      }
      [data-test-id="chat-panel"] form > div:focus-within {
        border-color: var(--color-accent) !important;
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-accent) 14%, transparent), 0 4px 14px rgb(15 23 42 / 0.08) !important;
      }
      [data-test-id="chat-send-button"] {
        border-radius: 9999px !important;
        background-color: var(--color-accent) !important;
        color: #ffffff !important;
      }
      [data-test-id="chat-send-button"]:disabled {
        opacity: 0.42 !important;
      }
    `
    document.head.appendChild(style)
  }
}

function installCoworkerSessionHeader(): void {
  const originalFetch = window.fetch.bind(window)
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    if (url.includes("/api/design-studio/v1/chat/completions") && vitezCoworkerSessionId.value) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      headers.set("x-vitez-session-id", vitezCoworkerSessionId.value)
      return originalFetch(input, { ...init, headers })
    }
    return originalFetch(input, init)
  }
}

function toggleStudioSidebar(forceCollapsed?: boolean): void {
  ensureVitezStyles()
  const store = getActiveEditorStoreOrNull()
  if (store) {
    store.state.showUI = typeof forceCollapsed === "boolean" ? !forceCollapsed : !store.state.showUI
    return
  }
  const root = document.documentElement
  const next =
    typeof forceCollapsed === "boolean"
      ? forceCollapsed
      : !root.classList.contains("vitez-studio-sidebar-collapsed")
  root.classList.toggle("vitez-studio-sidebar-collapsed", next)
}

async function clearServiceWorkers(): Promise<void> {
  if (!("serviceWorker" in navigator)) return
  try {
    const regs = await navigator.serviceWorker.getRegistrations()
    await Promise.all(regs.map((r) => r.unregister()))
  } catch {
    void 0
  }
}


const syncedDesignKeys = new Set<string>()
let designSyncInFlight = false

async function syncCoworkerDesignFiles(): Promise<void> {
  if (designSyncInFlight) return
  designSyncInFlight = true
  try {
    const res = await fetch(`${window.location.origin}/api/design-studio/v1/files`, {
      credentials: "include",
    })
    if (!res.ok) return
    const data = (await res.json()) as {
      files?: Array<{ id: string; name: string; updatedAt: number }>
    }
    const files = Array.isArray(data.files) ? data.files : []
    const latest = files[0]
    if (!latest) return
    const key = `${latest.id}:${latest.updatedAt}`
    if (syncedDesignKeys.has(key)) return
    const dl = await fetch(
      `${window.location.origin}/api/design-studio/v1/files/download?id=${encodeURIComponent(latest.id)}`,
      { credentials: "include" },
    )
    if (!dl.ok) return
    const bytes = await dl.arrayBuffer()
    if (!bytes.byteLength) return
    syncedDesignKeys.add(key)
    await openFileInNewTab(new File([bytes], latest.name, { type: "application/octet-stream" }))
    setTimeout(() => {
      const store = getActiveEditorStoreOrNull()
      if (store) {
        try {
          fitPageToViewport(store)
        } catch {
          void 0
        }
      }
    }, 200)
  } catch {
    void 0
  } finally {
    designSyncInFlight = false
  }
}


async function syncVitezCollabIdentity(): Promise<void> {
  try {
    const res = await fetch(`${window.location.origin}/api/design-studio/v1/collab`, {
      credentials: "include",
    })
    if (!res.ok) return
    const data = (await res.json()) as { me?: { name?: string } }
    const realName = data.me?.name?.trim()
    if (realName) {
      const identity = useCollabIdentity()
      if (!identity.hasChosenName.value) identity.setName(realName)
    }
  } catch {
    void 0
  }
}

export function initVitezBridge(): void {
  void clearServiceWorkers()
  ensureVitezStyles()
  installCoworkerSessionHeader()
  void syncVitezModels()
  void loadVitezCoworker()
  void syncVitezCollabIdentity()
  setTimeout(() => void syncCoworkerDesignFiles(), 500)

  window.addEventListener("message", (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return
    const parsed = v.safeParse(vitezMessageSchema, event.data)
    if (!parsed.success) return
    const data = parsed.output

    if (data.type === "vitez:set-theme" && data.theme) {
      applyPageTheme(data.theme)
    } else if (data.type === "vitez:set-coworker-session" && typeof data.sessionId === "string") {
      setVitezCoworkerSession(data.sessionId)
    } else if (data.type === "vitez:sync-designs") {
      void syncCoworkerDesignFiles()
    } else if (data.type === "vitez:toggle-studio-sidebar") {
      toggleStudioSidebar(data.collapsed)
    } else if (data.type === "vitez:toggle-designer-panel") {
      if (!activeTab.value || activeTab.value.kind !== "document") {
        createDocumentTab("design")
        setTimeout(() => showChatPanel(), PANEL_OPEN_AFTER_TAB_CREATE_MS)
      } else {
        const store = getActiveEditorStoreOrNull()
        if (store) toggleChatPanel(store, false)
      }
    } else if (data.type === "vitez:new-canvas") {
      createDocumentTab("design")
      setTimeout(() => {
        const store = getActiveEditorStoreOrNull()
        if (store) {
          try {
            fitPageToViewport(store)
          } catch {
            void 0
          }
        }
        showChatPanel()
      }, PANEL_OPEN_AFTER_TAB_CREATE_MS)
    }
  })

  postParent({ type: "vitez:studio-ready" })
}
