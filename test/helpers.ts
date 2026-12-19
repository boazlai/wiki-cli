import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function makeTree(files: Record<string, string>, emptyDirs: string[] = []): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-cli-test-'));
  for (const dir of emptyDirs) {
    fs.mkdirSync(path.join(root, ...dir.split('/')), { recursive: true });
  }
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return root;
}

export function removeTree(root: string): void {
  fs.rmSync(root, { recursive: true, force: true });
}
