import { parseArgs, boolOption, stringOption } from '../args.js';
import { openContext, out, printJson, EXIT_OK } from '../context.js';
import { pagePathToWrite } from '../paths.js';

export async function treeCommand(argv: string[]): Promise<number> {
  const args = parseArgs(argv, { profile: 'string', json: 'boolean', depth: 'number' });
  const rawPath = args.positionals[0];
  const prefix = rawPath ? pagePathToWrite(rawPath) : '';
  const depth = typeof args.options.depth === 'number' ? args.options.depth : 0;
  const ctx = await openContext(stringOption(args, 'profile'));
  const entries = await ctx.client.listTree({
    parentPath: prefix || undefined,
    locale: ctx.site.locale,
    depth: Math.min(Math.max(depth, 0), 10),
    types: ['folder', 'page', 'asset'],
  });
  if (boolOption(args, 'json')) {
    printJson(entries);
    return EXIT_OK;
  }
  if (entries.length === 0) {
    out(`(nothing under ${prefix || '/'})`);
    return EXIT_OK;
  }
  for (const entry of entries) {
    const path = entry.folderPath ? `${entry.folderPath}/${entry.fileName}` : entry.fileName;
    out(`${entry.type.padEnd(6)} ${path}${entry.title && entry.title !== entry.fileName ? `  — ${entry.title}` : ''}`);
  }
  return EXIT_OK;
}

export async function searchCommand(argv: string[]): Promise<number> {
  const args = parseArgs(argv, { profile: 'string', json: 'boolean', limit: 'number' });
  const query = args.positionals.join(' ').trim();
  if (!query) {
    throw new Error('Usage: wiki search <query>');
  }
  const limit = typeof args.options.limit === 'number' ? Math.min(Math.max(args.options.limit, 1), 100) : 25;
  const ctx = await openContext(stringOption(args, 'profile'));
  const { results } = await ctx.client.searchPages(query, limit);
  if (boolOption(args, 'json')) {
    printJson(results);
    return EXIT_OK;
  }
  if (results.length === 0) {
    out('(no results)');
    return EXIT_OK;
  }
  for (const page of results) {
    out(`${page.path} — ${page.title}${page.description ? ` — ${page.description}` : ''}`);
  }
  return EXIT_OK;
}
