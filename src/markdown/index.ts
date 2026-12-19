import { MarkdownRenderer } from './vendor/markdown.js';

/**
 * The site's `editors.markdown.config` (as `GET /_api/sites/current` returns it), plus the wiki's
 * defaults for anything a site has not set.
 */
export interface MarkdownConfig {
  allowHTML?: boolean;
  lineBreaks?: boolean;
  linkify?: boolean;
  typographer?: boolean;
  quotes?: string;
  tabWidth?: number;
  underline?: boolean;
  cjkFriendly?: boolean;
  wikiLinks?: boolean;
  inlineMath?: string;
  multimdTable?: boolean;
  [key: string]: unknown;
}

export interface RenderContext {
  /** Page path without a leading slash; what relative images and file links resolve against. */
  pagePath?: string;
  /** The site's page extensions (`md`, `html`, `txt`), which tell a page link from a file link. */
  pageExtensions?: string[];
}

export const DEFAULT_MARKDOWN_CONFIG: MarkdownConfig = {
  quotes: 'english',
  linkify: true,
  tabWidth: 2,
  allowHTML: true,
  underline: true,
  wikiLinks: true,
  inlineMath: 'katex',
  lineBreaks: true,
  cjkFriendly: false,
  typographer: false,
  multimdTable: true,
};

export type { MarkdownRenderer };

/** The vendored renderer's own typing is looser than its JSDoc comments; this is what it does. */
export interface WikiMarkdownRenderer {
  md: any;
  render(source: string, context?: RenderContext): string;
}

export function createMarkdownRenderer(config: MarkdownConfig = {}): WikiMarkdownRenderer {
  return new MarkdownRenderer({ ...DEFAULT_MARKDOWN_CONFIG, ...config }) as unknown as WikiMarkdownRenderer;
}

export function renderMarkdown(
  source: string,
  config: MarkdownConfig,
  context: RenderContext = {}
): string {
  return createMarkdownRenderer(config).render(source, context);
}
