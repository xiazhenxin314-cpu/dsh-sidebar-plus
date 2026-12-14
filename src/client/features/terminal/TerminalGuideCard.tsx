import { useEffect, useState, type ReactNode } from 'react'
import type { HostShellCatalog, SidebarRightTabInfoLike } from '../../runtime/client-types'
import { t } from '../../runtime/locales'
import './terminal.css'

export interface TerminalGuideCardProps {
  readonly title: string
  readonly description?: string
  readonly kind: string
  readonly useTabInfo: () => SidebarRightTabInfoLike
  readonly loadShells?: (signal: AbortSignal) => Promise<HostShellCatalog>
  readonly selectShell?: (path: string) => void
}

type MenuState =
  | { phase: 'loading' }
  | { phase: 'ready'; shells: readonly { readonly path: string; readonly name: string }[]; selectedShell?: string }
  | { phase: 'failed' }

export function TerminalGuideIcon({ size = 20 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="1.8" />
      <path d="M7.5 9.5L11 12.5L7.5 15.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="12.5" y1="15.5" x2="16.5" y2="15.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function TerminalGuideCard({
  title,
  description,
  kind,
  useTabInfo,
  loadShells,
  selectShell,
}: TerminalGuideCardProps): ReactNode {
  const { tab } = useTabInfo()
  const [open, setOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<MenuState>({ phase: 'loading' })

  useEffect(() => {
    if (!open || !loadShells) return
    const ac = new AbortController()
    void loadShells(ac.signal).then(
      (catalog) => {
        if (!ac.signal.aborted) {
          setState({ phase: 'ready', shells: catalog.shells, selectedShell: catalog.selectedShell })
        }
      },
      () => {
        if (!ac.signal.aborted) setState({ phase: 'failed' })
      },
    )
    return () => {
      ac.abort()
    }
  }, [open, attempt, loadShells])

  return (
    <div className="dsh-sp-guide-card" data-sidebar-right-guide-entry={kind} data-dsh-sp-guide="terminal">
      <button
        type="button"
        className="dsh-sp-guide-main"
        aria-label={description ? `${title} ${description}` : title}
        onClick={() => {
          tab.actions.openTab('terminal', { replaceTab: true })
        }}
      />
      <span className="dsh-sp-guide-icon" aria-hidden="true">
        <TerminalGuideIcon size={description ? 24 : 20} />
      </span>
      <span className="dsh-sp-guide-text">
        <span className="dsh-sp-guide-title-row">
          <span className="dsh-sp-guide-title">{title}</span>
          {loadShells && selectShell && (
            <span className="dsh-sp-guide-menu-wrap">
              <button
                type="button"
                className="dsh-sp-guide-trigger"
                aria-label={t('terminalShellMenu')}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={(e) => {
                  e.stopPropagation()
                  setState({ phase: 'loading' })
                  setOpen((v) => !v)
                }}
              >
                ▾
              </button>
              {open && (
                <div className="dsh-sp-guide-popover" role="menu">
                  {state.phase === 'loading' && (
                    <button type="button" className="dsh-sp-guide-menu-item" disabled>
                      {t('loading')}
                    </button>
                  )}
                  {state.phase === 'failed' && (
                    <button
                      type="button"
                      className="dsh-sp-guide-menu-item"
                      onClick={(e) => {
                        e.stopPropagation()
                        setState({ phase: 'loading' })
                        setAttempt((a) => a + 1)
                      }}
                    >
                      {t('terminalRetry')}
                    </button>
                  )}
                  {state.phase === 'ready' && state.shells.length === 0 && (
                    <button type="button" className="dsh-sp-guide-menu-item" disabled>
                      {t('terminalShellEmpty')}
                    </button>
                  )}
                  {state.phase === 'ready' &&
                    state.shells.map((shell) => (
                      <button
                        key={shell.path}
                        type="button"
                        role="menuitem"
                        className="dsh-sp-guide-menu-item"
                        onClick={(e) => {
                          e.stopPropagation()
                          selectShell(shell.path)
                          setOpen(false)
                          tab.actions.openTab('terminal', { replaceTab: true, params: { shellPath: shell.path } })
                        }}
                      >
                        {state.selectedShell === shell.path ? `✓ ${shell.name}` : shell.name}
                      </button>
                    ))}
                </div>
              )}
            </span>
          )}
        </span>
        {description && <span className="dsh-sp-guide-desc">{description}</span>}
      </span>
      <span className="dsh-sp-guide-shortcut" aria-hidden="true">Ctrl+`</span>
    </div>
  )
}
