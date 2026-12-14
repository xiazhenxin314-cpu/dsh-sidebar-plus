import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  formatMtime,
  formatSize,
  nextFlatSort,
  sortFlatEntries,
} from '../src/client/features/explorer/flat-sort.js'
import {
  applyReferenceDragData,
  formatAtReference,
  formatBatchReferences,
} from '../src/client/features/explorer/reference-drag.js'
import {
  clipboardReadable,
  contextMenuActionFor,
  isCopyShortcut,
  isPasteShortcut,
  isSigintShortcut,
} from '../src/client/features/terminal/clipboard.js'
import { isLikelyImeKey } from '../src/client/features/terminal/ime-guard.js'
import { contextMenuGuard, shouldSkipSynthetic } from '../src/client/features/terminal/touch-guard.js'
import {
  createWorkspaceFile,
  createWorkspaceFolder,
  deleteWorkspaceEntries,
  FsRouteError,
  listWorkspaceDirectory,
  renameWorkspaceEntry,
  resolveWorkspaceFileForDownload,
  uploadWorkspaceFiles,
} from '../src/host/fs-service.js'
import { activateFeature, getFeatureSnapshot, subscribeFeatureState } from '../src/host/state.js'

describe('terminal clipboard & touch guard', () => {
  it('follows PuTTY right-click convention', () => {
    expect(contextMenuActionFor(true)).toBe('copy')
    expect(contextMenuActionFor(false)).toBe('paste')
  })

  it('keeps bare Ctrl+C as SIGINT while Ctrl+Shift+C / Cmd+C copy', () => {
    const bareCtrlC = { ctrlKey: true, key: 'c', code: 'KeyC' }
    expect(isSigintShortcut(bareCtrlC)).toBe(true)
    expect(isCopyShortcut(bareCtrlC)).toBe(false)

    expect(isCopyShortcut({ ctrlKey: true, shiftKey: true, key: 'C', code: 'KeyC' })).toBe(true)
    expect(isCopyShortcut({ metaKey: true, key: 'c', code: 'KeyC' })).toBe(true)
    expect(isCopyShortcut({ ctrlKey: true, altKey: true, shiftKey: true, key: 'C' })).toBe(false)
  })

  it('recognizes paste shortcuts and ignores Alt combos', () => {
    expect(isPasteShortcut({ ctrlKey: true, key: 'v' })).toBe(true)
    expect(isPasteShortcut({ ctrlKey: true, shiftKey: true, code: 'KeyV' })).toBe(true)
    expect(isPasteShortcut({ metaKey: true, key: 'v' })).toBe(true)
    expect(isPasteShortcut({ ctrlKey: true, altKey: true, key: 'v' })).toBe(false)
    expect(clipboardReadable({ clipboard: { readText: () => Promise.resolve('') } })).toBe(true)
    expect(clipboardReadable({})).toBe(false)
  })

  it('prevents double-firing between native and synthetic contextmenu', () => {
    expect(contextMenuGuard(1000, true, 1500)).toBe('block')
    expect(contextMenuGuard(1600, true, 1500)).toBe('mark-native')
    expect(shouldSkipSynthetic(1000, 1500)).toBe(true)
    expect(shouldSkipSynthetic(1600, 1500)).toBe(false)
  })

  it('detects IME composing keys conservatively', () => {
    expect(isLikelyImeKey({ isComposing: true })).toBe(true)
    expect(isLikelyImeKey({ keyCode: 229 })).toBe(true)
    expect(isLikelyImeKey({ key: 'Process' })).toBe(true)
    expect(isLikelyImeKey({ key: 'Enter', keyCode: 13, isComposing: false })).toBe(false)
  })
})

describe('explorer sorting & @ references', () => {
  const sample = [
    { name: 'file10.ts', isDir: false, size: 500, mtimeMs: 1000 },
    { name: 'file2.ts', isDir: false, size: 1200, mtimeMs: 3000 },
    { name: 'alpha.md', isDir: false, size: 200, mtimeMs: 2000 },
    { name: 'zeta', isDir: true, mtimeMs: 500 },
    { name: 'beta', isDir: true, mtimeMs: 4000 },
  ]

  it('always keeps folders before files and uses numeric name collation', () => {
    const sorted = sortFlatEntries(sample, { key: 'name', dir: 'asc' })
    expect(sorted.map((e) => e.name)).toEqual(['beta', 'zeta', 'alpha.md', 'file2.ts', 'file10.ts'])
  })

  it('sorts by size and mtime descending on first click', () => {
    const sizeSort = nextFlatSort({ key: 'name', dir: 'asc' }, 'size')
    expect(sizeSort).toEqual({ key: 'size', dir: 'desc' })
    const bySize = sortFlatEntries(sample, sizeSort)
    expect(bySize.slice(2).map((e) => e.name)).toEqual(['file2.ts', 'file10.ts', 'alpha.md'])

    const mtimeSort = nextFlatSort({ key: 'name', dir: 'asc' }, 'mtime')
    expect(mtimeSort).toEqual({ key: 'mtime', dir: 'desc' })
    const byMtime = sortFlatEntries(sample, mtimeSort)
    expect(byMtime.slice(0, 2).map((e) => e.name)).toEqual(['beta', 'zeta'])
  })

  it('formats sizes, timestamps, and @ references', () => {
    expect(formatSize(512)).toBe('512 B')
    expect(formatSize(2048)).toBe('2.0 KB')
    expect(formatMtime(Date.UTC(2026, 0, 2, 3, 4))).toMatch(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
    expect(formatAtReference('/ws/src/app.ts', '/ws')).toBe('@src/app.ts')
    expect(formatAtReference('/ws/my folder/a.ts', '/ws')).toBe('@"my folder/a.ts"')
    expect(formatBatchReferences(['/ws/a.ts', '/ws/b c.ts'], '/ws')).toBe('@a.ts @"b c.ts"')

    const bag = new Map<string, string>()
    applyReferenceDragData(
      {
        effectAllowed: 'none',
        setData: (k, v) => bag.set(k, v),
      },
      ['/ws/a.ts'],
      '/ws',
    )
    expect(bag.get('text/plain')).toBe('@a.ts')
  })
})

describe('host fs-service security & operations', () => {
  let rootDir = ''
  let outsideDir = ''

  beforeEach(async () => {
    rootDir = await mkdtemp(join(tmpdir(), 'dsh-sp-root-'))
    outsideDir = await mkdtemp(join(tmpdir(), 'dsh-sp-out-'))
    await writeFile(join(rootDir, 'hello.txt'), 'hello world', 'utf8')
    await mkdir(join(rootDir, 'sub'))
    await writeFile(join(rootDir, 'sub', 'nested.md'), '# hi', 'utf8')
    await symlink(join(rootDir, 'missing-target'), join(rootDir, 'broken-link'))
    await symlink(outsideDir, join(rootDir, 'escape-link'))
  })

  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true })
    await rm(outsideDir, { recursive: true, force: true })
  })

  it('lists directory with size/mtimeMs and flags broken symlinks', async () => {
    const res = await listWorkspaceDirectory({ workspaceRoot: rootDir })
    expect(res.parent).toBeNull()
    const hello = res.entries.find((e) => e.name === 'hello.txt')
    expect(hello?.isDir).toBe(false)
    expect(hello?.size).toBe(11)
    expect(typeof hello?.mtimeMs).toBe('number')
    const broken = res.entries.find((e) => e.name === 'broken-link')
    expect(broken?.broken).toBe(true)
  })

  it('blocks path traversal and symlink escapes outside workspace root', async () => {
    await expect(listWorkspaceDirectory({ workspaceRoot: rootDir, dir: '..' })).rejects.toMatchObject({
      status: 403,
    })
    await expect(
      listWorkspaceDirectory({ workspaceRoot: rootDir, dir: 'escape-link' }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('creates folders/files and rejects duplicates & invalid names', async () => {
    const folder = await createWorkspaceFolder(rootDir, undefined, 'docs')
    expect(folder.endsWith('/docs')).toBe(true)
    await expect(createWorkspaceFolder(rootDir, undefined, 'docs')).rejects.toBeInstanceOf(FsRouteError)

    const file = await createWorkspaceFile(rootDir, 'docs', 'note.txt')
    expect(file.endsWith('/docs/note.txt')).toBe(true)
    await expect(createWorkspaceFile(rootDir, 'docs', '../evil.txt')).rejects.toMatchObject({ status: 400 })
  })

  it('uploads nested folder files and rejects traversal or symlink overwrite', async () => {
    const res = await uploadWorkspaceFiles(rootDir, undefined, [
      { relativePath: 'up/a/test.txt', contentBase64: Buffer.from('abc123').toString('base64') },
    ])
    expect(res.count).toBe(1)
    expect(await readFile(join(rootDir, 'up/a/test.txt'), 'utf8')).toBe('abc123')

    await expect(
      uploadWorkspaceFiles(rootDir, undefined, [
        { relativePath: '../escape.txt', contentBase64: Buffer.from('x').toString('base64') },
      ]),
    ).rejects.toMatchObject({ status: 400 })

    await expect(
      uploadWorkspaceFiles(rootDir, undefined, [
        { relativePath: 'broken-link', contentBase64: Buffer.from('x').toString('base64') },
      ]),
    ).rejects.toMatchObject({ status: 403 })
  })
})

describe('host activation state registry', () => {
  it('toggles subpath flags and notifies subscribers cleanly', () => {
    const seen: boolean[] = []
    const unsub = subscribeFeatureState((snap) => seen.push(snap.terminal))
    const dispose = activateFeature('terminal')
    expect(getFeatureSnapshot().terminal).toBe(true)
    dispose()
    expect(getFeatureSnapshot().terminal).toBe(false)
    unsub()
    expect(seen).toEqual([true, false])
  })
})

describe('built client bundle vm-load contract', () => {
  it('registers with window.__ModuleLoader__ and exports name + apply', async () => {
    const bundlePath = join(process.cwd(), 'lib', 'client.js')
    const code = await readFile(bundlePath, 'utf8')
    let registeredId = ''
    let factoryFn: ((req: (id: string) => unknown) => Record<string, unknown>) | undefined

    const sandbox = {
      window: {
        __ModuleLoader__: {
          load(entry: { id: string; factory: (req: (id: string) => unknown) => Record<string, unknown> }) {
            registeredId = entry.id
            factoryFn = entry.factory
          },
        },
      },
      self: {} as Record<string, unknown>,
      globalThis: {} as Record<string, unknown>,
      navigator: { userAgent: "Mozilla/5.0", platform: "Linux" },
      console,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    }
    sandbox.globalThis = sandbox;
    sandbox.self = sandbox
    vm.runInNewContext(code, sandbox)

    expect(registeredId).toBe('@xiaoxia/dsh-sidebar-plus')
    expect(typeof factoryFn).toBe('function')

    const stubRequire = (id: string): unknown => {
      if (id === 'react' || id === 'react/jsx-runtime') {
        return {
          jsx: () => null,
          jsxs: () => null,
          Fragment: Symbol('Fragment'),
          useCallback: (fn: unknown) => fn,
          useEffect: () => {},
          useLayoutEffect: () => {},
          useMemo: (fn: () => unknown) => fn(),
          useRef: () => ({ current: null }),
          useState: (init: unknown) => [init, () => {}],
          useSyncExternalStore: () => undefined,
        }
      }
      return {}
    }

    const exported = factoryFn!(stubRequire)
    expect(exported['name']).toBe('sidebar-plus')
    expect(typeof exported['apply']).toBe('function')
  })
})

describe('adversarial regression tests', () => {
  it('blocks symlink directory creation outside workspace during upload', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-sp-root-'))
    const outside = await mkdtemp(join(tmpdir(), 'dsh-sp-out-'))
    try {
      await symlink(outside, join(root, 'escape-link'))
      await expect(
        uploadWorkspaceFiles(root, undefined, [
          { relativePath: 'escape-link/nested/pwn.txt', contentBase64: Buffer.from('x').toString('base64') },
        ]),
      ).rejects.toMatchObject({ status: 403 })
      // Verify nested directory was NOT created outside the workspace!
      const outsideEntries = await readdir(outside)
      expect(outsideEntries).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('masks external symlink metadata in directory listing and allows ..env inside root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-sp-list-'))
    const outside = await mkdtemp(join(tmpdir(), 'dsh-sp-ext-'))
    try {
      await writeFile(join(outside, 'secret.txt'), 'top-secret-12345')
      await symlink(join(outside, 'secret.txt'), join(root, 'ext-link'))
      await writeFile(join(root, '..env'), 'KEY=1')

      const listing = await listWorkspaceDirectory({ workspaceRoot: root, includeHidden: true, includeStat: true })
      const linkEntry = listing.entries.find((e) => e.name === 'ext-link')
      expect(linkEntry?.broken).toBe(true)
      expect(linkEntry?.size).toBeUndefined()
      expect(listing.entries.some((e) => e.name === '..env')).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('ref-counts overlapping feature activations so reload #1 dispose never disables reload #2', () => {
    const d1 = activateFeature('terminal')
    const d2 = activateFeature('terminal')
    expect(getFeatureSnapshot().terminal).toBe(true)
    d1()
    d1() // idempotent double-dispose
    expect(getFeatureSnapshot().terminal).toBe(true)
    d2()
    expect(getFeatureSnapshot().terminal).toBe(false)
  })

  it('prevents workspaceRoot prefix collision and escapes quotes in formatAtReference', () => {
    expect(formatAtReference('/work/app-2/file.ts', '/work/app')).toBe('@/work/app-2/file.ts')
    expect(formatAtReference('/work/app/a "b" c.txt', '/work/app')).toBe('@"a \\"b\\" c.txt"')
  })

  it('enforces strict DSH runtime externals allowlist in built lib/client.js', async () => {
    const code = await readFile(join(process.cwd(), 'lib/client.js'), 'utf8')
    const reqs = Array.from(new Set(code.match(/require\(["'][^"']+["']\)/g) ?? []))
    // Host-provided modules only: the client loader resolves these at runtime.
    const allowed = new Set([
      'require("react")',
      'require("react/jsx-runtime")',
      'require("react/jsx-dev-runtime")',
      'require("@deepseek-ai/dsh-client-ui-primitives/client")',
    ])
    for (const r of reqs) {
      expect(allowed.has(r)).toBe(true)
    }
  })

  it('renames, downloads, and deletes confined entries while blocking root/symlink escapes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-sp-ops-'))
    const outside = await mkdtemp(join(tmpdir(), 'dsh-sp-ops-out-'))
    try {
      await writeFile(join(root, 'a.txt'), 'hello', 'utf8')
      await writeFile(join(outside, 'secret.txt'), 'nope', 'utf8')
      await symlink(join(outside, 'secret.txt'), join(root, 'ext-file'))

      const renamed = await renameWorkspaceEntry(root, join(root, 'a.txt'), 'b.txt')
      expect(renamed.newPath).toBe(join(root, 'b.txt'))
      await expect(renameWorkspaceEntry(root, root, 'evil')).rejects.toMatchObject({ status: 403 })

      const dl = await resolveWorkspaceFileForDownload(root, join(root, 'b.txt'))
      expect(dl.fileName).toBe('b.txt')
      expect(dl.size).toBe(5)
      await expect(resolveWorkspaceFileForDownload(root, join(root, 'ext-file'))).rejects.toMatchObject({ status: 403 })

      // Deleting a symlink removes ONLY the symlink, never the external target!
      const delRes = await deleteWorkspaceEntries(root, [join(root, 'ext-file'), join(root, 'b.txt')])
      expect(delRes.count).toBe(2)
      expect(await readFile(join(outside, 'secret.txt'), 'utf8')).toBe('nope')
      await expect(deleteWorkspaceEntries(root, [root])).rejects.toMatchObject({ status: 403 })
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  })
})
