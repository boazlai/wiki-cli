import { parseArgs, boolOption, stringOption } from '../args.js';
import {
  err,
  formatError,
  formatFinding,
  out,
  printJson,
  openContext,
  EXIT_LINT,
  EXIT_OK,
} from '../context.js';
import { hasErrors, lintTree, type LintFinding } from '../lint.js';
import { scanLocalTree } from '../localtree.js';
import { pagePathToWrite } from '../paths.js';
import { createRemoteChecker } from '../remote.js';
import { defaultSiteContext, type SiteContext } from '../site.js';

export async function resolveLintSite(
  options: { remote: boolean; profile?: string }
): Promise<{ site: SiteContext; remote?: ReturnType<typeof createRemoteChecker> }> {
  if (options.remote) {
    const ctx = await openContext(options.profile);
    return { site: ctx.site, remote: createRemoteChecker(ctx.client) };
  }
  try {
    const ctx = await openContext(options.profile);
    return { site: ctx.site };
  } catch (error) {
    err(
      `warning: could not read the site configuration (${formatError(error)}); linting with default markdown settings`
    );
    return { site: defaultSiteContext() };
  }
}

export function reportFindings(findings: LintFinding[], options: { json: boolean }): void {
  if (options.json) {
    return;
  }
  for (const finding of findings) {
    err(formatFinding(finding));
  }
}

export async function lintCommand(argv: string[]): Promise<number> {
  const args = parseArgs(argv, {
    remote: 'boolean',
    profile: 'string',
    json: 'boolean',
    to: 'string',
  });
  const dir = args.positionals[0] ?? '.';
  const json = boolOption(args, 'json');
  const prefixArg = stringOption(args, 'to');
  const prefix = prefixArg ? pagePathToWrite(prefixArg) : '';

  const local = scanLocalTree(dir, prefix);
  const { site, remote } = await resolveLintSite({
    remote: boolOption(args, 'remote'),
    profile: stringOption(args, 'profile'),
  });
  const findings = await lintTree(local, site, remote ? { remote } : {});
  const errors = findings.filter((finding) => finding.severity === 'error');
  const warnings = findings.filter((finding) => finding.severity === 'warning');

  if (json) {
    printJson({ ok: errors.length === 0, errors: errors.length, warnings: warnings.length, findings });
  } else {
    for (const finding of findings) {
      err(formatFinding(finding));
    }
    out(`${errors.length} error(s), ${warnings.length} warning(s)`);
  }
  return hasErrors(findings) ? EXIT_LINT : EXIT_OK;
}
