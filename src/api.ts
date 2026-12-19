const DEFAULT_TIMEOUT_MS = 60_000;

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export interface WikiSite {
  id: string;
  title: string;
  hostname?: string;
  pageExtensions: string[];
  locales: { primary: string; active?: string[] };
  uploads?: { conflictBehavior?: string };
  editors?: Record<string, { isActive?: boolean; config?: Record<string, unknown> }>;
  features?: Record<string, unknown>;
}

export interface WikiPage {
  id: string;
  path: string;
  hash: string;
  title: string;
  description: string | null;
  icon: string | null;
  iconColor: string;
  locale: string;
  editor: string;
  contentType: string;
  tags: string[] | null;
  content?: string;
  render?: string;
  publishState: string;
  [key: string]: unknown;
}

export type TreeEntryType = 'folder' | 'page' | 'asset';

export interface TreeEntry {
  id: string;
  type: TreeEntryType;
  depth: number;
  folderPath: string;
  fileName: string;
  title: string;
  tags?: string[] | null;
  fileSize?: number;
  fileExt?: string;
  mimeType?: string;
  editor?: string;
  description?: string;
  childrenCount?: number;
  isAncestor?: boolean;
}

export interface WikiAsset {
  id: string;
  fileName: string;
  fileExt?: string;
  folderPath: string;
  mimeType?: string;
  fileSize?: number;
  title?: string;
  [key: string]: unknown;
}

export interface PageInput {
  path?: string;
  locale?: string;
  title?: string;
  description?: string | null;
  icon?: string | null;
  iconColor?: string;
  tags?: string[];
  editor?: string;
  content?: string;
  render?: string;
  reasonForChange?: string;
  [key: string]: unknown;
}

export interface WikiRequestOptions {
  query?: Record<string, string | number | boolean | undefined | null>;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  expectRaw?: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(attempt: number): number {
  return Math.min(500 * 2 ** attempt + Math.floor(Math.random() * 200), 8000);
}

/** Port of `generatePathHash` in `requarks/wiki` (`backend/helpers/common.ts`). */
export function generatePathHash(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export interface WikiClientOptions {
  url: string;
  token: string;
  fetchImpl?: typeof fetch;
  retries?: number;
  timeoutMs?: number;
}

export class WikiClient {
  readonly baseUrl: string;
  readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly retries: number;
  private readonly timeoutMs: number;
  private site: WikiSite | null = null;

  constructor(options: WikiClientOptions) {
    this.baseUrl = options.url.replace(/\/+$/, '');
    this.token = options.token;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.retries = options.retries ?? 3;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** One HTTP request against `/_api`, retried on network errors, 429 and 5xx. */
  async request<T>(method: string, apiPath: string, options: WikiRequestOptions = {}): Promise<T> {
    const url = new URL(`${this.baseUrl}/_api${apiPath}`);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/json',
      ...options.headers,
    };
    let payload: BodyInit | undefined = options.body;
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(options.json);
    }

    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method,
          headers,
          body: payload,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        if (attempt < this.retries) {
          await sleep(backoffMs(attempt));
          continue;
        }
        const cause = (err as Error).message;
        throw new Error(`Request to ${url.origin}${url.pathname} failed: ${cause}`);
      }

      if (res.ok) {
        if (options.expectRaw) {
          return Buffer.from(await res.arrayBuffer()) as T;
        }
        const text = await res.text();
        if (!text) {
          return undefined as T;
        }
        try {
          return JSON.parse(text) as T;
        } catch {
          throw new Error(`Unexpected response from ${url.pathname}: not JSON`);
        }
      }

      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < this.retries) {
        const retryAfter = Number(res.headers.get('retry-after'));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 60) * 1000 : backoffMs(attempt);
        await sleep(wait);
        continue;
      }

      const text = await res.text();
      let message = res.statusText || `HTTP ${res.status}`;
      let body: unknown;
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        body = parsed;
        const fromBody = parsed.message ?? parsed.error_description ?? parsed.error;
        if (typeof fromBody === 'string' && fromBody) {
          message = fromBody;
        }
      } catch {
        // not JSON
      }
      throw new ApiError(res.status, message, body);
    }
  }

  async getSite(): Promise<WikiSite> {
    if (!this.site) {
      this.site = await this.request<WikiSite>('GET', '/sites/current');
    }
    return this.site;
  }

  private async siteId(): Promise<string> {
    return (await this.getSite()).id;
  }

  async getPageById(pageId: string, options: { withContent?: boolean } = {}): Promise<WikiPage | null> {
    const siteId = await this.siteId();
    try {
      return await this.request<WikiPage>('GET', `/sites/${siteId}/pages/${pageId}`, {
        query: { withContent: options.withContent ? 'true' : undefined },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  }

  async getPageByPath(
    pagePath: string,
    options: { withContent?: boolean; locale?: string } = {}
  ): Promise<WikiPage | null> {
    const siteId = await this.siteId();
    try {
      return await this.request<WikiPage>('GET', `/sites/${siteId}/pages/${generatePathHash(pagePath)}`, {
        query: {
          withContent: options.withContent ? 'true' : undefined,
          locale: options.locale,
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  }

  async createPage(input: PageInput): Promise<{ ok: boolean; message?: string; page: WikiPage }> {
    const siteId = await this.siteId();
    return this.request('POST', `/sites/${siteId}/pages`, { json: input });
  }

  async updatePage(pageId: string, input: PageInput): Promise<{ ok: boolean; message?: string; page?: WikiPage }> {
    const siteId = await this.siteId();
    return this.request('PATCH', `/sites/${siteId}/pages/${pageId}`, { json: input });
  }

  async deletePage(pageId: string): Promise<unknown> {
    const siteId = await this.siteId();
    return this.request('DELETE', `/sites/${siteId}/pages/${pageId}`);
  }

  async movePage(pageId: string, input: { path: string; updateLinks: boolean }): Promise<unknown> {
    const siteId = await this.siteId();
    return this.request('PUT', `/sites/${siteId}/pages/${pageId}/path`, { json: input });
  }

  async searchPages(query: string, limit = 25): Promise<{ results: WikiPage[]; total?: number }> {
    const siteId = await this.siteId();
    return this.request('GET', `/sites/${siteId}/pages/search`, {
      query: { query, limit, orderBy: 'relevancy', orderByDirection: 'desc' },
    });
  }

  /** Entries under a folder (or the whole tree with `depth`), paging through the server's limit. */
  async listTree(options: {
    parentPath?: string;
    locale?: string;
    depth?: number;
    types?: TreeEntryType[];
    limit?: number;
    includeAncestors?: boolean;
  } = {}): Promise<TreeEntry[]> {
    const siteId = await this.siteId();
    const limit = options.limit ?? 1000;
    const out: TreeEntry[] = [];
    for (let offset = 0; ; offset += limit) {
      const page = await this.request<TreeEntry[]>('GET', `/sites/${siteId}/tree`, {
        query: {
          parentPath: options.parentPath,
          locale: options.locale,
          depth: options.depth ?? 0,
          types: options.types ? options.types.join(',') : undefined,
          limit,
          offset,
          orderBy: 'fileName',
          orderByDirection: 'asc',
          includeAncestors: options.includeAncestors ? 'true' : undefined,
        },
      });
      out.push(...page);
      if (page.length < limit) {
        break;
      }
    }
    return out;
  }

  async createFolder(input: {
    parentPath?: string;
    pathName: string;
    title: string;
    locale?: string;
  }): Promise<{ ok?: boolean; folder?: TreeEntry; [key: string]: unknown }> {
    const siteId = await this.siteId();
    return this.request('POST', `/sites/${siteId}/tree/folders`, { json: input });
  }

  async updateFolder(folderId: string, input: { pathName: string; title: string }): Promise<unknown> {
    const siteId = await this.siteId();
    return this.request('PATCH', `/sites/${siteId}/tree/folders/${folderId}`, { json: input });
  }

  async uploadAsset(input: {
    folderPath: string;
    fileName: string;
    contentType: string;
    data: Buffer;
    locale?: string;
  }): Promise<{ ok?: boolean; message?: string; asset: WikiAsset }> {
    const siteId = await this.siteId();
    return this.request('POST', `/sites/${siteId}/assets`, {
      query: {
        fileName: input.fileName,
        folderPath: input.folderPath || undefined,
        locale: input.locale,
      },
      body: input.data as unknown as BodyInit,
      headers: { 'Content-Type': input.contentType },
    });
  }

  async getAssetContent(assetId: string): Promise<Buffer> {
    const siteId = await this.siteId();
    return this.request<Buffer>('GET', `/sites/${siteId}/assets/${assetId}/content`, { expectRaw: true });
  }

  async deleteAsset(assetId: string): Promise<unknown> {
    const siteId = await this.siteId();
    return this.request('DELETE', `/sites/${siteId}/assets/${assetId}`);
  }
}
