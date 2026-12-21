// @vitest-environment node
/**
 * The owner's decision (2026-12-16): the company's LINE contact is its LINE
 * Official Account, and the old personal LINE ID is gone from the whole site —
 * its text, its line.me/ti/p link, its line:// app link. The QR is the owner's
 * own image file, so the online QR generator is not used either (and is not in
 * the CSP).
 *
 * Since 2026-12-21 ONE line:// app link is allowed: the Official Account's own,
 * LINE_APP_URL in app/lib/contact.ts, built from LINE_OA_ID (the owner asked for
 * the pop-up on a computer to offer opening the LINE app). It is not the old
 * personal link, so line:// is not on the plain forbidden list any more; it has
 * its own test, just as strict: the literal may appear in app/lib/contact.ts
 * only, and every line of code there that has it must be the LINE_APP_URL line.
 * A second line:// link, in that file or in any other, fails.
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
  'line.me/ti/p', // the old personal add-friend link
  'api.qrserver.com', // the online QR generator the old QR came from
];

// The one line:// link that is allowed, and the one file that may have it.
const APP_LINK_FILE = path.join('app', 'lib', 'contact.ts');
const APP_LINK_LINE = 'export const LINE_APP_URL = `line://ti/p/${encodeURIComponent(LINE_OA_ID)}`;';

/**
 * `source` with its comments blanked out (newlines kept, so line numbers hold).
 * Strings and template literals are left alone, so the `//` inside "line://..."
 * is not taken for the start of a comment. It does not know regex literals — fine
 * for contact.ts, which has none.
 */
function withoutComments(source: string): string {
  let out = '';
  let quote: string | null = null;
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += next ?? '';
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i++;
      continue;
    }
    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    out += c;
    i++;
  }
  return out;
}

/**
 * What is wrong with the line:// links in `source` (the text of app/lib/contact.ts):
 * every line of CODE that has one (comments aside) must be the LINE_APP_URL line,
 * built from LINE_OA_ID, and that line must be there exactly once.
 */
function appLinkProblems(source: string): string[] {
  const withLink = withoutComments(source)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.includes('line://'));
  const problems = withLink
    .filter((line) => line !== APP_LINK_LINE)
    .map((line) => `a line:// link that is not the LINE_APP_URL line: ${line}`);
  const appLines = withLink.filter((line) => line === APP_LINK_LINE).length;
  if (appLines !== 1) problems.push(`the LINE_APP_URL line must be there exactly once, found ${appLines}`);
  return problems;
}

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

  // The Official Account's own app link is the one line:// link the site has.
  describe('the one line:// app link', () => {
    it('is in app/lib/contact.ts and in no other file under app/ or next.config.ts, comments included', () => {
      const offenders = files
        .filter((f) => fs.readFileSync(f, 'utf8').includes('line://'))
        .map((f) => path.relative(root, f));
      expect(offenders, `line:// found in: ${offenders.join(', ')}`).toEqual([APP_LINK_FILE]);
    });

    it('is the only line:// link in contact.ts: every line of code with it is LINE_APP_URL, built from LINE_OA_ID', () => {
      const source = fs.readFileSync(path.join(root, APP_LINK_FILE), 'utf8');
      expect(appLinkProblems(source)).toEqual([]);
    });

    describe('the check itself', () => {
      const real = fs.readFileSync(path.join(root, APP_LINK_FILE), 'utf8');

      it('catches a second line:// link, however it is written', () => {
        for (const extra of [
          'export const OTHER = "line://ti/p/someone";',
          "export const OTHER = 'line://ti/p/someone';",
          'export const OTHER = `line://ti/p/${encodeURIComponent(LINE_OA_ID)}`;',
          'export const LINE_APP_URL2 = `line://ti/p/${encodeURIComponent(LINE_OA_ID)}`; // twin',
        ]) {
          expect(appLinkProblems(`${real}\n${extra}\n`), extra).not.toEqual([]);
        }
      });

      it('catches the LINE_APP_URL line changed to something else, or taken out', () => {
        const changed = real.replace('encodeURIComponent(LINE_OA_ID)', '"%40someone"');
        expect(changed).not.toBe(real);
        expect(appLinkProblems(changed)).not.toEqual([]);
        expect(appLinkProblems(real.replace(APP_LINK_LINE, ''))).not.toEqual([]);
      });

      it('lets comments say line:// (comments are not code)', () => {
        const withComments = `// the line://ti/p/ link\n/* and line://x\n   on two lines */\n${real}\n`;
        expect(appLinkProblems(withComments)).toEqual([]);
      });

      it('does not take the // inside a string for a comment', () => {
        expect(withoutComments('const a = "line://x"; // c\n')).toContain('line://x');
        expect(withoutComments('const a = 1; // line://x\n')).not.toContain('line://x');
      });
    });
  });
});
