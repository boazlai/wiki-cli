import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface PageFields {
  title?: string;
  description?: string;
  tags?: string[];
  icon?: string;
  iconColor?: string;
}

export const FRONTMATTER_KEYS = ['title', 'description', 'tags', 'icon', 'iconColor'] as const;

export interface ParsedPageFile {
  data: Record<string, unknown>;
  body: string;
  hasFrontmatter: boolean;
  error: string | null;
}

const FRONTMATTER_OPEN = /^---[ \t]*\r?\n/;
const FRONTMATTER_CLOSE = /^---[ \t]*$/m;

export function parseFrontmatter(text: string): ParsedPageFile {
  if (!FRONTMATTER_OPEN.test(text)) {
    return { data: {}, body: text, hasFrontmatter: false, error: null };
  }
  const afterOpen = text.replace(FRONTMATTER_OPEN, '');
  const closeMatch = FRONTMATTER_CLOSE.exec(afterOpen);
  if (!closeMatch) {
    // -> A leading `---` with no closing line is a thematic break, not frontmatter
    return { data: {}, body: text, hasFrontmatter: false, error: null };
  }
  const yamlText = afterOpen.slice(0, closeMatch.index);
  let rest = afterOpen.slice(closeMatch.index + closeMatch[0].length);
  if (rest.startsWith('\r\n')) {
    rest = rest.slice(2);
  } else if (rest.startsWith('\n')) {
    rest = rest.slice(1);
  }
  // -> One blank line between the frontmatter and the body is the format's own, not the body's
  if (rest.startsWith('\r\n')) {
    rest = rest.slice(2);
  } else if (rest.startsWith('\n')) {
    rest = rest.slice(1);
  }

  let parsed: unknown;
  try {
    parsed = parseYaml(yamlText);
  } catch (err) {
    return {
      data: {},
      body: rest,
      hasFrontmatter: true,
      error: `invalid YAML in frontmatter: ${(err as Error).message}`,
    };
  }
  if (parsed === null || parsed === undefined) {
    return { data: {}, body: rest, hasFrontmatter: true, error: null };
  }
  if (typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      data: {},
      body: rest,
      hasFrontmatter: true,
      error: 'frontmatter must be a YAML mapping of fields',
    };
  }
  return { data: parsed as Record<string, unknown>, body: rest, hasFrontmatter: true, error: null };
}

function pickFields(fields: PageFields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (fields.title) out.title = fields.title;
  if (fields.description) out.description = fields.description;
  if (fields.tags && fields.tags.length > 0) out.tags = fields.tags;
  if (fields.icon) out.icon = fields.icon;
  if (fields.iconColor) out.iconColor = fields.iconColor;
  return out;
}

export function stringifyFrontmatter(fields: PageFields, body: string): string {
  const picked = pickFields(fields);
  if (Object.keys(picked).length === 0) {
    return body;
  }
  const yaml = stringifyYaml(picked, { lineWidth: 0 }).trimEnd();
  return `---\n${yaml}\n---\n\n${body.replace(/^\r?\n+/, '')}`;
}
