export interface AssistKeyDef {
  readonly id: string
  readonly label: string
  readonly bytes: string
  readonly ariaLabel: string
}

export const MOBILE_ASSIST_KEYS: readonly AssistKeyDef[] = [
  { id: 'esc', label: 'Esc', bytes: '\x1b', ariaLabel: 'Escape' },
  { id: 'tab', label: 'Tab', bytes: '\t', ariaLabel: 'Tab' },
  { id: 'ctrl-c', label: '^C', bytes: '\x03', ariaLabel: 'Ctrl+C (SIGINT)' },
  { id: 'ctrl-d', label: '^D', bytes: '\x04', ariaLabel: 'Ctrl+D (EOF)' },
  { id: 'ctrl-z', label: '^Z', bytes: '\x1a', ariaLabel: 'Ctrl+Z' },
  { id: 'ctrl-l', label: '^L', bytes: '\x0c', ariaLabel: 'Ctrl+L (Clear)' },
  { id: 'up', label: '↑', bytes: '\x1b[A', ariaLabel: 'Arrow Up' },
  { id: 'down', label: '↓', bytes: '\x1b[B', ariaLabel: 'Arrow Down' },
  { id: 'left', label: '←', bytes: '\x1b[D', ariaLabel: 'Arrow Left' },
  { id: 'right', label: '→', bytes: '\x1b[C', ariaLabel: 'Arrow Right' },
]
