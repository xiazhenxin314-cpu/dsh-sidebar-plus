import type { ComponentType, HTMLAttributes } from 'react'

export interface ClientContextLike {
  get?(name: string): unknown
  inject?(services: readonly string[], callback: (ctx: ClientContextLike) => void): { dispose?(): void }
  effect?(callback: () => (() => void) | void, label?: string): void
}

export interface HostSnapshot<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

export interface HostTerminalInfo {
  readonly id: string
  readonly title: string
  readonly cwd: string
  readonly cols: number
  readonly rows: number
  readonly state: 'running' | 'exited' | 'failed'
  readonly exitCode: number | null
  readonly error?: string
}

export interface HostTerminalEnvironment {
  readonly cwd: string
  readonly maxInputBytes: number
  readonly maxCols: number
  readonly maxRows: number
  readonly scrollback: number
}

export type HostRenderFrame =
  | { readonly type: 'snapshot'; readonly sequence: number; readonly screen: string; readonly info: HostTerminalInfo }
  | { readonly type: 'output'; readonly sequence: number; readonly data: string }

export interface HostTerminalViewState {
  readonly phase: 'idle' | 'loading' | 'creating' | 'connecting' | 'connected' | 'disconnected' | 'closing' | 'closed' | 'failed'
  readonly environment?: HostTerminalEnvironment
  readonly title?: string
  readonly info?: HostTerminalInfo
  readonly writable: boolean
  readonly render?: { readonly revision: number; readonly frame: HostRenderFrame }
  readonly error?: string
  readonly issue?: 'missingTerminal' | 'inputFull' | 'attachmentEnded' | 'invalidOutput' | 'terminalLimit'
}

export interface HostTerminalView {
  readonly id: string
  readonly state: HostSnapshot<HostTerminalViewState>
  mount(): () => void
  refresh(): Promise<void>
  connect(): void
  acknowledge(revision: number): void
  write(data: string): void
  resize(cols: number, rows: number): void
  close(): Promise<void>
  rename?(title: string): Promise<void>
}

export interface HostShellCatalog {
  readonly shells: readonly { readonly path: string; readonly name: string }[]
  readonly selectedShell?: string
}

export interface WebTerminalsServiceLike {
  view(sessionId: string, key: string, contentId: string, terminalId?: string, shellPath?: string): HostTerminalView
  close(sessionId: string, key: string, contentId: string, terminalId?: string): void
  recover(sessionId: string): Promise<HostTerminalInfo[]>
  launchShells?(sessionId: string, signal: AbortSignal): Promise<HostShellCatalog>
  selectShell?(path: string): void
}

export interface SidebarRightTabActionsLike {
  openTab(kind: string, options?: { replaceTab?: boolean; params?: Record<string, unknown> }): void
  openResource?(address: string, options?: { replaceTab?: boolean }): void
}

export interface SidebarRightTabInfoLike {
  readonly tab: {
    readonly id: string
    readonly title: string
    readonly visible: boolean
    readonly actions: SidebarRightTabActionsLike
  }
}

export interface SidebarRightTabEntryLike {
  readonly id: string
  readonly kind: string
  readonly priority?: 'extension' | 'builtin' | 'fallback'
}

export interface SidebarRightTabSlotRecordLike {
  inForce: {
    readonly definition: SidebarRightTabEntryLike
    readonly band: 'extension' | 'builtin' | 'fallback'
    readonly [key: string]: unknown
  }
  shadowed?: {
    readonly definition: SidebarRightTabEntryLike
    readonly band: 'extension' | 'builtin' | 'fallback'
    readonly [key: string]: unknown
  }
}

export interface SidebarRightTabRegistryLike {
  register(definition: {
    readonly id: string
    readonly kind: string
    readonly multiple?: boolean
    readonly keepMounted?: boolean
    readonly priority?: 'extension' | 'builtin' | 'fallback'
    readonly title: (address: string) => string
    readonly guide?: readonly {
      readonly id: string
      readonly order: number
      readonly title: () => string
      readonly description?: () => string
      readonly commandId?: string
      readonly icon?: ComponentType<{ size?: number; className?: string }>
    }[]
  }): () => void
  entries?(): readonly SidebarRightTabEntryLike[]
  subscribe?(listener: () => void): () => void
  readonly kinds?: Map<string, SidebarRightTabSlotRecordLike>
  readonly ids?: Set<string>
  refresh?(): void
}

export interface SidebarRightServiceLike {
  readonly tabDomain?: {
    occurrence(sessionId: string, ref: { readonly id: string }): {
      readonly navigation: { getSnapshot(): { readonly address: string; readonly params?: unknown } }
    }
  }
}

export interface SlotRegistrationOptions {
  readonly name: string
  readonly id?: string
  readonly key?: string
  readonly order?: number
  readonly inject?: (sessionId: string) => Record<string, unknown>
}

export interface SlotsServiceLike {
  register(options: SlotRegistrationOptions, component: ComponentType<any>): () => void
  inject?(name: string, callback: () => (() => void) | void): () => void
}

export interface BetterSidebarTabComponentProps {
  readonly scope?: { readonly sessionId?: string }
  readonly tab?: { readonly id: string; readonly meta?: unknown }
  readonly visible?: boolean
}

export interface BetterSidebarServiceLike {
  openTab?(tab: { type: string; path?: string; title?: string }, scope?: { sessionId?: string }): void
  registerTab?(descriptor: {
    id: string
    title: string | (() => string)
    bottomOnly?: boolean
    component: ComponentType<BetterSidebarTabComponentProps>
    onClose?: (tab: { id: string }, scope?: { sessionId?: string }) => void
  }): () => void
}

export interface InputActionsLike {
  captureInsertion?(): { readonly start: number; readonly end: number; readonly draftRev: number }
  insertText?(text: string, span: { readonly start: number; readonly end: number; readonly draftRev: number }): boolean
  insertQuote?(text: string, summary?: string): boolean
}

export type ContextMenuTargetLike =
  | { readonly kind: 'file'; readonly value: { readonly sessionId: string; readonly path: string } }
  | { readonly kind: 'directory'; readonly value: { readonly sessionId: string; readonly path: string } }

export type ContextMenuTriggerPropsLike = Pick<
  HTMLAttributes<HTMLElement>,
  'onContextMenu' | 'onKeyDown' | 'tabIndex'
>

export interface ContextMenuBindingsLike {
  getTriggerProps(
    target: ContextMenuTargetLike | (() => ContextMenuTargetLike) | undefined,
    handlers?: ContextMenuTriggerPropsLike,
    opener?: string,
  ): ContextMenuTriggerPropsLike
}

export type UseContextMenuLike = () => ContextMenuBindingsLike

export interface ContextMenuIconLike {
  readonly key: string
  readonly src?: string
}

export interface ContextMenuActionLike {
  readonly id: string
  readonly label: string
  readonly icon?: ContextMenuIconLike
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly separatorBefore?: boolean
  readonly failureLabel?: string
  readonly children?: readonly ContextMenuActionLike[]
  readonly run?: () => void | Promise<void>
}

export interface ContextMenusServiceLike {
  register(contribution: {
    readonly id: string
    readonly target: 'file' | 'directory'
    readonly order: number
    resolve(
      target: { readonly sessionId: string; readonly path: string },
      signal: AbortSignal,
    ): readonly ContextMenuActionLike[] | Promise<readonly ContextMenuActionLike[]>
  }): () => void
  notify?(text: string, success?: boolean): void
}

export function getWebTerminals(ctx: ClientContextLike): WebTerminalsServiceLike | undefined {
  const svc = ctx.get?.('webTerminals') as Partial<WebTerminalsServiceLike> | undefined
  if (!svc || typeof svc.view !== 'function' || typeof svc.close !== 'function' || typeof svc.recover !== 'function') {
    return undefined
  }
  return svc as WebTerminalsServiceLike
}

export function getSidebarRightTabs(ctx: ClientContextLike): SidebarRightTabRegistryLike | undefined {
  const svc = ctx.get?.('sidebarRightTabs') as Partial<SidebarRightTabRegistryLike> | undefined
  if (!svc || typeof svc.register !== 'function') return undefined
  return svc as SidebarRightTabRegistryLike
}

export function getSidebarRight(ctx: ClientContextLike): SidebarRightServiceLike | undefined {
  const svc = ctx.get?.('sidebarRight') as SidebarRightServiceLike | undefined
  return svc?.tabDomain && typeof svc.tabDomain.occurrence === 'function' ? svc : undefined
}

export function getSlots(ctx: ClientContextLike): SlotsServiceLike | undefined {
  const svc = ctx.get?.('slots') as Partial<SlotsServiceLike> | undefined
  if (!svc || typeof svc.register !== 'function') return undefined
  return svc as SlotsServiceLike
}

export function getBetterSidebar(ctx: ClientContextLike): BetterSidebarServiceLike | undefined {
  const svc = ctx.get?.('betterSidebar') as BetterSidebarServiceLike | undefined
  return svc && typeof svc === 'object' ? svc : undefined
}

export function getContextMenus(ctx: ClientContextLike): ContextMenusServiceLike | undefined {
  const svc = ctx.get?.('contextMenus') as Partial<ContextMenusServiceLike> | undefined
  if (!svc || typeof svc.register !== 'function') return undefined
  return svc as ContextMenusServiceLike
}
