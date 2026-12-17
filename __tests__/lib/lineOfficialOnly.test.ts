// @vitest-environment node
/**
 * The owner's decision (2026-12-16): the company's LINE contact is its LINE
 * Official Account, and the old personal LINE ID is gone from the whole site —
 * its text, its line.me/ti/p link, its line:// app link. The QR is the owner's
 * own image file, so the online QR generator is not used either (and is not in
 * the CSP).
 *
 * This walks every .ts/.tsx file under app/ plus next.config.ts, so the old
 * contact cannot come back through some file nobody remembered to grep.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      out.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const FORBIDDEN = [
  'puminkmutnb', // the old personal LINE ID, in any spelling of the link
  'line://', // the old LINE app deep link
  'line.me/ti/p', // the old personal add-friend link
  'api.qrserver.com', // the online QR generator the old QR came from
];

describe('LINE contact — the Official Account only', () => {
  const files = [...sourceFiles(path.join(root, 'app')), path.join(root, 'next.config.ts')];

  it('finds the source files it is meant to scan', () => {
    // A guard that scans nothing passes for the wrong reason.
    expect(files.length).toBeGreaterThan(50);
    expect(files.some((f) => f.endsWith(path.join('app', 'lib', 'contact.ts')))).toBe(true);
    expect(files.some((f) => f.endsWith('next.config.ts'))).toBe(true);
  });

  it.each(FORBIDDEN)('no source file under app/ or next.config.ts contains "%s"', (needle) => {
    const offenders = files
      .filter((f) => fs.readFileSync(f, 'utf8').includes(needle))
      .map((f) => path.relative(root, f));
    expect(offenders, `${needle} found in: ${offenders.join(', ')}`).toEqual([]);
  });
});
