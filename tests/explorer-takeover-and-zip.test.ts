import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createWorkspaceFolderZip, FsRouteError } from '../src/host/fs-service.js'
import { EXPLORER_TAB_ID, NATIVE_FILES_KIND } from '../src/shared/constants.js'
import type {
  ClientContextLike,
  ContextMenuActionLike,
  ContextMenusServiceLike,
  SidebarRightTabRegistryLike,
  SidebarRightTabSlotRecordLike,
  SlotsServiceLike,
} from '../src/client/runtime/client-types.js'
import { mountExplorerTab } from '../src/client/slots/sidebar-right/explorer-tab.js'

const tempDirs: string[] = []

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('createWorkspaceFolderZip', () => {
  it('zips nested UTF-8 files while skipping symlinks', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-sp-zip-'))
    const outside = await mkdtemp(join(tmpdir(), 'dsh-sp-outside-'))
    tempDirs.push(root, outside)

    const targetDir = join(root, '01-状态特效与视觉装饰')
    await mkdir(join(targetDir, 'nested'), { recursive: true })
    await writeFile(join(targetDir, 'hello.txt'), 'hello world\n', 'utf8')
    await writeFile(join(targetDir, 'nested', '中文.md'), '# 标题\n', 'utf8')
    await writeFile(join(outside, 'secret.txt'), 'secret', 'utf8')
    await symlink(join(outside, 'secret.txt'), join(targetDir, 'escape-link.txt'))

    const archive = await createWorkspaceFolderZip(root, targetDir)
    expect(archive.fileName).toBe('01-状态特效与视觉装饰.zip')
    expect(archive.buffer.readUInt32LE(0)).toBe(0x04034b50)
    const text = archive.buffer.toString('utf8')
    expect(text).toContain('01-状态特效与视觉装饰/hello.txt')
    expect(text).toContain('01-状态特效与视觉装饰/nested/中文.md')
    expect(text).not.toContain('escape-link.txt')
    expect(text).not.toContain('secret')
  })

  it('rejects paths escaping workspace root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-sp-zip-esc-'))
    tempDirs.push(root)
    await expect(createWorkspaceFolderZip(root, '../')).rejects.toBeInstanceOf(FsRouteError)
  })
})

describe('mountExplorerTab takeover & native context menus', () => {
  it('overrides competing files extension and restores it on dispose', async () => {
    const kinds = new Map<string, SidebarRightTabSlotRecordLike>()
    const ids = new Set<string>()
    let refreshes = 0

    const builtinEntry = {
      definition: { id: '@deepseek-ai/dsh-client-ui-sidebar-files', kind: NATIVE_FILES_KIND, priority: 'builtin' as const },
      band: 'builtin' as const,
    }
    const competingEntry = {
      definition: { id: 'dsh-better-sidebar:files', kind: NATIVE_FILES_KIND, priority: 'extension' as const },
      band: 'extension' as const,
    }
    ids.add(builtinEntry.definition.id)
    ids.add(competingEntry.definition.id)
    kinds.set(NATIVE_FILES_KIND, { inForce: competingEntry, shadowed: builtinEntry })

    const tabRegistry: SidebarRightTabRegistryLike = {
      kinds,
      ids,
      refresh: () => {
        refreshes += 1
      },
      register: (def) => {
        const held = kinds.get(def.kind)
        if (held && held.inForce.band === (def.priority ?? 'extension')) {
          throw new Error(`sidebarRight: tab kind "${def.kind}" is already registered (${held.inForce.band})`)
        }
        ids.add(def.id)
        const nextEntry = { definition: def, band: def.priority ?? ('extension' as const) }
        if (!held) {
          kinds.set(def.kind, { inForce: nextEntry, shadowed: undefined })
        } else {
          held.shadowed = held.inForce
          held.inForce = nextEntry
        }
        refreshes += 1
        return () => {
          ids.delete(def.id)
          const slot = kinds.get(def.kind)
          if (slot && slot.inForce === nextEntry) {
            if (slot.shadowed) {
              slot.inForce = slot.shadowed
              slot.shadowed = undefined
            } else {
              kinds.delete(def.kind)
            }
          }
          refreshes += 1
        }
      },
    }

    const registeredIconKeys: string[] = []
    const slots: SlotsServiceLike = {
      register: (opts) => {
        if (opts.name === 'contextMenu.icon' && opts.key) registeredIconKeys.push(opts.key)
        return () => {}
      },
    }

    const menuContribs: Array<{
      id: string
      target: 'file' | 'directory'
      order: number
      resolve: (
        target: { sessionId: string; path: string },
        signal: AbortSignal,
      ) => readonly ContextMenuActionLike[] | Promise<readonly ContextMenuActionLike[]>
    }> = []
    const contextMenus: ContextMenusServiceLike = {
      register: (c) => {
        menuContribs.push(c)
        return () => {}
      },
    }

    const ctx: ClientContextLike = {
      get: (name) => {
        if (name === 'sidebarRightTabs') return tabRegistry
        if (name === 'slots') return slots
        if (name === 'contextMenus') return contextMenus
        return undefined
      },
    }

    const dispose = mountExplorerTab(ctx)
    expect(dispose).not.toBeNull()
    expect(kinds.get(NATIVE_FILES_KIND)?.inForce.definition.id).toBe(EXPLORER_TAB_ID)
    expect(kinds.get(NATIVE_FILES_KIND)?.shadowed?.definition.id).toBe(builtinEntry.definition.id)
    expect(registeredIconKeys).toContain('sidebar-plus.upload')
    expect(registeredIconKeys).toContain('sidebar-plus.archive')
    expect(registeredIconKeys).toContain('sidebar-plus.add-to-chat')
    expect(registeredIconKeys).toContain('sidebar-plus.rename')
    expect(registeredIconKeys).toContain('sidebar-plus.delete')

    const dirContrib = menuContribs.find((c) => c.target === 'directory')
    expect(dirContrib).toBeDefined()
    const actions = await dirContrib!.resolve(
      { sessionId: 's1', path: '/tmp/work/dir' },
      new AbortController().signal,
    )
    expect(actions.length).toBeGreaterThanOrEqual(8)
    expect(actions[0]?.separatorBefore).toBeFalsy()
    for (const action of actions) {
      expect(action.icon?.key).toBeTruthy()
      expect(registeredIconKeys).toContain(action.icon!.key)
    }
    expect(actions.map((a) => a.id)).toEqual(
      expect.arrayContaining([
        'upload-here',
        'new-folder',
        'new-file',
        'download-zip',
        'add-to-chat',
        'copy-rel-path',
        'copy-abs-path',
        'rename',
        'delete',
      ]),
    )

    dispose?.()
    expect(kinds.get(NATIVE_FILES_KIND)?.inForce.definition.id).toBe('dsh-better-sidebar:files')
    expect(refreshes).toBeGreaterThan(0)
  })
})
