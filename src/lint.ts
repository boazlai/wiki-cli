import { createMarkdownRenderer, type WikiMarkdownRenderer } from './markdown/index.js';
import { FRONTMATTER_KEYS } from './frontmatter.js';
import {
  folderPathOf,
  baseNameOf,
  isUnderPath,
  isValidPathSegment,
  normalizePagePath,
  pathLength,
  MAX_PAGE_PATH_LENGTH,
} from './paths.js';
import type { LocalAsset, LocalFolder, LocalPage } from './localtree.js';
import type { SiteContext } from './site.js';

export type LintSeverity = 'error' | 'warning';

export interface LintFinding {
  severity: LintSeverity;
  file: string;
  line?: number;
  rule: string;
  message: string;
}

export interface RemoteChecker {
  pageExists(wikiPath: string): Promise<boolean>;
  assetExists(wikiPath: string): Promise<boolean>;
  blockExists(tag: string): Promise<boolean>;
}

export interface LintOptions {
  /** Check that page and file references resolve to something. Off for single-file lint. */
  checkReferences?: boolean;
  remote?: RemoteChecker;
}

export interface LintInput {
  prefix: string;
  pages: Array<Pick<LocalPage, 'fileRelPath' | 'wikiPath' | 'relWikiPath' | 'data' | 'body' | 'frontmatterError' | 'fieldErrors' | 'fields' | 'title'>>;
  assets: Array<Pick<LocalAsset, 'fileRelPath' | 'wikiPath' | 'relWikiPath' | 'fileName' | 'storedName'>>;
  folders: Array<Pick<LocalFolder, 'relPath' | 'wikiPath' | 'hasMetaFile' | 'metaData' | 'metaError' | 'title'>>;
}

export const ICON_COLORS = [
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'emerald',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'rose',
  'slate',
  'gray',
] as const;

/** The blocks a stock Wiki.js 3.10 ships (`blocks/` in `requarks/wiki`). */
export const KNOWN_BLOCKS = new Set([
  'block-asciinema',
  'block-badge',
  'block-color',
  'block-countdown',
  'block-diagram',
  'block-drawio',
  'block-gallery',
  'block-include',
  'block-index',
  'block-infobox',
  'block-katex',
  'block-kbd',
  'block-kroki',
  'block-links-grid',
  'block-map',
  'block-mathjax',
  'block-media-player',
  'block-pdf',
  'block-plantuml',
  'block-progress',
  'block-qr-code',
  'block-spoiler',
  'block-steps',
  'block-tab',
  'block-tabs',
  'block-timestamp',
  'block-unit',
  'block-youtube',
]);

const ICON_REFERENCE = /^[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9-]*$/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const MDC_LINE = /^(:{2,})\s*(.*)$/;
const HTML_IMG_SRC = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const HTML_A_HREF = /<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

/** Line-level checks the token stream cannot see: unclosed fences and unclosed `::` containers. */
function scanStructure(file: string, body: string): LintFinding[] {
  const findings: LintFinding[] = [];
  const lines = body.split(/\r?\n/);
  const stack: Array<{ name: string; colons: number; line: number }> = [];
  let fence: { char: string; length: number; line: number; lang: string; inBlockDiagram: boolean } | null = null;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const lineNumber = index + 1;

    if (fence) {
      const close = FENCE_CLOSE.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
        if (fence.lang === 'mermaid' && !fence.inBlockDiagram) {
          findings.push({
            severity: 'error',
            file,
            line: fence.line,
            rule: 'mermaid-placement',
            message:
              'a mermaid fence outside ::block-diagram ... :: renders as source text; wrap it in a ::block-diagram container',
          });
        }
        fence = null;
      }
      continue;
    }

    const open = FENCE_OPEN.exec(line);
    if (open) {
      const char = open[1][0];
      const info = open[2].trim();
      if (char === '`' && info.includes('`')) {
        // -> Not a fence: an inline code span that starts the line
      } else {
        fence = {
          char,
          length: open[1].length,
          line: lineNumber,
          lang: info.split(/\s+/)[0].toLowerCase(),
          inBlockDiagram: stack.some((entry) => entry.name === 'block-diagram'),
        };
        continue;
      }
    }

    const mdc = MDC_LINE.exec(line.trim());
    if (!mdc) {
      continue;
    }
    const colons = mdc[1].length;
    const rest = mdc[2].trim();
    if (rest === '') {
      const top = stack[stack.length - 1];
      if (!top) {
        findings.push({
          severity: 'error',
          file,
          line: lineNumber,
          rule: 'container-close',
          message: `"${mdc[1]}" closes a block, but no block is open here`,
        });
      } else if (top.colons !== colons) {
        findings.push({
          severity: 'error',
          file,
          line: lineNumber,
          rule: 'container-close',
          message: `expected "${':'.repeat(top.colons)}" to close "${top.name}" opened on line ${top.line}, got "${mdc[1]}"`,
        });
        stack.pop();
      } else {
        stack.pop();
      }
      continue;
    }
    const nameMatch = /^([A-Za-z][\w-]*)/.exec(rest);
    if (nameMatch) {
      stack.push({ name: nameMatch[1], colons, line: lineNumber });
    }
  }

  if (fence) {
    findings.push({
      severity: 'error',
      file,
      line: fence.line,
      rule: 'unclosed-fence',
      message: 'code fence is never closed',
    });
    if (fence.lang === 'mermaid' && !fence.inBlockDiagram) {
      findings.push({
        severity: 'error',
        file,
        line: fence.line,
        rule: 'mermaid-placement',
        message:
          'a mermaid fence outside ::block-diagram ... :: renders as source text; wrap it in a ::block-diagram container',
      });
    }
  }
  for (const unclosed of stack) {
    findings.push({
      severity: 'error',
      file,
      line: unclosed.line,
      rule: 'unclosed-container',
      message: `"${':'.repeat(unclosed.colons)}${unclosed.name}" is never closed (expected "${':'.repeat(unclosed.colons)}" on a line of its own)`,
    });
  }

  return findings;
}

function inlineText(token: any): string {
  const children = token?.children ?? [];
  return children
    .map((child: any) => {
      if (child.type === 'text' || child.type === 'code_inline') {
        return child.content;
      }
      if (child.type === 'softbreak' || child.type === 'hardbreak') {
        return ' ';
      }
      return '';
    })
    .join('')
    .trim();
}

interface ReferenceCheckContext {
  file: string;
  page: LintInput['pages'][number];
  prefix: string;
  pageExtensions: string[];
  localPages: Set<string>;
  localAssets: Set<string>;
  findings: LintFinding[];
  remote?: RemoteChecker;
  remoteCache: Map<string, Promise<boolean>>;
  checkReferences: boolean;
}

async function remoteExists(ctx: ReferenceCheckContext, kind: 'page' | 'asset', wikiPath: string): Promise<boolean> {
  if (!ctx.remote) {
    return true;
  }
  const key = `${kind}:${wikiPath}`;
  let pending = ctx.remoteCache.get(key);
  if (!pending) {
    pending = kind === 'page' ? ctx.remote.pageExists(wikiPath) : ctx.remote.assetExists(wikiPath);
    ctx.remoteCache.set(key, pending);
  }
  return pending;
}

function resolveWikiPath(href: string, pagePath: string): { kind: 'path' | 'asset'; wikiPath: string } | null {
  const value = href.trim();
  if (!value || value.startsWith('#') || value.startsWith('?') || value.startsWith('//')) {
    return null;
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(value)) {
    return null;
  }
  const folder = folderPathOf(pagePath);
  let url: URL;
  try {
    url = new URL(value, `http://page.invalid/${folder ? `${folder}/` : ''}`);
  } catch {
    return null;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    pathname = url.pathname;
  }
  if (pathname.startsWith('/_files/')) {
    return { kind: 'asset', wikiPath: normalizePagePath(pathname.slice('/_files/'.length)) };
  }
  if (pathname.startsWith('/_')) {
    return null;
  }
  return { kind: 'path', wikiPath: normalizePagePath(pathname) };
}

function classifyPath(
  wikiPath: string,
  pageExtensions: string[]
): { kind: 'page' | 'asset'; wikiPath: string } {
  const name = baseNameOf(wikiPath);
  const dot = name.lastIndexOf('.');
  if (dot > 0 && dot < name.length - 1) {
    const ext = name.slice(dot + 1).toLowerCase();
    if (pageExtensions.includes(ext)) {
      return { kind: 'page', wikiPath: wikiPath.slice(0, wikiPath.length - name.length) + name.slice(0, dot) };
    }
    return { kind: 'asset', wikiPath };
  }
  return { kind: 'page', wikiPath };
}

async function checkReference(
  ctx: ReferenceCheckContext,
  rawHref: string,
  expectAsset: boolean,
  line: number
): Promise<void> {
  if (!ctx.checkReferences) {
    return;
  }
  const resolved = resolveWikiPath(rawHref, ctx.page.wikiPath);
  if (!resolved) {
    return;
  }
  const target =
    expectAsset || resolved.kind === 'asset'
      ? { kind: 'asset' as const, wikiPath: resolved.wikiPath }
      : classifyPath(resolved.wikiPath, ctx.pageExtensions);

  const existsLocally = target.kind === 'page' ? ctx.localPages.has(target.wikiPath) : ctx.localAssets.has(target.wikiPath);
  if (existsLocally) {
    return;
  }
  const inScope = ctx.prefix === '' || isUnderPath(target.wikiPath, ctx.prefix);
  if (inScope) {
    if (ctx.remote) {
      if (await remoteExists(ctx, target.kind, target.wikiPath)) {
        return;
      }
    }
    ctx.findings.push({
      severity: 'error',
      file: ctx.file,
      line,
      rule: target.kind === 'page' ? 'broken-page-link' : 'broken-file-link',
      message:
        target.kind === 'page'
          ? `link points at no page: "${rawHref}" (resolves to "${target.wikiPath}")`
          : `no such file in the local tree: "${rawHref}" (resolves to "${target.wikiPath}")`,
    });
    return;
  }
  // Outside the local sync scope: only a remote wiki can answer
  if (ctx.remote && !(await remoteExists(ctx, target.kind, target.wikiPath))) {
    ctx.findings.push({
      severity: 'error',
      file: ctx.file,
      line,
      rule: target.kind === 'page' ? 'broken-page-link' : 'broken-file-link',
      message:
        target.kind === 'page'
          ? `link points at no page: "${rawHref}" (resolves to "${target.wikiPath}")`
          : `no such file on the wiki: "${rawHref}" (resolves to "${target.wikiPath}")`,
    });
  }
}

function checkHtmlReferences(
  ctx: ReferenceCheckContext,
  html: string,
  line: number
): Array<Promise<void>> {
  const tasks: Array<Promise<void>> = [];
  for (const match of html.matchAll(HTML_IMG_SRC)) {
    tasks.push(checkReference(ctx, match[1] ?? match[2] ?? match[3] ?? '', true, line));
  }
  for (const match of html.matchAll(HTML_A_HREF)) {
    tasks.push(checkReference(ctx, match[1] ?? match[2] ?? match[3] ?? '', false, line));
  }
  return tasks;
}

export async function lintTree(
  input: LintInput,
  site: SiteContext,
  options: LintOptions = {}
): Promise<LintFinding[]> {
  const findings: LintFinding[] = [];
  const checkReferences = options.checkReferences ?? true;
  const renderer: WikiMarkdownRenderer = createMarkdownRenderer(site.markdownConfig);
  const md: any = renderer.md;

  const folderFile = (relPath: string): string => (relPath ? `${relPath}/_folder.yml` : '_folder.yml');

  // ----------------------------------------
  // Folders
  // ----------------------------------------
  for (const folder of input.folders) {
    if (folder.metaError) {
      findings.push({
        severity: 'error',
        file: folderFile(folder.relPath),
        rule: 'folder-meta',
        message: folder.metaError,
      });
    }
    if (folder.metaData) {
      for (const key of Object.keys(folder.metaData)) {
        if (key !== 'title') {
          findings.push({
            severity: 'error',
            file: folderFile(folder.relPath),
            rule: 'folder-meta',
            message: `unknown _folder.yml field "${key}" (only "title" is supported)`,
          });
        }
      }
      const title = folder.metaData.title;
      if (title !== undefined && (typeof title !== 'string' || !title.trim())) {
        findings.push({
          severity: 'error',
          file: folderFile(folder.relPath),
          rule: 'folder-meta',
          message: '"title" must be a non-empty string',
        });
      }
    }
    const relFolder = folder.relPath ? normalizePagePath(folder.relPath) : '';
    if (relFolder && !relFolder.split('/').every(isValidPathSegment)) {
      findings.push({
        severity: 'error',
        file: folderFile(folder.relPath),
        rule: 'invalid-path',
        message: `folder name "${folder.relPath}" cannot be part of a wiki path: a path segment may only hold letters, numbers and hyphens`,
      });
    }
  }

  // ----------------------------------------
  // Assets
  // ----------------------------------------
  const assetPaths = new Map<string, string[]>();
  for (const asset of input.assets) {
    if (asset.storedName !== asset.fileName) {
      findings.push({
        severity: 'error',
        file: asset.fileRelPath,
        rule: 'asset-name',
        message: `asset file name "${asset.fileName}" would be stored by the wiki as "${asset.storedName}"; rename it locally`,
      });
    }
    const dot = asset.fileName.lastIndexOf('.');
    const assetExt = dot > 0 ? asset.fileName.slice(dot + 1).toLowerCase() : '';
    if (assetExt && site.pageExtensions.includes(assetExt)) {
      findings.push({
        severity: 'error',
        file: asset.fileRelPath,
        rule: 'asset-page-extension',
        message: `".${assetExt}" is a page extension on this site, so this file cannot be uploaded as an asset`,
      });
    }
    const assetFolders = folderPathOf(asset.relWikiPath).split('/').filter(Boolean);
    if (!assetFolders.every(isValidPathSegment)) {
      findings.push({
        severity: 'error',
        file: asset.fileRelPath,
        rule: 'invalid-path',
        message: `asset folder "${folderPathOf(asset.relWikiPath)}" cannot be part of a wiki path: a path segment may only hold letters, numbers and hyphens`,
      });
    }
    const list = assetPaths.get(asset.wikiPath) ?? [];
    list.push(asset.fileRelPath);
    assetPaths.set(asset.wikiPath, list);
  }
  for (const [wikiPath, files] of assetPaths) {
    if (files.length > 1) {
      for (const file of files) {
        findings.push({
          severity: 'error',
          file,
          rule: 'duplicate-path',
          message: `several local files map to the same asset path "${wikiPath}"`,
        });
      }
    }
  }

  // ----------------------------------------
  // Pages
  // ----------------------------------------
  const pagePaths = new Map<string, string[]>();
  for (const page of input.pages) {
    const list = pagePaths.get(page.wikiPath) ?? [];
    list.push(page.fileRelPath);
    pagePaths.set(page.wikiPath, list);
  }
  for (const [wikiPath, files] of pagePaths) {
    if (files.length > 1) {
      for (const file of files) {
        findings.push({
          severity: 'error',
          file,
          rule: 'duplicate-path',
          message: `several local files map to the same page path "${wikiPath}"`,
        });
      }
    }
  }

  const localPages = new Set(input.pages.map((page) => page.wikiPath).filter(Boolean));
  const localAssets = new Set(input.assets.map((asset) => asset.wikiPath));
  const remoteCache = new Map<string, Promise<boolean>>();
  const refTasks: Array<Promise<void>> = [];

  for (const page of input.pages) {
    const file = page.fileRelPath;
    const push = (severity: LintSeverity, rule: string, message: string, line?: number): void => {
      findings.push({ severity, file, rule, message, ...(line !== undefined ? { line } : {}) });
    };

    if (!page.wikiPath) {
      push('error', 'invalid-path', 'index.md at the sync root has no wiki page path: put it in a folder, or pass --to <path>');
    } else if (
      !page.wikiPath.split('/').every(isValidPathSegment) ||
      pathLength(page.wikiPath) > MAX_PAGE_PATH_LENGTH
    ) {
      push(
        'error',
        'invalid-path',
        `"${page.wikiPath}" is not a valid wiki path: a segment may only hold letters, numbers and hyphens, and the path may be at most ${MAX_PAGE_PATH_LENGTH} characters`
      );
    }

    if (page.frontmatterError) {
      push('error', 'frontmatter', page.frontmatterError);
    }
    for (const key of Object.keys(page.data)) {
      if (!(FRONTMATTER_KEYS as readonly string[]).includes(key)) {
        push('error', 'frontmatter', `unknown frontmatter field "${key}"`);
      }
    }
    for (const error of page.fieldErrors) {
      push('error', 'frontmatter', error);
    }
    if (page.fields.icon !== undefined && !ICON_REFERENCE.test(page.fields.icon)) {
      push('error', 'frontmatter', `"icon" must be an Iconify reference like "mdi:home", got "${page.fields.icon}"`);
    }
    if (page.fields.iconColor !== undefined && !(ICON_COLORS as readonly string[]).includes(page.fields.iconColor)) {
      push(
        'error',
        'frontmatter',
        `"iconColor" must be one of: ${ICON_COLORS.join(', ')} — got "${page.fields.iconColor}"`
      );
    }

    if (!page.body.trim()) {
      push('error', 'empty-content', 'page has no content');
    }

    findings.push(...scanStructure(file, page.body));

    let tokens: any[];
    try {
      tokens = md.parse(page.body, { pagePath: page.wikiPath, pageExtensions: site.pageExtensions });
    } catch (err) {
      push('error', 'parse', `the markdown pipeline cannot render this page: ${(err as Error).message}`);
      continue;
    }

    // -- Unknown blocks
    for (const token of tokens) {
      if (token.type !== 'mdc_block_open') {
        continue;
      }
      const tag = String(token.tag ?? '');
      if (!tag.startsWith('block-')) {
        continue;
      }
      const line = token.map ? token.map[0] + 1 : undefined;
      if (options.remote) {
        const exists = await options.remote.blockExists(tag);
        if (!exists) {
          push('error', 'unknown-block', `"::${tag}" is not a block this wiki provides`, line);
        }
      } else if (!KNOWN_BLOCKS.has(tag)) {
        push(
          'error',
          'unknown-block',
          `"::${tag}" is not a block this wiki provides (run with --remote to check against the live wiki)`,
          line
        );
      }
    }

    // -- Tables
    let inTable = false;
    let headerCols: number | null = null;
    let rowCols = 0;
    let rowLine: number | undefined;
    let inHeader = false;
    for (const token of tokens) {
      if (token.type === 'table_open') {
        inTable = true;
        headerCols = null;
        inHeader = false;
      } else if (token.type === 'table_close') {
        inTable = false;
      } else if (token.type === 'thead_open') {
        inHeader = true;
      } else if (token.type === 'thead_close') {
        inHeader = false;
      } else if (token.type === 'tr_open') {
        rowCols = 0;
        rowLine = token.map ? token.map[0] + 1 : undefined;
      } else if (token.type === 'th_open' || token.type === 'td_open') {
        rowCols += Number(token.attrGet('colspan') ?? 1) || 1;
      } else if (token.type === 'tr_close') {
        if (inTable) {
          if (headerCols === null) {
            headerCols = rowCols;
          } else if (rowCols !== headerCols) {
            push('error', 'table-columns', `table row has ${rowCols} column(s) but the first row has ${headerCols}`, rowLine);
          }
        }
      }
    }

    // -- Headings
    let previousLevel = 0;
    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index];
      if (token.type !== 'heading_open') {
        continue;
      }
      const level = Number(String(token.tag).slice(1));
      const inline = tokens[index + 1];
      const text = inlineText(inline);
      const line = token.map ? token.map[0] + 1 : undefined;
      if (previousLevel !== 0 && level > previousLevel + 1) {
        push('warning', 'heading-jump', `heading jumps from h${previousLevel} to h${level}`, line);
      }
      if (
        level === 1 &&
        page.fields.title &&
        text &&
        text.toLowerCase() === page.fields.title.toLowerCase()
      ) {
        push('warning', 'duplicate-h1', 'level-1 heading repeats the page title (the page shows its title already)', line);
      }
      previousLevel = level;
    }

    // -- Links, images and inline HTML
    const refCtx: ReferenceCheckContext = {
      file,
      page,
      prefix: input.prefix,
      pageExtensions: site.pageExtensions,
      localPages,
      localAssets,
      findings,
      remote: options.remote,
      remoteCache,
      checkReferences,
    };
    for (const token of tokens) {
      const line = token.map ? token.map[0] + 1 : undefined;
      if (token.type === 'html_block') {
        refTasks.push(...checkHtmlReferences(refCtx, String(token.content ?? ''), line ?? 0));
      }
      if (token.type !== 'inline') {
        continue;
      }
      for (const child of token.children ?? []) {
        if (child.type === 'link_open') {
          const href = child.attrGet('href');
          if (href) {
            refTasks.push(checkReference(refCtx, href, false, line ?? 0));
          }
        } else if (child.type === 'image') {
          const src = child.attrGet('src');
          if (src) {
            refTasks.push(checkReference(refCtx, src, true, line ?? 0));
          }
        } else if (child.type === 'html_inline') {
          refTasks.push(...checkHtmlReferences(refCtx, String(child.content ?? ''), line ?? 0));
        }
      }
    }
  }

  await Promise.all(refTasks);

  findings.sort((a, b) => {
    if (a.file !== b.file) return a.file.localeCompare(b.file);
    if ((a.line ?? 0) !== (b.line ?? 0)) return (a.line ?? 0) - (b.line ?? 0);
    return a.rule.localeCompare(b.rule);
  });
  return findings;
}

export function hasErrors(findings: LintFinding[]): boolean {
  return findings.some((f) => f.severity === 'error');
}
