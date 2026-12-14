import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { TERMINAL_EXTENSION_ID } from '../../../shared/constants'
import { NativeTerminalView } from '../../features/terminal/NativeTerminalView'
import { TerminalGuideCard, TerminalGuideIcon } from '../../features/terminal/TerminalGuideCard'
import { TerminalStage } from '../../features/terminal/TerminalStage'
import { TerminalTitle } from '../../features/terminal/TerminalTitle'
import {
  getBetterSidebar,
  getSidebarRight,
  getSidebarRightTabs,
  getSlots,
  getWebTerminals,
  type BetterSidebarTabComponentProps,
  type ClientContextLike,
  type HostTerminalView,
  type SidebarRightTabInfoLike,
  type SlotsServiceLike,
  type WebTerminalsServiceLike,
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

function resolveNativeTerminalView(
  ctx: ClientContextLike,
  sessionId: string,
  tabId: string,
): HostTerminalView | undefined {
  const terminals = getWebTerminals(ctx)
  const right = getSidebarRight(ctx)
  if (!terminals || !right?.tabDomain) return undefined
  try {
    const snap = right.tabDomain.occurrence(sessionId, { id: tabId }).navigation.getSnapshot()
    if (typeof snap.address !== 'string' || snap.address === '') return undefined
    const params =
      snap.params !== null && typeof snap.params === 'object'
        ? (snap.params as Record<string, unknown>)
        : {}
    const terminalId = typeof params['terminalId'] === 'string' ? params['terminalId'] : undefined
    const shellPath = typeof params['shellPath'] === 'string' ? params['shellPath'] : undefined
    return terminals.view(sessionId, tabId, snap.address, terminalId, shellPath)
  } catch {
    return undefined
  }
}

function BottomEnhancedTerminal({
  terminals,
  sessionId,
  tabId,
  visible,
}: {
  readonly terminals: WebTerminalsServiceLike
  readonly sessionId: string
  readonly tabId: string
  readonly visible: boolean
}): ReactNode {
  const contentId = `sidebar-plus:bottom:${tabId}`
  const model = useMemo(
    () => terminals.view(sessionId, contentId, contentId),
    [terminals, sessionId, contentId],
  )
  const state = useSyncExternalStore(
    useMemo(() => (cb: () => void) => model.state.subscribe(cb), [model]),
    () => model.state.getSnapshot(),
  )
  useEffect(() => model.mount(), [model])

  if (!state?.info) return null
  return (
    <section className="dsh-sp-term-root" data-dsh-sp-terminal="bottom">
      <TerminalStage model={model} state={state} visible={visible} label={t('terminal')} />
    </section>
  )
}

function mountRightSidebarTerminal(ctx: ClientContextLike, terminals: WebTerminalsServiceLike): () => void {
  const disposers: Array<() => void> = []
  const tabRegistry = getSidebarRightTabs(ctx)
  const slots = getSlots(ctx)
  if (!tabRegistry || !slots) return () => {}

  try {
    disposers.push(
      tabRegistry.register({
        id: TERMINAL_EXTENSION_ID,
        kind: 'terminal',
        multiple: true,
        keepMounted: true,
        priority: 'extension',
        title: () => t('terminal'),
        guide: [
          {
            id: 'terminal',
            order: 20,
            commandId: 'terminal.new',
            title: () => t('terminal'),
            description: () => t('terminalDesc'),
            icon: ({ size }) => <TerminalGuideIcon size={size} />,
          },
        ],
      }),
    )

    disposers.push(
      registerSlotSafe(slots, 'sidebar.right.pane.tab', () =>
        slots.register(
          {
            name: 'sidebar.right.pane.tab',
            key: TERMINAL_EXTENSION_ID,
            inject: (sessionId: string) => ({
              view: (tabId: string) => resolveNativeTerminalView(ctx, sessionId, tabId),
            }),
          },
          (props: {
            useTabInfo: () => SidebarRightTabInfoLike
            view: (tabId: string) => HostTerminalView | undefined
          }) => <NativeTerminalView useTabInfo={props.useTabInfo} view={props.view} />,
        ),
      ),
    )

    disposers.push(
      registerSlotSafe(slots, 'sidebar.right.pane.tab.title', () =>
        slots.register(
          {
            name: 'sidebar.right.pane.tab.title',
            key: TERMINAL_EXTENSION_ID,
            inject: (sessionId: string) => ({
              view: (tabId: string) => resolveNativeTerminalView(ctx, sessionId, tabId),
            }),
          },
          (props: {
            useTabInfo: () => SidebarRightTabInfoLike
            view: (tabId: string) => HostTerminalView | undefined
          }) => <TerminalTitle useTabInfo={props.useTabInfo} view={props.view} />,
        ),
      ),
    )

    disposers.push(
      registerSlotSafe(slots, 'sidebar.right.tab.guide.entry', () =>
        slots.register(
          {
            name: 'sidebar.right.tab.guide.entry',
            key: TERMINAL_EXTENSION_ID,
            inject: (sessionId: string) => ({
              loadShells: terminals.launchShells
                ? (signal: AbortSignal) => terminals.launchShells!(sessionId, signal)
                : undefined,
              selectShell: terminals.selectShell
                ? (path: string) => terminals.selectShell!(path)
                : undefined,
            }),
          },
          (props: {
            title: string
            description?: string
            kind: string
            useTabInfo: () => SidebarRightTabInfoLike
            loadShells?: (signal: AbortSignal) => Promise<{ shells: readonly { path: string; name: string }[]; selectedShell?: string }>
            selectShell?: (path: string) => void
          }) => (
            <TerminalGuideCard
              title={props.title}
              description={props.description}
              kind={props.kind}
              useTabInfo={props.useTabInfo}
              loadShells={props.loadShells}
              selectShell={props.selectShell}
            />
          ),
        ),
      ),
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

function mountBottomBetterSidebarTerminal(ctx: ClientContextLike, terminals: WebTerminalsServiceLike): () => void {
  const betterSidebar = getBetterSidebar(ctx)
  if (!betterSidebar?.registerTab) return () => {}
  try {
    return betterSidebar.registerTab({
      id: 'sidebar-plus:terminal-bottom',
      title: () => `${t('terminal')} +`,
      bottomOnly: true,
      component: ({ scope, tab, visible }: BetterSidebarTabComponentProps) => (
        <BottomEnhancedTerminal
          terminals={terminals}
          sessionId={scope?.sessionId ?? 'default'}
          tabId={tab?.id ?? 'bottom'}
          visible={visible ?? true}
        />
      ),
      onClose: (tab, scope) => {
        const contentId = `sidebar-plus:bottom:${tab.id}`
        terminals.close(scope?.sessionId ?? 'default', contentId, contentId)
      },
    })
  } catch {
    return () => {}
  }
}

export function mountTerminalEnhancement(ctx: ClientContextLike): (() => void) | null {
  const disposers: Array<() => void> = []

  if (typeof ctx.inject === 'function') {
    const rightScope = ctx.inject(['webTerminals'], (scopedCtx) => {
      const terminals = getWebTerminals(scopedCtx)
      if (!terminals) return
      const unreg = mountRightSidebarTerminal(scopedCtx, terminals)
      scopedCtx.effect?.(() => unreg, 'dsh-sidebar-plus: right-sidebar terminal')
    })
    if (rightScope?.dispose) disposers.push(() => rightScope.dispose?.())

    const bottomScope = ctx.inject(['webTerminals', 'betterSidebar'], (scopedCtx) => {
      const terminals = getWebTerminals(scopedCtx)
      if (!terminals) return
      const unreg = mountBottomBetterSidebarTerminal(scopedCtx, terminals)
      scopedCtx.effect?.(() => unreg, 'dsh-sidebar-plus: bottom-dock terminal')
    })
    if (bottomScope?.dispose) disposers.push(() => bottomScope.dispose?.())
  } else {
    const terminals = getWebTerminals(ctx)
    if (!terminals) return null
    disposers.push(mountRightSidebarTerminal(ctx, terminals))
    disposers.push(mountBottomBetterSidebarTerminal(ctx, terminals))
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
