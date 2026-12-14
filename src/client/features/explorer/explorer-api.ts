import {
  API_EXPLORER_CREATE_FILE_PATH,
  API_EXPLORER_DELETE_PATH,
  API_EXPLORER_DOWNLOAD_PATH,
  API_EXPLORER_DOWNLOAD_ZIP_PATH,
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
import type { InputActionsLike } from '../../runtime/client-types'

const refreshListeners = new Set<(sessionId?: string) => void>()
const sessionRoots = new Map<string, string>()
const sessionInputActions = new Map<string, InputActionsLike>()

const OPEN_IN_APP_LABELS: Record<string, string> = {
  finder: 'Finder',
  explorer: 'File Explorer',
  filemanager: 'File Manager',
  cursor: 'Cursor',
  vscode: 'VS Code',
  'vscode-insiders': 'VS Code Insiders',
  windsurf: 'Windsurf',
  zed: 'Zed',
  antigravity: 'Antigravity',
  trae: 'Trae',
  webstorm: 'WebStorm',
  idea: 'IntelliJ IDEA',
  pycharm: 'PyCharm',
  goland: 'GoLand',
  xcode: 'Xcode',
  sublime: 'Sublime Text',
  terminal: 'Terminal',
  iterm: 'iTerm2',
  warp: 'Warp',
  ghostty: 'Ghostty',
  alacritty: 'Alacritty',
  kitty: 'Kitty',
  wezterm: 'WezTerm',
  'windows-terminal': 'Windows Terminal',
  powershell: 'PowerShell',
  cmd: 'Command Prompt',
}

let cachedAppsPromise: Promise<readonly string[]> | null = null

export function recordSessionWorkspaceRoot(sessionId: string | undefined, root: string): void {
  if (sessionId && root) sessionRoots.set(sessionId, root)
}

export function getRecordedWorkspaceRoot(sessionId: string | undefined): string | undefined {
  return sessionId ? sessionRoots.get(sessionId) : undefined
}

export function registerSessionInputActions(
  sessionId: string | undefined,
  actions: InputActionsLike | undefined,
): () => void {
  if (!sessionId || !actions) return () => {}
  sessionInputActions.set(sessionId, actions)
  return () => {
    if (sessionInputActions.get(sessionId) === actions) {
      sessionInputActions.delete(sessionId)
    }
  }
}

export function insertReferenceToChat(sessionId: string | undefined, atRef: string): boolean {
  if (!sessionId) return false
  const actions = sessionInputActions.get(sessionId)
  if (!actions?.captureInsertion || !actions.insertText) return false
  try {
    const span = actions.captureInsertion()
    return actions.insertText(`${atRef} `, span)
  } catch {
    return false
  }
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

export function formatOpenInAppLabel(appId: string): string {
  return OPEN_IN_APP_LABELS[appId] ?? appId.replace(/[-_]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
}

export function fetchOpenInAppList(signal?: AbortSignal): Promise<readonly string[]> {
  if (cachedAppsPromise !== null) return cachedAppsPromise
  const req = fetch('/open-in-app/apps', {
    method: 'GET',
    credentials: 'same-origin',
    signal,
  })
    .then(async (res) => {
      if (!res.ok) return [] as readonly string[]
      const data = (await res.json().catch(() => null)) as { apps?: unknown } | null
      if (!data || !Array.isArray(data.apps)) return [] as readonly string[]
      return data.apps.filter((id): id is string => typeof id === 'string' && id.length > 0)
    })
    .catch(() => [] as readonly string[])
  cachedAppsPromise = req.then((apps) => {
    if (apps.length === 0) cachedAppsPromise = null
    return apps
  })
  return cachedAppsPromise
}

export async function launchOpenInApp(app: string, targetPath: string): Promise<void> {
  const res = await fetch('/open-in-app/open', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ app, path: targetPath }),
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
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

export function buildDownloadZipUrl(sessionId: string | undefined, targetPath: string): string {
  const params = new URLSearchParams()
  if (sessionId) params.set('sessionId', sessionId)
  params.set('path', targetPath)
  return `${API_EXPLORER_DOWNLOAD_ZIP_PATH}?${params.toString()}`
}

function triggerHiddenLink(href: string): void {
  if (typeof document === 'undefined') return
  const link = document.createElement('a')
  link.href = href
  link.download = ''
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export function triggerBrowserDownload(sessionId: string | undefined, targetPath: string): void {
  triggerHiddenLink(buildDownloadUrl(sessionId, targetPath))
}

export function triggerBrowserZipDownload(sessionId: string | undefined, targetPath: string): void {
  triggerHiddenLink(buildDownloadZipUrl(sessionId, targetPath))
}

export function triggerUploadToDir(
  sessionId: string | undefined,
  targetDir: string,
  onUploaded?: (count: number) => void,
): void {
  if (typeof document === 'undefined') return
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.style.display = 'none'
  const cleanup = (): void => {
    input.remove()
  }
  input.addEventListener(
    'change',
    () => {
      const selected = input.files ? Array.from(input.files) : []
      cleanup()
      if (selected.length === 0) return
      void (async () => {
        const items = await encodeBrowserFilesForUpload(selected)
        if (items.length === 0) return
        const res = await requestUploadFiles({ sessionId, dir: targetDir, files: items })
        notifyExplorerRefresh(sessionId)
        onUploaded?.(res.count)
      })()
    },
    { once: true },
  )
  input.addEventListener('cancel', cleanup, { once: true })
  document.body.appendChild(input)
  input.click()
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
