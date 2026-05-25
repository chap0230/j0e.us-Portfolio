import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Vitest 4 ships Vite 8, which uses Rolldown as its bundler.  Rolldown
  // does not auto-transform JSX in .tsx files the way esbuild did, so the
  // `esbuild: { jsx: 'automatic' }` shortcut that worked under vitest 1
  // no longer applies.  `@vitejs/plugin-react` adds the JSX transform
  // (plus a few other React-aware niceties) so our .tsx component tests
  // parse correctly.
  plugins: [react()],
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    // Global cleanup hook — see `vitest.setup.ts` for the rationale.
    setupFiles: ['./vitest.setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts', 'components/**/*.tsx'],
      exclude: ['src/**/*.{test,spec}.{ts,tsx}', 'src/types/**'],
    },
  },
  resolve: {
    alias: {
      '@/types': resolve(__dirname, 'src/types/index.ts'),
      '@/lib': resolve(__dirname, 'src/lib'),
    },
  },
});
