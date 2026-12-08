import { ref } from "vue"

export interface VitezCoworkerInfo {
  id: string
  name: string
  description: string
}

export interface VitezCoworkerSession {
  id: string
  title: string
  createdAt: number
}

export const vitezCoworker = ref<VitezCoworkerInfo | null>(null)
export const vitezCoworkerSessionId = ref<string>("")
export const vitezCoworkerSessions = ref<VitezCoworkerSession[]>([])
export const vitezCoworkerSyncing = ref(false)

export async function loadVitezCoworker(preferredSessionId?: string): Promise<void> {
  try {
    const query = preferredSessionId ? `?sessionId=${encodeURIComponent(preferredSessionId)}` : ""
    const res = await fetch(`${window.location.origin}/api/design-studio/v1/coworker${query}`, {
      credentials: "include",
    })
    if (!res.ok) return
    const data = (await res.json()) as {
      persona?: VitezCoworkerInfo | null
      activeSessionId?: string | null
      sessions?: VitezCoworkerSession[]
    }
    vitezCoworker.value = data.persona ?? null
    vitezCoworkerSessions.value = Array.isArray(data.sessions) ? data.sessions : []
    if (preferredSessionId) {
      vitezCoworkerSessionId.value = preferredSessionId
    } else if (data.activeSessionId) {
      vitezCoworkerSessionId.value = data.activeSessionId
    }
  } catch {
    void 0
  }
}

export function setVitezCoworkerSession(sessionId: string): void {
  vitezCoworkerSessionId.value = sessionId
  void loadVitezCoworker(sessionId || undefined)
}

export async function syncTurnToCoworker(params: {
  userText?: string
  assistantText?: string
  title?: string
}): Promise<void> {
  if (!params.userText && !params.assistantText) return
  vitezCoworkerSyncing.value = true
  try {
    const res = await fetch(`${window.location.origin}/api/design-studio/v1/coworker/sync`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sessionId: vitezCoworkerSessionId.value || undefined,
        title: params.title,
        userText: params.userText,
        assistantText: params.assistantText,
      }),
    })
    if (!res.ok) return
    const data = (await res.json()) as { sessionId?: string }
    if (data.sessionId && data.sessionId !== vitezCoworkerSessionId.value) {
      vitezCoworkerSessionId.value = data.sessionId
      void loadVitezCoworker(data.sessionId)
    }
  } catch {
    void 0
  } finally {
    vitezCoworkerSyncing.value = false
  }
}
