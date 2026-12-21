// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import robots from '@/app/robots';
import { config as proxyConfig } from '@/proxy';

const disallowList = (): string[] => {
  const { rules } = robots();
  const singleRule = Array.isArray(rules) ? rules[0] : rules;
  return ([] as string[]).concat(singleRule?.disallow ?? []);
};

// The one path the proxy gates that robots.txt must NOT name. The admin hub's
// address (/lol) is short and not one bots try; robots.txt is public, so
// listing it there would hand the address to every crawler and every curious
// visitor (the file is the first thing they read). The page carries its own
// noindex, and a crawler that finds it gets the login page, never the hub.
// The login is the protection; the address only keeps the noise away.
// /adminpanel, the hub's old address, stays listed like any other gated path.
const GATED_BUT_NOT_IN_ROBOTS: Record<string, string> = {
  '/lol': 'robots.txt is public — listing the hub there would announce its address; the page has its own noindex',
};

// Regression guard for the exact bug this test file exists to prevent: /crm
// and /expenses were gated by proxy.ts (then middleware.ts) but missing from robots.ts's
// disallow list, so they stayed crawlable/indexable despite requiring login.
// Compares the two hand-maintained lists directly instead of hardcoding
// expected paths, so a FUTURE gated route added to one list without the
// other fails here too.
describe('robots.ts disallow list vs proxy.ts matcher', () => {
  it('disallows every base path that proxy.ts gates behind login (bar the one named exception)', () => {
    const disallow = disallowList();

    // Reduce the matcher's ['/x', '/x/:path*', ...] pairs to base paths.
    const gatedBasePaths = Array.from(
      new Set(
        proxyConfig.matcher
          .filter((m) => !m.includes(':path*'))
      )
    );

    for (const path of gatedBasePaths) {
      if (path in GATED_BUT_NOT_IN_ROBOTS) continue;
      expect(disallow, `proxy.ts gates ${path} but robots.ts does not disallow it`).toContain(path);
    }
  });

  it('the exception is a real one: the proxy does gate /lol, and robots.ts does not list it', () => {
    for (const exception of Object.keys(GATED_BUT_NOT_IN_ROBOTS)) {
      expect(proxyConfig.matcher, exception).toContain(exception);
      expect(disallowList(), exception).not.toContain(exception);
    }
    // One named exception — not a looser rule that would let the next one through.
    expect(Object.keys(GATED_BUT_NOT_IN_ROBOTS)).toEqual(['/lol']);
  });

  it("the hub's old address is still listed", () => {
    expect(disallowList()).toContain('/adminpanel');
  });
});

describe('robots.txt does not name the admin hub', () => {
  it('"/lol" is nowhere in what robots.ts serves — rules, sitemap, host', () => {
    expect(JSON.stringify(robots())).not.toContain('/lol');
  });

  it('the hub page keeps its own noindex, so a search engine that finds it still leaves it out', () => {
    const page = fs.readFileSync(path.resolve(__dirname, '..', 'app', 'lol', 'page.tsx'), 'utf8');
    expect(page).toMatch(/export const metadata[\s\S]*?robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
  });
});

describe('robots.ts — the login page', () => {
  // Disallow rules are prefixes: "/login" also covers "/loginlol", the page's
  // address, so it need not (and must not need to) be listed on its own.
  const blocked = (pathname: string) => disallowList().some((rule) => pathname.startsWith(rule));

  it('lists /login, and that prefix covers the login page at /loginlol too', () => {
    expect(disallowList()).toContain('/login');
    expect(blocked('/login')).toBe(true);
    expect(blocked('/loginlol')).toBe(true);
    expect(blocked('/loginlol?next=/assets/x')).toBe(true);
  });
});

describe('robots.ts — PDF catalogs', () => {
  it('lets crawlers read the PDF proxy while the rest of /api/ stays blocked', () => {
    const rules = robots().rules;
    const rule = Array.isArray(rules) ? rules[0] : rules;
    expect(([] as string[]).concat(rule?.allow ?? [])).toContain('/api/documents/proxy');
    expect(([] as string[]).concat(rule?.disallow ?? [])).toContain('/api/');
  });
});
