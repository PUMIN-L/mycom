// @vitest-environment node
/**
 * The content editors' save bar is fixed to the bottom of the screen, so it takes no
 * room of its own. Two things sit under it that the page cannot move: the layout's
 * "back to top" button and the site footer come AFTER the page component, and the
 * admin bell is fixed at the bottom-left. While a bar is mounted it marks <html>
 * (components/EditorSaveBar.tsx), and these rules in globals.css do the rest:
 * pad <body> by the bar's height, lift the bell above the bar.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

import { EDITOR_SAVE_BAR_ATTRIBUTE, EDITOR_SAVE_BAR_HEIGHT_VARIABLE } from "@/app/components/EditorSaveBar";

const css = fs.readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
const bell = fs.readFileSync(path.resolve(__dirname, "../../app/components/GlobalAdminBell.tsx"), "utf8");

/** The declarations of the rule whose selector is `selector`, and how deeply it is nested. */
function rule(selector: string) {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`no rule for ${selector}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  let depth = 0;
  for (const ch of css.slice(0, start)) {
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
  }
  return { body: css.slice(open + 1, close), depth };
}

describe("room for the save bar (globals.css)", () => {
  const html = `html[${EDITOR_SAVE_BAR_ATTRIBUTE}]`;

  it("pads <body> by the bar's height, so the layout's button and the footer end up above it", () => {
    const { body } = rule(`${html} body`);
    expect(body).toMatch(new RegExp(`padding-bottom:\\s*var\\(${EDITOR_SAVE_BAR_HEIGHT_VARIABLE},\\s*[^)]+\\)`));
  });

  it("lifts the admin bell clear above the bar", () => {
    const { body } = rule(`${html} .global-admin-bell`);
    expect(body).toMatch(new RegExp(`bottom:\\s*calc\\(var\\(${EDITOR_SAVE_BAR_HEIGHT_VARIABLE},\\s*[^)]+\\)\\s*\\+\\s*[\\d.]+rem\\)`));
  });

  it("is outside every @layer: the bell's own bottom-8 / md:bottom-10 are in the utilities layer, and a layered rule would lose to them", () => {
    expect(rule(`${html} body`).depth).toBe(0);
    expect(rule(`${html} .global-admin-bell`).depth).toBe(0);
  });

  it("targets the class the bell's wrapper really has", () => {
    expect(bell).toMatch(/className="[^"]*\bglobal-admin-bell\b[^"]*"/);
  });
});
