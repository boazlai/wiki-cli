import type { WikiClient } from './api.js';
import type { RemoteChecker } from './lint.js';
import { folderPathOf } from './paths.js';

/** Checks references against the live wiki, for `lint --remote`. */
export function createRemoteChecker(client: WikiClient): RemoteChecker {
  const pageCache = new Map<string, Promise<boolean>>();
  const assetCache = new Map<string, Promise<boolean>>();
  const blockCache = new Map<string, Promise<boolean>>();
  const folderCache = new Map<string, Promise<Set<string>>>();

  const folderAssets = (folderPath: string): Promise<Set<string>> => {
    let cached = folderCache.get(folderPath);
    if (!cached) {
      cached = client
        .listTree({ parentPath: folderPath || undefined, depth: 1, types: ['asset'] })
        .then((entries) => {
          const set = new Set<string>();
          for (const entry of entries) {
            if (entry.type !== 'asset') {
              continue;
            }
            const full = entry.folderPath ? `${entry.folderPath}/${entry.fileName}` : entry.fileName;
            set.add(full);
          }
          return set;
        });
      folderCache.set(folderPath, cached);
    }
    return cached;
  };

  return {
    pageExists(wikiPath: string): Promise<boolean> {
      let cached = pageCache.get(wikiPath);
      if (!cached) {
        cached = client
          .getPageByPath(wikiPath, { withContent: false })
          .then((page) => page !== null)
          .catch(() => false);
        pageCache.set(wikiPath, cached);
      }
      return cached;
    },
    assetExists(wikiPath: string): Promise<boolean> {
      let cached = assetCache.get(wikiPath);
      if (!cached) {
        cached = folderAssets(folderPathOf(wikiPath)).then((set) => set.has(wikiPath)).catch(() => false);
        assetCache.set(wikiPath, cached);
      }
      return cached;
    },
    blockExists(tag: string): Promise<boolean> {
      let cached = blockCache.get(tag);
      if (!cached) {
        cached = fetch(`${client.baseUrl}/_blocks/${tag}.js`, { method: 'GET' })
          .then((res) => {
            void res.arrayBuffer().catch(() => undefined);
            return res.ok;
          })
          .catch(() => true);
        blockCache.set(tag, cached);
      }
      return cached;
    },
  };
}
