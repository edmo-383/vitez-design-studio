<script setup lang="ts">
import { onMounted, ref } from "vue"

import { showChatPanel } from "@/app/ai/chat/panel"
import { shareDocument } from "@/app/collab/rooms"
import { getActiveEditorStoreOrNull } from "@/app/editor/active-store"
import { toast } from "@/app/shell/ui"
import { useCollabPanelContext } from "@/components/collab-panel/context"
import AppButton from "@/components/ui/button/AppButton.vue"
import AppInput from "@/components/ui/input/AppInput.vue"

interface CollabMember {
  id: string
  name: string
  email: string
}

interface CollabCoworker {
  id: string
  name: string
  emoji: string
}

interface ActiveRoom {
  roomId: string
  title: string
  hostName: string
}

const collab = useCollabPanelContext()
const JOIN_ERROR_ID = "collab-join-error"
const members = ref<CollabMember[]>([])
const coworkers = ref<CollabCoworker[]>([])
const activeRooms = ref<ActiveRoom[]>([])
const invitingId = ref<string | null>(null)

async function loadDirectory(): Promise<void> {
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
  }
}

async function inviteTarget(targetType: "member" | "coworker", targetId: string, targetName: string): Promise<void> {
  invitingId.value = targetId
  try {
    const store = getActiveEditorStoreOrNull()
    if (!store) return
    const session = shareDocument(store)
    const roomTitle = store.state.documentName || "Untitled"
    await fetch(`${window.location.origin}/api/design-studio/v1/collab/invite`, {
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
    const link = `${window.location.origin}/design-studio/?room=${encodeURIComponent(session.roomId)}`
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      void 0
    }
    toast.info(
      targetType === "coworker"
        ? `${targetName} joined live canvas`
        : `Invited ${targetName} (room link copied)`,
    )
    if (targetType === "coworker") {
      setTimeout(() => showChatPanel(), 100)
    }
  } catch {
    toast.error("Could not share canvas.")
  } finally {
    invitingId.value = null
  }
}

onMounted(() => {
  void loadDirectory()
})
</script>

<template>
  <div class="flex flex-col gap-3">
    <AppButton
      size="md"
      color="primary"
      variant="solid"
      class="w-full"
      data-test-id="collab-share-file"
      @click="collab.share"
    >
      <template #leading><icon-lucide-share-2 class="size-3.5" /></template>
      Share this canvas
    </AppButton>

    <div v-if="members.length" class="flex flex-col gap-1">
      <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">Team members</p>
      <div class="flex max-h-28 flex-col gap-1 overflow-y-auto">
        <div
          v-for="m in members"
          :key="m.id"
          class="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-hover"
        >
          <div class="min-w-0">
            <p class="truncate text-xs font-medium text-surface">{{ m.name }}</p>
            <p class="truncate text-[11px] text-muted">{{ m.email }}</p>
          </div>
          <AppButton
            size="xs"
            variant="outline"
            :disabled="invitingId === m.id"
            @click="inviteTarget('member', m.id, m.name)"
          >
            {{ invitingId === m.id ? "Inviting…" : "Invite" }}
          </AppButton>
        </div>
      </div>
    </div>

    <div v-if="coworkers.length" class="flex flex-col gap-1">
      <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">Coworkers</p>
      <div class="flex max-h-28 flex-col gap-1 overflow-y-auto">
        <div
          v-for="cw in coworkers"
          :key="cw.id"
          class="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-hover"
        >
          <div class="flex min-w-0 items-center gap-1.5">
            <span class="text-sm">{{ cw.emoji }}</span>
            <p class="truncate text-xs font-medium text-surface">{{ cw.name }}</p>
          </div>
          <AppButton
            size="xs"
            variant="outline"
            :disabled="invitingId === cw.id"
            @click="inviteTarget('coworker', cw.id, cw.name)"
          >
            {{ invitingId === cw.id ? "Calling…" : "Call" }}
          </AppButton>
        </div>
      </div>
    </div>

    <div v-if="activeRooms.length" class="flex flex-col gap-1">
      <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">Live rooms</p>
      <div class="flex max-h-24 flex-col gap-1 overflow-y-auto">
        <div
          v-for="r in activeRooms"
          :key="r.roomId"
          class="flex items-center justify-between gap-2 rounded-lg border border-border bg-panel/50 px-2 py-1"
        >
          <div class="min-w-0">
            <p class="truncate text-xs font-medium text-surface">{{ r.title }}</p>
            <p class="truncate text-[11px] text-muted">Hosted by {{ r.hostName }}</p>
          </div>
          <AppButton
            size="xs"
            color="primary"
            variant="solid"
            @click="
              () => {
                collab.joinInput = r.roomId
                collab.join()
              }
            "
          >
            Join
          </AppButton>
        </div>
      </div>
    </div>

    <div class="flex flex-col gap-1.5 border-t border-border pt-2.5">
      <span class="text-[11px] text-muted">{{ collab.messages.orJoinRoom }}</span>
      <div class="flex items-center gap-1.5">
        <AppInput
          v-model="collab.joinInput"
          data-test-id="collab-join-input"
          :placeholder="collab.messages.pasteRoomLinkOrId"
          :aria-label="collab.messages.pasteRoomLinkOrId"
          :state="collab.joinError ? 'invalid' : 'idle'"
          :aria-invalid="collab.joinError"
          :aria-describedby="collab.joinError ? JOIN_ERROR_ID : undefined"
          class="min-w-0 flex-1"
          @update:model-value="collab.clearJoinError"
          @enter="collab.join"
        />
        <AppButton
          color="primary"
          variant="solid"
          data-test-id="collab-join-room-button"
          :disabled="!collab.joinInput.trim()"
          @click="collab.join"
        >
          {{ collab.messages.join }}
        </AppButton>
      </div>
      <p
        v-if="collab.joinError"
        :id="JOIN_ERROR_ID"
        data-test-id="collab-join-error"
        class="text-xs text-error"
        role="alert"
      >
        {{ collab.messages.invalidRoomLink }}
      </p>
    </div>
  </div>
</template>
