import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    // A page's whole walk, and a password's hash, take more than 5 s on a busy machine
    testTimeout: 20_000,
    // The pages' tests (`@vitest-environment happy-dom`): no stylesheet is fetched
    environmentOptions: {
      happyDOM: { settings: { handleDisabledFileLoadingAsSuccess: true } },
    },
  },
})
