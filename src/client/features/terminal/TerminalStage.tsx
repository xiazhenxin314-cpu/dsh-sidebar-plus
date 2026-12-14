import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { HostTerminalView, HostTerminalViewState } from '../../runtime/client-types'
import { t } from '../../runtime/locales'
import { MobileKeys } from './MobileKeys'
import {
  clipboardReadable,
  contextMenuActionFor,
  isCopyShortcut,
  isPasteShortcut,
  isSigintShortcut,
  readClipboardText,
  writeClipboardText,
} from './clipboard'
import { contextMenuGuard, shouldSkipSynthetic } from './touch-guard'
import './terminal.css'

export interface TerminalStageProps {
  readonly model: Pick<HostTerminalView, 'write' | 'resize' | 'acknowledge' | 'connect'>
  readonly state: HostTerminalViewState
  readonly visible: boolean
  readonly label: string
}

const DEFAULT_FONT_STACK = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace'

/** 沿祖先链找第一个非透明的实际底色，避免 xterm 自绘一块与主题相反的深色 */
function resolveSurfaceBackground(start: Element | null, fallback: string): string {
  let node: Element | null = start
  while (node) {
    const bg = window.getComputedStyle(node).backgroundColor
    if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') return bg
    node = node.parentElement
  }
  return fallback
}

function readHostThemeAndFont(host: Element | null = null): { theme: ITheme; fontSize: number; fontFamily: string } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      theme: { background: '#111827', foreground: '#e5e7eb', cursor: '#38bdf8' },
      fontSize: 13,
      fontFamily: DEFAULT_FONT_STACK,
    }
  }
  const bodyStyle = window.getComputedStyle(document.body)
  const rootStyle = window.getComputedStyle(document.documentElement)
  const readVar = (name: string): string =>
    bodyStyle.getPropertyValue(name).trim() || rootStyle.getPropertyValue(name).trim()

  const rawSize = Number.parseFloat(readVar('--dsh-terminal-font-size'))
  const fontSize = Number.isFinite(rawSize) && rawSize >= 10 && rawSize <= 32 ? rawSize : 13
  const fontFamily =
    readVar('--dsh-font-family-terminal') ||
    readVar('--dsh-font-family-code') ||
    DEFAULT_FONT_STACK

  // 只认宿主真实存在的 token；背景优先取祖先链上的实际底色，跟随外壳表面
  const background =
    resolveSurfaceBackground(host, '') || readVar('--dsw-alias-bg-layer-1') || '#ffffff'
  const foreground =
    (host ? window.getComputedStyle(host).color.trim() : '') ||
    readVar('--dsw-alias-label-primary') ||
    '#111827'
  const cursor = foreground
  const selectionBackground =
    readVar('--dsw-alias-interactive-bg-active') || 'rgba(127, 127, 127, 0.3)'

  return {
    theme: { background, foreground, cursor, selectionBackground },
    fontSize,
    fontFamily,
  }
}

export function TerminalStage({ model, state, visible, label }: TerminalStageProps): ReactNode {
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const ackedRevisionRef = useRef<number>(-1)
  const writableRef = useRef<boolean>(state.writable)
  const syntheticGuardUntilRef = useRef<number>(0)
  const nativeGuardUntilRef = useRef<number>(0)
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteDraft, setPasteDraft] = useState('')
  const [flashMessage, setFlashMessage] = useState<string | null>(null)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  writableRef.current = state.writable

  const flash = useCallback((msg: string) => {
    setFlashMessage(msg)
    if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current)
    flashTimerRef.current = setTimeout(() => {
      setFlashMessage(null)
    }, 1500)
  }, [])

  const sendInput = useCallback(
    (data: string) => {
      if (!writableRef.current || data === '') return
      model.write(data)
    },
    [model],
  )

  const doCopy = useCallback(async () => {
    const term = termRef.current
    if (!term || !term.hasSelection()) return
    const text = term.getSelection()
    if (!text) return
    try {
      await writeClipboardText(navigator, text)
      if (termRef.current !== term) return
      term.clearSelection()
      flash(t('copied'))
    } catch {
      if (termRef.current !== term) return
      flash(t('terminalError'))
    }
  }, [flash])

  const doPaste = useCallback(async () => {
    if (!writableRef.current) return
    if (!clipboardReadable(navigator)) {
      setPasteDraft('')
      setPasteOpen(true)
      return
    }
    try {
      const text = await readClipboardText(navigator)
      if (text) sendInput(text)
    } catch {
      setPasteDraft('')
      setPasteOpen(true)
    }
  }, [sendInput])

  // Initialize xterm instance once per model.
  useEffect(() => {
    const container = hostRef.current
    if (!container) return
    const { theme, fontSize, fontFamily } = readHostThemeAndFont(container)
    const scrollback = state.environment?.scrollback ?? 5000

    const term = new Terminal({
      cursorBlink: true,
      scrollback,
      fontSize,
      fontFamily,
      theme,
      allowProposedApi: false,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(container)
    termRef.current = term
    fitRef.current = fit
    ackedRevisionRef.current = -1

    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true
      // Bare Ctrl+C MUST always reach the shell as SIGINT, even if text is selected.
      if (isSigintShortcut(event)) return true
      if (isCopyShortcut(event)) {
        if (term.hasSelection()) {
          event.preventDefault()
          void doCopy()
          return false
        }
        return true
      }
      if (isPasteShortcut(event)) {
        event.preventDefault()
        void doPaste()
        return false
      }
      return true
    })

    const dataDisposable = term.onData((data) => {
      if (writableRef.current) model.write(data)
    })

    const syncSize = (): void => {
      if (!writableRef.current) return
      if (!container.isConnected || container.clientWidth === 0 || container.clientHeight === 0) return
      try {
        fit.fit()
        if (term.cols > 0 && term.rows > 0) {
          model.resize(term.cols, term.rows)
        }
      } catch {
        // Ignore transient zero-layout fit attempts.
      }
    }

    syncSize()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(syncSize) : null
    observer?.observe(container)

    const themeObserver =
      typeof MutationObserver === 'function'
        ? new MutationObserver(() => {
            const next = readHostThemeAndFont(container)
            term.options.theme = next.theme
            term.options.fontSize = next.fontSize
            term.options.fontFamily = next.fontFamily
            syncSize()
          })
        : null
    themeObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
    themeObserver?.observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })

    return () => {
      observer?.disconnect()
      themeObserver?.disconnect()
      dataDisposable.dispose()
      if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current)
      if (longPressTimerRef.current !== null) clearTimeout(longPressTimerRef.current)
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [model, doCopy, doPaste])

  // Refit when tab becomes visible or regains writability.
  useEffect(() => {
    if (!visible || !state.writable) return
    const term = termRef.current
    const fit = fitRef.current
    const container = hostRef.current
    if (!term || !fit || !container) return
    const id = requestAnimationFrame(() => {
      if (!container.isConnected || container.clientWidth === 0 || container.clientHeight === 0) return
      try {
        fit.fit()
        if (writableRef.current && term.cols > 0 && term.rows > 0) {
          model.resize(term.cols, term.rows)
        }
      } catch {
        // Layout not ready yet.
      }
    })
    return () => cancelAnimationFrame(id)
  }, [visible, state.writable, model])

  // Apply host render frames and acknowledge after xterm parses each frame.
  useEffect(() => {
    const render = state.render
    const term = termRef.current
    if (!render) {
      ackedRevisionRef.current = -1
      return
    }
    if (!term) return
    if (render.revision <= ackedRevisionRef.current) return
    ackedRevisionRef.current = render.revision
    const { revision, frame } = render
    if (frame.type === 'snapshot') {
      term.reset()
      if (frame.info.cols > 0 && frame.info.rows > 0 && !state.writable) {
        term.resize(frame.info.cols, frame.info.rows)
      }
      term.write(frame.screen, () => {
        model.acknowledge(revision)
      })
    } else {
      term.write(frame.data, () => {
        model.acknowledge(revision)
      })
    }
  }, [state.render, state.writable, model])

  const handleContextMenu = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault()
      const now = Date.now()
      const action = contextMenuGuard(now, event.nativeEvent.isTrusted, syntheticGuardUntilRef.current)
      if (action === 'block') return
      if (event.nativeEvent.isTrusted) {
        nativeGuardUntilRef.current = now + 800
      }
      const hasSel = termRef.current?.hasSelection() ?? false
      if (contextMenuActionFor(hasSel) === 'copy') {
        void doCopy()
      } else {
        void doPaste()
      }
    },
    [doCopy, doPaste],
  )

  const handleTouchStart = useCallback(() => {
    if (longPressTimerRef.current !== null) clearTimeout(longPressTimerRef.current)
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null
      const now = Date.now()
      if (shouldSkipSynthetic(now, nativeGuardUntilRef.current)) return
      syntheticGuardUntilRef.current = now + 800
      const hasSel = termRef.current?.hasSelection() ?? false
      if (contextMenuActionFor(hasSel) === 'copy') {
        void doCopy()
      } else {
        void doPaste()
      }
    }, 500)
  }, [doCopy, doPaste])

  const cancelTouchLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }, [])

  return (
    <div className="dsh-sp-term-stage" data-dsh-sp-terminal-stage="">
      <div className="dsh-sp-term-toolbar" role="toolbar" aria-label={label}>
        <div className="dsh-sp-term-toolbar-group">
          <button type="button" className="dsh-sp-term-btn" onClick={() => void doCopy()}>
            {t('copy')}
          </button>
          <button
            type="button"
            className="dsh-sp-term-btn"
            disabled={!state.writable}
            onClick={() => void doPaste()}
          >
            {t('paste')}
          </button>
          <button
            type="button"
            className="dsh-sp-term-btn"
            onClick={() => {
              termRef.current?.clear()
            }}
          >
            {t('clear')}
          </button>
          <button
            type="button"
            className="dsh-sp-term-btn"
            onClick={() => {
              model.connect()
            }}
          >
            {t('reconnect')}
          </button>
        </div>
        <div className="dsh-sp-term-toolbar-group">
          {flashMessage && <span className="dsh-sp-term-badge" role="status">{flashMessage}</span>}
          <span className="dsh-sp-term-badge" data-dsh-sp-badge="putty">PuTTY · ^C=SIGINT</span>
        </div>
      </div>

      <div
        ref={hostRef}
        className="dsh-sp-term-viewport"
        aria-label={label}
        onContextMenu={handleContextMenu}
        onTouchStart={handleTouchStart}
        onTouchMove={cancelTouchLongPress}
        onTouchEnd={cancelTouchLongPress}
        onTouchCancel={cancelTouchLongPress}
      />

      <MobileKeys disabled={!state.writable} onSend={sendInput} />

      {pasteOpen && (
        <div className="dsh-sp-paste-overlay" role="dialog" aria-modal="true" aria-label={t('paste')}>
          <div className="dsh-sp-paste-dialog">
            <label style={{ fontSize: 12 }}>{t('pastePrompt')}</label>
            <textarea
              className="dsh-sp-paste-textarea"
              autoFocus
              value={pasteDraft}
              onChange={(e) => setPasteDraft(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
              <button type="button" className="dsh-sp-term-btn" onClick={() => setPasteOpen(false)}>
                {t('cancel')}
              </button>
              <button
                type="button"
                className="dsh-sp-term-btn"
                onClick={() => {
                  sendInput(pasteDraft)
                  setPasteOpen(false)
                }}
              >
                {t('send')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
