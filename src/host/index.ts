import { ROOT_PLUGIN_ID } from '../shared/constants.js'
import { registerStatusRoutes } from './routes.js'
import type { HostContextLike } from './session-cwd.js'

interface CordisContextLike extends HostContextLike {
  inject(services: readonly string[], callback: (scopedCtx: CordisContextLike) => void): { dispose?(): void }
  effect(callback: () => (() => void) | void, label?: string): void
}

export const name = ROOT_PLUGIN_ID

export function apply(ctx: CordisContextLike): void {
  const scope = ctx.inject(['webServer'], (scopedCtx) => {
    scopedCtx.effect(() => registerStatusRoutes(scopedCtx), 'dsh-sidebar-plus: status & events routes')
  })
  ctx.effect(() => () => scope?.dispose?.(), 'dsh-sidebar-plus: status routes teardown')
}
