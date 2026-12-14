export function isLikelyImeKey(event: {
  readonly isComposing?: boolean
  readonly keyCode?: number
  readonly key?: string
}): boolean {
  return event.isComposing === true || event.keyCode === 229 || event.key === 'Process'
}
