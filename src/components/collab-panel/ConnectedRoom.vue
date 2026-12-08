<script setup lang="ts">
import { tv } from "tailwind-variants"
import { computed, onMounted, ref } from "vue"

import { selectTarget } from "@open-pencil/vue/shared/dom-events"

import { showChatPanel } from "@/app/ai/chat/panel"
import { activeRoom } from "@/app/collab/rooms"
import { getActiveEditorStoreOrNull } from "@/app/editor/active-store"
import { toast } from "@/app/shell/ui"
import { useCollabPanelContext } from "@/components/collab-panel/context"
import { roomStatusText } from "@/components/collab-room/statusText"
import AppButton from "@/components/ui/button/AppButton.vue"
import AppCopyButton from "@/components/ui/button/AppCopyButton.vue"
import AppInput from "@/components/ui/input/AppInput.vue"
import roomStatusTheme from "@/theme/collaboration/room-status"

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

const roomStatus = tv(roomStatusTheme)
const collab = useCollabPanelContext()
const ui = roomStatus()
const members = ref<CollabMember[]>([])
const coworkers = ref<CollabCoworker[]>([])
const invitingId = ref<string | null>(null)

const statusText = computed(() =>
  roomStatusText(collab.messages, collab.state.status ?? "connecting", collab.state.peers.length),
)

async function loadDirectory(): Promise<void> {
  try {
    const res = await fetch(`${window.location.origin}/api/design-studio/v1/collab`, {
      credentials: "include",
    })
    if (!res.ok) return
    const data = (await res.json()) as {
      members?: CollabMember[]
      coworkers?: CollabCoworker[]
    }
    members.value = Array.isArray(data.members) ? data.members : []
    coworkers.value = Array.isArray(data.coworkers) ? data.coworkers : []
  } catch {
    void 0
  }
}

async function inviteToCurrentRoom(
  targetType: "member" | "coworker",
  targetId: string,
  targetName: string,
): Promise<void> {
  const roomId = activeRoom.value?.roomId
  if (!roomId) return
  invitingId.value = targetId
  try {
    const roomTitle = getActiveEditorStoreOrNull()?.state.documentName || "Untitled"
    await fetch(`${window.location.origin}/api/design-studio/v1/collab/invite`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ roomId, roomTitle, targetType, targetId, targetName }),
    })
    try {
      await navigator.clipboard.writeText(collab.shareURL)
    } catch {
      void 0
    }
    toast.info(
      targetType === "coworker"
        ? `${targetName} joined this room`
        : `Invited ${targetName} (link copied)`,
    )
    if (targetType === "coworker") setTimeout(() => showChatPanel(), 100)
  } catch {
    toast.error("Could not send invite.")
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
    <p :class="ui.root()" :data-status="collab.state.status" data-test-id="collab-room-status">
      <span :class="ui.dot()" aria-hidden="true" />
      {{ statusText }}
    </p>

    <div>
      <div class="mb-1 text-xs font-medium text-surface">{{ collab.messages.roomLink }}</div>
      <div class="flex items-center gap-1.5">
        <AppInput
          :model-value="collab.shareURL"
          readonly
          :aria-label="collab.messages.roomLink"
          data-test-id="collab-room-link"
          class="min-w-0 flex-1"
          @focus="selectTarget($event)"
        />
        <AppCopyButton
          :value="collab.shareURL"
          :label="collab.messages.copyLink"
          :copied-label="collab.messages.linkCopied"
          color="primary"
          variant="solid"
          data-test-id="collab-copy-link"
        />
      </div>
    </div>

    <div v-if="members.length" class="flex flex-col gap-1">
      <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">Invite team</p>
      <div class="flex max-h-24 flex-col gap-1 overflow-y-auto">
        <div
          v-for="m in members"
          :key="m.id"
          class="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-hover"
        >
          <span class="truncate text-xs font-medium text-surface">{{ m.name }}</span>
          <AppButton
            size="xs"
            variant="outline"
            :disabled="invitingId === m.id"
            @click="inviteToCurrentRoom('member', m.id, m.name)"
          >
            {{ invitingId === m.id ? "Inviting…" : "Invite" }}
          </AppButton>
        </div>
      </div>
    </div>

    <div v-if="coworkers.length" class="flex flex-col gap-1">
      <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">Call coworker</p>
      <div class="flex max-h-24 flex-col gap-1 overflow-y-auto">
        <div
          v-for="cw in coworkers"
          :key="cw.id"
          class="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-hover"
        >
          <div class="flex min-w-0 items-center gap-1.5">
            <span class="text-sm">{{ cw.emoji }}</span>
            <span class="truncate text-xs font-medium text-surface">{{ cw.name }}</span>
          </div>
          <AppButton
            size="xs"
            variant="outline"
            :disabled="invitingId === cw.id"
            @click="inviteToCurrentRoom('coworker', cw.id, cw.name)"
          >
            {{ invitingId === cw.id ? "Calling…" : "Call" }}
          </AppButton>
        </div>
      </div>
    </div>

    <div class="flex items-center justify-end border-t border-border pt-2.5">
      <AppButton
        color="neutral"
        variant="ghost"
        data-test-id="collab-leave"
        @click="collab.disconnect"
      >
        {{ collab.messages.leaveRoom }}
      </AppButton>
    </div>
  </div>
</template>
