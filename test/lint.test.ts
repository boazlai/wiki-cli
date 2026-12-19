import { afterEach, describe, expect, it } from 'vitest';
import { lintTree, type LintFinding } from '../src/lint.js';
import { scanLocalTree } from '../src/localtree.js';
import { defaultSiteContext } from '../src/site.js';
import { makeTree, removeTree } from './helpers.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    removeTree(root);
  }
});

async function lintFiles(files: Record<string, string>, emptyDirs: string[] = []): Promise<LintFinding[]> {
  const root = makeTree(files, emptyDirs);
  roots.push(root);
  const tree = scanLocalTree(root);
  return lintTree(tree, defaultSiteContext());
}

function rules(findings: LintFinding[]): string[] {
  return findings.map((f) => f.rule).sort();
}

describe('lint', () => {
  it('reports nothing for a clean tree', async () => {
    const findings = await lintFiles({
      'guides/setup.md': [
        '---',
        'title: Setting up',
        'description: How to set up',
        'tags: [onboarding]',
        'icon: mdi:home',
        'iconColor: blue',
        '---',
        '',
        'See [install](/guides/install), [[Guides/Install]], [manual](/docs/manual.pdf),',
        '[served](/_files/docs/manual.pdf) and ![pic](img/photo.png).',
        '',
        '::block-diagram',
        '```mermaid',
        'flowchart LR',
        '  A --> B',
        '```',
        '::',
        '',
        '| a | b |',
        '|---|---|',
        '| 1 | 2 |',
        '',
      ].join('\n'),
      'guides/install.md': 'Install steps\n',
      'guides/img/photo.png': 'png',
      'docs/manual.pdf': 'pdf',
    });
    expect(findings).toEqual([]);
  });

  it('flags a mermaid fence outside ::block-diagram', async () => {
    const findings = await lintFiles({
      'a.md': '```mermaid\nflowchart LR\n  A --> B\n```\n',
    });
    expect(rules(findings)).toEqual(['mermaid-placement']);
  });

  it('flags unclosed fences and unclosed :: containers', async () => {
    expect(rules(await lintFiles({ 'a.md': '```js\nconst x = 1\n' }))).toEqual(['unclosed-fence']);
    expect(rules(await lintFiles({ 'a.md': '::block-steps\nOne\n' }))).toEqual(['unclosed-container']);
    expect(rules(await lintFiles({ 'a.md': 'Just text\n\n::\n' }))).toEqual(['container-close']);
  });

  it('flags an unknown ::block-* name', async () => {
    const findings = await lintFiles({ 'a.md': '::block-nope\nBody\n::\n' });
    expect(rules(findings)).toEqual(['unknown-block']);
  });

  it('flags a table row with the wrong number of columns', async () => {
    const findings = await lintFiles({
      'a.md': '| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |\n',
    });
    expect(rules(findings)).toEqual(['table-columns', 'table-columns']);
  });

  it('flags an empty page', async () => {
    const findings = await lintFiles({ 'a.md': '---\ntitle: Empty\n---\n\n' });
    expect(rules(findings)).toEqual(['empty-content']);
  });

  it('flags bad frontmatter: unknown fields, bad icon, bad colour', async () => {
    const findings = await lintFiles({
      'a.md': '---\ntitle: X\nwat: 1\nicon: not-an-icon\niconColor: purpley\n---\n\nBody\n',
    });
    expect(findings.filter((f) => f.rule === 'frontmatter').length).toBe(3);
  });

  it('flags an asset name the wiki would rename', async () => {
    const findings = await lintFiles({
      'a.md': 'Body\n',
      'docs/My Report.pdf': 'pdf',
    });
    expect(rules(findings)).toEqual(['asset-name']);
  });

  it('flags a file whose extension is a page extension on the site', async () => {
    const root = makeTree({
      'a.md': 'Body\n',
      'docs/notes.txt': 'text',
    });
    roots.push(root);
    const tree = scanLocalTree(root);
    const site = { ...defaultSiteContext(), pageExtensions: ['md', 'html', 'txt'] };
    const findings = await lintTree(tree, site);
    expect(rules(findings)).toEqual(['asset-page-extension']);
  });

  it('flags a page link and a wikilink to no page', async () => {
    const findings = await lintFiles({
      'a.md': 'See [x](/guides/nope) and [[Nowhere]].\n',
    });
    expect(rules(findings)).toEqual(['broken-page-link', 'broken-page-link']);
  });

  it('flags a missing local file reference in every spelling', async () => {
    const findings = await lintFiles({
      'guides/a.md': '![x](img/missing.png) [y](/docs/missing.pdf) [z](/_files/docs/missing.pdf)\n',
    });
    expect(rules(findings)).toEqual(['broken-file-link', 'broken-file-link', 'broken-file-link']);
  });

  it('flags two local files that map to the same page path', async () => {
    const findings = await lintFiles({
      'guides/my--page.md': 'One\n',
      'guides/my-page.md': 'Two\n',
    });
    expect(rules(findings)).toEqual(['duplicate-path', 'duplicate-path']);
  });

  it('flags an index.md at the sync root', async () => {
    const findings = await lintFiles({ 'index.md': 'Body\n' });
    expect(rules(findings)).toEqual(['invalid-path']);
  });

  it('warns about an H1 repeating the frontmatter title and heading level jumps', async () => {
    const findings = await lintFiles({
      'a.md': '---\ntitle: Title\n---\n\n# Title\n\n### Deep\n',
    });
    expect(rules(findings)).toEqual(['duplicate-h1', 'heading-jump']);
  });

  it('flags unknown fields in _folder.yml', async () => {
    const findings = await lintFiles({
      'guides/_folder.yml': 'title: Guides\nicon: mdi:home\n',
      'guides/a.md': 'Body\n',
    });
    expect(rules(findings)).toEqual(['folder-meta']);
  });
});
