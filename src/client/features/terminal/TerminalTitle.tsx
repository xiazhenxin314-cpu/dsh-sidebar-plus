import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { HostTerminalView, SidebarRightTabInfoLike } from '../../runtime/client-types'
import { t } from '../../runtime/locales'
import { TerminalGuideIcon } from './TerminalGuideCard'
import { isLikelyImeKey } from './ime-guard'
import './terminal.css'

export interface TerminalTitleProps {
  readonly useTabInfo: () => SidebarRightTabInfoLike
  readonly view: (tabId: string) => HostTerminalView | undefined
}

const SAFARI_IME_COOLDOWN_MS = 50

export function TerminalTitle({ useTabInfo, view }: TerminalTitleProps): ReactNode {
  const { tab } = useTabInfo()
  const model = view(tab.id)
  const store = model?.state
  const subscribe = useCallback(
    (listener: () => void) => (store ? store.subscribe(listener) : () => {}),
    [store],
  )
  const state = useSyncExternalStore(subscribe, () => store?.getSnapshot())
  const title = state?.info?.title ?? state?.title ?? tab.title
  const canRename = typeof model?.rename === 'function'

  const [editing, setEditing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const cancelledRef = useRef(false)
  const lastCompositionEndRef = useRef(0)

  useLayoutEffect(() => {
    if (editing || !canRename) return
    const chip = labelRef.current?.closest('[data-dockkit-tab], [data-dockkit-float-grip]') ?? labelRef.current
    if (!chip) return
    const onDblClick = (event: Event): void => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('button, [role="button"]')) return
      event.stopPropagation()
      cancelledRef.current = false
      setEditing(true)
    }
    chip.addEventListener('dblclick', onDblClick)
    return () => {
      chip.removeEventListener('dblclick', onDblClick)
    }
  }, [editing, canRename])

  useLayoutEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  return (
    <>
      <span className="dsh-sp-chip-icon" aria-hidden="true">
        <TerminalGuideIcon size={14} />
      </span>
      {editing ? (
        <input
          ref={inputRef}
          className="dsh-sp-chip-input"
          defaultValue={title}
          maxLength={120}
          aria-label={t('rename')}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onCompositionEnd={() => {
            lastCompositionEndRef.current = Date.now()
          }}
          onBlur={(e) => {
            setEditing(false)
            const next = e.currentTarget.value.trim()
            if (cancelledRef.current || next === '' || next === title || !model) return
            if (typeof model.rename !== 'function') return
            void Promise.resolve(model.rename(next)).catch(() => {})
          }}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (isLikelyImeKey(e.nativeEvent)) return
            if (e.key === 'Enter' && Date.now() - lastCompositionEndRef.current < SAFARI_IME_COOLDOWN_MS) {
              return
            }
            if (e.key === 'Escape') {
              cancelledRef.current = true
              e.currentTarget.blur()
            } else if (e.key === 'Enter') {
              e.currentTarget.blur()
            }
          }}
        />
      ) : (
        <span ref={labelRef} className="dsh-sp-chip-title" data-dsh-sp-terminal-title="">
          {title}
        </span>
      )}
    </>
  )
}
