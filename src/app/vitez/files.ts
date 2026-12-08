import { ref } from "vue"

import { fitPageToViewport } from "@/app/document/io/browser"
import { getActiveEditorStoreOrNull } from "@/app/editor/active-store"
import { toast } from "@/app/shell/ui"
import { openFileInNewTab } from "@/app/tabs"

export interface VitezDesignFile {
  id: string
  name: string
  sizeBytes: number
  updatedAt: number
}

export const vitezDesignFiles = ref<VitezDesignFile[]>([])
export const vitezDesignFilesLoading = ref(false)
export const openingVitezDesignId = ref<string | null>(null)

export async function loadVitezDesignFiles(): Promise<void> {
  vitezDesignFilesLoading.value = true
  try {
    const res = await fetch(`${window.location.origin}/api/design-studio/v1/files`, {
      credentials: "include",
    })
    if (!res.ok) return
    const data = (await res.json()) as { files?: VitezDesignFile[] }
    vitezDesignFiles.value = Array.isArray(data.files) ? data.files : []
  } catch {
    void 0
  } finally {
    vitezDesignFilesLoading.value = false
  }
}

export async function openVitezDesignFile(file: VitezDesignFile): Promise<void> {
  openingVitezDesignId.value = file.id
  try {
    const dl = await fetch(
      `${window.location.origin}/api/design-studio/v1/files/download?id=${encodeURIComponent(file.id)}`,
      { credentials: "include" },
    )
    if (!dl.ok) throw new Error(`Failed to download ${file.name}`)
    const bytes = await dl.arrayBuffer()
    if (!bytes.byteLength) throw new Error(`${file.name} is empty`)
    await openFileInNewTab(new File([bytes], file.name, { type: "application/octet-stream" }))
    setTimeout(() => {
      const store = getActiveEditorStoreOrNull()
      if (store) {
        try {
          fitPageToViewport(store)
        } catch {
          void 0
        }
      }
    }, 180)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : `Could not open ${file.name}`)
  } finally {
    openingVitezDesignId.value = null
  }
}
