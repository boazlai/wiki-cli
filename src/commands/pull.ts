import fs from 'node:fs';
import path from 'node:path';
import { stringify as stringifyYaml } from 'yaml';
import { parseArgs, boolOption, stringOption } from '../args.js';
import {
  openContext,
  out,
  printJson,
  formatError,
  EXIT_OK,
  EXIT_FAIL,
} from '../context.js';
import {
  localPageRelPath,
  scanLocalTree,
  writeFileEnsureDir,
  FOLDER_META_FILE,
} from '../localtree.js';
import { stringifyFrontmatter, type PageFields } from '../frontmatter.js';
import { baseNameOf, isUnderPath, pagePathToWrite } from '../paths.js';
import { listRemoteTree } from '../remotetree.js';
import { mapPool } from '../pool.js';

interface PullAction {
  action: 'page' | 'asset' | 'folder-meta';
  path: string;
  status: 'created' | 'updated' | 'unchanged' | 'deleted' | 'failed' | 'would-create' | 'would-update' | 'would-delete';
  error?: string;
}

export async function pullCommand(argv: string[]): Promise<number> {
  const args = parseArgs(argv, {
    path: 'string',
    'dry-run': 'boolean',
    prune: 'boolean',
    'no-assets': 'boolean',
    concurrency: 'number',
    profile: 'string',
    json: 'boolean',
  });
  const dir = args.positionals[0] ?? '.';
  const dryRun = boolOption(args, 'dry-run');
  const prune = boolOption(args, 'prune');
  const noAssets = boolOption(args, 'no-assets');
  const json = boolOption(args, 'json');
  const concurrency = typeof args.options.concurrency === 'number' ? args.options.concurrency : 6;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error('--concurrency must be a positive integer');
  }
  const pathArg = stringOption(args, 'path');
  const prefix = pathArg ? pagePathToWrite(pathArg) : '';
  const absRoot = path.resolve(dir);
  if (fs.existsSync(absRoot) && !fs.statSync(absRoot).isDirectory()) {
    throw new Error(`Not a directory: ${dir}`);
  }

  const ctx = await openContext(stringOption(args, 'profile'));
  const { client, site } = ctx;
  const remote = await listRemoteTree(client, {
    parentPath: prefix || undefined,
    locale: site.locale,
  });

  const actions: PullAction[] = [];
  const counts = {
    pagesCreated: 0,
    pagesUpdated: 0,
    pagesUnchanged: 0,
    assetsCreated: 0,
    assetsUpdated: 0,
    assetsUnchanged: 0,
    folderMetaWritten: 0,
    deletedPages: 0,
    deletedAssets: 0,
    failed: 0,
  };
  const record = (action: PullAction): void => {
    actions.push(action);
    if (action.status === 'failed') {
      counts.failed++;
    }
  };
  const absOf = (rel: string): string => path.join(absRoot, ...rel.split('/'));

  const relFromWiki = (wikiPath: string): string | null => {
    if (!prefix) {
      return wikiPath;
    }
    if (wikiPath === prefix) {
      return '';
    }
    if (wikiPath.startsWith(`${prefix}/`)) {
      return wikiPath.slice(prefix.length + 1);
    }
    return null;
  };

  // ----------------------------------------
  // Pages
  // ----------------------------------------
  await mapPool([...remote.pages.entries()], concurrency, async ([wikiPath, entry]) => {
    try {
      const relWiki = relFromWiki(wikiPath);
      if (relWiki === null) {
        return;
      }
      const relFile = localPageRelPath(relWiki, remote.folders.has(wikiPath));
      const target = absOf(relFile);
      const page = await client.getPageById(entry.id, { withContent: true });
      if (!page) {
        record({ action: 'page', path: relFile, status: 'failed', error: 'page vanished while pulling' });
        return;
      }
      const fields: PageFields = {
        title: page.title,
        description: page.description ? page.description.trim() : undefined,
        tags: page.tags && page.tags.length > 0 ? page.tags : undefined,
        icon: page.icon ? page.icon.trim() : undefined,
        iconColor: page.iconColor ? page.iconColor.trim() : undefined,
      };
      const content = stringifyFrontmatter(fields, page.content ?? '');
      const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
      if (existing === content) {
        counts.pagesUnchanged++;
        return;
      }
      const status = existing === null ? 'created' : 'updated';
      if (dryRun) {
        if (status === 'created') counts.pagesCreated++;
        else counts.pagesUpdated++;
        record({ action: 'page', path: relFile, status: status === 'created' ? 'would-create' : 'would-update' });
        return;
      }
      writeFileEnsureDir(target, content);
      if (status === 'created') counts.pagesCreated++;
      else counts.pagesUpdated++;
      record({ action: 'page', path: relFile, status });
    } catch (error) {
      record({ action: 'page', path: wikiPath, status: 'failed', error: formatError(error) });
    }
  });

  // ----------------------------------------
  // Assets
  // ----------------------------------------
  if (!noAssets) {
    await mapPool([...remote.assets.entries()], concurrency, async ([wikiPath, entry]) => {
      try {
        const rel = relFromWiki(wikiPath);
        if (rel === null || !rel) {
          return;
        }
        const target = absOf(rel);
        const data = await client.getAssetContent(entry.id);
        const existing = fs.existsSync(target) ? fs.readFileSync(target) : null;
        if (existing && existing.equals(data)) {
          counts.assetsUnchanged++;
          return;
        }
        const status = existing === null ? 'created' : 'updated';
        if (dryRun) {
          if (status === 'created') counts.assetsCreated++;
          else counts.assetsUpdated++;
          record({ action: 'asset', path: rel, status: status === 'created' ? 'would-create' : 'would-update' });
          return;
        }
        writeFileEnsureDir(target, data);
        if (status === 'created') counts.assetsCreated++;
        else counts.assetsUpdated++;
        record({ action: 'asset', path: rel, status });
      } catch (error) {
        record({ action: 'asset', path: wikiPath, status: 'failed', error: formatError(error) });
      }
    });
  }

  // ----------------------------------------
  // Folder titles -> _folder.yml
  // ----------------------------------------
  for (const [wikiPath, entry] of remote.folders) {
    if (!isUnderPath(wikiPath, prefix) || !wikiPath) {
      continue;
    }
    if (entry.isAncestor && wikiPath !== prefix) {
      continue;
    }
    const relFolder = relFromWiki(wikiPath);
    if (relFolder === null) {
      continue;
    }
    const base = baseNameOf(wikiPath);
    const title = (entry.title ?? base).trim();
    const metaRel = relFolder ? `${relFolder}/${FOLDER_META_FILE}` : FOLDER_META_FILE;
    const target = absOf(metaRel);
    if (title !== base) {
      const content = stringifyYaml({ title });
      const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
      if (existing === content) {
        continue;
      }
      if (dryRun) {
        counts.folderMetaWritten++;
        record({
          action: 'folder-meta',
          path: metaRel,
          status: existing === null ? 'would-create' : 'would-update',
        });
        continue;
      }
      writeFileEnsureDir(target, content);
      counts.folderMetaWritten++;
      record({ action: 'folder-meta', path: metaRel, status: existing === null ? 'created' : 'updated' });
    } else if (fs.existsSync(target)) {
      // -> The wiki's title is just the folder name, so the local metadata file would be stale
      if (dryRun) {
        counts.folderMetaWritten++;
        record({ action: 'folder-meta', path: metaRel, status: 'would-delete' });
      } else {
        fs.rmSync(target);
        counts.folderMetaWritten++;
        record({ action: 'folder-meta', path: metaRel, status: 'deleted' });
      }
    }
  }

  // ----------------------------------------
  // Prune local files that are gone from the wiki
  // ----------------------------------------
  if (prune && fs.existsSync(absRoot)) {
    const local = scanLocalTree(absRoot, prefix);
    const stalePages = local.pages.filter((page) => !remote.pages.has(page.wikiPath));
    const staleAssets = noAssets
      ? []
      : local.assets.filter((asset) => !remote.assets.has(asset.wikiPath));

    for (const page of stalePages) {
      if (dryRun) {
        counts.deletedPages++;
        record({ action: 'page', path: page.fileRelPath, status: 'would-delete' });
        continue;
      }
      fs.rmSync(page.absPath);
      counts.deletedPages++;
      record({ action: 'page', path: page.fileRelPath, status: 'deleted' });
    }
    for (const asset of staleAssets) {
      if (dryRun) {
        counts.deletedAssets++;
        record({ action: 'asset', path: asset.fileRelPath, status: 'would-delete' });
        continue;
      }
      fs.rmSync(asset.absPath);
      counts.deletedAssets++;
      record({ action: 'asset', path: asset.fileRelPath, status: 'deleted' });
    }
  }

  const ok = counts.failed === 0;
  if (json) {
    printJson({ ok, dryRun, counts, actions });
  } else {
    for (const action of actions) {
      const suffix = action.error ? ` — ${action.error}` : '';
      out(`${action.status.padEnd(13)} ${action.action.padEnd(11)} ${action.path}${suffix}`);
    }
    out(
      `pages: ${counts.pagesCreated} created, ${counts.pagesUpdated} updated, ${counts.pagesUnchanged} unchanged, ${counts.deletedPages} deleted` +
        ` | assets: ${counts.assetsCreated} created, ${counts.assetsUpdated} updated, ${counts.assetsUnchanged} unchanged, ${counts.deletedAssets} deleted` +
        ` | folder meta: ${counts.folderMetaWritten}` +
        ` | failed: ${counts.failed}`
    );
  }
  return ok ? EXIT_OK : EXIT_FAIL;
}
