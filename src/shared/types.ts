export interface FeatureFlags {
  readonly terminal: boolean
  readonly explorer: boolean
}

export interface StatusSnapshot extends FeatureFlags {
  readonly version: number
}

export interface ExplorerEntry {
  readonly name: string
  readonly path: string
  readonly isDir: boolean
  readonly hidden: boolean
  readonly broken?: boolean
  readonly size?: number
  readonly mtimeMs?: number
}

export interface ExplorerListRequest {
  readonly sessionId?: string
  readonly dir?: string
  readonly includeHidden?: boolean
  readonly includeStat?: boolean
}

export interface ExplorerListResponse {
  readonly root: string
  readonly dir: string
  readonly parent: string | null
  readonly entries: readonly ExplorerEntry[]
  readonly truncated: boolean
}

export interface ExplorerMkdirRequest {
  readonly sessionId?: string
  readonly dir?: string
  readonly name: string
}

export interface ExplorerCreateFileRequest {
  readonly sessionId?: string
  readonly dir?: string
  readonly name: string
}

export interface ExplorerUploadFileItem {
  readonly relativePath: string
  readonly contentBase64: string
}

export interface ExplorerUploadRequest {
  readonly sessionId?: string
  readonly dir?: string
  readonly files: readonly ExplorerUploadFileItem[]
}

export interface ExplorerUploadResponse {
  readonly uploaded: readonly string[]
  readonly count: number
}
