import { describe, expect, it } from 'vitest';
import {
  humanizeName,
  isValidPathSegment,
  normalizeNewPagePath,
  pagePathToWrite,
  sanitizeFileName,
} from '../src/paths.js';

describe('paths', () => {
  it('normalises a page path the way a write stores it', () => {
    expect(normalizeNewPagePath('My_Page')).toBe('my-page');
    expect(normalizeNewPagePath('Guides/Getting_Started')).toBe('guides/getting-started');
    expect(normalizeNewPagePath('  a -- b  ')).toBe('a-b');
  });

  it('refuses a path with characters a segment may not hold', () => {
    expect(() => pagePathToWrite('a?b')).toThrow(/not a valid page path/);
    expect(isValidPathSegment('guides')).toBe(true);
    expect(isValidPathSegment('guides?')).toBe(false);
  });

  it('sanitises asset names the way the wiki does', () => {
    expect(sanitizeFileName('My Report.pdf')).toBe('my-report.pdf');
    expect(sanitizeFileName('a--b__c.png')).toBe('a-b-c.png');
    expect(sanitizeFileName('photo.jpg')).toBe('photo.jpg');
    expect(sanitizeFileName('.hidden.png')).toBe('hidden.png');
  });

  it('humanises a name for a fallback title', () => {
    expect(humanizeName('rotate-keys')).toBe('Rotate keys');
  });
});
