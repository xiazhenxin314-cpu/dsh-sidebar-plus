import type { StatusSnapshot } from '../shared/types.js'

export type FeatureKey = 'terminal' | 'explorer'

type Listener = (snapshot: StatusSnapshot) => void

const activeCounts: Record<FeatureKey, number> = {
  terminal: 0,
  explorer: 0,
}

let version = 1
const listeners = new Set<Listener>()

export function getFeatureSnapshot(): StatusSnapshot {
  return {
    terminal: activeCounts.terminal > 0,
    explorer: activeCounts.explorer > 0,
    version,
  }
}

export function isFeatureEnabled(key: FeatureKey): boolean {
  return activeCounts[key] > 0
}

function notify(): void {
  const snapshot = getFeatureSnapshot()
  for (const listener of listeners) {
    try {
      listener(snapshot)
    } catch {
      // Isolate listener failures so other subscribers still receive updates.
    }
  }
}

export function setFeatureEnabled(key: FeatureKey, enabled: boolean): void {
  const nextCount = enabled ? Math.max(1, activeCounts[key]) : 0
  const prevEnabled = activeCounts[key] > 0
  activeCounts[key] = nextCount
  const nextEnabled = activeCounts[key] > 0
  if (prevEnabled === nextEnabled) return
  version += 1
  notify()
}

export function subscribeFeatureState(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Ref-counted activation helper for subpath Host plugins: overlapping reload
 * (apply #2 before dispose #1) will not drop the feature to false prematurely,
 * and calling the returned disposer more than once is a safe no-op.
 */
export function activateFeature(key: FeatureKey): () => void {
  const wasEnabled = activeCounts[key] > 0
  activeCounts[key] += 1
  if (!wasEnabled) {
    version += 1
    notify()
  }
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    activeCounts[key] = Math.max(0, activeCounts[key] - 1)
    if (activeCounts[key] === 0) {
      version += 1
      notify()
    }
  }
}
