import { EXPLORER_PLUGIN_ID } from '../shared/constants.js'
import { registerExplorerRoutes } from './routes.js'
import type { HostContextLike } from './session-cwd.js'
import { activateFeature } from './state.js'

interface CordisContextLike extends HostContextLike {
  inject(services: readonly string[], callback: (scopedCtx: CordisContextLike) => void): { dispose?(): void }
  effect(callback: () => (() => void) | void, label?: string): void
}

export const name = EXPLORER_PLUGIN_ID

export function apply(ctx: CordisContextLike): void {
  ctx.effect(() => activateFeature('explorer'), 'dsh-sidebar-plus-explorer: activate windows explorer')
  const scope = ctx.inject(['webServer'], (scopedCtx) => {
    scopedCtx.effect(() => registerExplorerRoutes(scopedCtx), 'dsh-sidebar-plus-explorer: explorer fs routes')
  })
  ctx.effect(() => () => scope?.dispose?.(), 'dsh-sidebar-plus-explorer: explorer routes teardown')
}
