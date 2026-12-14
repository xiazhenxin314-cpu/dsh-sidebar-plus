export interface KeyLike {
  readonly ctrlKey?: boolean
  readonly metaKey?: boolean
  readonly shiftKey?: boolean
  readonly altKey?: boolean
  readonly key?: string
  readonly code?: string
}

export interface ClipboardNav {
  readonly clipboard?: {
    readonly readText?: unknown
    readonly writeText?: unknown
  }
}

/** PuTTY right-click convention: selection -> copy, empty -> paste. */
export function contextMenuActionFor(hasSelection: boolean): 'copy' | 'paste' {
  return hasSelection ? 'copy' : 'paste'
}

const isKeyV = (event: KeyLike): boolean =>
  event.code === 'KeyV' || (event.key ?? '').toLowerCase() === 'v'

export function isKeyC(event: KeyLike): boolean {
  return event.code === 'KeyC' || (event.key ?? '').toLowerCase() === 'c'
}

/** Ctrl+V, Ctrl+Shift+V or Cmd+V paste; Alt is always a terminal modifier. */
export function isPasteShortcut(event: KeyLike): boolean {
  if (event.altKey === true) return false
  return (event.ctrlKey === true || event.metaKey === true) && isKeyV(event)
}

/** Ctrl+Shift+C or Cmd+C copy; bare Ctrl+C is deliberately reserved for SIGINT. */
export function isCopyShortcut(event: KeyLike): boolean {
  if (event.altKey === true) return false
  if (event.metaKey === true) return isKeyC(event)
  return event.ctrlKey === true && event.shiftKey === true && isKeyC(event)
}

/** Bare Ctrl+C (no Shift/Alt/Meta) always passes through to the shell as SIGINT. */
export function isSigintShortcut(event: KeyLike): boolean {
  if (event.metaKey === true || event.altKey === true || event.shiftKey === true) return false
  return event.ctrlKey === true && isKeyC(event)
}

export function clipboardReadable(nav: ClipboardNav): boolean {
  return typeof nav.clipboard?.readText === 'function'
}

export async function readClipboardText(nav: Navigator): Promise<string> {
  if (typeof nav.clipboard?.readText !== 'function') {
    throw new Error('Clipboard read unavailable')
  }
  return await nav.clipboard.readText()
}

export async function writeClipboardText(nav: Navigator, text: string): Promise<void> {
  if (typeof nav.clipboard?.writeText !== 'function') {
    throw new Error('Clipboard write unavailable')
  }
  await nav.clipboard.writeText(text)
}
