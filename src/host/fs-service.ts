import { constants as fsConstants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  MAX_JSON_BODY_BYTES,
  MAX_LIST_ENTRIES,
  MAX_SINGLE_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  STAT_CONCURRENCY,
} from '../shared/constants.js'
import type {
  ExplorerEntry,
  ExplorerListResponse,
  ExplorerUploadFileItem,
  ExplorerUploadResponse,
} from '../shared/types.js'

const STRICT_BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

export class FsRouteError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function isInsideRoot(rootReal: string, candidateReal: string): boolean {
  const rel = relative(rootReal, candidateReal)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

function assertSafeSegment(segment: string, label: string): void {
  if (
    segment === '' ||
    segment === '.' ||
    segment === '..' ||
    segment.includes('/') ||
    segment.includes('\\') ||
    segment.includes('\0') ||
    segment.includes(':')
  ) {
    throw new FsRouteError(400, `Invalid ${label}`)
  }
}

function decodeStrictBase64(input: string): Buffer {
  const cleaned = input.replace(/\s+/g, '')
  if (cleaned.length % 4 !== 0 || !STRICT_BASE64_RE.test(cleaned)) {
    throw new FsRouteError(400, 'Invalid base64 file content')
  }
  return Buffer.from(cleaned, 'base64')
}

/**
 * Resolve a target directory path (relative to `root` or absolute inside `root`)
 * and verify via `realpath` that neither the path nor any symlink escapes `root`.
 */
export async function resolveConfinedDirectory(workspaceRoot: string, rawDir?: string): Promise<{
  rootReal: string
  targetReal: string
}> {
  const rootReal = await realpath(workspaceRoot).catch(() => {
    throw new FsRouteError(404, 'Workspace root not found')
  })
  const dirArg = typeof rawDir === 'string' ? rawDir.trim() : ''
  const candidate = dirArg === '' ? rootReal : isAbsolute(dirArg) ? resolve(dirArg) : resolve(rootReal, dirArg)

  const targetReal = await realpath(candidate).catch(() => {
    throw new FsRouteError(404, 'Directory not found')
  })
  if (!isInsideRoot(rootReal, targetReal)) {
    throw new FsRouteError(403, 'Path escapes workspace root')
  }
  const info = await stat(targetReal).catch(() => {
    throw new FsRouteError(404, 'Directory not found')
  })
  if (!info.isDirectory()) {
    throw new FsRouteError(400, 'Target is not a directory')
  }
  return { rootReal, targetReal }
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex
      nextIndex += 1
      results[idx] = await worker(items[idx] as T)
    }
  })
  await Promise.all(runners)
  return results
}

export async function listWorkspaceDirectory(options: {
  workspaceRoot: string
  dir?: string
  includeHidden?: boolean
  includeStat?: boolean
}): Promise<ExplorerListResponse> {
  const { rootReal, targetReal } = await resolveConfinedDirectory(options.workspaceRoot, options.dir)
  const includeHidden = options.includeHidden ?? true
  const includeStat = options.includeStat ?? true

  const dirents = await readdir(targetReal, { withFileTypes: true }).catch(() => {
    throw new FsRouteError(500, 'Failed to read directory')
  })

  const filtered = dirents.filter((d) => includeHidden || !d.name.startsWith('.'))
  const truncated = filtered.length > MAX_LIST_ENTRIES
  const slice = truncated ? filtered.slice(0, MAX_LIST_ENTRIES) : filtered

  const entries = await mapWithConcurrency(slice, STAT_CONCURRENCY, async (dirent): Promise<ExplorerEntry> => {
    const entryPath = join(targetReal, dirent.name)
    const hidden = dirent.name.startsWith('.')

    if (dirent.isSymbolicLink()) {
      try {
        const resolvedLink = await realpath(entryPath)
        if (!isInsideRoot(rootReal, resolvedLink)) {
          const linkInfo = await lstat(entryPath).catch(() => undefined)
          return {
            name: dirent.name,
            path: entryPath,
            isDir: false,
            hidden,
            broken: true,
            ...(includeStat && linkInfo ? { mtimeMs: linkInfo.mtimeMs } : {}),
          }
        }
        const targetInfo = await stat(resolvedLink)
        return {
          name: dirent.name,
          path: entryPath,
          isDir: targetInfo.isDirectory(),
          hidden,
          ...(includeStat
            ? { size: targetInfo.isDirectory() ? undefined : targetInfo.size, mtimeMs: targetInfo.mtimeMs }
            : {}),
        }
      } catch {
        const linkInfo = await lstat(entryPath).catch(() => undefined)
        return {
          name: dirent.name,
          path: entryPath,
          isDir: false,
          hidden,
          broken: true,
          ...(includeStat && linkInfo ? { mtimeMs: linkInfo.mtimeMs } : {}),
        }
      }
    }

    const isDir = dirent.isDirectory()
    if (!includeStat) {
      return { name: dirent.name, path: entryPath, isDir, hidden }
    }

    try {
      const info = await lstat(entryPath)
      return {
        name: dirent.name,
        path: entryPath,
        isDir,
        hidden,
        size: isDir ? undefined : info.size,
        mtimeMs: info.mtimeMs,
      }
    } catch {
      return { name: dirent.name, path: entryPath, isDir, hidden }
    }
  })

  return {
    root: rootReal,
    dir: targetReal,
    parent: targetReal === rootReal ? null : dirname(targetReal),
    entries,
    truncated,
  }
}

export async function createWorkspaceFolder(workspaceRoot: string, rawDir: string | undefined, name: string): Promise<string> {
  assertSafeSegment(name.trim(), 'folder name')
  const { targetReal } = await resolveConfinedDirectory(workspaceRoot, rawDir)
  const dest = join(targetReal, name.trim())
  try {
    await mkdir(dest, { recursive: false })
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'EEXIST') throw new FsRouteError(409, 'Folder already exists')
    throw new FsRouteError(500, 'Failed to create folder')
  }
  return dest
}

export async function createWorkspaceFile(workspaceRoot: string, rawDir: string | undefined, name: string): Promise<string> {
  assertSafeSegment(name.trim(), 'file name')
  const { targetReal } = await resolveConfinedDirectory(workspaceRoot, rawDir)
  const dest = join(targetReal, name.trim())
  try {
    const handle = await open(dest, 'wx')
    await handle.close()
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'EEXIST') throw new FsRouteError(409, 'File already exists')
    throw new FsRouteError(500, 'Failed to create file')
  }
  return dest
}

/**
 * Walk parent segments one by one from `targetReal`, rejecting any symlink
 * segment BEFORE creating deeper subdirectories so a symlink inside the
 * workspace can never be used to create directories outside `rootReal`.
 */
async function ensureConfinedParentDir(rootReal: string, targetReal: string, dirSegments: readonly string[]): Promise<string> {
  let current = targetReal
  for (const seg of dirSegments) {
    const next = join(current, seg)
    const existing = await lstat(next).catch(() => null)
    if (existing) {
      if (existing.isSymbolicLink()) {
        throw new FsRouteError(403, 'Cannot traverse symbolic link during upload')
      }
      if (!existing.isDirectory()) {
        throw new FsRouteError(409, 'Upload parent path conflicts with an existing file')
      }
    } else {
      try {
        await mkdir(next, { recursive: false })
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code
        if (code !== 'EEXIST') throw new FsRouteError(500, 'Failed to create upload directory')
      }
    }
    const verified = await realpath(next).catch(() => {
      throw new FsRouteError(403, 'Upload destination escapes workspace root')
    })
    if (!isInsideRoot(rootReal, verified)) {
      throw new FsRouteError(403, 'Upload destination escapes workspace root')
    }
    current = verified
  }
  return current
}

export async function uploadWorkspaceFiles(
  workspaceRoot: string,
  rawDir: string | undefined,
  files: readonly ExplorerUploadFileItem[],
): Promise<ExplorerUploadResponse> {
  if (!Array.isArray(files) || files.length === 0) {
    throw new FsRouteError(400, 'No files provided')
  }
  if (files.length > MAX_UPLOAD_FILES) {
    throw new FsRouteError(400, `Too many files (max ${MAX_UPLOAD_FILES})`)
  }
  const { rootReal, targetReal } = await resolveConfinedDirectory(workspaceRoot, rawDir)

  // First pass: validate ALL items (segments, base64, per-file & cumulative bytes) before writing anything to disk.
  const prepared: Array<{ readonly dirSegments: readonly string[]; readonly fileName: string; readonly buffer: Buffer }> = []
  let cumulativeBytes = 0

  for (const item of files) {
    if (!item || typeof item.relativePath !== 'string' || typeof item.contentBase64 !== 'string') {
      throw new FsRouteError(400, 'Invalid upload item')
    }
    const normalizedRel = item.relativePath.replace(/\\/g, '/').replace(/^\/+/, '')
    const segments = normalizedRel.split('/').filter((seg: string) => seg.length > 0)
    if (segments.length === 0) {
      throw new FsRouteError(400, 'Empty upload file path')
    }
    for (const seg of segments) {
      assertSafeSegment(seg, 'upload path segment')
    }
    const buffer = decodeStrictBase64(item.contentBase64)
    if (buffer.length > MAX_SINGLE_UPLOAD_BYTES) {
      throw new FsRouteError(413, `File "${segments[segments.length - 1]}" exceeds 10 MB limit`)
    }
    cumulativeBytes += buffer.length
    if (cumulativeBytes > MAX_JSON_BODY_BYTES) {
      throw new FsRouteError(413, 'Total upload size exceeds limit')
    }
    prepared.push({
      dirSegments: segments.slice(0, -1),
      fileName: segments[segments.length - 1]!,
      buffer,
    })
  }

  const uploadedPaths: string[] = []
  const openFlags =
    fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | (fsConstants.O_NOFOLLOW ?? 0)

  for (const item of prepared) {
    const parentReal = await ensureConfinedParentDir(rootReal, targetReal, item.dirSegments)
    const destPath = join(parentReal, item.fileName)

    let handle
    try {
      handle = await open(destPath, openFlags, 0o666)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code === 'ELOOP') throw new FsRouteError(403, 'Cannot overwrite symbolic link')
      if (code === 'EISDIR') throw new FsRouteError(409, 'Destination is a directory')
      throw new FsRouteError(500, 'Failed to open upload destination')
    }

    try {
      await handle.writeFile(item.buffer)
    } finally {
      await handle.close()
    }
    uploadedPaths.push(destPath)
  }

  return { uploaded: uploadedPaths, count: uploadedPaths.length }
}
