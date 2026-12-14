export type ContextMenuGuardAction = 'block' | 'mark-native'

export function contextMenuGuard(
  now: number,
  isTrusted: boolean,
  syntheticGuardUntil: number,
): ContextMenuGuardAction {
  if (isTrusted && now < syntheticGuardUntil) return 'block'
  return 'mark-native'
}

export function shouldSkipSynthetic(now: number, nativeGuardUntil: number): boolean {
  return now < nativeGuardUntil
}
