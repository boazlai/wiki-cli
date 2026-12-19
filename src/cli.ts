import { loginCommand, logoutCommand, whoamiCommand } from './commands/account.js';
import { lintCommand } from './commands/lint.js';
import { pageCommand } from './commands/page.js';
import { pullCommand } from './commands/pull.js';
import { pushCommand } from './commands/push.js';
import { searchCommand, treeCommand } from './commands/tree.js';
import { err, formatError, out, EXIT_FAIL, EXIT_OK } from './context.js';

const VERSION = '0.1.0';

const HELP = `wiki — push, pull and lint a Wiki.js wiki from a local directory

Usage:
  wiki login --url <url> [--profile <name>] [--token <token>]
  wiki logout [--profile <name>]
  wiki whoami [--profile <name>]
  wiki push <dir> [--to <wiki path>] [--dry-run] [--prune] [--force] [--no-lint]
                  [--concurrency N] [-m|--message <reason>] [--json]
  wiki pull <dir> [--path <wiki path>] [--dry-run] [--prune] [--no-assets] [--json]
  wiki lint [dir] [--to <wiki path>] [--remote] [--json]
  wiki tree [path] [--depth N] [--json]
  wiki search <query> [--limit N] [--json]
  wiki page get <path> [--json]
  wiki page create <path> --file <file|-> [--force] [--no-lint] [-m <reason>] [--json]
  wiki page update <path> --file <file|-> [--force] [--no-lint] [-m <reason>] [--json]
  wiki page delete <path> --yes [--json]
  wiki page move <path> <newPath> [--no-links] [--json]

All commands take --profile <name>. Exit codes: 0 ok, 1 failed, 2 lint errors.
Set WIKI_URL and WIKI_TOKEN to run without a profile, or WIKI_TOKEN to override the token.
`;

export async function run(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  switch (command) {
    case 'login':
      return loginCommand(rest);
    case 'logout':
      return logoutCommand(rest);
    case 'whoami':
      return whoamiCommand(rest);
    case 'push':
      return pushCommand(rest);
    case 'pull':
      return pullCommand(rest);
    case 'lint':
      return lintCommand(rest);
    case 'tree':
      return treeCommand(rest);
    case 'search':
      return searchCommand(rest);
    case 'page':
      return pageCommand(rest);
    case 'help':
    case '--help':
    case '-h':
      out(HELP);
      return EXIT_OK;
    case 'version':
    case '--version':
    case '-v':
      out(VERSION);
      return EXIT_OK;
    case undefined:
      out(HELP);
      return EXIT_FAIL;
    default:
      err(`Unknown command "${command}".`);
      err('');
      err(HELP);
      return EXIT_FAIL;
  }
}

try {
  const code = await run(process.argv.slice(2));
  process.exitCode = code;
} catch (error) {
  const message = formatError(error);
  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify({ ok: false, error: message }, null, 2)}\n`);
  } else {
    process.stderr.write(`Error: ${message}\n`);
  }
  process.exitCode = EXIT_FAIL;
}
