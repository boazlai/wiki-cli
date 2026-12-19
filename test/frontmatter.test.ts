import { describe, expect, it } from 'vitest';
import { parseFrontmatter, stringifyFrontmatter } from '../src/frontmatter.js';

describe('frontmatter', () => {
  it('parses fields and leaves the body', () => {
    const parsed = parseFrontmatter(
      '---\ntitle: Setup\ntags:\n  - onboarding\nicon: mdi:home\n---\n\n# Heading\n\nBody\n'
    );
    expect(parsed.hasFrontmatter).toBe(true);
    expect(parsed.error).toBeNull();
    expect(parsed.data).toEqual({ title: 'Setup', tags: ['onboarding'], icon: 'mdi:home' });
    expect(parsed.body).toBe('# Heading\n\nBody\n');
  });

  it('treats a file without frontmatter as body only', () => {
    const parsed = parseFrontmatter('# Just markdown\n');
    expect(parsed.hasFrontmatter).toBe(false);
    expect(parsed.data).toEqual({});
    expect(parsed.body).toBe('# Just markdown\n');
  });

  it('reports invalid YAML and non-mapping frontmatter', () => {
    expect(parseFrontmatter('---\ntitle: [unclosed\n---\nBody').error).toMatch(/invalid YAML/);
    expect(parseFrontmatter('---\n- a\n- b\n---\nBody').error).toMatch(/mapping/);
  });

  it('round-trips fields through stringify', () => {
    const text = stringifyFrontmatter(
      { title: 'Setup', description: 'How to', tags: ['a', 'b'], icon: 'mdi:home', iconColor: 'blue' },
      'Body text\n'
    );
    const parsed = parseFrontmatter(text);
    expect(parsed.error).toBeNull();
    expect(parsed.data).toEqual({
      title: 'Setup',
      description: 'How to',
      tags: ['a', 'b'],
      icon: 'mdi:home',
      iconColor: 'blue',
    });
    expect(parsed.body).toBe('Body text\n');
  });
});
