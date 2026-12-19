import type { TreeEntry, WikiClient } from './api.js';
import { folderPathOf } from './paths.js';

const MAX_DEPTH = 10;

export interface RemoteTree {
  folders: Map<string, TreeEntry>;
  pages: Map<string, TreeEntry>;
  assets: Map<string, TreeEntry>;
}

function fullPathOf(entry: TreeEntry): string {
  return entry.folderPath ? `${entry.folderPath}/${entry.fileName}` : entry.fileName;
}

/**
 * Everything under a wiki path, recursively (the API lists up to 10 levels per call, so deeper
 * folders are listed again from their own path).
 */
export async function listRemoteTree(
  client: WikiClient,
  options: { parentPath?: string; locale?: string } = {}
): Promise<RemoteTree> {
  const tree: RemoteTree = { folders: new Map(), pages: new Map(), assets: new Map() };
  const seenParents = new Set<string>();
  const queue: Array<string | undefined> = [options.parentPath || undefined];

  while (queue.length > 0) {
    const parentPath = queue.shift();
    const key = parentPath ?? '';
    if (seenParents.has(key)) {
      continue;
    }
    seenParents.add(key);
    const entries = await client.listTree({
      parentPath,
      locale: options.locale,
      depth: MAX_DEPTH,
      types: ['folder', 'page', 'asset'],
      includeAncestors: Boolean(parentPath),
    });
    let deepest = -1;
    for (const entry of entries) {
      if (!entry.isAncestor) {
        deepest = Math.max(deepest, entry.depth);
      }
    }
    for (const entry of entries) {
      const full = fullPathOf(entry);
      if (entry.type === 'folder') {
        if (!tree.folders.has(full)) {
          tree.folders.set(full, entry);
        }
        if (!entry.isAncestor && entry.depth >= deepest && (entry.childrenCount ?? 0) > 0) {
          queue.push(full);
        }
      } else if (entry.type === 'page') {
        if (!tree.pages.has(full)) {
          tree.pages.set(full, entry);
        }
      } else if (entry.type === 'asset') {
        if (!tree.assets.has(full)) {
          tree.assets.set(full, entry);
        }
      }
    }
  }
  // -> A page can share a path with a folder, and that page is a child of the folder's PARENT, so the
  //    listing under the folder never includes it
  if (options.parentPath) {
    const parent = folderPathOf(options.parentPath);
    const siblings = await client.listTree({
      parentPath: parent || undefined,
      locale: options.locale,
      depth: 0,
      types: ['folder', 'page', 'asset'],
    });
    for (const entry of siblings) {
      const full = fullPathOf(entry);
      if (full !== options.parentPath) {
        continue;
      }
      if (entry.type === 'page' && !tree.pages.has(full)) {
        tree.pages.set(full, entry);
      }
      if (entry.type === 'folder' && !tree.folders.has(full)) {
        tree.folders.set(full, entry);
      }
    }
  }
  return tree;
}
