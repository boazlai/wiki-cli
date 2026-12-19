import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);

await build({
  entryPoints: [fileURLToPath(new URL('./src/cli.ts', root))],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: fileURLToPath(new URL('./dist/cli.js', root)),
  alias: {
    'markdown-it/lib/token.mjs': fileURLToPath(
      new URL('./src/markdown/vendor/modules/markdown-it-token.js', root)
    ),
  },
  banner: {
    js: [
      '#!/usr/bin/env node',
      "import { createRequire as __createRequire } from 'node:module';",
      'const require = __createRequire(import.meta.url);',
    ].join('\n'),
  },
  logLevel: 'info',
});
