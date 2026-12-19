/**
 * The wiki's own path and file-name rules, ported from `requarks/wiki` (`backend/helpers/common.ts`
 * and `backend/models/assets.ts`) so that what the CLI computes is exactly what the server would.
 */

export const MAX_PATH_SEGMENT_BYTES = 240;
export const MAX_PAGE_PATH_LENGTH = 255;

const PATH_SEGMENT = /^[\p{L}\p{M}\p{N}](?:[\p{L}\p{M}\p{N}-]*[\p{L}\p{M}\p{N}])?$/u;

export function pathLength(path: string): number {
  return [...path].length;
}

export function isValidPathSegment(segment: string): boolean {
  return PATH_SEGMENT.test(segment) && Buffer.byteLength(segment, 'utf8') <= MAX_PATH_SEGMENT_BYTES;
}

export function normalizePagePath(input?: string | null): string {
  return (input ?? '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replaceAll(/\s+/g, '-')
    .toLowerCase()
    .normalize('NFC');
}

export function normalizeNewPagePath(input?: string | null): string {
  return normalizePagePath((input ?? '').trim().replaceAll(/[\s_-]+/g, '-'))
    .split('/')
    .map((segment) => segment.replaceAll(/^-+|-+$/g, ''))
    .join('/');
}

/** Normalise a page path the way a write stores it, or throw saying why the path cannot be stored. */
export function pagePathToWrite(input: string): string {
  const path = normalizeNewPagePath(input);
  if (!path.split('/').every(isValidPathSegment)) {
    throw new Error(
      `"${input}" is not a valid page path: a path may only contain letters, numbers, hyphens and slashes, and each part must be at most ${MAX_PATH_SEGMENT_BYTES} bytes long.`
    );
  }
  if (pathLength(path) > MAX_PAGE_PATH_LENGTH) {
    throw new Error(
      `"${input}" is not a valid page path: a path may be at most ${MAX_PAGE_PATH_LENGTH} characters long.`
    );
  }
  return path;
}

/** A file name as the wiki stores an uploaded asset's name (backend/models/assets.ts `sanitizeFileName`). */
export function sanitizeFileName(input: string): string {
  const base = input.trim().replaceAll('\\', '/').replace(/^.*\//, '');
  let name = cleanFileName(base);
  for (let next = cleanFileName(name); next !== name; next = cleanFileName(name)) {
    name = next;
  }
  return name;
}

function cleanFileName(base: string): string {
  const cleaned = base
    .toLowerCase()
    .normalize('NFC')
    .replaceAll(/[\s_]+/g, '-')
    .replaceAll(/[^\p{L}\p{M}\p{N}.-]/gu, '')
    .replaceAll(/-{2,}/g, '-')
    .replaceAll(/\.{2,}/g, '.')
    .replaceAll(/-*\.-*/g, '.')
    .replace(/^[.-]+/, '')
    .replace(/-+$/, '');
  return truncateFileName(cleaned);
}

function truncateFileName(name: string): string {
  if (Buffer.byteLength(name, 'utf8') <= MAX_PATH_SEGMENT_BYTES) {
    return name;
  }
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot) : '';
  const suffix = Buffer.byteLength(ext, 'utf8') < MAX_PATH_SEGMENT_BYTES ? ext : '';
  const stem = suffix ? name.slice(0, dot) : name;
  const budget = MAX_PATH_SEGMENT_BYTES - Buffer.byteLength(suffix, 'utf8');
  let kept = '';
  let used = 0;
  for (const char of stem) {
    used += Buffer.byteLength(char, 'utf8');
    if (used > budget) {
      break;
    }
    kept += char;
  }
  return `${kept.replace(/[.-]+$/, '')}${suffix}`;
}

/** A title for a name with none: `rotate-keys` becomes `Rotate keys`. */
export function humanizeName(name: string): string {
  const spaced = name.replace(/[-_]+/g, ' ').trim();
  if (!spaced) {
    return name;
  }
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Slash-separated folder path of a wiki path: `a/b/c` -> `a/b`, `c` -> ``. */
export function folderPathOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}

/** Last segment of a wiki path. */
export function baseNameOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? path : path.slice(index + 1);
}

/** Join a wiki path prefix and a relative path, without leading, trailing or doubled slashes. */
export function joinWikiPath(...parts: string[]): string {
  return parts
    .flatMap((part) => part.split('/'))
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');
}

/** Whether a path is inside (or equal to) a wiki path prefix. Root prefix (`''`) holds everything. */
export function isUnderPath(path: string, prefix: string): boolean {
  return !prefix || path === prefix || path.startsWith(`${prefix}/`);
}
