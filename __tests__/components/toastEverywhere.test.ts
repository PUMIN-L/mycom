/**
 * Every corner message box on the site is the shared Toast with the shared timer.
 *
 * The owner (2026-12-16): a red toast carries a real reason now, so it stays about
 * 8 seconds and can be closed by hand. That only holds if no page goes its own way
 * again: this walks app/ and fails when a page
 *  - draws `<Toast` without an `onClose` (no ✕), or
 *  - keeps a timer of its own for a toast (`setToast(null)` anywhere but Toast.tsx).
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

const root = path.join(process.cwd(), "app");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return sourceFiles(p);
    return /\.(ts|tsx)$/.test(d.name) ? [p] : [];
  });
}

const rel = (file: string) => path.relative(process.cwd(), file).split(path.sep).join("/");
const files = sourceFiles(root);

describe("every toast on the site", () => {
  it("every <Toast … /> has an onClose (a ✕)", () => {
    const missing: string[] = [];
    for (const file of files) {
      if (rel(file) === "app/components/Toast.tsx") continue;
      const source = fs.readFileSync(file, "utf8");
      // A <Toast … /> element: from "<Toast" to its first "/>".
      for (const match of source.matchAll(/<Toast\b[\s\S]*?\/>/g)) {
        if (!/\bonClose=/.test(match[0])) missing.push(`${rel(file)}: ${match[0]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("finds the toasts it is guarding (so the walk cannot pass by finding none)", () => {
    const users = files.filter((f) => /<Toast\b/.test(fs.readFileSync(f, "utf8")));
    expect(users.length).toBeGreaterThanOrEqual(24);
  });

  it("no page keeps a timer of its own for a toast", () => {
    const own: string[] = [];
    for (const file of files) {
      if (rel(file) === "app/components/Toast.tsx") continue;
      const source = fs.readFileSync(file, "utf8");
      if (/\bsetToast\(\s*null\s*\)/.test(source)) own.push(rel(file));
    }
    expect(own).toEqual([]);
  });
});
