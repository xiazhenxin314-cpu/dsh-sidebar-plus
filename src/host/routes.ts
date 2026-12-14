import { createReadStream } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  API_EVENTS_PATH,
  API_EXPLORER_CREATE_FILE_PATH,
  API_EXPLORER_DELETE_PATH,
  API_EXPLORER_DOWNLOAD_PATH,
  API_EXPLORER_DOWNLOAD_ZIP_PATH,
  API_EXPLORER_LIST_PATH,
  API_EXPLORER_MKDIR_PATH,
  API_EXPLORER_PREFIX,
  API_EXPLORER_RENAME_PATH,
  API_EXPLORER_UPLOAD_PATH,
  API_STATUS_PATH,
  MAX_JSON_BODY_BYTES,
} from '../shared/constants.js'
import type { ExplorerUploadFileItem } from '../shared/types.js'
import {
  createWorkspaceFile,
  createWorkspaceFolder,
  createWorkspaceFolderZip,
  deleteWorkspaceEntries,
  FsRouteError,
  listWorkspaceDirectory,
  renameWorkspaceEntry,
  resolveWorkspaceFileForDownload,
  uploadWorkspaceFiles,
} from './fs-service.js'
import { getOptionalService, isOwnerPeer, readJsonRecord, sendJson } from './http-utils.js'
import { logHostWarn, resolveSessionWorkspaceRoot, type HostContextLike } from './session-cwd.js'
import { getFeatureSnapshot, isFeatureEnabled, subscribeFeatureState } from './state.js'

interface WebServerLike {
  register(spec: {
    kind: 'prefix' | 'exact'
    path: string
    auth: 'anonymous' | 'required' | 'deny'
    handler: (req: IncomingMessage, res: ServerResponse, peer?: unknown) => Promise<void> | void
  }): () => void
}

const MAX_SSE_CONNECTIONS = 32
const MAX_SSE_BACKPRESSURE_BYTES = 64 * 1024
const SMALL_JSON_BODY_BYTES = 64 * 1024
const EXPLORER_POST_ENDPOINTS = new Set([
  API_EXPLORER_LIST_PATH,
  API_EXPLORER_MKDIR_PATH,
  API_EXPLORER_CREATE_FILE_PATH,
  API_EXPLORER_UPLOAD_PATH,
  API_EXPLORER_RENAME_PATH,
  API_EXPLORER_DELETE_PATH,
])

function contentDispositionHeader(fileName: string): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const encoded = encodeURIComponent(fileName).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return `attachment; filename="${asciiFallback || 'download'}"; filename*=UTF-8''${encoded}`
}

function handleEventsStream(
  req: IncomingMessage,
  res: ServerResponse,
  activeCleanups: Set<() => void>,
): void {
  if (activeCleanups.size >= MAX_SSE_CONNECTIONS) {
    sendJson(res, 429, { error: 'Too many SSE connections' })
    return
  }

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  })

  let cleaned = false
  let heartbeat: ReturnType<typeof setInterval> | null = null
  let unsubscribe: (() => void) | null = null

  const cleanup = (): void => {
    if (cleaned) return
    cleaned = true
    if (heartbeat !== null) {
      clearInterval(heartbeat)
      heartbeat = null
    }
    unsubscribe?.()
    unsubscribe = null
    activeCleanups.delete(cleanup)
    if (!res.writableEnded && !res.destroyed) {
      res.end()
    }
  }

  const safeWrite = (chunk: string): void => {
    if (cleaned || res.writableEnded || res.destroyed) return
    if (res.writableLength > MAX_SSE_BACKPRESSURE_BYTES) {
      cleanup()
      res.destroy()
      return
    }
    res.write(chunk)
  }

  activeCleanups.add(cleanup)
  safeWrite(`data: ${JSON.stringify(getFeatureSnapshot())}\n\n`)

  unsubscribe = subscribeFeatureState(() => {
    safeWrite(`data: ${JSON.stringify(getFeatureSnapshot())}\n\n`)
  })

  heartbeat = setInterval(() => {
    safeWrite(': keepalive\n\n')
  }, 25_000)

  req.on('close', cleanup)
  res.on('close', cleanup)
  res.on('error', cleanup)
}

export function registerStatusRoutes(ctx: HostContextLike): () => void {
  const webServer = getOptionalService<WebServerLike>(ctx, 'webServer')
  if (!webServer || typeof webServer.register !== 'function') return () => {}

  const activeCleanups = new Set<() => void>()

  const unregStatus = webServer.register({
    kind: 'exact',
    path: API_STATUS_PATH,
    auth: 'required',
    handler: async (req, res, peer) => {
      if (!isOwnerPeer(peer)) return sendJson(res, 403, { error: 'Forbidden' })
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })
      return sendJson(res, 200, getFeatureSnapshot())
    },
  })

  const unregEvents = webServer.register({
    kind: 'exact',
    path: API_EVENTS_PATH,
    auth: 'required',
    handler: async (req, res, peer) => {
      if (!isOwnerPeer(peer)) return sendJson(res, 403, { error: 'Forbidden' })
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })
      handleEventsStream(req, res, activeCleanups)
    },
  })

  return () => {
    unregStatus()
    unregEvents()
    for (const cleanup of Array.from(activeCleanups)) {
      cleanup()
    }
    activeCleanups.clear()
  }
}

export function registerExplorerRoutes(ctx: HostContextLike): () => void {
  const webServer = getOptionalService<WebServerLike>(ctx, 'webServer')
  if (!webServer || typeof webServer.register !== 'function') return () => {}

  return webServer.register({
    kind: 'prefix',
    path: API_EXPLORER_PREFIX,
    auth: 'required',
    handler: async (req, res, peer) => {
      if (!isOwnerPeer(peer)) return sendJson(res, 403, { error: 'Forbidden' })
      if (!isFeatureEnabled('explorer')) {
        return sendJson(res, 404, { error: 'Explorer module is disabled' })
      }

      let parsedUrl: URL
      try {
        parsedUrl = new URL(req.url ?? '/', 'http://localhost')
      } catch {
        return sendJson(res, 400, { error: 'Invalid request URL' })
      }
      const pathname = parsedUrl.pathname

      if (pathname === API_EXPLORER_DOWNLOAD_ZIP_PATH) {
        if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })
        const sessionId = parsedUrl.searchParams.get('sessionId') ?? undefined
        const targetPath = parsedUrl.searchParams.get('path') ?? ''
        try {
          const workspaceRoot = await resolveSessionWorkspaceRoot(ctx, sessionId)
          const archive = await createWorkspaceFolderZip(workspaceRoot, targetPath)
          res.writeHead(200, {
            'content-type': 'application/zip',
            'content-length': String(archive.buffer.length),
            'content-disposition': contentDispositionHeader(archive.fileName),
            'x-content-type-options': 'nosniff',
            'cache-control': 'no-store',
          })
          res.end(archive.buffer)
          return
        } catch (error) {
          if (error instanceof FsRouteError) {
            return sendJson(res, error.status, { error: error.message })
          }
          logHostWarn(ctx, 'dsh-sidebar-plus: explorer zip download failed', error)
          return sendJson(res, 500, { error: 'Internal filesystem error' })
        }
      }

      if (pathname === API_EXPLORER_DOWNLOAD_PATH) {
        if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })
        const sessionId = parsedUrl.searchParams.get('sessionId') ?? undefined
        const targetPath = parsedUrl.searchParams.get('path') ?? ''
        try {
          const workspaceRoot = await resolveSessionWorkspaceRoot(ctx, sessionId)
          const file = await resolveWorkspaceFileForDownload(workspaceRoot, targetPath)
          res.writeHead(200, {
            'content-type': 'application/octet-stream',
            'content-length': String(file.size),
            'content-disposition': contentDispositionHeader(file.fileName),
            'x-content-type-options': 'nosniff',
            'cache-control': 'no-store',
          })
          await new Promise<void>((resolveStream) => {
            const stream = createReadStream(file.filePath)
            const stop = (): void => {
              stream.destroy()
              resolveStream()
            }
            req.once('close', stop)
            stream.once('error', () => {
              if (!res.writableEnded && !res.destroyed) res.destroy()
              resolveStream()
            })
            stream.once('end', () => resolveStream())
            stream.pipe(res)
          })
          return
        } catch (error) {
          if (error instanceof FsRouteError) {
            return sendJson(res, error.status, { error: error.message })
          }
          logHostWarn(ctx, 'dsh-sidebar-plus: explorer download failed', error)
          return sendJson(res, 500, { error: 'Internal filesystem error' })
        }
      }

      if (req.method !== 'POST') {
        return sendJson(res, 405, { error: 'Method not allowed' })
      }

      if (!EXPLORER_POST_ENDPOINTS.has(pathname)) {
        return sendJson(res, 404, { error: 'Not found' })
      }

      const maxBytes = pathname === API_EXPLORER_UPLOAD_PATH ? MAX_JSON_BODY_BYTES : SMALL_JSON_BODY_BYTES
      const body = await readJsonRecord(req, res, maxBytes)
      if (!body) return

      if (body['sessionId'] !== undefined && typeof body['sessionId'] !== 'string') {
        return sendJson(res, 400, { error: 'sessionId must be a string' })
      }
      if (body['dir'] !== undefined && typeof body['dir'] !== 'string') {
        return sendJson(res, 400, { error: 'dir must be a string' })
      }

      const sessionId = body['sessionId'] as string | undefined
      const dir = body['dir'] as string | undefined

      try {
        const workspaceRoot = await resolveSessionWorkspaceRoot(ctx, sessionId)

        if (pathname === API_EXPLORER_LIST_PATH) {
          const includeHidden = typeof body['includeHidden'] === 'boolean' ? body['includeHidden'] : true
          const includeStat = typeof body['includeStat'] === 'boolean' ? body['includeStat'] : true
          const data = await listWorkspaceDirectory({ workspaceRoot, dir, includeHidden, includeStat })
          return sendJson(res, 200, data)
        }

        if (pathname === API_EXPLORER_MKDIR_PATH) {
          const name = typeof body['name'] === 'string' ? body['name'] : ''
          const createdPath = await createWorkspaceFolder(workspaceRoot, dir, name)
          return sendJson(res, 201, { path: createdPath })
        }

        if (pathname === API_EXPLORER_CREATE_FILE_PATH) {
          const name = typeof body['name'] === 'string' ? body['name'] : ''
          const createdPath = await createWorkspaceFile(workspaceRoot, dir, name)
          return sendJson(res, 201, { path: createdPath })
        }

        if (pathname === API_EXPLORER_RENAME_PATH) {
          const targetPath = typeof body['path'] === 'string' ? body['path'] : ''
          const newName = typeof body['newName'] === 'string' ? body['newName'] : ''
          const result = await renameWorkspaceEntry(workspaceRoot, targetPath, newName)
          return sendJson(res, 200, result)
        }

        if (pathname === API_EXPLORER_DELETE_PATH) {
          const paths = Array.isArray(body['paths']) ? (body['paths'] as string[]) : []
          const result = await deleteWorkspaceEntries(workspaceRoot, paths)
          return sendJson(res, 200, result)
        }

        const files = Array.isArray(body['files']) ? (body['files'] as ExplorerUploadFileItem[]) : []
        const result = await uploadWorkspaceFiles(workspaceRoot, dir, files)
        return sendJson(res, 200, result)
      } catch (error) {
        if (error instanceof FsRouteError) {
          return sendJson(res, error.status, { error: error.message })
        }
        logHostWarn(ctx, 'dsh-sidebar-plus: explorer route failed', error)
        return sendJson(res, 500, { error: 'Internal filesystem error' })
      }
    },
  })
}
