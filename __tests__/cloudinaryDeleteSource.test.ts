// @vitest-environment node
//
// The guards that keep the site's pictures on Cloudinary from being deleted by
// mistake (lib/cloudinaryDeleteGuard.ts: only the live site; lib/orphanScan.ts:
// refuse an abnormal share, unreadable data, files under 7 days old) all stand
// on ONE fact: there is exactly one place in the code that sends a delete to
// Cloudinary — destroyCloudinaryAsset in lib/cloudinaryHelper.ts, which checks
// the first guard itself. A second call site, a bulk delete, or a second import
// of the Cloudinary package would walk round every guard. This reads the
// source and fails when it finds one.
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

const root = path.resolve(__dirname, "..");
const HELPER = "app/lib/cloudinaryHelper.ts";

/** Every .ts / .tsx file under app/, as [relative path, source]. */
function appSources(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        out.push([path.relative(root, full).replace(/\\/g, "/"), fs.readFileSync(full, "utf8")]);
      }
    }
  };
  walk(path.join(root, "app"));
  return out;
}

const count = (source: string, needle: string | RegExp) =>
  typeof needle === "string" ? source.split(needle).length - 1 : (source.match(needle) ?? []).length;

describe("Cloudinary's delete is sent from one place only", () => {
  const sources = appSources();

  it("the scan finds the app's files at all", () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.some(([file]) => file === HELPER)).toBe(true);
  });

  it("`uploader.destroy(` appears once in the whole app — in cloudinaryHelper.ts", () => {
    const found = sources
      .map(([file, src]) => [file, count(src, "uploader.destroy(")] as const)
      .filter(([, n]) => n > 0);
    expect(found).toEqual([[HELPER, 1]]);
  });

  it("no bulk delete anywhere: delete_resources, delete_folder, delete_all_resources", () => {
    const offenders: string[] = [];
    for (const [file, src] of sources) {
      for (const word of ["delete_resources", "delete_folder", "delete_all_resources"]) {
        if (src.includes(word)) offenders.push(`${file} — ${word}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("only cloudinaryHelper.ts imports the Cloudinary package", () => {
    const importer = /(?:from\s+|import\(\s*|require\(\s*)["']cloudinary["']/;
    const offenders = sources.filter(([file, src]) => file !== HELPER && importer.test(src)).map(([file]) => file);
    expect(offenders).toEqual([]);
    const helper = sources.find(([file]) => file === HELPER)![1];
    expect(importer.test(helper)).toBe(true);
  });

  it("the one call is behind the guard: destroyCloudinaryAsset checks cloudinaryDeletesAllowed first", () => {
    const helper = sources.find(([file]) => file === HELPER)![1];
    const fn = helper.slice(helper.indexOf("export async function destroyCloudinaryAsset"));
    expect(fn.length).toBeGreaterThan(0);
    const guardAt = fn.indexOf("cloudinaryDeletesAllowed()");
    const callAt = fn.indexOf("uploader.destroy(");
    expect(guardAt).toBeGreaterThan(-1);
    expect(callAt).toBeGreaterThan(guardAt);
  });
});
