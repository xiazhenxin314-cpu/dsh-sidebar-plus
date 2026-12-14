import { isAbsolute, resolve } from 'node:path'

interface SessionLike {
  readonly header?: { readonly cwd?: string }
}

interface SessionsServiceLike {
  get?(sessionId: string): SessionLike | undefined
}

interface WorkingDirectoryServiceLike {
  get?(session: unknown): string | undefined
  readonly defaultDirectory?: string
}

interface SessionPersistenceLike {
  stat?(sessionId: string): Promise<{ readonly header?: { readonly cwd?: string } } | undefined>
}

export interface HostContextLike {
  get?(name: string): unknown
  readonly logger?: { warn?(...args: unknown[]): void } | ((name: string) => { warn?(...args: unknown[]): void })
}

const storedCwdCache = new Map<string, string>()
const storedCwdInFlight = new Map<string, Promise<string | undefined>>()
const STORED_CWD_CACHE_MAX = 256

function safeGetService<T>(ctx: HostContextLike, name: string): T | undefined {
  if (typeof ctx.get === 'function') {
    try {
      return ctx.get(name) as T | undefined
    } catch {
      return undefined
    }
  }
  const record = ctx as unknown as Record<string, unknown>
  if (Object.prototype.hasOwnProperty.call(record, name)) {
    return record[name] as T | undefined
  }
  return undefined
}

export function logHostWarn(ctx: HostContextLike, message: string, ...args: unknown[]): void {
  try {
    if (typeof ctx.logger === 'function') {
      ctx.logger('dsh-sidebar-plus')?.warn?.(message, ...args)
    } else {
      ctx.logger?.warn?.(message, ...args)
    }
  } catch {
    // Ignore logger lookup errors.
  }
}

async function readStoredHeaderCwd(ctx: HostContextLike, sessionId: string): Promise<string | undefined> {
  const cached = storedCwdCache.get(sessionId)
  if (cached !== undefined) return cached
  const pending = storedCwdInFlight.get(sessionId)
  if (pending !== undefined) return pending

  const promise = (async (): Promise<string | undefined> => {
    const persistence = safeGetService<SessionPersistenceLike>(ctx, 'sessionPersistence')
    if (typeof persistence?.stat !== 'function') return undefined
    try {
      const snapshot = await persistence.stat(sessionId)
      const cwd = snapshot?.header?.cwd
      if (typeof cwd !== 'string' || cwd === '' || !isAbsolute(cwd)) return undefined
      storedCwdCache.set(sessionId, cwd)
      while (storedCwdCache.size > STORED_CWD_CACHE_MAX) {
        const oldest = storedCwdCache.keys().next()
        if (oldest.done) break
        storedCwdCache.delete(oldest.value)
      }
      return cwd
    } catch (error) {
      logHostWarn(ctx, 'dsh-sidebar-plus: failed to stat stored session', sessionId, error)
      return undefined
    }
  })()

  storedCwdInFlight.set(sessionId, promise)
  try {
    return await promise
  } finally {
    storedCwdInFlight.delete(sessionId)
  }
}

export async function resolveSessionWorkspaceRoot(ctx: HostContextLike, sessionId?: string): Promise<string> {
  const wd = safeGetService<WorkingDirectoryServiceLike>(ctx, 'workingDirectory')
  if (typeof sessionId === 'string' && sessionId.trim() !== '') {
    const cleanId = sessionId.trim()
    const sessions = safeGetService<SessionsServiceLike>(ctx, 'sessions')
    try {
      const session = sessions?.get?.(cleanId)
      if (session !== undefined) {
        const committed = wd?.get?.(session) ?? session.header?.cwd
        if (typeof committed === 'string' && committed !== '' && isAbsolute(committed)) {
          return resolve(committed)
        }
      }
    } catch (error) {
      logHostWarn(ctx, 'dsh-sidebar-plus: failed to resolve attached session cwd', cleanId, error)
    }
    const stored = await readStoredHeaderCwd(ctx, cleanId)
    if (stored !== undefined) return resolve(stored)
  }

  if (typeof wd?.defaultDirectory === 'string' && wd.defaultDirectory !== '' && isAbsolute(wd.defaultDirectory)) {
    return resolve(wd.defaultDirectory)
  }
  return process.cwd()
}
