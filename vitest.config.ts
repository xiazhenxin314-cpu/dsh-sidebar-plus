import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

/**
 * `@deepseek-ai/dsh-client-ui-primitives/client` is supplied by the running DSH
 * host at runtime and is deliberately externalized from the client bundle, so
 * it never exists in `node_modules`. Point the test resolver at a local stub so
 * component tests can import the explorer sources.
 */
const dshPrimitivesStub = fileURLToPath(new URL('./tests/stubs/dsh-primitives.tsx', import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@deepseek-ai/dsh-client-ui-primitives/client': dshPrimitivesStub,
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
})
