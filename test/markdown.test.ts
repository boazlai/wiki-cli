import { describe, expect, it } from 'vitest';
import { createMarkdownRenderer, renderMarkdown } from '../src/markdown/index.js';

describe('markdown renderer', () => {
  it('renders a page the way the wiki does', () => {
    const source = [
      'Some *text* with [[Getting Started]] and an image ![alt](img/photo.png) and a [report](/docs/report.pdf).',
      '',
      '| a | b |',
      '|---|---|',
      '| 1 | 2 |',
      '',
    ].join('\n');

    const html = renderMarkdown(source, {}, { pagePath: 'guides/setup', pageExtensions: ['md', 'html', 'txt'] });

    expect(html).toContain('href="/getting-started"');
    expect(html).toContain('src="/_files/guides/img/photo.png"');
    expect(html).toContain('href="/_files/docs/report.pdf"');
    expect(html).toContain('<table');
  });

  it('leaves a bare mermaid fence as source and draws one inside ::block-diagram', () => {
    const bare = renderMarkdown('```mermaid\nflowchart LR\n  A --> B\n```\n', {});
    expect(bare).toContain('class="codeblock-mermaid"');
    expect(bare).not.toContain('<block-diagram');

    const wrapped = renderMarkdown('::block-diagram\n```mermaid\nflowchart LR\n  A --> B\n```\n::\n', {});
    expect(wrapped).toContain('<block-diagram');
  });

  it('exposes the underlying parser for linting', () => {
    const renderer = createMarkdownRenderer({});
    const tokens: any[] = (renderer as any).md.parse('# Title\n\n[x](/guides/setup)\n', {});
    expect(tokens.some((t) => t.type === 'heading_open')).toBe(true);
    const link = tokens
      .find((t) => t.type === 'inline' && t.content.includes('x'))
      ?.children?.find((c: any) => c.type === 'link_open');
    expect(link?.attrGet('href')).toBe('/guides/setup');
  });
});
