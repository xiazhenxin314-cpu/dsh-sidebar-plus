import type { ReactNode } from 'react'
import { MOBILE_ASSIST_KEYS } from './input-bytes'

export interface MobileKeysProps {
  readonly disabled: boolean
  readonly onSend: (bytes: string) => void
}

export function MobileKeys({ disabled, onSend }: MobileKeysProps): ReactNode {
  return (
    <div className="dsh-sp-mobile-keys" role="toolbar" aria-label="Terminal assist keys">
      {MOBILE_ASSIST_KEYS.map((key) => (
        <button
          key={key.id}
          type="button"
          className="dsh-sp-mobile-key"
          aria-label={key.ariaLabel}
          disabled={disabled}
          onPointerDown={(e) => {
            e.preventDefault()
          }}
          onClick={() => {
            onSend(key.bytes)
          }}
        >
          {key.label}
        </button>
      ))}
    </div>
  )
}
