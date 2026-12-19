import type { WikiClient } from './api.js';
import { DEFAULT_MARKDOWN_CONFIG, type MarkdownConfig } from './markdown/index.js';

export interface SiteContext {
  siteId: string;
  title: string;
  url: string;
  locale: string;
  pageExtensions: string[];
  markdownConfig: MarkdownConfig;
  uploadConflictBehavior: string;
}

export function defaultSiteContext(): SiteContext {
  return {
    siteId: '',
    title: '',
    url: '',
    locale: 'en',
    pageExtensions: ['md'],
    markdownConfig: { ...DEFAULT_MARKDOWN_CONFIG },
    uploadConflictBehavior: 'overwrite',
  };
}

export async function loadSiteContext(client: WikiClient): Promise<SiteContext> {
  const site = await client.getSite();
  const markdown = site.editors?.markdown?.config ?? {};
  return {
    siteId: site.id,
    title: site.title,
    url: client.baseUrl,
    locale: site.locales?.primary || 'en',
    pageExtensions: (site.pageExtensions?.length ? site.pageExtensions : ['md']).map((ext) =>
      ext.toLowerCase()
    ),
    markdownConfig: { ...DEFAULT_MARKDOWN_CONFIG, ...(markdown as MarkdownConfig) },
    uploadConflictBehavior: site.uploads?.conflictBehavior ?? 'overwrite',
  };
}
