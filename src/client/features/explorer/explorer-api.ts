import {
  API_EXPLORER_CREATE_FILE_PATH,
  API_EXPLORER_DELETE_PATH,
  API_EXPLORER_DOWNLOAD_PATH,
  API_EXPLORER_LIST_PATH,
  API_EXPLORER_MKDIR_PATH,
  API_EXPLORER_RENAME_PATH,
  API_EXPLORER_UPLOAD_PATH,
  MAX_JSON_BODY_BYTES,
  MAX_SINGLE_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
} from '../../../shared/constants'
import type {
  ExplorerCreateFileRequest,
  ExplorerDeleteRequest,
  ExplorerDeleteResponse,
  ExplorerListRequest,
  ExplorerListResponse,
  ExplorerMkdirRequest,
  ExplorerRenameRequest,
  ExplorerRenameResponse,
  ExplorerUploadFileItem,
  ExplorerUploadRequest,
  ExplorerUploadResponse,
} from '../../../shared/types'

const refreshListeners = new Set<(sessionId?: string) => void>()
const sessionRoots = new Map<string, string>()

export function recordSessionWorkspaceRoot(sessionId: string | undefined, root: string): void {
  if (sessionId && root) sessionRoots.set(sessionId, root)
}

export function getRecordedWorkspaceRoot(sessionId: string | undefined): string | undefined {
  return sessionId ? sessionRoots.get(sessionId) : undefined
}

export function notifyExplorerRefresh(sessionId?: string): void {
  for (const listener of refreshListeners) {
    try {
      listener(sessionId)
    } catch {
      // Isolate listener errors.
    }
  }
}

export function subscribeExplorerRefresh(listener: (sessionId?: string) => void): () => void {
  refreshListeners.add(listener)
  return () => {
    refreshListeners.delete(listener)
  }
}

async function postJson<TRes>(path: string, body: unknown, signal?: AbortSignal): Promise<TRes> {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(typeof errData.error === 'string' && errData.error ? errData.error : `HTTP ${res.status}`)
  }
  const data: unknown = await res.json()
  if (data === null || typeof data !== 'object') {
    throw new Error('Unexpected non-object JSON response')
  }
  return data as TRes
}

export function fetchExplorerList(
  req: ExplorerListRequest,
  signal?: AbortSignal,
): Promise<ExplorerListResponse> {
  return postJson<ExplorerListResponse>(API_EXPLORER_LIST_PATH, req, signal)
}

export function requestCreateFolder(req: ExplorerMkdirRequest): Promise<{ path: string }> {
  return postJson<{ path: string }>(API_EXPLORER_MKDIR_PATH, req)
}

export function requestCreateFile(req: ExplorerCreateFileRequest): Promise<{ path: string }> {
  return postJson<{ path: string }>(API_EXPLORER_CREATE_FILE_PATH, req)
}

export function requestUploadFiles(req: ExplorerUploadRequest): Promise<ExplorerUploadResponse> {
  return postJson<ExplorerUploadResponse>(API_EXPLORER_UPLOAD_PATH, req)
}

export function requestRenameEntry(req: ExplorerRenameRequest): Promise<ExplorerRenameResponse> {
  return postJson<ExplorerRenameResponse>(API_EXPLORER_RENAME_PATH, req)
}

export function requestDeleteEntries(req: ExplorerDeleteRequest): Promise<ExplorerDeleteResponse> {
  return postJson<ExplorerDeleteResponse>(API_EXPLORER_DELETE_PATH, req)
}

export function buildDownloadUrl(sessionId: string | undefined, targetPath: string): string {
  const params = new URLSearchParams()
  if (sessionId) params.set('sessionId', sessionId)
  params.set('path', targetPath)
  return `${API_EXPLORER_DOWNLOAD_PATH}?${params.toString()}`
}

export function triggerBrowserDownload(sessionId: string | undefined, targetPath: string): void {
  if (typeof document === 'undefined') return
  const link = document.createElement('a')
  link.href = buildDownloadUrl(sessionId, targetPath)
  link.download = ''
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export async function encodeBrowserFilesForUpload(
  files: readonly File[] | FileList,
): Promise<ExplorerUploadFileItem[]> {
  const list = Array.from(files)
  if (list.length === 0) return []
  if (list.length > MAX_UPLOAD_FILES) {
    throw new Error(`Too many files selected (max ${MAX_UPLOAD_FILES})`)
  }
  let estimatedPayloadBytes = 1024
  for (const file of list) {
    if (file.size > MAX_SINGLE_UPLOAD_BYTES) {
      throw new Error(`File "${file.name}" exceeds the 10 MB single-file limit`)
    }
    estimatedPayloadBytes += Math.ceil((file.size * 4) / 3) + file.name.length + 128
  }
  if (estimatedPayloadBytes > MAX_JSON_BODY_BYTES) {
    throw new Error('Total upload payload exceeds the 16 MB request limit')
  }

  const items: ExplorerUploadFileItem[] = []
  for (const file of list) {
    const rel =
      typeof (file as File & { webkitRelativePath?: string }).webkitRelativePath === 'string' &&
      (file as File & { webkitRelativePath?: string }).webkitRelativePath !== ''
        ? (file as File & { webkitRelativePath?: string }).webkitRelativePath!
        : file.name
    const buffer = await file.arrayBuffer()
    const bytes = new Uint8Array(buffer)
    let binary = ''
    const chunkSize = 0x8000
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
    }
    items.push({
      relativePath: rel,
      contentBase64: btoa(binary),
    })
  }
  return items
}
