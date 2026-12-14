import { EXPLORER_TAB_ID, EXPLORER_TAB_KIND, NATIVE_FILES_KIND } from '../../../shared/constants'
import type { ExplorerEntry } from '../../../shared/types'
import { ExplorerGlyph, ExplorerPanel } from '../../features/explorer/ExplorerPanel'
import {
  getRecordedWorkspaceRoot,
  notifyExplorerRefresh,
  requestCreateFile,
  requestCreateFolder,
  requestDeleteEntries,
  requestRenameEntry,
} from '../../features/explorer/explorer-api'
import { formatAtReference, formatRelativePath } from '../../features/explorer/reference-drag'
import {
  getBetterSidebar,
  getContextMenus,
  getSidebarRightTabs,
  getSlots,
  type ClientContextLike,
  type ContextMenusServiceLike,
  type SidebarRightTabInfoLike,
  type SidebarRightTabRegistryLike,
  type SlotsServiceLike,
  type UseContextMenuLike,
} from '../../runtime/client-types'
import { t } from '../../runtime/locales'

function registerSlotSafe(
  slots: SlotsServiceLike,
  name: string,
  register: () => () => void,
): () => void {
  if (typeof slots.inject === 'function') {
    return slots.inject(name, register)
  }
  return register()
}

function baseNameOf(filePath: string): string {
  const cleaned = filePath.replace(/[/\\]+$/, '')
  const idx = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'))
  return idx >= 0 ? cleaned.slice(idx + 1) : cleaned
}

async function copyTextSafe(text: string): Promise<void> {
  try {
    await navigator.clipboard?.writeText(text)
  } catch {
    // Ignore clipboard unavailability in restricted contexts.
  }
}

function openExplorerEntry(
  ctx: ClientContextLike,
  sessionId: string | undefined,
  entry: ExplorerEntry,
  tabInfo?: SidebarRightTabInfoLike,
): void {
  const betterSidebar = getBetterSidebar(ctx)
  if (betterSidebar?.openTab) {
    betterSidebar.openTab(
      { type: 'editor', path: entry.path, title: entry.name },
      sessionId ? { sessionId } : undefined,
    )
    return
  }
  if (tabInfo?.tab.actions.openResource && sessionId) {
    const normalized = entry.path.replace(/^\/+/, '')
    tabInfo.tab.actions.openResource(
      `dsh-resource://file/session/${encodeURIComponent(sessionId)}/${normalized}`,
    )
  }
}

function mountExplorerContextMenus(menus: ContextMenusServiceLike): () => void {
  const disposers: Array<() => void> = []

  try {
    disposers.push(
      menus.register({
        id: 'sidebar-plus:file-actions',
        target: 'file',
        order: 50,
        resolve: ({ sessionId, path }) => {
          const root = getRecordedWorkspaceRoot(sessionId)
          return [
            {
              id: 'copy-at-ref',
              label: t('referenceFile'),
              separatorBefore: true,
              run: () => copyTextSafe(formatAtReference(path, root)),
            },
            {
              id: 'copy-rel-path',
              label: t('copyRelativePath'),
              run: () => copyTextSafe(formatRelativePath(path, root)),
            },

            {
              id: 'rename',
              label: t('renameEntry'),
              separatorBefore: true,
              run: async () => {
                const next = window.prompt(t('promptRename'), baseNameOf(path))
                if (!next || !next.trim() || next.trim() === baseNameOf(path)) return
                await requestRenameEntry({ sessionId, path, newName: next.trim() })
                notifyExplorerRefresh(sessionId)
              },
            },
            {
              id: 'delete',
              label: t('deleteEntry'),
              danger: true,
              run: async () => {
                if (!window.confirm(t('confirmDelete'))) return
                await requestDeleteEntries({ sessionId, paths: [path] })
                notifyExplorerRefresh(sessionId)
              },
            },
          ]
        },
      }),
    )

    disposers.push(
      menus.register({
        id: 'sidebar-plus:dir-actions',
        target: 'directory',
        order: 50,
        resolve: ({ sessionId, path }) => {
          const root = getRecordedWorkspaceRoot(sessionId)
          return [
            {
              id: 'new-file',
              label: t('newFile'),
              separatorBefore: true,
              run: async () => {
                const name = window.prompt(t('promptFileName'))
                if (!name || !name.trim()) return
                await requestCreateFile({ sessionId, dir: path, name: name.trim() })
                notifyExplorerRefresh(sessionId)
              },
            },
            {
              id: 'new-folder',
              label: t('newFolder'),
              run: async () => {
                const name = window.prompt(t('promptFolderName'))
                if (!name || !name.trim()) return
                await requestCreateFolder({ sessionId, dir: path, name: name.trim() })
                notifyExplorerRefresh(sessionId)
              },
            },
            {
              id: 'copy-at-ref',
              label: t('referenceFile'),
              separatorBefore: true,
              run: () => copyTextSafe(formatAtReference(path, root)),
            },
            {
              id: 'copy-rel-path',
              label: t('copyRelativePath'),
              run: () => copyTextSafe(formatRelativePath(path, root)),
            },

            {
              id: 'rename',
              label: t('renameEntry'),
              separatorBefore: true,
              run: async () => {
                const next = window.prompt(t('promptRename'), baseNameOf(path))
                if (!next || !next.trim() || next.trim() === baseNameOf(path)) return
                await requestRenameEntry({ sessionId, path, newName: next.trim() })
                notifyExplorerRefresh(sessionId)
              },
            },
            {
              id: 'delete',
              label: t('deleteEntry'),
              danger: true,
              run: async () => {
                if (!window.confirm(t('confirmDelete'))) return
                await requestDeleteEntries({ sessionId, paths: [path] })
                notifyExplorerRefresh(sessionId)
              },
            },
          ]
        },
      }),
    )
  } catch {
    while (disposers.length > 0) disposers.pop()?.()
  }

  return () => {
    while (disposers.length > 0) {
      try {
        disposers.pop()?.()
      } catch {
        // Ignore teardown errors.
      }
    }
  }
}

function hasForeignFilesExtension(tabRegistry: SidebarRightTabRegistryLike): boolean {
  if (typeof tabRegistry.entries !== 'function') return false
  try {
    return tabRegistry
      .entries()
      .some(
        (entry) =>
          entry.kind === NATIVE_FILES_KIND &&
          entry.priority === 'extension' &&
          entry.id !== EXPLORER_TAB_ID,
      )
  } catch {
    return false
  }
}

function registerExplorerTabKind(
  tabRegistry: SidebarRightTabRegistryLike,
  kind: string,
): () => void {
  const isTakeover = kind === NATIVE_FILES_KIND
  return tabRegistry.register({
    id: EXPLORER_TAB_ID,
    kind,
    multiple: false,
    keepMounted: true,
    priority: 'extension',
    title: () => (isTakeover ? t('filesTab') : t('explorer')),
    guide: [
      {
        id: isTakeover ? 'files' : 'explorer',
        order: isTakeover ? 10 : 25,
        ...(isTakeover ? { commandId: 'workspace.files' } : {}),
        title: () => (isTakeover ? t('filesTab') : t('explorer')),
        description: () => t('explorerDesc'),
        icon: ({ size }) => <ExplorerGlyph size={size} />,
      },
    ],
  })
}

export function mountExplorerTab(ctx: ClientContextLike): (() => void) | null {
  const disposers: Array<() => void> = []
  const tabRegistry = getSidebarRightTabs(ctx)
  const slots = getSlots(ctx)

  if (!tabRegistry || !slots) return null

  const tabState: { dispose: (() => void) | null; kind: string | null; syncing: boolean } = {
    dispose: null,
    kind: null,
    syncing: false,
  }

  const registerBestKind = (): boolean => {
    if (tabState.syncing) return true
    tabState.syncing = true
    try {
      const wantTakeover = !hasForeignFilesExtension(tabRegistry)
      const desiredKind = wantTakeover ? NATIVE_FILES_KIND : EXPLORER_TAB_KIND
      if (tabState.kind === desiredKind && tabState.dispose !== null) return true

      tabState.dispose?.()
      tabState.dispose = null
      tabState.kind = null

      try {
        tabState.dispose = registerExplorerTabKind(tabRegistry, desiredKind)
        tabState.kind = desiredKind
        return true
      } catch {
        if (desiredKind === NATIVE_FILES_KIND) {
          tabState.dispose = registerExplorerTabKind(tabRegistry, EXPLORER_TAB_KIND)
          tabState.kind = EXPLORER_TAB_KIND
          return true
        }
        return false
      }
    } finally {
      tabState.syncing = false
    }
  }

  try {
    if (!registerBestKind()) return null

    if (typeof tabRegistry.subscribe === 'function') {
      disposers.push(
        tabRegistry.subscribe(() => {
          if (tabState.syncing) return
          if (tabState.kind === EXPLORER_TAB_KIND && !hasForeignFilesExtension(tabRegistry)) {
            registerBestKind()
          }
        }),
      )
    }

    disposers.push(
      registerSlotSafe(slots, 'sidebar.right.pane.tab', () =>
        slots.register(
          {
            name: 'sidebar.right.pane.tab',
            key: EXPLORER_TAB_ID,
            inject: (sessionId: string) => ({ sessionId }),
          },
          (props: {
            sessionId?: string
            useTabInfo?: () => SidebarRightTabInfoLike
            useContextMenu?: UseContextMenuLike
          }) => {
            const tabInfo = props.useTabInfo?.()
            return (
              <ExplorerPanel
                sessionId={props.sessionId}
                useContextMenu={props.useContextMenu}
                onOpenFile={(entry) => openExplorerEntry(ctx, props.sessionId, entry, tabInfo)}
              />
            )
          },
        ),
      ),
    )

    if (typeof ctx.inject === 'function') {
      const menuScope = ctx.inject(['contextMenus'], (scopedCtx) => {
        const menus = getContextMenus(scopedCtx)
        if (!menus) return
        const unreg = mountExplorerContextMenus(menus)
        scopedCtx.effect?.(() => unreg, 'dsh-sidebar-plus: explorer context menus')
      })
      if (menuScope?.dispose) disposers.push(() => menuScope.dispose?.())
    } else {
      const menus = getContextMenus(ctx)
      if (menus) disposers.push(mountExplorerContextMenus(menus))
    }
  } catch {
    tabState.dispose?.()
    while (disposers.length > 0) disposers.pop()?.()
    return null
  }

  return () => {
    tabState.dispose?.()
    tabState.dispose = null
    tabState.kind = null
    while (disposers.length > 0) {
      try {
        disposers.pop()?.()
      } catch {
        // Ignore teardown errors.
      }
    }
  }
}
