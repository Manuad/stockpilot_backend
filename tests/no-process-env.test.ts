import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

function getAllTsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...getAllTsFiles(full));
    } else if (full.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

const SRC_DIR = new URL('../src', import.meta.url).pathname;
const CONFIG_DIR = join(SRC_DIR, 'config');

describe('process.env isolation', () => {
  it('only config/ files may access process.env', () => {
    const violations: string[] = [];
    const allFiles = getAllTsFiles(SRC_DIR);

    for (const file of allFiles) {
      if (file.startsWith(CONFIG_DIR)) continue;
      const content = readFileSync(file, 'utf-8');
      if (/process\.env/.test(content)) {
        violations.push(file.replace(SRC_DIR + '/', ''));
      }
    }

    expect(violations, `process.env found outside config/: ${violations.join(', ')}`).toEqual([]);
  });
});
