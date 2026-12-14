import { EXPLORER_TAB_ID, EXPLORER_TAB_KIND } from '../../../shared/constants'
import type { ExplorerEntry } from '../../../shared/types'
import { ExplorerGlyph, ExplorerPanel } from '../../features/explorer/ExplorerPanel'
import {
  getBetterSidebar,
  getSidebarRightTabs,
  getSlots,
  type ClientContextLike,
  type SidebarRightTabInfoLike,
  type SlotsServiceLike,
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

export function mountExplorerTab(ctx: ClientContextLike): (() => void) | null {
  const disposers: Array<() => void> = []
  const tabRegistry = getSidebarRightTabs(ctx)
  const slots = getSlots(ctx)

  if (!tabRegistry || !slots) return null

  try {
    disposers.push(
      tabRegistry.register({
        id: EXPLORER_TAB_ID,
        kind: EXPLORER_TAB_KIND,
        multiple: false,
        keepMounted: true,
        priority: 'extension',
        title: () => t('explorer'),
        guide: [
          {
            id: 'explorer',
            order: 25,
            title: () => t('explorer'),
            description: () => t('explorerDesc'),
            icon: ({ size }) => <ExplorerGlyph size={size} />,
          },
        ],
      }),
    )

    disposers.push(
      registerSlotSafe(slots, 'sidebar.right.pane.tab', () =>
        slots.register(
          {
            name: 'sidebar.right.pane.tab',
            key: EXPLORER_TAB_ID,
            inject: (sessionId: string) => ({ sessionId }),
          },
          (props: { sessionId?: string; useTabInfo?: () => SidebarRightTabInfoLike }) => {
            const tabInfo = props.useTabInfo?.()
            return (
              <ExplorerPanel
                sessionId={props.sessionId}
                onOpenFile={(entry) => openExplorerEntry(ctx, props.sessionId, entry, tabInfo)}
              />
            )
          },
        ),
      ),
    )
  } catch {
    while (disposers.length > 0) disposers.pop()?.()
    return null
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
