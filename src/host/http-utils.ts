import type { IncomingMessage, ServerResponse } from 'node:http'
import { MAX_JSON_BODY_BYTES } from '../shared/constants.js'

export interface PeerLike {
  readonly principal?: { readonly kind?: string }
}

const BODY_READ_TIMEOUT_MS = 20_000

export function isOwnerPeer(peer: unknown): boolean {
  if (!peer || typeof peer !== 'object') return false
  const principal = (peer as PeerLike).principal
  return principal?.kind === 'owner'
}

export function sendJson(res: ServerResponse, status: number, payload: unknown, closeConnection = false): void {
  if (res.writableEnded || res.destroyed) return
  const body = JSON.stringify(payload)
  const headers: Record<string, string | number> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  }
  if (closeConnection) {
    headers['connection'] = 'close'
  }
  res.writeHead(status, headers)
  res.end(body)
}

export async function readJsonRecord(
  req: IncomingMessage,
  res: ServerResponse,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<Record<string, unknown> | null> {
  const contentType = req.headers['content-type']
  if (contentType !== undefined) {
    const normalizedCt = Array.isArray(contentType) ? contentType[0] : contentType
    if (normalizedCt && !normalizedCt.toLowerCase().startsWith('application/json')) {
      sendJson(res, 415, { error: 'Content-Type must be application/json' })
      return null
    }
  }

  const contentLengthHeader = req.headers['content-length']
  if (contentLengthHeader !== undefined) {
    const rawLen = Array.isArray(contentLengthHeader) ? contentLengthHeader[0] : contentLengthHeader
    const declared = Number(rawLen)
    if (Number.isFinite(declared) && declared > maxBytes) {
      sendJson(res, 413, { error: 'Request payload too large' }, true)
      req.destroy()
      return null
    }
  }

  const chunks: Buffer[] = []
  let total = 0
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    sendJson(res, 408, { error: 'Request body timeout' }, true)
    req.destroy()
  }, BODY_READ_TIMEOUT_MS)

  try {
    for await (const raw of req) {
      const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw)
      total += buf.length
      if (total > maxBytes) {
        sendJson(res, 413, { error: 'Request payload too large' }, true)
        req.destroy()
        return null
      }
      chunks.push(buf)
    }
  } catch {
    if (!timedOut) {
      sendJson(res, 400, { error: 'Failed to read request body' })
    }
    return null
  } finally {
    clearTimeout(timer)
  }

  if (timedOut) return null
  if (chunks.length === 0) return {}

  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      sendJson(res, 400, { error: 'Request body must be a JSON object' })
      return null
    }
    return parsed as Record<string, unknown>
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' })
    return null
  }
}

export function getOptionalService<T>(ctx: { get?(name: string): unknown }, name: string): T | undefined {
  if (typeof ctx.get === 'function') {
    try {
      return ctx.get(name) as T | undefined
    } catch {
      return undefined
    }
  }
  const record = ctx as Record<string, unknown>
  return Object.prototype.hasOwnProperty.call(record, name) ? (record[name] as T | undefined) : undefined
}
