import { parseArgs, boolOption, stringOption } from '../args.js';
import { readConfig, writeConfig, pickProfileName } from '../config.js';
import { openContext, out, printJson, EXIT_OK } from '../context.js';
import { WikiClient } from '../api.js';
import { readStdinText } from '../localtree.js';

function normalizeUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`"${input}" is not a URL.`);
  }
  return parsed.toString().replace(/\/+$/, '');
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stderr.write(question);
    const wasRaw = stdin.isRaw;
    if (stdin.setRawMode) {
      stdin.setRawMode(true);
    }
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const finish = (result: string): void => {
      stdin.removeListener('data', onData);
      if (stdin.setRawMode) {
        stdin.setRawMode(Boolean(wasRaw));
      }
      stdin.pause();
      process.stderr.write('\n');
      resolve(result);
    };
    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          finish(value);
          return;
        }
        if (ch === '\u0003') {
          process.stderr.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

export async function loginCommand(argv: string[]): Promise<number> {
  const args = parseArgs(argv, {
    url: 'string',
    profile: 'string',
    token: 'string',
    json: 'boolean',
  });
  const rawUrl = stringOption(args, 'url');
  if (!rawUrl) {
    throw new Error('--url is required: wiki login --url <wiki url> [--profile <name>]');
  }
  const url = normalizeUrl(rawUrl);
  const profileArg = stringOption(args, 'profile');

  let token = stringOption(args, 'token');
  if (!token) {
    if (process.stdin.isTTY) {
      token = await promptHidden('Personal access token: ');
    } else {
      token = await readStdinText();
    }
  }
  token = (token ?? '').trim();
  if (!token) {
    throw new Error('No token was given. Create one in the wiki under Profile → Access Tokens.');
  }

  const client = new WikiClient({ url, token, retries: 0 });
  const site = await client.getSite();

  const config = readConfig();
  const name = profileArg || new URL(url).hostname.split('.')[0] || 'default';
  config.profiles[name] = { url, token };
  if (!config.defaultProfile) {
    config.defaultProfile = name;
  }
  writeConfig(config);

  if (boolOption(args, 'json')) {
    printJson({
      ok: true,
      profile: name,
      url,
      site: { id: site.id, title: site.title },
    });
  } else {
    out(`Logged in to ${site.title} (${url}) as profile "${name}".`);
  }
  return EXIT_OK;
}

export async function logoutCommand(argv: string[]): Promise<number> {
  const args = parseArgs(argv, { profile: 'string', json: 'boolean' });
  const config = readConfig();
  const name = pickProfileName(config, stringOption(args, 'profile'));
  if (!name || !config.profiles[name]) {
    throw new Error('No profile to log out of.');
  }
  delete config.profiles[name];
  if (config.defaultProfile === name) {
    config.defaultProfile = Object.keys(config.profiles)[0];
    if (!config.defaultProfile) {
      delete config.defaultProfile;
    }
  }
  writeConfig(config);
  if (boolOption(args, 'json')) {
    printJson({ ok: true, removed: name });
  } else {
    out(`Logged out of profile "${name}".`);
  }
  return EXIT_OK;
}

export async function whoamiCommand(argv: string[]): Promise<number> {
  const args = parseArgs(argv, { profile: 'string', json: 'boolean' });
  const ctx = await openContext(stringOption(args, 'profile'));
  if (boolOption(args, 'json')) {
    printJson({
      profile: ctx.profileName,
      url: ctx.url,
      site: { id: ctx.site.siteId, title: ctx.site.title, locale: ctx.site.locale },
    });
  } else {
    out(`Profile: ${ctx.profileName}`);
    out(`URL:     ${ctx.url}`);
    out(`Site:    ${ctx.site.title} (${ctx.site.siteId})`);
  }
  return EXIT_OK;
}
