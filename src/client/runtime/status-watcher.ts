import { API_EVENTS_PATH, API_STATUS_PATH } from '../../shared/constants'
import type { StatusSnapshot } from '../../shared/types'

const INITIAL_STATUS: StatusSnapshot = {
  terminal: false,
  explorer: false,
  version: 0,
}

export type StatusListener = (snapshot: StatusSnapshot) => void

function isValidSnapshot(value: unknown): value is StatusSnapshot {
  if (value === null || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v['terminal'] === 'boolean' && typeof v['explorer'] === 'boolean' && typeof v['version'] === 'number'
}

/**
 * Watch live subpath activation state from the Host (`/sidebar-plus/api/status`
 * + SSE `/sidebar-plus/api/events`) with resilient fallback polling so Plugin
 * Manager toggles reflect immediately in the single Client bundle.
 */
export function startStatusWatcher(onChange: StatusListener): () => void {
  let disposed = false
  let current: StatusSnapshot = INITIAL_STATUS
  let acceptLowerVersionOnce = false
  let eventSource: EventSource | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null

  const apply = (next: StatusSnapshot, fromSse: boolean): void => {
    if (disposed) return
    if (!fromSse && !acceptLowerVersionOnce && next.version < current.version) {
      return
    }
    if (fromSse && acceptLowerVersionOnce) {
      acceptLowerVersionOnce = false
    } else if (!acceptLowerVersionOnce && next.version < current.version) {
      return
    }
    if (
      next.terminal === current.terminal &&
      next.explorer === current.explorer &&
      next.version === current.version
    ) {
      return
    }
    current = next
    onChange(next)
  }

  const fetchOnce = async (): Promise<void> => {
    if (disposed || typeof fetch !== 'function') return
    try {
      const res = await fetch(API_STATUS_PATH, { credentials: 'same-origin', cache: 'no-store' })
      if (!res.ok) return
      const data: unknown = await res.json()
      if (isValidSnapshot(data)) apply(data, false)
    } catch {
      // Host may still be booting; SSE/poll will retry.
    }
  }

  const connectSse = (): void => {
    if (disposed || typeof EventSource !== 'function') return
    try {
      eventSource = new EventSource(API_EVENTS_PATH, { withCredentials: true })
      eventSource.onmessage = (event) => {
        try {
          const parsed: unknown = JSON.parse(event.data)
          if (isValidSnapshot(parsed)) apply(parsed, true)
        } catch {
          // Ignore malformed keepalive frames.
        }
      }
      eventSource.onerror = () => {
        eventSource?.close()
        eventSource = null
        acceptLowerVersionOnce = true
        if (!disposed && reconnectTimer === null) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null
            void fetchOnce()
            connectSse()
          }, 3_000)
        }
      }
    } catch {
      // Fallback polling stays active.
    }
  }

  void fetchOnce()
  connectSse()
  pollTimer = setInterval(() => {
    if (eventSource === null) void fetchOnce()
  }, 5_000)

  return () => {
    disposed = true
    if (reconnectTimer !== null) clearTimeout(reconnectTimer)
    if (pollTimer !== null) clearInterval(pollTimer)
    eventSource?.close()
    eventSource = null
  }
}
