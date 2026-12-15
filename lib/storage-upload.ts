import { createClient } from '@/lib/supabase/client'

const STORAGE_THRESHOLD_BYTES = 1 * 1024 * 1024 // 1MB
const TEMP_BUCKET = 'temp-uploads'

export const STORAGE_THRESHOLD_BYTES_EXPORT = STORAGE_THRESHOLD_BYTES

export type StorageUploadResult =
  | { ok: true; storagePath: string; fileName: string }
  | { ok: false; error: string }

export async function uploadToTempStorage(file: File): Promise<StorageUploadResult> {
  try {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      return { ok: false, error: 'Not authenticated' }
    }

    const timestamp = Date.now()
    const safeFileName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_')
    const storagePath = `${user.id}/${timestamp}_${safeFileName}`

    const { error } = await supabase.storage.from(TEMP_BUCKET).upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
    })

    if (error) {
      return { ok: false, error: `Upload failed: ${error.message}` }
    }

    return { ok: true, storagePath, fileName: file.name }
  } catch {
    return { ok: false, error: 'Upload failed' }
  }
}

export function isLargeFile(file: File): boolean {
  return file.size >= STORAGE_THRESHOLD_BYTES
}
