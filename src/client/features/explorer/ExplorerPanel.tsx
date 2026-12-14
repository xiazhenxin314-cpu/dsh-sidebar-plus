import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import type { ExplorerEntry, ExplorerListResponse } from '../../../shared/types'
import type { ContextMenuTriggerPropsLike, InputActionsLike, UseContextMenuLike } from '../../runtime/client-types'
import { t } from '../../runtime/locales'
import {
  encodeBrowserFilesForUpload,
  fetchExplorerList,
  insertReferenceToChat,
  recordSessionWorkspaceRoot,
  registerSessionInputActions,
  requestCreateFile,
  requestCreateFolder,
  requestDeleteEntries,
  requestRenameEntry,
  requestUploadFiles,
  subscribeExplorerRefresh,
  triggerBrowserDownload,
  triggerBrowserZipDownload,
  triggerUploadToDir,
} from './explorer-api'
import {
  flatTypeOf,
  formatMtime,
  formatSize,
  nextFlatSort,
  sortFlatEntries,
  type ExplorerViewMode,
  type FlatSort,
  type FlatSortKey,
} from './flat-sort'
import {
  applyReferenceDragData,
  formatAtReference,
  formatBatchReferences,
  formatRelativePath,
} from './reference-drag'
import './explorer.css'

export interface ExplorerPanelProps {
  readonly sessionId?: string
  readonly useContextMenu?: UseContextMenuLike
  readonly inputActions?: InputActionsLike
  readonly onOpenFile: (entry: ExplorerEntry) => void
}

interface ContextMenuState {
  readonly x: number
  readonly y: number
  readonly entry?: ExplorerEntry
}

function isOsFileDrag(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}

export function ExplorerGlyph({ size = 18 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 6.5C3 5.4 3.9 4.5 5 4.5H9.5L11.5 7H19C20.1 7 21 7.9 21 9V17.5C21 18.6 20.1 19.5 19 19.5H5C3.9 19.5 3 18.6 3 17.5V6.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function FolderSvg({ size }: { size: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 6.5C3 5.4 3.9 4.5 5 4.5H9.5L11.5 7H19C20.1 7 21 7.9 21 9V17.5C21 18.6 20.1 19.5 19 19.5H5C3.9 19.5 3 18.6 3 17.5V6.5Z"
        fill="#60A5FA"
        fillOpacity="0.22"
        stroke="#60A5FA"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function FileSvg({ size }: { size: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 3.5H14L18.5 8V20.5H6V3.5Z"
        stroke="#94A3B8"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M14 3.5V8H18.5" stroke="#94A3B8" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

function UpLevelSvg({ size }: { size: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 19V7M12 7L7 12M12 7L17 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function formatTypeLabel(entry: ExplorerEntry): string {
  if (entry.isDir) return t('viewTypeFolder')
  const ext = flatTypeOf(entry)
  return ext === '' ? t('viewTypeFile') : `${ext.toUpperCase()} ${t('viewTypeFile')}`
}

export function ExplorerPanel({ sessionId, useContextMenu, inputActions, onOpenFile }: ExplorerPanelProps): ReactNode {
  useEffect(() => registerSessionInputActions(sessionId, inputActions), [sessionId, inputActions])
  const nativeContextMenu = useContextMenu?.()

  const [mode, setMode] = useState<ExplorerViewMode>('list')
  const [sort, setSort] = useState<FlatSort>({ key: 'name', dir: 'asc' })
  const [includeHidden, setIncludeHidden] = useState(true)
  const [currentDir, setCurrentDir] = useState<string | undefined>(undefined)
  const [listing, setListing] = useState<ExplorerListResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [anchorPath, setAnchorPath] = useState<string | null>(null)
  const [copiedPath, setCopiedPath] = useState<string | null>(null)
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  const [expandedDirs, setExpandedDirs] = useState<Record<string, readonly ExplorerEntry[]>>({})

  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const loadAbortRef = useRef<AbortController | null>(null)
  const treeAbortRef = useRef<Map<string, AbortController>>(new Map())
  const prevSessionIdRef = useRef<string | undefined>(sessionId)
  const currentDirRef = useRef<string | undefined>(currentDir)
  currentDirRef.current = currentDir

  const abortAllTreeLoads = useCallback(() => {
    for (const ac of treeAbortRef.current.values()) ac.abort()
    treeAbortRef.current.clear()
  }, [])

  const loadDir = useCallback(
    async (targetDir?: string) => {
      loadAbortRef.current?.abort()
      const ac = new AbortController()
      loadAbortRef.current = ac
      setLoading(true)
      setError(null)
      try {
        const res = await fetchExplorerList(
          { sessionId, dir: targetDir, includeHidden, includeStat: true },
          ac.signal,
        )
        if (!ac.signal.aborted && loadAbortRef.current === ac) {
          recordSessionWorkspaceRoot(sessionId, res.root)
          setListing(res)
          setCurrentDir(res.dir)
          setSelected(new Set())
          setAnchorPath(null)
        }
      } catch (err) {
        if (!ac.signal.aborted && loadAbortRef.current === ac) {
          setError(err instanceof Error ? err.message : 'Failed to list directory')
        }
      } finally {
        if (!ac.signal.aborted && loadAbortRef.current === ac) setLoading(false)
      }
    },
    [sessionId, includeHidden],
  )

  useEffect(() => {
    const sessionChanged = prevSessionIdRef.current !== sessionId
    prevSessionIdRef.current = sessionId
    abortAllTreeLoads()
    setExpandedDirs({})
    if (sessionChanged) {
      setCurrentDir(undefined)
      void loadDir(undefined)
    } else {
      void loadDir(currentDir)
    }
    return () => {
      loadAbortRef.current?.abort()
    }
  }, [sessionId, includeHidden])

  useEffect(() => {
    return subscribeExplorerRefresh((targetSessionId) => {
      if (targetSessionId !== undefined && sessionId !== undefined && targetSessionId !== sessionId) {
        return
      }
      abortAllTreeLoads()
      setExpandedDirs({})
      void loadDir(currentDirRef.current)
    })
  }, [sessionId, loadDir, abortAllTreeLoads])

  useEffect(() => {
    if (!menu) return
    const close = (): void => setMenu(null)
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('click', close)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menu])

  useEffect(() => {
    return () => {
      loadAbortRef.current?.abort()
      abortAllTreeLoads()
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
    }
  }, [abortAllTreeLoads])

  const sortedEntries = useMemo(
    () => (listing ? sortFlatEntries(listing.entries, sort) : []),
    [listing, sort],
  )

  const flashCopied = useCallback((key: string) => {
    setCopiedPath(key)
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopiedPath(null), 1400)
  }, [])

  const copyText = useCallback(
    async (text: string, flashKey: string) => {
      try {
        await navigator.clipboard?.writeText(text)
      } catch {
        // Clipboard may be unavailable in headless or insecure context.
      }
      flashCopied(flashKey)
    },
    [flashCopied],
  )

  const copyReference = useCallback(
    async (paths: readonly string[], flashKey: string) => {
      const text =
        paths.length === 1
          ? formatAtReference(paths[0]!, listing?.root)
          : formatBatchReferences(paths, listing?.root)
      await copyText(text, flashKey)
    },
    [listing?.root, copyText],
  )

  const handleSelectRow = useCallback(
    (event: MouseEvent, entry: ExplorerEntry) => {
      if (event.shiftKey && anchorPath !== null) {
        const paths = sortedEntries.map((e) => e.path)
        const start = paths.indexOf(anchorPath)
        const end = paths.indexOf(entry.path)
        if (start >= 0 && end >= 0) {
          const [lo, hi] = start <= end ? [start, end] : [end, start]
          setSelected(new Set(paths.slice(lo, hi + 1)))
          return
        }
      }
      if (event.ctrlKey || event.metaKey) {
        setSelected((prev) => {
          const next = new Set(prev)
          if (next.has(entry.path)) next.delete(entry.path)
          else next.add(entry.path)
          return next
        })
        setAnchorPath(entry.path)
        return
      }
      setSelected(new Set([entry.path]))
      setAnchorPath(entry.path)
    },
    [anchorPath, sortedEntries],
  )

  const handleOpenEntry = useCallback(
    (entry: ExplorerEntry) => {
      if (entry.isDir) {
        void loadDir(entry.path)
      } else {
        onOpenFile(entry)
      }
    },
    [loadDir, onOpenFile],
  )

  const toggleTreeDir = useCallback(
    async (entry: ExplorerEntry) => {
      if (!entry.isDir) return
      const existingAc = treeAbortRef.current.get(entry.path)
      if (existingAc) {
        existingAc.abort()
        treeAbortRef.current.delete(entry.path)
      }
      if (expandedDirs[entry.path]) {
        setExpandedDirs((prev) => {
          const copy = { ...prev }
          delete copy[entry.path]
          return copy
        })
        return
      }
      const ac = new AbortController()
      treeAbortRef.current.set(entry.path, ac)
      try {
        const res = await fetchExplorerList(
          {
            sessionId,
            dir: entry.path,
            includeHidden,
            includeStat: true,
          },
          ac.signal,
        )
        if (!ac.signal.aborted) {
          setExpandedDirs((prev) => ({
            ...prev,
            [entry.path]: sortFlatEntries(res.entries, { key: 'name', dir: 'asc' }),
          }))
        }
      } catch (err) {
        if (!ac.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Failed to expand folder')
        }
      } finally {
        if (treeAbortRef.current.get(entry.path) === ac) {
          treeAbortRef.current.delete(entry.path)
        }
      }
    },
    [expandedDirs, sessionId, includeHidden],
  )

  const handleTreeActivate = useCallback(
    (entry: ExplorerEntry) => {
      if (entry.isDir) void toggleTreeDir(entry)
      else onOpenFile(entry)
    },
    [toggleTreeDir, onOpenFile],
  )

  const handleDragStart = useCallback(
    (event: DragEvent, entry: ExplorerEntry) => {
      const paths = selected.has(entry.path) ? Array.from(selected) : [entry.path]
      applyReferenceDragData(event.dataTransfer, paths, listing?.root)
    },
    [selected, listing?.root],
  )

  const handleNewFolder = useCallback(
    async (targetDir?: string) => {
      setMenu(null)
      const name = window.prompt(t('promptFolderName'))
      if (!name || !name.trim()) return
      try {
        await requestCreateFolder({ sessionId, dir: targetDir ?? currentDir, name: name.trim() })
        await loadDir(currentDir)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create folder')
      }
    },
    [sessionId, currentDir, loadDir],
  )

  const handleNewFile = useCallback(
    async (targetDir?: string) => {
      setMenu(null)
      const name = window.prompt(t('promptFileName'))
      if (!name || !name.trim()) return
      try {
        await requestCreateFile({ sessionId, dir: targetDir ?? currentDir, name: name.trim() })
        await loadDir(currentDir)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create file')
      }
    },
    [sessionId, currentDir, loadDir],
  )

  const handleRenameEntry = useCallback(
    async (entry: ExplorerEntry) => {
      setMenu(null)
      const next = window.prompt(t('promptRename'), entry.name)
      if (!next || !next.trim() || next.trim() === entry.name) return
      try {
        await requestRenameEntry({ sessionId, path: entry.path, newName: next.trim() })
        await loadDir(currentDir)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to rename')
      }
    },
    [sessionId, currentDir, loadDir],
  )

  const handleDeletePaths = useCallback(
    async (paths: readonly string[]) => {
      setMenu(null)
      if (paths.length === 0) return
      if (!window.confirm(t('confirmDelete'))) return
      try {
        await requestDeleteEntries({ sessionId, paths })
        await loadDir(currentDir)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to delete')
      }
    },
    [sessionId, currentDir, loadDir],
  )

  const handleUploadInput = useCallback(
    async (files: readonly File[] | FileList | null, targetDir?: string) => {
      if (!files || files.length === 0) return
      try {
        const payload = await encodeBrowserFilesForUpload(files)
        await requestUploadFiles({ sessionId, dir: targetDir ?? currentDir, files: payload })
        await loadDir(currentDir)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Upload failed')
      }
    },
    [sessionId, currentDir, loadDir],
  )

  const handleOsFileDragOver = useCallback((event: DragEvent) => {
    if (!isOsFileDrag(event)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
  }, [])

  const handleOsFileDrop = useCallback(
    (event: DragEvent, targetDir?: string) => {
      if (!isOsFileDrag(event)) return
      event.preventDefault()
      event.stopPropagation()
      const dropped = event.dataTransfer?.files
      if (dropped && dropped.length > 0) {
        void handleUploadInput(Array.from(dropped), targetDir)
      }
    },
    [handleUploadInput],
  )

  const openBlankMenu = useCallback((event: MouseEvent) => {
    event.preventDefault()
    setMenu({ x: event.clientX, y: event.clientY })
  }, [])

  const openFallbackEntryMenu = useCallback((event: MouseEvent, entry: ExplorerEntry) => {
    event.preventDefault()
    event.stopPropagation()
    setMenu({ x: event.clientX, y: event.clientY, entry })
  }, [])

  const entryContextTriggerProps = useCallback(
    (
      entry: ExplorerEntry,
      onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => void,
    ): ContextMenuTriggerPropsLike => {
      if (nativeContextMenu?.getTriggerProps && sessionId) {
        return nativeContextMenu.getTriggerProps(
          {
            kind: entry.isDir ? 'directory' : 'file',
            value: { sessionId, path: entry.path },
          },
          {
            onContextMenu: (e) => {
              e.stopPropagation()
              setMenu(null)
            },
            onKeyDown,
          },
        )
      }
      return {
        onContextMenu: (e) => openFallbackEntryMenu(e, entry),
        onKeyDown,
        tabIndex: 0,
      }
    },
    [nativeContextMenu, sessionId, openFallbackEntryMenu],
  )

  const renderTreeNodes = (entries: readonly ExplorerEntry[], depth: number): ReactNode =>
    entries.map((entry) => {
      const children = entry.isDir ? expandedDirs[entry.path] : undefined
      const triggerProps = entryContextTriggerProps(entry, (e) => {
        if (e.key === 'Enter') handleTreeActivate(entry)
      })
      return (
        <div key={entry.path}>
          <div
            className="dsh-sp-exp-tree-row"
            style={{ paddingLeft: 8 + depth * 16 }}
            data-exp-row={entry.path}
            data-selected={selected.has(entry.path) ? 'true' : undefined}
            data-hidden={entry.hidden ? 'true' : undefined}
            draggable
            {...triggerProps}
            onClick={(e) => handleSelectRow(e, entry)}
            onDoubleClick={() => handleTreeActivate(entry)}
            onDragStart={(e) => handleDragStart(e, entry)}
            onDragOver={entry.isDir ? handleOsFileDragOver : undefined}
            onDrop={entry.isDir ? (e) => handleOsFileDrop(e, entry.path) : undefined}
          >
            <span
              className="dsh-sp-exp-tree-twisty"
              style={{
                width: 12,
                textAlign: 'center',
                opacity: 0.7,
                cursor: entry.isDir ? 'pointer' : undefined,
              }}
              onClick={
                entry.isDir
                  ? (e) => {
                      e.stopPropagation()
                      void toggleTreeDir(entry)
                    }
                  : undefined
              }
            >
              {entry.isDir ? (children ? '▾' : '▸') : ''}
            </span>
            {entry.isDir ? <FolderSvg size={15} /> : <FileSvg size={15} />}
            <span className="dsh-sp-exp-cell" style={{ flex: 1 }}>{entry.name}</span>
            <button
              type="button"
              className="dsh-sp-exp-ref-btn"
              title={t('referenceFile')}
              onClick={(e) => {
                e.stopPropagation()
                void copyReference([entry.path], entry.path)
              }}
            >
              {copiedPath === entry.path ? '✓' : '@'}
            </button>
          </div>
          {children && renderTreeNodes(children, depth + 1)}
        </div>
      )
    })

  const columns: readonly { key: FlatSortKey; label: string }[] = [
    { key: 'name', label: t('viewColName') },
    { key: 'type', label: t('viewColType') },
    { key: 'size', label: t('viewColSize') },
    { key: 'mtime', label: t('viewColMtime') },
  ]

  return (
    <section className="dsh-sp-exp-root" data-dsh-sp-explorer="true">
      <div className="dsh-sp-exp-toolbar" role="toolbar" aria-label={t('explorer')}>
        <div className="dsh-sp-exp-group">
          <button
            type="button"
            className="dsh-sp-exp-btn"
            data-view-mode="tree"
            data-active={mode === 'tree' ? 'true' : undefined}
            onClick={() => setMode('tree')}
          >
            {t('viewTree')}
          </button>
          <button
            type="button"
            className="dsh-sp-exp-btn"
            data-view-mode="list"
            data-active={mode === 'list' ? 'true' : undefined}
            onClick={() => setMode('list')}
          >
            {t('viewList')}
          </button>
          <button
            type="button"
            className="dsh-sp-exp-btn"
            data-view-mode="icons"
            data-active={mode === 'icons' ? 'true' : undefined}
            onClick={() => setMode('icons')}
          >
            {t('viewIcons')}
          </button>
        </div>

        <div className="dsh-sp-exp-group">
          <button
            type="button"
            className="dsh-sp-exp-btn"
            data-active={includeHidden ? 'true' : undefined}
            onClick={() => setIncludeHidden((v) => !v)}
          >
            {t('showHidden')}
          </button>
          <button
            type="button"
            className="dsh-sp-exp-btn"
            onClick={() => void loadDir(currentDir)}
          >
            {t('refresh')}
          </button>
        </div>
      </div>

      <div className="dsh-sp-exp-pathbar" title={listing?.dir ?? ''}>
        <span>{listing?.dir ?? t('loading')}</span>
      </div>

      <div
        className="dsh-sp-exp-body"
        data-dsh-sp-explorer-surface=""
        onClick={(e) => {
          if (e.target === e.currentTarget) setSelected(new Set())
        }}
        onContextMenu={(e) => {
          if ((e.target as Element).closest('[data-exp-row]') === null) openBlankMenu(e)
        }}
        onDragOver={handleOsFileDragOver}
        onDrop={(e) => handleOsFileDrop(e, currentDir)}
      >
        {loading && <div className="dsh-sp-exp-empty">{t('loading')}</div>}
        {!loading && error && <div className="dsh-sp-exp-error" role="alert">{error}</div>}
        {!loading && !error && sortedEntries.length === 0 && !listing?.parent && (
          <div className="dsh-sp-exp-empty">{t('viewEmpty')}</div>
        )}

        {!loading && !error && mode === 'tree' && (
          <div className="dsh-sp-exp-tree">{renderTreeNodes(sortedEntries, 0)}</div>
        )}

        {!loading && !error && mode === 'list' && (
          <>
            <div className="dsh-sp-exp-head" role="row">
              {columns.map((col) => (
                <div
                  key={col.key}
                  role="columnheader"
                  aria-sort={
                    sort.key === col.key
                      ? sort.dir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    className="dsh-sp-exp-head-btn"
                    data-sort-col={col.key}
                    onClick={() => setSort((prev) => nextFlatSort(prev, col.key))}
                  >
                    <span>{col.label}</span>
                    {sort.key === col.key && <span>{sort.dir === 'asc' ? '↑' : '↓'}</span>}
                  </button>
                </div>
              ))}
              <span aria-hidden="true" />
            </div>

            {listing?.parent && (
              <div
                className="dsh-sp-exp-row"
                data-exp-up=""
                role="button"
                tabIndex={0}
                onClick={() => void loadDir(listing.parent!)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void loadDir(listing.parent!)
                }}
              >
                <span className="dsh-sp-exp-name">
                  <UpLevelSvg size={15} />
                  <span className="dsh-sp-exp-cell">{t('viewUp')}</span>
                </span>
                <span className="dsh-sp-exp-cell" />
                <span className="dsh-sp-exp-cell" />
                <span className="dsh-sp-exp-cell" />
                <span />
              </div>
            )}

            {sortedEntries.map((entry) => {
              const triggerProps = entryContextTriggerProps(entry, (e) => {
                if (e.key === 'Enter') handleOpenEntry(entry)
              })
              return (
                <div
                  key={entry.path}
                  className="dsh-sp-exp-row"
                  data-exp-row={entry.path}
                  data-selected={selected.has(entry.path) ? 'true' : undefined}
                  data-hidden={entry.hidden ? 'true' : undefined}
                  role="row"
                  draggable
                  title={entry.broken ? `${entry.path} — ${t('brokenSymlink')}` : entry.path}
                  {...triggerProps}
                  onClick={(e) => handleSelectRow(e, entry)}
                  onDoubleClick={() => handleOpenEntry(entry)}
                  onDragStart={(e) => handleDragStart(e, entry)}
                  onDragOver={entry.isDir ? handleOsFileDragOver : undefined}
                  onDrop={entry.isDir ? (e) => handleOsFileDrop(e, entry.path) : undefined}
                >
                  <span className="dsh-sp-exp-name">
                    {entry.isDir ? <FolderSvg size={15} /> : <FileSvg size={15} />}
                    <span className="dsh-sp-exp-cell">{entry.name}</span>
                  </span>
                  <span className="dsh-sp-exp-cell">{formatTypeLabel(entry)}</span>
                  <span className="dsh-sp-exp-cell">{entry.isDir ? '' : formatSize(entry.size)}</span>
                  <span className="dsh-sp-exp-cell">{formatMtime(entry.mtimeMs)}</span>
                  <button
                    type="button"
                    className="dsh-sp-exp-ref-btn"
                    title={t('referenceFile')}
                    onClick={(e) => {
                      e.stopPropagation()
                      void copyReference([entry.path], entry.path)
                    }}
                  >
                    {copiedPath === entry.path ? '✓' : '@'}
                  </button>
                </div>
              )
            })}
          </>
        )}

        {!loading && !error && mode === 'icons' && (
          <div className="dsh-sp-exp-grid" role="listbox" aria-label={t('viewIcons')}>
            {listing?.parent && (
              <div
                className="dsh-sp-exp-tile"
                data-exp-up=""
                role="button"
                tabIndex={0}
                onClick={() => void loadDir(listing.parent!)}
              >
                <UpLevelSvg size={34} />
                <span className="dsh-sp-exp-tile-name">{t('viewUp')}</span>
              </div>
            )}
            {sortedEntries.map((entry) => {
              const triggerProps = entryContextTriggerProps(entry, (e) => {
                if (e.key === 'Enter') handleOpenEntry(entry)
              })
              return (
                <div
                  key={entry.path}
                  className="dsh-sp-exp-tile"
                  data-exp-row={entry.path}
                  data-selected={selected.has(entry.path) ? 'true' : undefined}
                  data-hidden={entry.hidden ? 'true' : undefined}
                  role="option"
                  aria-selected={selected.has(entry.path)}
                  draggable
                  {...triggerProps}
                  onClick={(e) => handleSelectRow(e, entry)}
                  onDoubleClick={() => handleOpenEntry(entry)}
                  onDragStart={(e) => handleDragStart(e, entry)}
                  onDragOver={entry.isDir ? handleOsFileDragOver : undefined}
                  onDrop={entry.isDir ? (e) => handleOsFileDrop(e, entry.path) : undefined}
                >
                  {entry.isDir ? <FolderSvg size={36} /> : <FileSvg size={36} />}
                  <span className="dsh-sp-exp-tile-name">{entry.name}</span>
                  <button
                    type="button"
                    className="dsh-sp-exp-ref-btn"
                    title={t('referenceFile')}
                    onClick={(e) => {
                      e.stopPropagation()
                      void copyReference([entry.path], entry.path)
                    }}
                  >
                    {copiedPath === entry.path ? '✓' : '@'}
                  </button>
                </div>
              )
            })}
          </div>
        )}

        {listing?.truncated && <div className="dsh-sp-exp-empty">{t('filesTruncated')}</div>}
      </div>

      {selected.size > 0 && (
        <div className="dsh-sp-exp-footer" data-dsh-sp-batch-footer="">
          <span>
            {selected.size} {t('selectedCount')}
          </span>
          <div className="dsh-sp-exp-group">
            <button
              type="button"
              className="dsh-sp-exp-btn"
              onClick={() => void copyReference(Array.from(selected), '__batch__')}
            >
              {copiedPath === '__batch__' ? t('copied') : t('copyRefs')}
            </button>
            <button
              type="button"
              className="dsh-sp-exp-btn"
              onClick={() => void handleDeletePaths(Array.from(selected))}
            >
              {t('deleteEntry')}
            </button>
            <button
              type="button"
              className="dsh-sp-exp-btn"
              onClick={() => setSelected(new Set())}
            >
              {t('clearSelection')}
            </button>
          </div>
        </div>
      )}

      {menu && (
        <div
          className="dsh-sp-exp-menu"
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {menu.entry ? (
            <>
              <button
                type="button"
                role="menuitem"
                className="dsh-sp-exp-menu-item"
                onClick={() => {
                  const target = menu.entry!
                  setMenu(null)
                  if (mode === 'tree') handleTreeActivate(target)
                  else handleOpenEntry(target)
                }}
              >
                {t('open')}
              </button>
              {menu.entry.isDir && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="dsh-sp-exp-menu-item"
                    onClick={() => {
                      const target = menu.entry!
                      setMenu(null)
                      triggerUploadToDir(sessionId, target.path)
                    }}
                  >
                    {t('uploadHere')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="dsh-sp-exp-menu-item"
                    onClick={() => void handleNewFolder(menu.entry!.path)}
                  >
                    {t('newFolder')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="dsh-sp-exp-menu-item"
                    onClick={() => void handleNewFile(menu.entry!.path)}
                  >
                    {t('newFile')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="dsh-sp-exp-menu-item"
                    onClick={() => {
                      const target = menu.entry!
                      setMenu(null)
                      triggerBrowserZipDownload(sessionId, target.path)
                    }}
                  >
                    {t('compressAndDownload')}
                  </button>
                </>
              )}
              <button
                type="button"
                role="menuitem"
                className="dsh-sp-exp-menu-item"
                onClick={() => {
                  const target = menu.entry!
                  setMenu(null)
                  const atRef = formatAtReference(target.path, listing?.root)
                  if (!insertReferenceToChat(sessionId, atRef)) {
                    void copyReference([target.path], target.path)
                  }
                }}
              >
                {t('addToChat')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="dsh-sp-exp-menu-item"
                onClick={() => {
                  const target = menu.entry!
                  setMenu(null)
                  void copyText(formatRelativePath(target.path, listing?.root), target.path)
                }}
              >
                {t('copyRelativePath')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="dsh-sp-exp-menu-item"
                onClick={() => {
                  const target = menu.entry!
                  setMenu(null)
                  void copyText(target.path, target.path)
                }}
              >
                {t('copyAbsolutePath')}
              </button>
              {!menu.entry.isDir && (
                <button
                  type="button"
                  role="menuitem"
                  className="dsh-sp-exp-menu-item"
                  onClick={() => {
                    const target = menu.entry!
                    setMenu(null)
                    triggerBrowserDownload(sessionId, target.path)
                  }}
                >
                  {t('download')}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="dsh-sp-exp-menu-item"
                onClick={() => void handleRenameEntry(menu.entry!)}
              >
                {t('renameEntry')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="dsh-sp-exp-menu-item"
                onClick={() => void handleDeletePaths([menu.entry!.path])}
              >
                {t('deleteEntry')}
              </button>
            </>
          ) : (
            <>
              <button type="button" role="menuitem" className="dsh-sp-exp-menu-item" onClick={() => void handleNewFolder()}>
                {t('newFolder')}
              </button>
              <button type="button" role="menuitem" className="dsh-sp-exp-menu-item" onClick={() => void handleNewFile()}>
                {t('newFile')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="dsh-sp-exp-menu-item"
                onClick={() => {
                  setMenu(null)
                  fileInputRef.current?.click()
                }}
              >
                {t('uploadFiles')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="dsh-sp-exp-menu-item"
                onClick={() => {
                  setMenu(null)
                  folderInputRef.current?.click()
                }}
              >
                {t('uploadFolder')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="dsh-sp-exp-menu-item"
                onClick={() => {
                  setMenu(null)
                  void loadDir(currentDir)
                }}
              >
                {t('refresh')}
              </button>
            </>
          )}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const snapshot = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ''
          void handleUploadInput(snapshot)
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '' } as Record<string, string>)}
        style={{ display: 'none' }}
        onChange={(e) => {
          const snapshot = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ''
          void handleUploadInput(snapshot)
        }}
      />
    </section>
  )
}
