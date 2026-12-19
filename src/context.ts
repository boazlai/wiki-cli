import { WikiClient } from './api.js';
import { readConfig, resolveProfile } from './config.js';
import { loadSiteContext, type SiteContext } from './site.js';

export interface AppContext {
  profileName: string;
  url: string;
  token: string;
  client: WikiClient;
  site: SiteContext;
}

export async function openContext(profile?: string): Promise<AppContext> {
  const config = readConfig();
  const resolved = resolveProfile(config, profile);
  const client = new WikiClient({ url: resolved.url, token: resolved.token });
  const site = await loadSiteContext(client);
  return {
    profileName: resolved.name,
    url: resolved.url,
    token: resolved.token,
    client,
    site,
  };
}

export const EXIT_OK = 0;
export const EXIT_FAIL = 1;
export const EXIT_LINT = 2;

export function out(line = ''): void {
  process.stdout.write(`${line}\n`);
}

export function err(line = ''): void {
  process.stderr.write(`${line}\n`);
}

export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function formatFinding(finding: {
  severity: string;
  file: string;
  line?: number;
  rule: string;
  message: string;
}): string {
  const location = finding.line !== undefined ? `${finding.file}:${finding.line}` : finding.file;
  return `${location}: ${finding.severity} [${finding.rule}] ${finding.message}`;
}

export function formatError(error: unknown): string {
  if (error instanceof Error) {
    const status = (error as { status?: unknown }).status;
    return typeof status === 'number' ? `HTTP ${status}: ${error.message}` : error.message;
  }
  return String(error);
}
