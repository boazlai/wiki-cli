import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { parseFrontmatter, type PageFields } from './frontmatter.js';
import {
  baseNameOf,
  humanizeName,
  joinWikiPath,
  normalizeNewPagePath,
  pagePathToWrite,
  sanitizeFileName,
} from './paths.js';

export const FOLDER_META_FILE = '_folder.yml';
export const INDEX_PAGE_FILE = 'index.md';

export interface LocalFolder {
  /** Wiki path of the folder, with the sync prefix applied; `''` is the site root. */
  wikiPath: string;
  /** Path relative to the local root, `/`-separated; `''` is the root itself. */
  relPath: string;
  absPath: string;
  /** Title from `_folder.yml`. */
  title?: string;
  metaData?: Record<string, unknown>;
  metaError?: string;
  hasMetaFile: boolean;
}

export interface LocalPage {
  /** Wiki path of the page, with the sync prefix applied. */
  wikiPath: string;
  /** Wiki path relative to the sync root (no prefix), `''` for an `index.md` at the root. */
  relWikiPath: string;
  /** File path relative to the local root, `/`-separated. */
  fileRelPath: string;
  absPath: string;
  data: Record<string, unknown>;
  body: string;
  hasFrontmatter: boolean;
  frontmatterError: string | null;
  fields: PageFields;
  fieldErrors: string[];
  title: string;
}

export interface LocalAsset {
  /** Wiki path of the asset (folder + local file name), with the sync prefix applied. */
  wikiPath: string;
  relWikiPath: string;
  fileRelPath: string;
  absPath: string;
  fileName: string;
  /** The name the wiki will store the file under. */
  storedName: string;
}

export interface LocalTree {
  root: string;
  prefix: string;
  folders: LocalFolder[];
  pages: LocalPage[];
  assets: LocalAsset[];
}

const PAGE_EXTENSION = '.md';

export function scanLocalTree(rootDir: string, prefixInput = ''): LocalTree {
  const root = path.resolve(rootDir);
  const stat = fs.statSync(root);
  if (!stat.isDirectory()) {
    throw new Error(`Not a directory: ${rootDir}`);
  }
  const prefix = prefixInput ? pagePathToWrite(prefixInput) : '';

  const tree: LocalTree = { root, prefix, folders: [], pages: [], assets: [] };

  const walk = (absDir: string, relDir: string): void => {
    const entries = fs
      .readdirSync(absDir, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name));

    const metaEntry = entries.find((entry) => entry.isFile() && entry.name === FOLDER_META_FILE);
    let metaTitle: string | undefined;
    let metaData: Record<string, unknown> | undefined;
    let metaError: string | undefined;
    if (metaEntry) {
      const metaAbs = path.join(absDir, metaEntry.name);
      try {
        const parsed = parseYaml(fs.readFileSync(metaAbs, 'utf8'));
        if (parsed === null || parsed === undefined) {
          metaData = {};
        } else if (typeof parsed !== 'object' || Array.isArray(parsed)) {
          metaError = '_folder.yml must be a YAML mapping';
        } else {
          metaData = parsed as Record<string, unknown>;
          if (typeof metaData.title === 'string' && metaData.title.trim()) {
            metaTitle = metaData.title.trim();
          }
        }
      } catch (err) {
        metaError = `invalid YAML in ${FOLDER_META_FILE}: ${(err as Error).message}`;
      }
    }

    const normRelDir = normalizeNewPagePath(relDir);
    tree.folders.push({
      wikiPath: joinWikiPath(prefix, normRelDir),
      relPath: relDir,
      absPath: absDir,
      title: metaTitle,
      metaData,
      metaError,
      hasMetaFile: Boolean(metaEntry),
    });

    for (const entry of entries) {
      const abs = path.join(absDir, entry.name);
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(abs, rel);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      if (entry.name === FOLDER_META_FILE) {
        continue;
      }
      if (entry.name.toLowerCase().endsWith(PAGE_EXTENSION)) {
        const stem = entry.name.slice(0, -PAGE_EXTENSION.length);
        const relWikiRaw = stem.toLowerCase() === INDEX_PAGE_FILE.replace(/\.md$/, '') ? relDir : relDir ? `${relDir}/${stem}` : stem;
        const relWikiPath = normalizeNewPagePath(relWikiRaw);
        const text = fs.readFileSync(abs, 'utf8');
        const parsed = parseFrontmatter(text);
        const { fields, errors: fieldErrors } = extractPageFields(parsed.data);
        const title =
          fields.title || firstH1(parsed.body) || fallbackTitle(relWikiPath, prefix) || stem;
        tree.pages.push({
          wikiPath: joinWikiPath(prefix, relWikiPath),
          relWikiPath,
          fileRelPath: rel,
          absPath: abs,
          data: parsed.data,
          body: parsed.body,
          hasFrontmatter: parsed.hasFrontmatter,
          frontmatterError: parsed.error,
          fields,
          fieldErrors,
          title,
        });
        continue;
      }
      const relWikiPath = normalizeNewPagePath(rel);
      tree.assets.push({
        wikiPath: joinWikiPath(prefix, relWikiPath),
        relWikiPath,
        fileRelPath: rel,
        absPath: abs,
        fileName: entry.name,
        storedName: sanitizeFileName(entry.name),
      });
    }
  };

  walk(root, '');
  return tree;
}

function fallbackTitle(relWikiPath: string, prefix: string): string {
  const source = relWikiPath || prefix;
  if (!source) {
    return '';
  }
  return humanizeName(baseNameOf(source));
}

/** Read the first `# H1` of a markdown body, skipping fenced code blocks. */
export function firstH1(body: string): string | undefined {
  const lines = body.split(/\r?\n/);
  let fence: { char: string; length: number } | null = null;
  for (const line of lines) {
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const char = fenceMatch[1][0];
      if (!fence) {
        fence = { char, length: fenceMatch[1].length };
      } else if (char === fence.char && fenceMatch[1].length >= fence.length && line.trim() === fenceMatch[1]) {
        fence = null;
      }
      continue;
    }
    if (fence) {
      continue;
    }
    const h1 = /^#\s+(.+?)\s*#*\s*$/.exec(line);
    if (h1) {
      return h1[1].trim();
    }
  }
  return undefined;
}

export function extractPageFields(data: Record<string, unknown>): {
  fields: PageFields;
  errors: string[];
} {
  const fields: PageFields = {};
  const errors: string[] = [];

  if (data.title !== undefined) {
    if (typeof data.title === 'string') {
      if (data.title.trim()) {
        fields.title = data.title.trim();
      }
    } else {
      errors.push('"title" must be a string');
    }
  }
  if (data.description !== undefined) {
    if (typeof data.description === 'string') {
      if (data.description.trim()) {
        fields.description = data.description.trim();
      }
    } else {
      errors.push('"description" must be a string');
    }
  }
  if (data.tags !== undefined) {
    if (
      Array.isArray(data.tags) &&
      data.tags.every((tag) => typeof tag === 'string' && tag.trim().length > 0)
    ) {
      if (data.tags.length > 0) {
        fields.tags = (data.tags as string[]).map((tag) => tag.trim());
      }
    } else {
      errors.push('"tags" must be a list of non-empty strings');
    }
  }
  if (data.icon !== undefined) {
    if (typeof data.icon === 'string') {
      if (data.icon.trim()) {
        fields.icon = data.icon.trim();
      }
    } else {
      errors.push('"icon" must be a string (an Iconify reference such as "mdi:home")');
    }
  }
  if (data.iconColor !== undefined) {
    if (typeof data.iconColor === 'string') {
      if (data.iconColor.trim()) {
        fields.iconColor = data.iconColor.trim();
      }
    } else {
      errors.push('"iconColor" must be a string (a Tailwind palette name such as "blue")');
    }
  }
  return { fields, errors };
}

/** The local file for a wiki page path (no prefix), given whether a folder sits at the same path. */
export function localPageRelPath(relWikiPath: string, sharesFolderPath: boolean): string {
  if (!relWikiPath) {
    return INDEX_PAGE_FILE;
  }
  return sharesFolderPath ? `${relWikiPath}/${INDEX_PAGE_FILE}` : `${relWikiPath}.md`;
}

export function writeFileEnsureDir(absPath: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, data);
}

export function readStdinText(): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', reject);
  });
}

/** Content-type for an asset, from its extension. */
export function contentTypeForFileName(fileName: string): string {
  const ext = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase() : '';
  const types: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    avif: 'image/avif',
    ico: 'image/x-icon',
    bmp: 'image/bmp',
    pdf: 'application/pdf',
    zip: 'application/zip',
    txt: 'text/plain',
    csv: 'text/csv',
    json: 'application/json',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
  return types[ext] ?? 'application/octet-stream';
}
