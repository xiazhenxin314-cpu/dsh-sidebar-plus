import { TERMINAL_PLUGIN_ID } from '../shared/constants.js'
import { activateFeature } from './state.js'

interface CordisContextLike {
  effect(callback: () => (() => void) | void, label?: string): void
}

export const name = TERMINAL_PLUGIN_ID

export function apply(ctx: CordisContextLike): void {
  ctx.effect(() => activateFeature('terminal'), 'dsh-sidebar-plus-terminal: activate terminal enhancement')
}
