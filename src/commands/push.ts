import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, boolOption, stringOption } from '../args.js';
import {
  openContext,
  out,
  err,
  printJson,
  formatError,
  formatFinding,
  EXIT_OK,
  EXIT_FAIL,
  EXIT_LINT,
} from '../context.js';
import { hasErrors, lintTree, type LintFinding } from '../lint.js';
import { contentTypeForFileName, scanLocalTree } from '../localtree.js';
import { baseNameOf, folderPathOf, pagePathToWrite } from '../paths.js';
import { listRemoteTree } from '../remotetree.js';
import { mapPool } from '../pool.js';
import { createMarkdownRenderer } from '../markdown/index.js';
import type { PageInput } from '../api.js';

export interface PushAction {
  action: 'folder' | 'asset' | 'page';
  path: string;
  status: 'created' | 'updated' | 'unchanged' | 'deleted' | 'failed' | 'would-create' | 'would-update' | 'would-delete';
  error?: string;
}

export interface PushCounts {
  foldersCreated: number;
  foldersUpdated: number;
  foldersUnchanged: number;
  assetsUploaded: number;
  assetsUnchanged: number;
  pagesCreated: number;
  pagesUpdated: number;
  pagesUnchanged: number;
  deletedPages: number;
  deletedAssets: number;
  failed: number;
}

function sameTags(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const setA = new Set(a);
  return b.every((tag) => setA.has(tag));
}

export async function pushCommand(argv: string[]): Promise<number> {
  const args = parseArgs(
    argv,
    {
      to: 'string',
      'dry-run': 'boolean',
      prune: 'boolean',
      force: 'boolean',
      'no-lint': 'boolean',
      concurrency: 'number',
      message: 'string',
      profile: 'string',
      json: 'boolean',
    },
    { '-m': 'message' }
  );
  const dir = args.positionals[0];
  if (!dir) {
    throw new Error('Usage: wiki push <dir> [--to <wiki path>] [--dry-run] [--prune] [--force]');
  }
  const dryRun = boolOption(args, 'dry-run');
  const prune = boolOption(args, 'prune');
  const force = boolOption(args, 'force');
  const noLint = boolOption(args, 'no-lint');
  const json = boolOption(args, 'json');
  const concurrency = typeof args.options.concurrency === 'number' ? args.options.concurrency : 6;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error('--concurrency must be a positive integer');
  }
  const toArg = stringOption(args, 'to');
  const prefix = toArg ? pagePathToWrite(toArg) : '';
  const reason = (stringOption(args, 'message') || `Pushed from ${path.basename(path.resolve(dir))}`).trim();
  if (reason.length < 3) {
    throw new Error('--message must be at least 3 characters');
  }

  const local = scanLocalTree(dir, prefix);
  const ctx = await openContext(stringOption(args, 'profile'));
  const { client, site } = ctx;

  let findings: LintFinding[] = [];
  if (!noLint) {
    findings = await lintTree(local, site);
    if (hasErrors(findings) && !force) {
      if (json) {
        printJson({ ok: false, stage: 'lint', findings });
      } else {
        for (const finding of findings) {
          err(formatFinding(finding));
        }
        err(
          `${findings.filter((f) => f.severity === 'error').length} lint error(s): push aborted (use --force to push anyway, or --no-lint to skip lint)`
        );
      }
      return EXIT_LINT;
    }
  }
  if (!json && findings.length > 0) {
    for (const finding of findings) {
      err(formatFinding(finding));
    }
  }

  const remote = await listRemoteTree(client, { parentPath: prefix || undefined, locale: site.locale });
  const actions: PushAction[] = [];
  const counts: PushCounts = {
    foldersCreated: 0,
    foldersUpdated: 0,
    foldersUnchanged: 0,
    assetsUploaded: 0,
    assetsUnchanged: 0,
    pagesCreated: 0,
    pagesUpdated: 0,
    pagesUnchanged: 0,
    deletedPages: 0,
    deletedAssets: 0,
    failed: 0,
  };
  const record = (action: PushAction): void => {
    actions.push(action);
    if (action.status === 'failed') {
      counts.failed++;
    }
  };

  // ----------------------------------------
  // Folders (shallowest first)
  // ----------------------------------------
  const folders = [...local.folders].sort(
    (a, b) => a.wikiPath.split('/').length - b.wikiPath.split('/').length
  );
  for (const folder of folders) {
    const folderPath = folder.wikiPath;
    const remoteFolder = remote.folders.get(folderPath);
    const desiredTitle = folder.title;
    if (!remoteFolder) {
      if (!folderPath) {
        continue;
      }
      if (dryRun) {
        counts.foldersCreated++;
        record({ action: 'folder', path: folderPath, status: 'would-create' });
        continue;
      }
      try {
        await client.createFolder({
          parentPath: folderPathOf(folderPath) || undefined,
          pathName: baseNameOf(folderPath),
          title: desiredTitle ?? baseNameOf(folderPath),
          locale: site.locale,
        });
        counts.foldersCreated++;
        record({ action: 'folder', path: folderPath, status: 'created' });
      } catch (error) {
        record({ action: 'folder', path: folderPath, status: 'failed', error: formatError(error) });
      }
    } else if (desiredTitle && desiredTitle !== remoteFolder.title) {
      if (dryRun) {
        counts.foldersUpdated++;
        record({ action: 'folder', path: folderPath, status: 'would-update' });
        continue;
      }
      try {
        await client.updateFolder(remoteFolder.id, {
          pathName: baseNameOf(folderPath),
          title: desiredTitle,
        });
        counts.foldersUpdated++;
        record({ action: 'folder', path: folderPath, status: 'updated' });
      } catch (error) {
        record({ action: 'folder', path: folderPath, status: 'failed', error: formatError(error) });
      }
    } else {
      counts.foldersUnchanged++;
    }
  }

  // ----------------------------------------
  // Assets
  // ----------------------------------------
  await mapPool(local.assets, concurrency, async (asset) => {
    try {
      const remoteAsset = remote.assets.get(asset.wikiPath);
      const size = fs.statSync(asset.absPath).size;
      if (remoteAsset && remoteAsset.fileSize === size && !force) {
        counts.assetsUnchanged++;
        return;
      }
      if (dryRun) {
        counts.assetsUploaded++;
        record({
          action: 'asset',
          path: asset.wikiPath,
          status: remoteAsset ? 'would-update' : 'would-create',
        });
        return;
      }
      const res = await client.uploadAsset({
        folderPath: folderPathOf(asset.wikiPath),
        fileName: asset.fileName,
        contentType: contentTypeForFileName(asset.fileName),
        data: fs.readFileSync(asset.absPath),
        locale: site.locale,
      });
      const storedName = res?.asset?.fileName;
      if (storedName && storedName !== asset.fileName) {
        record({
          action: 'asset',
          path: asset.wikiPath,
          status: 'failed',
          error: `the wiki stored it as "${storedName}" — rename the local file to match`,
        });
        return;
      }
      counts.assetsUploaded++;
      record({ action: 'asset', path: asset.wikiPath, status: remoteAsset ? 'updated' : 'created' });
    } catch (error) {
      record({ action: 'asset', path: asset.wikiPath, status: 'failed', error: formatError(error) });
    }
  });

  // ----------------------------------------
  // Pages
  // ----------------------------------------
  const renderer = createMarkdownRenderer(site.markdownConfig);
  await mapPool(local.pages, concurrency, async (page) => {
    try {
      const remotePage = await client.getPageByPath(page.wikiPath, {
        withContent: true,
        locale: site.locale,
      });
      const fields = page.fields;
      const title = page.title;
      const render = (): string =>
        renderer.render(page.body, { pagePath: page.wikiPath, pageExtensions: site.pageExtensions });

      if (!remotePage) {
        if (dryRun) {
          counts.pagesCreated++;
          record({ action: 'page', path: page.wikiPath, status: 'would-create' });
          return;
        }
        const body: PageInput = {
          path: page.wikiPath,
          locale: site.locale,
          title,
          editor: 'markdown',
          content: page.body,
          render: render(),
          reasonForChange: reason,
        };
        if (fields.description) body.description = fields.description;
        if (fields.icon) body.icon = fields.icon;
        if (fields.iconColor) body.iconColor = fields.iconColor;
        if (fields.tags && fields.tags.length > 0) body.tags = fields.tags;
        await client.createPage(body);
        counts.pagesCreated++;
        record({ action: 'page', path: page.wikiPath, status: 'created' });
        return;
      }

      if (remotePage.editor !== 'markdown' && remotePage.editor !== 'visual') {
        record({
          action: 'page',
          path: page.wikiPath,
          status: 'failed',
          error: `the page on the wiki uses the "${remotePage.editor}" editor; refusing to overwrite it`,
        });
        return;
      }

      const contentChanged = (remotePage.content ?? '') !== page.body;
      const titleChanged = remotePage.title !== title;
      const descriptionChanged = (remotePage.description ?? '') !== (fields.description ?? '');
      const iconChanged = (remotePage.icon ?? '') !== (fields.icon ?? '');
      const iconColorChanged = (remotePage.iconColor ?? '') !== (fields.iconColor ?? '');
      const tagsChanged = !sameTags(remotePage.tags ?? [], fields.tags ?? []);

      if (
        !contentChanged &&
        !titleChanged &&
        !descriptionChanged &&
        !iconChanged &&
        !iconColorChanged &&
        !tagsChanged
      ) {
        counts.pagesUnchanged++;
        return;
      }
      if (dryRun) {
        counts.pagesUpdated++;
        record({ action: 'page', path: page.wikiPath, status: 'would-update' });
        return;
      }
      const body: PageInput = { reasonForChange: reason };
      if (contentChanged) {
        body.content = page.body;
        body.render = render();
      }
      if (titleChanged) body.title = title;
      if (descriptionChanged) body.description = fields.description ?? '';
      if (iconChanged) body.icon = fields.icon ?? '';
      if (iconColorChanged) body.iconColor = fields.iconColor ?? '';
      if (tagsChanged) body.tags = fields.tags ?? [];
      await client.updatePage(remotePage.id, body);
      counts.pagesUpdated++;
      record({ action: 'page', path: page.wikiPath, status: 'updated' });
    } catch (error) {
      record({ action: 'page', path: page.wikiPath, status: 'failed', error: formatError(error) });
    }
  });

  // ----------------------------------------
  // Prune
  // ----------------------------------------
  if (prune) {
    const localPagePaths = new Set(local.pages.map((page) => page.wikiPath));
    const localAssetPaths = new Set(local.assets.map((asset) => asset.wikiPath));
    const stalePages = [...remote.pages.entries()].filter(([wikiPath]) => !localPagePaths.has(wikiPath));
    const staleAssets = [...remote.assets.entries()].filter(([wikiPath]) => !localAssetPaths.has(wikiPath));

    await mapPool(staleAssets, concurrency, async ([wikiPath, entry]) => {
      if (dryRun) {
        counts.deletedAssets++;
        record({ action: 'asset', path: wikiPath, status: 'would-delete' });
        return;
      }
      try {
        await client.deleteAsset(entry.id);
        counts.deletedAssets++;
        record({ action: 'asset', path: wikiPath, status: 'deleted' });
      } catch (error) {
        record({ action: 'asset', path: wikiPath, status: 'failed', error: formatError(error) });
      }
    });
    await mapPool(stalePages, concurrency, async ([wikiPath, entry]) => {
      if (dryRun) {
        counts.deletedPages++;
        record({ action: 'page', path: wikiPath, status: 'would-delete' });
        return;
      }
      try {
        await client.deletePage(entry.id);
        counts.deletedPages++;
        record({ action: 'page', path: wikiPath, status: 'deleted' });
      } catch (error) {
        record({ action: 'page', path: wikiPath, status: 'failed', error: formatError(error) });
      }
    });
  }

  const ok = counts.failed === 0;
  if (json) {
    printJson({ ok, dryRun, counts, actions, findings });
  } else {
    for (const action of actions) {
      const suffix = action.error ? ` — ${action.error}` : '';
      out(`${action.status.padEnd(13)} ${action.action.padEnd(7)} ${action.path}${suffix}`);
    }
    out(
      `folders: ${counts.foldersCreated} created, ${counts.foldersUpdated} updated, ${counts.foldersUnchanged} unchanged` +
        ` | assets: ${counts.assetsUploaded} uploaded, ${counts.assetsUnchanged} unchanged, ${counts.deletedAssets} deleted` +
        ` | pages: ${counts.pagesCreated} created, ${counts.pagesUpdated} updated, ${counts.pagesUnchanged} unchanged, ${counts.deletedPages} deleted` +
        ` | failed: ${counts.failed}`
    );
  }
  return ok ? EXIT_OK : EXIT_FAIL;
}
