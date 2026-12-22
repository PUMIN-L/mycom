// @vitest-environment node
/**
 * The installed Next.js must not fall below 16.5.2.
 *
 * 16.5.2 is the December 2026 security release: 16.4.x carries 15 published
 * advisories and the last of them are fixed only from 16.5.2 on (16.5.x is the
 * Active LTS line). The advisories are listed in WORK_STATUS.md.
 *
 * `next`, `@next/env` and `eslint-config-next` are released together and have to
 * stay on the same version, in node_modules and in package-lock.json alike.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');

/** The first release that has every fix. */
const FLOOR = '16.5.2';
/** What package.json asks for `next` (the caret range starts here). */
const WANTED_RANGE_START = '16.5.3';

/** "16.5.3" (or "^16.5.3", "~16.5.3") -> [16, 5, 3]. Anything after the patch number is ignored. */
function parseVersion(version: string): [number, number, number] {
  const m = /^[\^~=v]?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!m) throw new Error(`not a version: ${version}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Negative when a < b, 0 when equal, positive when a > b. Compares numbers, not text. */
function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return 0;
}

function readJson<T>(...parts: string[]): T {
  return JSON.parse(fs.readFileSync(path.join(ROOT, ...parts), 'utf8')) as T;
}

type PackageJson = {
  version: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
type Lockfile = { packages: Record<string, { version?: string }> };

const pkg = readJson<PackageJson>('package.json');
const lock = readJson<Lockfile>('package-lock.json');
const installed = (name: string) => readJson<PackageJson>('node_modules', name, 'package.json').version;
const locked = (name: string) => lock.packages[`node_modules/${name}`]?.version;

describe('compareVersions', () => {
  it('compares each part as a number, not as text', () => {
    expect(compareVersions('16.5.10', '16.5.2')).toBeGreaterThan(0);
    expect(compareVersions('16.6.0', '16.5.9')).toBeGreaterThan(0);
    expect(compareVersions('17.0.0', '16.99.99')).toBeGreaterThan(0);
  });

  it('puts an older release below a newer one', () => {
    expect(compareVersions('16.4.6', '16.5.2')).toBeLessThan(0);
    expect(compareVersions('16.4.1', '16.5.2')).toBeLessThan(0);
  });

  it('treats the same version as equal, with or without a range prefix', () => {
    expect(compareVersions('16.5.2', '16.5.2')).toBe(0);
    expect(compareVersions('^16.5.2', '16.5.2')).toBe(0);
    expect(compareVersions('~16.5.2', '16.5.2')).toBe(0);
  });

  it('rejects a text that is not a version', () => {
    expect(() => parseVersion('latest')).toThrow();
  });
});

describe('the installed Next.js', () => {
  it(`is at least ${FLOOR} (the December 2026 security release)`, () => {
    expect(compareVersions(installed('next'), FLOOR)).toBeGreaterThanOrEqual(0);
  });

  it('has @next/env and eslint-config-next on the same version', () => {
    const next = installed('next');
    expect(installed('@next/env')).toBe(next);
    expect(installed('eslint-config-next')).toBe(next);
  });
});

describe('package-lock.json', () => {
  it('records the installed version of next', () => {
    expect(locked('next')).toBe(installed('next'));
  });

  it('records the installed version of @next/env and eslint-config-next', () => {
    expect(locked('@next/env')).toBe(installed('@next/env'));
    expect(locked('eslint-config-next')).toBe(installed('eslint-config-next'));
  });
});

describe('package.json', () => {
  it(`asks for next ^${WANTED_RANGE_START} or higher`, () => {
    const range = pkg.dependencies?.next ?? '';
    expect(range.startsWith('^')).toBe(true);
    expect(compareVersions(range, WANTED_RANGE_START)).toBeGreaterThanOrEqual(0);
  });

  it('pins eslint-config-next to exactly the version of next', () => {
    expect(pkg.devDependencies?.['eslint-config-next']).toBe(installed('next'));
  });
});
