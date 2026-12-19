import fs from 'node:fs';
import { parseArgs, boolOption, stringOption } from '../args.js';
import {
  openContext,
  out,
  err,
  printJson,
  formatFinding,
  EXIT_OK,
  EXIT_FAIL,
  EXIT_LINT,
  type AppContext,
} from '../context.js';
import { parseFrontmatter, stringifyFrontmatter, type PageFields } from '../frontmatter.js';
import { firstH1, readStdinText } from '../localtree.js';
import { hasErrors, lintTree, type LintFinding } from '../lint.js';
import { createMarkdownRenderer } from '../markdown/index.js';
import { baseNameOf, humanizeName, pagePathToWrite } from '../paths.js';
import { extractPageFields } from '../localtree.js';
import type { PageInput, WikiPage } from '../api.js';
import type { SiteContext } from '../site.js';

export function pageFieldsOf(page: WikiPage): PageFields {
  return {
    title: page.title,
    description: page.description ? page.description.trim() : undefined,
    tags: page.tags && page.tags.length > 0 ? page.tags : undefined,
    icon: page.icon ? page.icon.trim() : undefined,
    iconColor: page.iconColor ? page.iconColor.trim() : undefined,
  };
}

function pageToMarkdown(page: WikiPage): string {
  return stringifyFrontmatter(pageFieldsOf(page), page.content ?? '');
}

function sameTags(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const setA = new Set(a);
  return b.every((tag) => setA.has(tag));
}

interface PreparedPageFile {
  body: string;
  fields: PageFields;
  title: string;
  findings: LintFinding[];
  data: Record<string, unknown>;
  frontmatterError: string | null;
  fieldErrors: string[];
}

async function preparePageFile(
  displayName: string,
  text: string,
  wikiPath: string,
  site: SiteContext
): Promise<PreparedPageFile> {
  const parsed = parseFrontmatter(text);
  const { fields, errors } = extractPageFields(parsed.data);
  const title = fields.title || firstH1(parsed.body) || humanizeName(baseNameOf(wikiPath)) || 'Untitled';
  const findings = await lintTree(
    {
      prefix: '',
      pages: [
        {
          fileRelPath: displayName,
          wikiPath,
          relWikiPath: wikiPath,
          data: parsed.data,
          body: parsed.body,
          frontmatterError: parsed.error,
          fieldErrors: errors,
          fields,
          title,
        },
      ],
      assets: [],
      folders: [],
    },
    site,
    { checkReferences: false }
  );
  return {
    body: parsed.body,
    fields,
    title,
    findings,
    data: parsed.data,
    frontmatterError: parsed.error,
    fieldErrors: errors,
  };
}

async function readFileArg(fileArg: string): Promise<string> {
  if (fileArg === '-') {
    return readStdinText();
  }
  return fs.readFileSync(fileArg, 'utf8');
}

function failFindings(findings: LintFinding[], json: boolean, what: string): number {
  if (json) {
    printJson({ ok: false, stage: 'lint', findings });
  } else {
    for (const finding of findings) {
      err(formatFinding(finding));
    }
    err(
      `${findings.filter((f) => f.severity === 'error').length} lint error(s): ${what} aborted (use --force to proceed anyway, or --no-lint to skip lint)`
    );
  }
  return EXIT_LINT;
}

function renderFor(ctx: AppContext, wikiPath: string, body: string): string {
  return createMarkdownRenderer(ctx.site.markdownConfig).render(body, {
    pagePath: wikiPath,
    pageExtensions: ctx.site.pageExtensions,
  });
}

async function pageGet(argv: string[]): Promise<number> {
  const args = parseArgs(argv, { profile: 'string', json: 'boolean' });
  const rawPath = args.positionals[0];
  if (!rawPath) {
    throw new Error('Usage: wiki page get <path>');
  }
  const wikiPath = pagePathToWrite(rawPath);
  const ctx = await openContext(stringOption(args, 'profile'));
  const page = await ctx.client.getPageByPath(wikiPath, {
    withContent: true,
    locale: ctx.site.locale,
  });
  if (!page) {
    err(`No page at "${wikiPath}".`);
    return EXIT_FAIL;
  }
  if (boolOption(args, 'json')) {
    printJson(page);
  } else {
    process.stdout.write(pageToMarkdown(page) + (pageToMarkdown(page).endsWith('\n') ? '' : '\n'));
  }
  return EXIT_OK;
}

async function pageCreate(argv: string[]): Promise<number> {
  const args = parseArgs(
    argv,
    {
      file: 'string',
      force: 'boolean',
      'no-lint': 'boolean',
      message: 'string',
      profile: 'string',
      json: 'boolean',
    },
    { '-m': 'message' }
  );
  const rawPath = args.positionals[0];
  const fileArg = stringOption(args, 'file');
  if (!rawPath || !fileArg) {
    throw new Error('Usage: wiki page create <path> --file <file|->');
  }
  const wikiPath = pagePathToWrite(rawPath);
  const json = boolOption(args, 'json');
  const ctx = await openContext(stringOption(args, 'profile'));
  const text = await readFileArg(fileArg);

  if (!boolOption(args, 'no-lint')) {
    const prepared = await preparePageFile(fileArg, text, wikiPath, ctx.site);
    if (!json) {
      for (const finding of prepared.findings) {
        err(formatFinding(finding));
      }
    }
    if (hasErrors(prepared.findings) && !boolOption(args, 'force')) {
      return failFindings(prepared.findings, json, 'create');
    }
  }

  const parsed = parseFrontmatter(text);
  const { fields } = extractPageFields(parsed.data);
  const title = fields.title || firstH1(parsed.body) || humanizeName(baseNameOf(wikiPath)) || 'Untitled';
  const reason = (stringOption(args, 'message') || `Created ${wikiPath}`).trim();
  if (reason.length < 3) {
    throw new Error('--message must be at least 3 characters');
  }
  const body: PageInput = {
    path: wikiPath,
    locale: ctx.site.locale,
    title,
    editor: 'markdown',
    content: parsed.body,
    render: renderFor(ctx, wikiPath, parsed.body),
    reasonForChange: reason,
  };
  if (fields.description) body.description = fields.description;
  if (fields.icon) body.icon = fields.icon;
  if (fields.iconColor) body.iconColor = fields.iconColor;
  if (fields.tags && fields.tags.length > 0) body.tags = fields.tags;

  const result = await ctx.client.createPage(body);
  if (json) {
    printJson({ ok: true, page: result.page });
  } else {
    out(`created page ${wikiPath}`);
  }
  return EXIT_OK;
}

async function pageUpdate(argv: string[]): Promise<number> {
  const args = parseArgs(
    argv,
    {
      file: 'string',
      force: 'boolean',
      'no-lint': 'boolean',
      message: 'string',
      profile: 'string',
      json: 'boolean',
    },
    { '-m': 'message' }
  );
  const rawPath = args.positionals[0];
  const fileArg = stringOption(args, 'file');
  if (!rawPath || !fileArg) {
    throw new Error('Usage: wiki page update <path> --file <file|->');
  }
  const wikiPath = pagePathToWrite(rawPath);
  const json = boolOption(args, 'json');
  const ctx = await openContext(stringOption(args, 'profile'));
  const text = await readFileArg(fileArg);

  if (!boolOption(args, 'no-lint')) {
    const prepared = await preparePageFile(fileArg, text, wikiPath, ctx.site);
    if (!json) {
      for (const finding of prepared.findings) {
        err(formatFinding(finding));
      }
    }
    if (hasErrors(prepared.findings) && !boolOption(args, 'force')) {
      return failFindings(prepared.findings, json, 'update');
    }
  }

  const existing = await ctx.client.getPageByPath(wikiPath, {
    withContent: true,
    locale: ctx.site.locale,
  });
  if (!existing) {
    err(`No page at "${wikiPath}".`);
    return EXIT_FAIL;
  }
  if (existing.editor !== 'markdown' && existing.editor !== 'visual') {
    throw new Error(`The page at "${wikiPath}" uses the "${existing.editor}" editor; refusing to overwrite it.`);
  }

  const parsed = parseFrontmatter(text);
  const { fields } = extractPageFields(parsed.data);
  const title = fields.title || firstH1(parsed.body) || humanizeName(baseNameOf(wikiPath)) || 'Untitled';
  const changed =
    (existing.content ?? '') !== parsed.body ||
    existing.title !== title ||
    (existing.description ?? '') !== (fields.description ?? '') ||
    (existing.icon ?? '') !== (fields.icon ?? '') ||
    (existing.iconColor ?? '') !== (fields.iconColor ?? '') ||
    !sameTags(existing.tags ?? [], fields.tags ?? []);
  if (!changed) {
    if (json) {
      printJson({ ok: true, changed: false, page: existing });
    } else {
      out(`unchanged page ${wikiPath}`);
    }
    return EXIT_OK;
  }

  const reason = (stringOption(args, 'message') || `Updated ${wikiPath}`).trim();
  if (reason.length < 3) {
    throw new Error('--message must be at least 3 characters');
  }
  const body: PageInput = {
    title,
    description: fields.description ?? '',
    icon: fields.icon ?? '',
    iconColor: fields.iconColor ?? '',
    tags: fields.tags ?? [],
    content: parsed.body,
    render: renderFor(ctx, wikiPath, parsed.body),
    reasonForChange: reason,
  };
  const result = await ctx.client.updatePage(existing.id, body);
  if (json) {
    printJson({ ok: true, changed: true, page: result.page ?? existing });
  } else {
    out(`updated page ${wikiPath}`);
  }
  return EXIT_OK;
}

async function pageDelete(argv: string[]): Promise<number> {
  const args = parseArgs(argv, { yes: 'boolean', profile: 'string', json: 'boolean' });
  const rawPath = args.positionals[0];
  if (!rawPath) {
    throw new Error('Usage: wiki page delete <path> --yes');
  }
  if (!boolOption(args, 'yes')) {
    err('Refusing to delete without --yes.');
    return EXIT_FAIL;
  }
  const wikiPath = pagePathToWrite(rawPath);
  const ctx = await openContext(stringOption(args, 'profile'));
  const page = await ctx.client.getPageByPath(wikiPath, { withContent: false, locale: ctx.site.locale });
  if (!page) {
    err(`No page at "${wikiPath}".`);
    return EXIT_FAIL;
  }
  await ctx.client.deletePage(page.id);
  if (boolOption(args, 'json')) {
    printJson({ ok: true, deleted: wikiPath });
  } else {
    out(`deleted page ${wikiPath}`);
  }
  return EXIT_OK;
}

async function pageMove(argv: string[]): Promise<number> {
  const args = parseArgs(argv, { 'no-links': 'boolean', profile: 'string', json: 'boolean' });
  const [rawPath, rawNewPath] = args.positionals;
  if (!rawPath || !rawNewPath) {
    throw new Error('Usage: wiki page move <path> <newPath> [--no-links]');
  }
  const wikiPath = pagePathToWrite(rawPath);
  const newPath = pagePathToWrite(rawNewPath);
  const ctx = await openContext(stringOption(args, 'profile'));
  const page = await ctx.client.getPageByPath(wikiPath, { withContent: false, locale: ctx.site.locale });
  if (!page) {
    err(`No page at "${wikiPath}".`);
    return EXIT_FAIL;
  }
  const updateLinks = !boolOption(args, 'no-links');
  const result = await ctx.client.movePage(page.id, { path: newPath, updateLinks });
  if (boolOption(args, 'json')) {
    printJson({ ok: true, from: wikiPath, to: newPath, updateLinks, result });
  } else {
    out(`moved page ${wikiPath} -> ${newPath}${updateLinks ? ' (links rewritten)' : ''}`);
  }
  return EXIT_OK;
}

export async function pageCommand(argv: string[]): Promise<number> {
  const sub = argv[0];
  const rest = argv.slice(1);
  switch (sub) {
    case 'get':
      return pageGet(rest);
    case 'create':
      return pageCreate(rest);
    case 'update':
      return pageUpdate(rest);
    case 'delete':
      return pageDelete(rest);
    case 'move':
      return pageMove(rest);
    default:
      throw new Error('Usage: wiki page <get|create|update|delete|move> ...');
  }
}
