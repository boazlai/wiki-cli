import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      'markdown-it/lib/token.mjs': fileURLToPath(
        new URL('./src/markdown/vendor/modules/markdown-it-token.js', import.meta.url)
      ),
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    server: {
      deps: {
        inline: ['markdown-it-mdc'],
      },
    },
  },
});
