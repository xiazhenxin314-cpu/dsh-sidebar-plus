import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import type {
  HostTerminalView,
  HostTerminalViewState,
  SidebarRightTabInfoLike,
} from '../../runtime/client-types'
import { t } from '../../runtime/locales'
import { TerminalStage } from './TerminalStage'
import './terminal.css'

export interface NativeTerminalViewProps {
  readonly useTabInfo: () => SidebarRightTabInfoLike
  readonly view: (tabId: string) => HostTerminalView | undefined
}

function statusOf(state: HostTerminalViewState): string | undefined {
  switch (state.phase) {
    case 'idle':
    case 'loading':
    case 'creating':
    case 'connecting':
      return t('loading')
    case 'disconnected':
      return t('disconnected')
    case 'failed':
      return t('terminalConnectFailed')
    default:
      return undefined
  }
}

export function NativeTerminalView({ useTabInfo, view }: NativeTerminalViewProps): ReactNode {
  const { tab } = useTabInfo()
  const model = useMemo(() => view(tab.id), [view, tab.id])
  const state = useSyncExternalStore(
    useMemo(() => (cb: () => void) => model?.state.subscribe(cb) ?? (() => {}), [model]),
    () => model?.state.getSnapshot(),
  )

  useEffect(() => {
    if (!model) return
    return model.mount()
  }, [model])

  if (!model || !state) return null

  const missing = state.issue === 'missingTerminal'
  const ended = state.info?.state === 'exited' || state.phase === 'closed'
  const readOnly = state.phase === 'connected' && state.info?.state === 'running' && !state.writable
  const retrying = !ended && (state.phase === 'failed' || state.phase === 'disconnected')
  const status = missing ? undefined : ended ? t('terminalGone') : statusOf(state)

  const newTerminal = (): void => {
    tab.actions.openTab('terminal', { replaceTab: true })
  }

  const recover = (): void => {
    if (state.info === undefined) void model.refresh()
    else model.connect()
  }

  return (
    <section
      className="dsh-sp-term-root"
      data-sidebar-terminal=""
      data-dsh-sp-terminal="true"
      data-terminal-carrier="right"
      data-terminal-state={state.phase}
    >
      {missing ? (
        <div className="dsh-sp-term-notice">
          <p role="alert">{t('terminalGone')}</p>
          <button type="button" className="dsh-sp-term-btn" onClick={newTerminal}>
            {t('terminalNew')}
          </button>
        </div>
      ) : (
        <>
          {status !== undefined && (
            <div className="dsh-sp-term-status" role="status">
              <span>{status}</span>
              <div className="dsh-sp-term-toolbar-group">
                {retrying && (
                  <button type="button" className="dsh-sp-term-btn" onClick={recover}>
                    {t('terminalRetry')}
                  </button>
                )}
                {ended && (
                  <button type="button" className="dsh-sp-term-btn" onClick={newTerminal}>
                    {t('terminalNew')}
                  </button>
                )}
              </div>
            </div>
          )}
          {readOnly && (
            <div className="dsh-sp-term-status" role="status">
              <span>{t('terminalReadonly')}</span>
              <button
                type="button"
                className="dsh-sp-term-btn"
                onClick={() => {
                  model.connect()
                }}
              >
                {t('terminalTakeControl')}
              </button>
            </div>
          )}
          {state.info !== undefined && (
            <TerminalStage model={model} state={state} visible={tab.visible} label={t('terminal')} />
          )}
          {state.error !== undefined && state.issue === undefined && (
            <p className="dsh-sp-term-error" role="alert">
              {t('terminalError')}: {state.error}
            </p>
          )}
        </>
      )}
    </section>
  )
}
