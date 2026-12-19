/**
 * `markdown-it`'s `Token` class, at the specifier a plugin still asks for.
 *
 * markdown-it 15 removed its package-internal subpath exports (`markdown-it/lib/*`) and moved the
 * parser internals onto the main export as static classes. `markdown-it-mdc` has not caught up — it
 * still does `import TokenClass from 'markdown-it/lib/token.mjs'`, which now resolves to nothing.
 * The build aliases that dead specifier here (see `scripts/build.mjs` and `vitest.config.ts`), the
 * same way Wiki.js's own vite config does.
 */
import MarkdownIt from 'markdown-it';

export default MarkdownIt.Token;
