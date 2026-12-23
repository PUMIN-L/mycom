// @vitest-environment node
/**
 * GUARD — no screen, paper or file of this site shows a Buddhist year.
 *
 * The owner's decision (2026-12-23): every date or year a person reads is in the
 * CHRISTIAN year with a Thai month name — "7 ธ.ค. 2026", "ปี 2026", "ไตรมาส 4 ปี
 * 2026" — on screens, in Excel files and on printed papers. One helper writes it
 * (`formatDisplayDate` / `formatDisplayDateTime` in app/lib/dateFormat.ts).
 *
 * Two things used to produce a Buddhist year without anybody meaning to: code that
 * adds 543 by hand, and the "th-TH" locale, whose DEFAULT calendar is the Buddhist
 * one (`toLocaleDateString("th-TH")` is "23/12/2569"). This test reads every
 * .ts / .tsx file under app/ and fails on either, so a new screen cannot bring the
 * old way back by copy-paste. (Numbers are fine: `n.toLocaleString("th-TH")` and
 * `{ minimumFractionDigits: 2 }` are number formatting, not dates.)
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const APP_DIR = path.resolve(__dirname, "../../app");

/** Every .ts / .tsx file under `dir`, recursively. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** The text between the "(" at `open` and its matching ")" (the call's arguments), or the rest of the file. */
function argumentsAt(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** What in `text` would put a Buddhist year (or a locale date) in front of a person. Empty when clean. */
function buddhistYearProblems(text: string): string[] {
  const problems: string[] = [];
  const plain: Array<[string, RegExp]> = [
    ["adds or subtracts 543 (the Buddhist-era offset)", /[+-]\s?543(?![0-9])/],
    ["mentions BUDDHIST (a Buddhist-era constant)", /BUDDHIST/],
    ["uses buddhistYear", /buddhistYear/],
    ["calls toLocaleDateString (th-TH makes it a Buddhist year)", /toLocaleDateString\(/],
    ["calls toLocaleTimeString", /toLocaleTimeString\(/],
    ["calls toLocaleString straight on a new Date (th-TH makes it a Buddhist year)", /new Date\([^()]*\)\.toLocaleString\(/],
  ];
  for (const [what, re] of plain) if (re.test(text)) problems.push(what);

  // toLocaleString( / Intl.DateTimeFormat( with date options. A number's options (minimumFractionDigits…) are fine.
  const call = /(?:toLocaleString|DateTimeFormat)\(/g;
  for (let m = call.exec(text); m; m = call.exec(text)) {
    const args = argumentsAt(text, m.index + m[0].length - 1);
    if (/\b(?:day|month|year|weekday|hour|minute|dateStyle|timeStyle)\b\s*:/.test(args)) {
      problems.push(`formats a date with ${m[0]}…) options`);
    }
  }
  return problems;
}

describe("the guard itself", () => {
  it("flags every way of writing a Buddhist year", () => {
    expect(buddhistYearProblems("const be = year + 543;")).not.toEqual([]);
    expect(buddhistYearProblems("const be = year+543;")).not.toEqual([]);
    expect(buddhistYearProblems("const ce = year - 543;")).not.toEqual([]);
    expect(buddhistYearProblems("const BUDDHIST_ERA_OFFSET = 1;")).not.toEqual([]);
    expect(buddhistYearProblems("buddhistYear(2026)")).not.toEqual([]);
    expect(buddhistYearProblems('d.toLocaleDateString("th-TH")')).not.toEqual([]);
    expect(buddhistYearProblems("d.toLocaleTimeString()")).not.toEqual([]);
    expect(buddhistYearProblems('new Date(task.completedAt).toLocaleString("th-TH")')).not.toEqual([]);
    expect(buddhistYearProblems('d.toLocaleString("th-TH", { day: "numeric", month: "short", year: "numeric" })')).not.toEqual([]);
    expect(buddhistYearProblems('new Intl.DateTimeFormat("th-TH", {\n  year: "numeric",\n})')).not.toEqual([]);
  });

  it("leaves number formatting and SVG path data alone", () => {
    expect(buddhistYearProblems('n.toLocaleString("th-TH")')).toEqual([]);
    expect(buddhistYearProblems('n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })')).toEqual([]);
    expect(buddhistYearProblems('Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })')).toEqual([]);
    expect(buddhistYearProblems('new Intl.NumberFormat("th-TH").format(val)')).toEqual([]);
    expect(buddhistYearProblems('<path d="M12 5.43 7 12.543 3 20" />')).toEqual([]);
    expect(buddhistYearProblems("const id = 5430;")).toEqual([]);
  });
});

describe("no file under app/ writes a Buddhist year", () => {
  const files = sourceFiles(APP_DIR);

  it("finds the source files (the guard is not looking at an empty folder)", () => {
    expect(files.length).toBeGreaterThan(300);
  });

  it("none adds 543, names the Buddhist era, or formats a date through the th-TH locale", () => {
    const found: string[] = [];
    for (const file of files) {
      const problems = buddhistYearProblems(fs.readFileSync(file, "utf8"));
      for (const p of problems) found.push(`${path.relative(APP_DIR, file).replace(/\\/g, "/")}: ${p}`);
    }
    expect(found).toEqual([]);
  });
});
