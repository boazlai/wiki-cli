import { afterEach, describe, expect, it } from 'vitest';
import { scanLocalTree } from '../src/localtree.js';
import { makeTree, removeTree } from './helpers.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    removeTree(root);
  }
});

describe('scanLocalTree', () => {
  it('maps directories, pages, index pages and assets', () => {
    const root = makeTree({
      'guides/_folder.yml': 'title: Guides\n',
      'guides/index.md': '---\ntitle: Guides home\n---\n\nWelcome\n',
      'guides/setup.md': '---\ntitle: Setting up\n---\n\nBody\n',
      'runbooks/rotate-keys.md': '# Rotate keys\n\nSteps\n',
      'img/photo.png': 'PNGDATA',
      '.DS_Store': 'junk',
      'guides/.hidden.md': 'ignored too',
    });
    roots.push(root);

    const tree = scanLocalTree(root);
    expect(tree.prefix).toBe('');
    expect(tree.folders.map((f) => f.wikiPath)).toEqual(['', 'guides', 'img', 'runbooks']);
    expect(tree.folders.find((f) => f.wikiPath === 'guides')?.title).toBe('Guides');
    expect(tree.pages.map((p) => p.wikiPath).sort()).toEqual(['guides', 'guides/setup', 'runbooks/rotate-keys']);
    const setup = tree.pages.find((p) => p.wikiPath === 'guides/setup')!;
    expect(setup.title).toBe('Setting up');
    expect(setup.body).toBe('Body\n');
    expect(setup.fileRelPath).toBe('guides/setup.md');
    const rotate = tree.pages.find((p) => p.wikiPath === 'runbooks/rotate-keys')!;
    expect(rotate.title).toBe('Rotate keys');
    expect(tree.assets.map((a) => a.wikiPath)).toEqual(['img/photo.png']);
  });

  it('applies a sync prefix to every path and keeps empty folders', () => {
    const root = makeTree(
      {
        'guides/setup.md': 'Body\n',
      },
      ['guides/empty']
    );
    roots.push(root);

    const tree = scanLocalTree(root, 'docs');
    expect(tree.folders.map((f) => f.wikiPath)).toEqual(['docs', 'docs/guides', 'docs/guides/empty']);
    expect(tree.pages.map((p) => p.wikiPath)).toEqual(['docs/guides/setup']);
    expect(tree.pages[0].relWikiPath).toBe('guides/setup');
    expect(tree.pages[0].title).toBe('Setup');
  });
});
