// @vitest-environment node
/**
 * Where the two moved addresses may be written out.
 *
 *  - The admin hub's OLD address (adminpanel) appears in robots.ts (it stays
 *    disallowed), proxy.ts (the matcher, and the move on to /lol for a session)
 *    and next.config.ts (/showcase still goes to it, so the proxy decides) —
 *    and nowhere else. Every other file uses the hub's real address, or the
 *    shared constant (ADMIN_HOME_HREF).
 *  - The login page's address (/loginlol) is LOGIN_PATH in app/lib/loginPath.ts.
 *    No other file under app/, nor proxy.ts, writes the page as a literal
 *    "/login…" — except robots.ts (the prefix that also covers /loginlol) and
 *    loginDestination.ts (it refuses both the old and the new address).
 *    `/api/auth/login…` is an API path, not the page: it does not start with
 *    "/login", so it never matches.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}
const rel = (f: string) => path.relative(root, f).replace(/\\/g, '/');
const isSource = (f: string) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts');

const appSources = walk(path.join(root, 'app')).filter(isSource);
// Root-level source files: proxy.ts, next.config.ts, instrumentation.ts, the configs.
const rootSources = fs
  .readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isFile() && /\.(ts|tsx|js|mjs)$/.test(d.name) && !d.name.endsWith('.d.ts'))
  .map((d) => path.join(root, d.name));

const filesWith = (files: string[], test: (text: string) => boolean) =>
  files.filter((f) => test(fs.readFileSync(f, 'utf8'))).map(rel).sort();

describe("the admin hub's old address", () => {
  it('is written only in robots.ts under app/', () => {
    expect(filesWith(appSources, (t) => t.includes('adminpanel'))).toEqual(['app/robots.ts']);
  });

  it('proxy.ts and next.config.ts are the only other source files that have it', () => {
    expect(filesWith(rootSources, (t) => t.includes('adminpanel'))).toEqual(['next.config.ts', 'proxy.ts']);
  });

  it('the hub lives in app/lol; the old folder is gone', () => {
    expect(fs.existsSync(path.join(root, 'app', 'lol', 'page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'app', 'lol', 'DashboardActions.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'app', 'adminpanel'))).toBe(false);
  });
});

describe("the login page's address", () => {
  // A literal "/login", '/login?next=…' or `/login…` — the page — but not
  // "/loginlol…" (loginPath.ts, which is the definition) nor "/api/auth/login".
  const pageLiteral = /["'`]\/login(?![A-Za-z0-9_-])/;
  const sources = [...appSources, path.join(root, 'proxy.ts')];

  it('no file writes it as a literal "/login", except robots.ts and loginDestination.ts', () => {
    expect(filesWith(sources, (t) => pageLiteral.test(t))).toEqual(['app/lib/loginDestination.ts', 'app/robots.ts']);
  });

  it('the new address is written once, in app/lib/loginPath.ts — everything else imports LOGIN_PATH', () => {
    expect(filesWith(sources, (t) => /["'`]\/loginlol/.test(t))).toEqual(['app/lib/loginPath.ts']);
  });

  it('the login page is in app/loginlol; the old folder is gone', () => {
    expect(fs.existsSync(path.join(root, 'app', 'loginlol', 'page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'app', 'login'))).toBe(false);
  });
});
