import type { ReactNode } from 'react'
import { EXPLORER_TAB_ID, EXPLORER_TAB_KIND, NATIVE_FILES_KIND } from '../../../shared/constants'
import type { ExplorerEntry } from '../../../shared/types'
import { ExplorerPanel } from '../../features/explorer/ExplorerPanel'
import {
  fetchOpenInAppList,
  formatOpenInAppLabel,
  getRecordedWorkspaceRoot,
  insertReferenceToChat,
  launchOpenInApp,
  notifyExplorerRefresh,
  requestCreateFile,
  requestCreateFolder,
  requestDeleteEntries,
  requestRenameEntry,
  triggerBrowserZipDownload,
  triggerUploadToDir,
} from '../../features/explorer/explorer-api'
import { formatAtReference, formatRelativePath } from '../../features/explorer/reference-drag'
import {
  getBetterSidebar,
  getContextMenus,
  getSidebarRightTabs,
  getSlots,
  type ClientContextLike,
  type ContextMenuActionLike,
  type ContextMenuIconLike,
  type ContextMenusServiceLike,
  type InputActionsLike,
  type SidebarRightTabInfoLike,
  type SidebarRightTabRegistryLike,
  type SidebarRightTabSlotRecordLike,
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

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function FilesGuideGlyph({ size = 22, className }: { size?: number; className?: string }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M3 6.75C3 5.78 3.78 5 4.75 5H9.4C9.88 5 10.33 5.22 10.63 5.6L11.8 7.05C12.04 7.34 12.4 7.5 12.77 7.5H19.25C20.22 7.5 21 8.28 21 9.25V17.25C21 18.22 20.22 19 19.25 19H4.75C3.78 19 3 18.22 3 17.25V6.75Z"
        fill="#F59E0B"
        fillOpacity="0.9"
      />
      <path
        d="M3 9.75C3 9.06 3.56 8.5 4.25 8.5H19.75C20.44 8.5 21 9.06 21 9.75V17.25C21 18.22 20.22 19 19.25 19H4.75C3.78 19 3 18.22 3 17.25V9.75Z"
        fill="#FBBF24"
      />
    </svg>
  )
}

function MenuIconOpenInApp(): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M9.5 2.5H13.5V6.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13.5 2.5L7.5 8.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <path
        d="M12 9.5V12.25C12 12.94 11.44 13.5 10.75 13.5H3.75C3.06 13.5 2.5 12.94 2.5 12.25V5.25C2.5 4.56 3.06 4 3.75 4H6.5"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function MenuIconAppSrc({ icon }: { icon?: ContextMenuIconLike }): ReactNode {
  if (icon?.src) {
    return (
      <img
        src={icon.src}
        width={14}
        height={14}
        alt=""
        aria-hidden="true"
        style={{ width: 14, height: 14, objectFit: 'contain', borderRadius: 2, display: 'block' }}
      />
    )
  }
  return <MenuIconOpenInApp />
}

function MenuIconUpload(): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 10.5V2.75" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M5 5.5L8 2.5L11 5.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
      <path
        d="M2.5 10.5V12C2.5 12.83 3.17 13.5 4 13.5H12C12.83 13.5 13.5 12.83 13.5 12V10.5"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  )
}

function MenuIconNewFolder(): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3.25V12.75M3.25 8H12.75" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

function MenuIconNewFile(): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M4 2.5H9.25L12.5 5.75V13.5H4V2.5Z"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <path d="M9 2.5V6H12.5" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
      <path d="M8.25 8.25V11.25M6.75 9.75H9.75" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

function MenuIconArchive(): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.5" y="3" width="11" height="2.75" rx="0.8" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M3.5 5.75V12.25C3.5 12.8 3.95 13.25 4.5 13.25H11.5C12.05 13.25 12.5 12.8 12.5 12.25V5.75"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path d="M6.5 8.75H9.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  )
}

function MenuIconAddToChat(): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 12.75V3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M4.5 6.75L8 3.25L11.5 6.75" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function MenuIconCopy(): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.25" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M10.5 5.5V4C10.5 3.45 10.05 3 9.5 3H4C3.45 3 3 3.45 3 4V9.5C3 10.05 3.45 10.5 4 10.5H5.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  )
}

function MenuIconRename(): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M9.5 3H4C3.45 3 3 3.45 3 4V12C3 12.55 3.45 13 4 13H12C12.55 13 13 12.55 13 12V6.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <path
        d="M11.75 2.75L13.25 4.25L8 9.5L6.25 9.75L6.5 8L11.75 2.75Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function MenuIconDelete(): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.75 4.5H13.25" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M6 4.5V3.25C6 2.84 6.34 2.5 6.75 2.5H9.25C9.66 2.5 10 2.84 10 3.25V4.5" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M4.25 4.5L4.85 12.5C4.9 13.06 5.36 13.5 5.92 13.5H10.08C10.64 13.5 11.1 13.06 11.15 12.5L11.75 4.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M6.75 7.25V11M9.25 7.25V11" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  )
}

const CONTEXT_MENU_ICONS = {
  'sidebar-plus.open-in-app': MenuIconOpenInApp,
  'sidebar-plus.app-icon': MenuIconAppSrc,
  'sidebar-plus.upload': MenuIconUpload,
  'sidebar-plus.new-folder': MenuIconNewFolder,
  'sidebar-plus.new-file': MenuIconNewFile,
  'sidebar-plus.archive': MenuIconArchive,
  'sidebar-plus.add-to-chat': MenuIconAddToChat,
  'sidebar-plus.copy': MenuIconCopy,
  'sidebar-plus.copy-abs': MenuIconCopy,
  'sidebar-plus.rename': MenuIconRename,
  'sidebar-plus.delete': MenuIconDelete,
} as const

function registerContextMenuIcons(slots: SlotsServiceLike): () => void {
  const disposers: Array<() => void> = []
  for (const [key, IconComponent] of Object.entries(CONTEXT_MENU_ICONS)) {
    try {
      disposers.push(
        registerSlotSafe(slots, 'contextMenu.icon', () =>
          slots.register({ name: 'contextMenu.icon', key }, IconComponent),
        ),
      )
    } catch {
      // Ignore duplicate icon registration if already mounted.
    }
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

async function buildOpenInAppAction(
  targetPath: string,
  signal: AbortSignal,
): Promise<ContextMenuActionLike | null> {
  const apps = await fetchOpenInAppList(signal)
  if (signal.aborted || apps.length === 0) return null
  return {
    id: 'open-in-app',
    label: t('openInApp'),
    icon: { key: 'sidebar-plus.open-in-app' },
    children: apps.map((appId) => ({
      id: `app-${appId}`,
      label: formatOpenInAppLabel(appId),
      icon: { key: 'sidebar-plus.app-icon', src: `/open-in-app/icon/${encodeURIComponent(appId)}` },
      run: () => launchOpenInApp(appId, targetPath),
    })),
  }
}

function mountExplorerContextMenus(menus: ContextMenusServiceLike): () => void {
  const disposers: Array<() => void> = []

  const runAddToChat = async (sessionId: string, path: string): Promise<void> => {
    const root = getRecordedWorkspaceRoot(sessionId)
    const atRef = formatAtReference(path, root)
    if (insertReferenceToChat(sessionId, atRef)) {
      menus.notify?.(t('addedToChat'), true)
      return
    }
    const ok = await copyTextSafe(atRef)
    if (ok) menus.notify?.(t('copied'), true)
  }

  const runCopy = async (text: string): Promise<void> => {
    const ok = await copyTextSafe(text)
    if (ok) menus.notify?.(t('copied'), true)
  }

  try {
    disposers.push(
      menus.register({
        id: 'sidebar-plus:file-actions',
        target: 'file',
        order: 50,
        resolve: async ({ sessionId, path }, signal) => {
          const root = getRecordedWorkspaceRoot(sessionId)
          const openInApp = await buildOpenInAppAction(path, signal)
          const items: ContextMenuActionLike[] = []
          if (openInApp) items.push(openInApp)
          items.push(
            {
              id: 'add-to-chat',
              label: t('addToChat'),
              icon: { key: 'sidebar-plus.add-to-chat' },
              run: () => runAddToChat(sessionId, path),
            },
            {
              id: 'copy-rel-path',
              label: t('copyRelativePath'),
              icon: { key: 'sidebar-plus.copy' },
              run: () => runCopy(formatRelativePath(path, root)),
            },
            {
              id: 'copy-abs-path',
              label: t('copyAbsolutePath'),
              icon: { key: 'sidebar-plus.copy-abs' },
              run: () => runCopy(path),
            },
            {
              id: 'rename',
              label: t('renameEntry'),
              icon: { key: 'sidebar-plus.rename' },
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
              icon: { key: 'sidebar-plus.delete' },
              danger: true,
              run: async () => {
                if (!window.confirm(t('confirmDelete'))) return
                await requestDeleteEntries({ sessionId, paths: [path] })
                notifyExplorerRefresh(sessionId)
              },
            },
          )
          return items
        },
      }),
    )

    disposers.push(
      menus.register({
        id: 'sidebar-plus:dir-actions',
        target: 'directory',
        order: 50,
        resolve: async ({ sessionId, path }, signal) => {
          const root = getRecordedWorkspaceRoot(sessionId)
          const openInApp = await buildOpenInAppAction(path, signal)
          const items: ContextMenuActionLike[] = []
          if (openInApp) items.push(openInApp)
          items.push(
            {
              id: 'upload-here',
              label: t('uploadHere'),
              icon: { key: 'sidebar-plus.upload' },
              run: () => {
                triggerUploadToDir(sessionId, path, () => {
                  menus.notify?.(t('uploadedSuccess'), true)
                })
              },
            },
            {
              id: 'new-folder',
              label: t('newFolder'),
              icon: { key: 'sidebar-plus.new-folder' },
              run: async () => {
                const name = window.prompt(t('promptFolderName'))
                if (!name || !name.trim()) return
                await requestCreateFolder({ sessionId, dir: path, name: name.trim() })
                notifyExplorerRefresh(sessionId)
              },
            },
            {
              id: 'new-file',
              label: t('newFile'),
              icon: { key: 'sidebar-plus.new-file' },
              run: async () => {
                const name = window.prompt(t('promptFileName'))
                if (!name || !name.trim()) return
                await requestCreateFile({ sessionId, dir: path, name: name.trim() })
                notifyExplorerRefresh(sessionId)
              },
            },
            {
              id: 'download-zip',
              label: t('compressAndDownload'),
              icon: { key: 'sidebar-plus.archive' },
              run: () => {
                triggerBrowserZipDownload(sessionId, path)
              },
            },
            {
              id: 'add-to-chat',
              label: t('addToChat'),
              icon: { key: 'sidebar-plus.add-to-chat' },
              run: () => runAddToChat(sessionId, path),
            },
            {
              id: 'copy-rel-path',
              label: t('copyRelativePath'),
              icon: { key: 'sidebar-plus.copy' },
              run: () => runCopy(formatRelativePath(path, root)),
            },
            {
              id: 'copy-abs-path',
              label: t('copyAbsolutePath'),
              icon: { key: 'sidebar-plus.copy-abs' },
              run: () => runCopy(path),
            },
            {
              id: 'rename',
              label: t('renameEntry'),
              icon: { key: 'sidebar-plus.rename' },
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
              icon: { key: 'sidebar-plus.delete' },
              danger: true,
              run: async () => {
                if (!window.confirm(t('confirmDelete'))) return
                await requestDeleteEntries({ sessionId, paths: [path] })
                notifyExplorerRefresh(sessionId)
              },
            },
          )
          return items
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
        id: isTakeover ? 'workspace' : 'explorer',
        order: isTakeover ? 10 : 25,
        ...(isTakeover ? { commandId: 'workspace.files' } : {}),
        title: () => (isTakeover ? t('filesTab') : t('explorer')),
        description: () => t('explorerDesc'),
        icon: ({ size, className }) => <FilesGuideGlyph size={size} className={className} />,
      },
    ],
  })
}

/**
 * Claim the native `files` tab slot even if another extension (such as
 * `DSH-better-sidebar`) registered `kind: 'files'` at `priority: 'extension'`
 * earlier. Saves and cleanly restores any displaced extension on teardown.
 */
function registerFilesTabWithTakeover(tabRegistry: SidebarRightTabRegistryLike): {
  readonly kind: string
  readonly dispose: () => void
} {
  let displaced: SidebarRightTabSlotRecordLike['inForce'] | undefined

  const kinds = tabRegistry.kinds
  if (kinds instanceof Map) {
    const slot = kinds.get(NATIVE_FILES_KIND)
    if (
      slot &&
      slot.inForce.band === 'extension' &&
      slot.inForce.definition.id !== EXPLORER_TAB_ID
    ) {
      displaced = slot.inForce
      if (slot.shadowed) {
        slot.inForce = slot.shadowed
        slot.shadowed = undefined
      } else {
        kinds.delete(NATIVE_FILES_KIND)
      }
    }
  }

  try {
    const disposeRegistered = registerExplorerTabKind(tabRegistry, NATIVE_FILES_KIND)
    return {
      kind: NATIVE_FILES_KIND,
      dispose: () => {
        disposeRegistered()
        if (displaced && kinds instanceof Map) {
          const stillActive = tabRegistry.ids instanceof Set ? tabRegistry.ids.has(displaced.definition.id) : true
          if (stillActive) {
            const current = kinds.get(NATIVE_FILES_KIND)
            if (!current) {
              kinds.set(NATIVE_FILES_KIND, { inForce: displaced, shadowed: undefined })
              tabRegistry.refresh?.()
            } else if (current.inForce.band !== 'extension') {
              current.shadowed = current.inForce
              current.inForce = displaced
              tabRegistry.refresh?.()
            }
          }
        }
      },
    }
  } catch {
    if (displaced && kinds instanceof Map) {
      const current = kinds.get(NATIVE_FILES_KIND)
      if (!current) {
        kinds.set(NATIVE_FILES_KIND, { inForce: displaced, shadowed: undefined })
      } else if (current.inForce.band !== 'extension') {
        current.shadowed = current.inForce
        current.inForce = displaced
      }
      tabRegistry.refresh?.()
    }
    const disposeFallback = registerExplorerTabKind(tabRegistry, EXPLORER_TAB_KIND)
    return {
      kind: EXPLORER_TAB_KIND,
      dispose: disposeFallback,
    }
  }
}

export function mountExplorerTab(ctx: ClientContextLike): (() => void) | null {
  const disposers: Array<() => void> = []
  const tabRegistry = getSidebarRightTabs(ctx)
  const slots = getSlots(ctx)

  if (!tabRegistry || !slots) return null

  let tabRegistration: { readonly kind: string; readonly dispose: () => void } | null = null

  try {
    tabRegistration = registerFilesTabWithTakeover(tabRegistry)

    disposers.push(registerContextMenuIcons(slots))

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
            inputActions?: InputActionsLike
          }) => {
            const tabInfo = props.useTabInfo?.()
            return (
              <ExplorerPanel
                sessionId={props.sessionId}
                useContextMenu={props.useContextMenu}
                inputActions={props.inputActions}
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
    tabRegistration?.dispose()
    while (disposers.length > 0) disposers.pop()?.()
    return null
  }

  return () => {
    tabRegistration?.dispose()
    tabRegistration = null
    while (disposers.length > 0) {
      try {
        disposers.pop()?.()
      } catch {
        // Ignore teardown errors.
      }
    }
  }
}
