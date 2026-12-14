import type { ExplorerEntry } from '../../../shared/types'

export type ExplorerViewMode = 'tree' | 'list' | 'icons'
export type FlatSortKey = 'name' | 'type' | 'size' | 'mtime'
export type FlatSortDir = 'asc' | 'desc'

export interface FlatSort {
  readonly key: FlatSortKey
  readonly dir: FlatSortDir
}

const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * Extension used by the Type column (lowercased without leading dot;
 * dotfiles like `.gitignore` have no extension).
 */
export function flatTypeOf(entry: { readonly name: string; readonly isDir: boolean }): string {
  if (entry.isDir) return ''
  const dot = entry.name.lastIndexOf('.')
  if (dot <= 0 || dot === entry.name.length - 1) return ''
  return entry.name.slice(dot + 1).toLowerCase()
}

export function nextFlatSort(current: FlatSort, clicked: FlatSortKey): FlatSort {
  if (current.key === clicked) {
    return { key: clicked, dir: current.dir === 'asc' ? 'desc' : 'asc' }
  }
  return {
    key: clicked,
    dir: clicked === 'mtime' || clicked === 'size' ? 'desc' : 'asc',
  }
}

/**
 * Windows Explorer sort: directories always precede files; within each group,
 * compare by the active column and fall back to numeric name collator.
 */
export function sortFlatEntries<T extends Pick<ExplorerEntry, 'name' | 'isDir' | 'size' | 'mtimeMs'>>(
  entries: readonly T[],
  sort: FlatSort,
): T[] {
  const factor = sort.dir === 'asc' ? 1 : -1
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1

    let cmp = 0
    if (sort.key === 'name') {
      cmp = nameCollator.compare(a.name, b.name)
    } else if (sort.key === 'type') {
      cmp = nameCollator.compare(flatTypeOf(a), flatTypeOf(b))
    } else if (sort.key === 'size') {
      cmp = (a.size ?? -1) - (b.size ?? -1)
    } else if (sort.key === 'mtime') {
      cmp = (a.mtimeMs ?? -1) - (b.mtimeMs ?? -1)
    }

    if (cmp !== 0) return cmp * factor
    return nameCollator.compare(a.name, b.name)
  })
}

export function formatSize(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB', 'PB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

export function formatMtime(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return ''
  const date = new Date(ms)
  const pad = (v: number): string => String(v).padStart(2, '0')
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
