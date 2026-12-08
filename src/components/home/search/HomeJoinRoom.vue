<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverTrigger } from "reka-ui"
import { ref, watch } from "vue"

import { useMessages } from "@open-pencil/vue/i18n"

import { showChatPanel } from "@/app/ai/chat/panel"
import { useJoinRoom } from "@/app/collab/join"
import { shareDocument } from "@/app/collab/rooms"
import { getActiveEditorStoreOrNull } from "@/app/editor/active-store"
import { toast } from "@/app/shell/ui"
import { activeTab, createDocumentTab } from "@/app/tabs/state"
import AppButton from "@/components/ui/button/AppButton.vue"
import IconButton from "@/components/ui/button/IconButton.vue"
import AppInput from "@/components/ui/input/AppInput.vue"
import AppPopoverRoot from "@/components/ui/overlay/AppPopoverRoot.vue"
import { usePopoverUI } from "@/components/ui/overlay/popover"

interface CollabMember {
  id: string
  name: string
  email: string
}

interface CollabCoworker {
  id: string
  name: string
  description: string
  emoji: string
}

interface ActiveRoom {
  roomId: string
  title: string
  hostName: string
  invitedNames: string[]
  updatedAt: number
}

const { size = "md", compact = false } = defineProps<{
  size?: "md" | "lg"
  compact?: boolean
}>()

const messages = useMessages("collaboration")
const joinRoomFromInput = useJoinRoom()
const cls = usePopoverUI({ content: "z-50 flex w-88 max-w-[92vw] flex-col gap-3 p-3" })
const open = ref(false)
const input = ref("")
const invalid = ref(false)
const loading = ref(false)
const members = ref<CollabMember[]>([])
const coworkers = ref<CollabCoworker[]>([])
const activeRooms = ref<ActiveRoom[]>([])
const callingId = ref<string | null>(null)
const ERROR_ID = "home-join-room-error"

async function fetchDirectory(): Promise<void> {
  loading.value = true
  try {
    const res = await fetch(`${window.location.origin}/api/design-studio/v1/collab`, {
      credentials: "include",
    })
    if (!res.ok) return
    const data = (await res.json()) as {
      members?: CollabMember[]
      coworkers?: CollabCoworker[]
      activeRooms?: ActiveRoom[]
    }
    members.value = Array.isArray(data.members) ? data.members : []
    coworkers.value = Array.isArray(data.coworkers) ? data.coworkers : []
    activeRooms.value = Array.isArray(data.activeRooms) ? data.activeRooms : []
  } catch {
    void 0
  } finally {
    loading.value = false
  }
}

watch(open, (isOpen) => {
  if (isOpen) void fetchDirectory()
})

function joinById(roomId: string): void {
  if (!joinRoomFromInput(roomId)) {
    invalid.value = true
    return
  }
  input.value = ""
  invalid.value = false
  open.value = false
}

function join(): void {
  joinById(input.value)
}

async function callIntoRoom(targetType: "member" | "coworker", targetId: string, targetName: string): Promise<void> {
  callingId.value = targetId
  try {
    if (!activeTab.value || activeTab.value.kind !== "document") {
      createDocumentTab("design")
      await new Promise((r) => setTimeout(r, 120))
    }
    const store = getActiveEditorStoreOrNull()
    if (!store) return
    const session = shareDocument(store)
    const roomTitle = store.state.documentName || "Untitled"
    const res = await fetch(`${window.location.origin}/api/design-studio/v1/collab/invite`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        roomId: session.roomId,
        roomTitle,
        targetType,
        targetId,
        targetName,
      }),
    })
    if (res.ok) {
      const link = `${window.location.origin}/design-studio/?room=${encodeURIComponent(session.roomId)}`
      try {
        await navigator.clipboard.writeText(link)
      } catch {
        void 0
      }
      toast.info(
        targetType === "coworker"
          ? `${targetName} joined room ${session.roomId}`
          : `Room started for ${targetName} (link copied)`,
      )
      if (targetType === "coworker") {
        setTimeout(() => showChatPanel(), 120)
      }
      open.value = false
    }
  } catch {
    toast.error("Could not start multiplayer room.")
  } finally {
    callingId.value = null
  }
}
</script>

<template>
  <AppPopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <IconButton
        v-if="compact"
        label="Collaborate"
        :size="size"
        side="bottom"
        data-test-id="home-join-room"
      >
        <icon-lucide-users class="size-4" />
      </IconButton>
      <AppButton v-else :size="size" variant="outline" data-test-id="home-join-room">
        <template #leading><icon-lucide-users class="size-3.5" /></template>
        Collaborate…
      </AppButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :class="cls.content"
        :side-offset="8"
        align="end"
        data-test-id="home-join-room-popover"
      >
        <div v-if="activeRooms.length" class="flex flex-col gap-1.5">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">Live rooms</p>
          <div class="flex max-h-28 flex-col gap-1 overflow-y-auto">
            <div
              v-for="room in activeRooms"
              :key="room.roomId"
              class="flex items-center justify-between gap-2 rounded-lg border border-border bg-panel/50 px-2.5 py-1.5"
            >
              <div class="min-w-0">
                <p class="truncate text-xs font-medium text-surface">{{ room.title }}</p>
                <p class="truncate text-[11px] text-muted">Hosted by {{ room.hostName }}</p>
              </div>
              <AppButton size="xs" color="primary" variant="solid" @click="joinById(room.roomId)">
                Join
              </AppButton>
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">Team members</p>
          <p v-if="loading && !members.length" class="text-xs text-muted">Loading team…</p>
          <p v-else-if="!members.length" class="text-xs text-muted">No other team members yet.</p>
          <div v-else class="flex max-h-32 flex-col gap-1 overflow-y-auto">
            <div
              v-for="member in members"
              :key="member.id"
              class="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-hover"
            >
              <div class="min-w-0">
                <p class="truncate text-xs font-medium text-surface">{{ member.name }}</p>
                <p class="truncate text-[11px] text-muted">{{ member.email }}</p>
              </div>
              <AppButton
                size="xs"
                variant="outline"
                :disabled="callingId === member.id"
                @click="callIntoRoom('member', member.id, member.name)"
              >
                {{ callingId === member.id ? "Starting…" : "Call" }}
              </AppButton>
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">Coworkers</p>
          <div v-if="coworkers.length" class="flex max-h-32 flex-col gap-1 overflow-y-auto">
            <div
              v-for="cw in coworkers"
              :key="cw.id"
              class="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-hover"
            >
              <div class="flex min-w-0 items-center gap-2">
                <span class="text-sm">{{ cw.emoji }}</span>
                <p class="truncate text-xs font-medium text-surface">{{ cw.name }}</p>
              </div>
              <AppButton
                size="xs"
                variant="outline"
                :disabled="callingId === cw.id"
                @click="callIntoRoom('coworker', cw.id, cw.name)"
              >
                {{ callingId === cw.id ? "Calling…" : "Call" }}
              </AppButton>
            </div>
          </div>
          <p v-else class="text-xs text-muted">No coworkers available.</p>
        </div>

        <div class="flex flex-col gap-1.5 border-t border-border pt-2.5">
          <p class="text-[11px] text-muted">Or join by room link / ID</p>
          <div class="flex items-center gap-1.5">
            <AppInput
              v-model="input"
              data-test-id="home-join-room-input"
              class="min-w-0 flex-1"
              :placeholder="messages.pasteRoomLinkOrId"
              :aria-label="messages.pasteRoomLinkOrId"
              :state="invalid ? 'invalid' : 'idle'"
              :aria-invalid="invalid"
              :aria-describedby="invalid ? ERROR_ID : undefined"
              @update:model-value="invalid = false"
              @enter="join"
            />
            <AppButton
              color="primary"
              variant="solid"
              data-test-id="home-join-room-submit"
              :disabled="!input.trim()"
              @click="join"
            >
              {{ messages.join }}
            </AppButton>
          </div>
          <p v-if="invalid" :id="ERROR_ID" class="text-xs text-error" role="alert">
            {{ messages.invalidRoomLink }}
          </p>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </AppPopoverRoot>
</template>
