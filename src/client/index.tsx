import { ROOT_PLUGIN_ID } from '../shared/constants'
import type { StatusSnapshot } from '../shared/types'
import type { ClientContextLike } from './runtime/client-types'
import { startStatusWatcher } from './runtime/status-watcher'
import { mountHeaderToggleGrouping } from './slots/conversation-header/bottom-toggle-order'
import { mountExplorerTab } from './slots/sidebar-right/explorer-tab'
import { mountTerminalEnhancement } from './slots/sidebar-right/terminal-takeover'

export const name = ROOT_PLUGIN_ID
export const inject = ['slots', 'sidebarRightTabs', 'sidebarRight']

export function apply(ctx: ClientContextLike): void {
  const disposeHeaderOrder = mountHeaderToggleGrouping()

  let disposeTerminal: (() => void) | null = null
  let disposeExplorer: (() => void) | null = null

  const syncFeatures = (status: StatusSnapshot): void => {
    if (status.terminal && !disposeTerminal) {
      disposeTerminal = mountTerminalEnhancement(ctx)
    } else if (!status.terminal && disposeTerminal) {
      disposeTerminal()
      disposeTerminal = null
    }

    if (status.explorer && !disposeExplorer) {
      disposeExplorer = mountExplorerTab(ctx)
    } else if (!status.explorer && disposeExplorer) {
      disposeExplorer()
      disposeExplorer = null
    }
  }

  const stopWatcher = startStatusWatcher(syncFeatures)

  const teardown = (): void => {
    stopWatcher()
    disposeTerminal?.()
    disposeTerminal = null
    disposeExplorer?.()
    disposeExplorer = null
    disposeHeaderOrder()
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => teardown, 'dsh-sidebar-plus: client lifecycle')
  }
}
