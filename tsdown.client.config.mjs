import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'tsdown'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

const DSH_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-ui-primitives/client',
]

export default defineConfig({
  entry: {
    client: 'src/client/index.tsx',
  },
  outDir: 'lib',
  format: ['cjs'],
  platform: 'browser',
  target: 'es2022',
  dts: false,
  clean: false,
  minify: false,
  sourcemap: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
  },
  external: DSH_EXTERNALS,
  noExternal: [/^@xterm\//],
  outputOptions(options) {
    return {
      ...options,
      entryFileNames: '[name].js',
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {\nconst module = { exports: {} };\nconst exports = module.exports;\n`,
      footer: `\nreturn module.exports;\n} });\n`,
    }
  },
  onSuccess() {
    const jsPath = resolve('lib/client.js')
    const cssPath = resolve('lib/client.css')
    if (!existsSync(cssPath)) return
    const cssText = readFileSync(cssPath, 'utf8')
    const jsText = readFileSync(jsPath, 'utf8')
    const injectSnippet = [
      `if (typeof document !== 'undefined') {`,
      `  let __el = document.getElementById('dsh-sidebar-plus-bundle-css');`,
      `  if (!__el) {`,
      `    __el = document.createElement('style');`,
      `    __el.id = 'dsh-sidebar-plus-bundle-css';`,
      `    document.head.appendChild(__el);`,
      `  }`,
      `  __el.textContent = ${JSON.stringify(cssText)};`,
      `}`,
      `return module.exports;`,
    ].join('\n')
    const marker = 'return module.exports;'
    const idx = jsText.lastIndexOf(marker)
    if (idx === -1) {
      throw new Error('Failed to locate factory return marker in lib/client.js')
    }
    const merged = jsText.slice(0, idx) + injectSnippet + jsText.slice(idx + marker.length)
    writeFileSync(jsPath, merged, 'utf8')
    rmSync(cssPath, { force: true })
  },
})
