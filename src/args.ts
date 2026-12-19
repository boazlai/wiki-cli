export type OptionType = 'string' | 'boolean' | 'number';

export interface ParsedArgs {
  options: Record<string, string | boolean | number | undefined>;
  positionals: string[];
}

export function parseArgs(
  argv: string[],
  spec: Record<string, OptionType>,
  aliases: Record<string, string> = {}
): ParsedArgs {
  const options: Record<string, string | boolean | number | undefined> = {};
  const positionals: string[] = [];

  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (token === '--') {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (!token.startsWith('-') || token === '-') {
      positionals.push(token);
      continue;
    }

    let name: string;
    let inlineValue: string | undefined;
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq >= 0) {
        name = token.slice(2, eq);
        inlineValue = token.slice(eq + 1);
      } else {
        name = token.slice(2);
      }
      if (aliases[`--${name}`]) {
        name = aliases[`--${name}`];
      }
    } else {
      const mapped = aliases[token];
      if (!mapped) {
        throw new Error(`Unknown option "${token}".`);
      }
      name = mapped;
    }

    const type = spec[name];
    if (!type) {
      throw new Error(`Unknown option "--${name}".`);
    }

    if (type === 'boolean') {
      options[name] = inlineValue === undefined ? true : inlineValue !== 'false';
      continue;
    }

    const value = inlineValue ?? argv[++index];
    if (value === undefined) {
      throw new Error(`Option "--${name}" needs a value.`);
    }
    options[name] = type === 'number' ? Number(value) : value;
    if (type === 'number' && !Number.isFinite(options[name] as number)) {
      throw new Error(`Option "--${name}" needs a number, got "${value}".`);
    }
  }

  return { options, positionals };
}

export function stringOption(args: ParsedArgs, name: string): string | undefined {
  const value = args.options[name];
  return value === undefined ? undefined : String(value);
}

export function boolOption(args: ParsedArgs, name: string): boolean {
  return args.options[name] === true;
}
