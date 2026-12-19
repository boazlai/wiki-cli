import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface Profile {
  url: string;
  token?: string;
}

export interface ConfigFile {
  defaultProfile?: string;
  profiles: Record<string, Profile>;
}

export function configDir(): string {
  if (process.env.WIKI_CLI_CONFIG_DIR) {
    return process.env.WIKI_CLI_CONFIG_DIR;
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'wiki-cli');
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdg, 'wiki-cli');
}

export function configPath(): string {
  return path.join(configDir(), 'config.json');
}

export function readConfig(): ConfigFile {
  const file = configPath();
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { profiles: {} };
    }
    throw err;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Config file ${file} is not valid JSON.`);
  }
  const config = (parsed ?? {}) as Partial<ConfigFile>;
  return {
    defaultProfile: typeof config.defaultProfile === 'string' ? config.defaultProfile : undefined,
    profiles: config.profiles && typeof config.profiles === 'object' ? config.profiles : {},
  };
}

export function writeConfig(config: ConfigFile): void {
  const dir = configDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = configPath();
  fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
}

export interface ResolvedProfile {
  name: string;
  url: string;
  token: string;
}

export function pickProfileName(
  config: ConfigFile,
  explicit?: string
): string | undefined {
  if (explicit) return explicit;
  if (process.env.WIKI_PROFILE) return process.env.WIKI_PROFILE;
  if (config.defaultProfile) return config.defaultProfile;
  const names = Object.keys(config.profiles);
  if (names.length === 1) return names[0];
  return undefined;
}

export function resolveProfile(
  config: ConfigFile,
  explicit?: string
): ResolvedProfile {
  const name = pickProfileName(config, explicit);
  if (name) {
    const profile = config.profiles[name];
    if (!profile) {
      throw new Error(
        `No profile named "${name}". Run "wiki login --url <wiki url> --profile ${name}" first.`
      );
    }
    const token = process.env.WIKI_TOKEN || profile.token;
    if (!token) {
      throw new Error(`Profile "${name}" has no token. Run "wiki login" to store one.`);
    }
    return { name, url: profile.url, token };
  }
  const envUrl = process.env.WIKI_URL;
  const envToken = process.env.WIKI_TOKEN;
  if (envUrl && envToken) {
    return { name: 'env', url: envUrl, token: envToken };
  }
  throw new Error(
    'No wiki profile configured. Run "wiki login --url <wiki url>" first, or set WIKI_URL and WIKI_TOKEN.'
  );
}
