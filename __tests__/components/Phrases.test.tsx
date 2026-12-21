/**
 * Phrases (app/components/home/Phrases.tsx): a text cut into phrases at spaces
 * and at the zero-width space "\u200b". Each phrase is an inline-block, so a
 * narrow screen moves it to the next line as a whole; the zero-width mark itself
 * never reaches the page (a <wbr /> stands in its place).
 */
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import Phrases from "@/app/components/home/Phrases";

afterEach(cleanup);

const ZWSP = "\u200b";

/** What the component drew, as a list: a phrase is its text, a space is " ", a break opportunity is "<wbr>". */
function shape(container: HTMLElement): string[] {
  return Array.from(container.childNodes).map((node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
    const el = node as HTMLElement;
    if (el.tagName === "WBR") return "<wbr>";
    expect(el.tagName, "a phrase is a span").toBe("SPAN");
    return el.textContent ?? "";
  });
}

describe("Phrases", () => {
  it("cuts the text at a space: a phrase, a plain space, a phrase", () => {
    const { container } = render(<Phrases text="ดูแลครบ ก่อนและหลังการขาย" />);
    expect(shape(container)).toEqual(["ดูแลครบ", " ", "ก่อนและหลังการขาย"]);
    expect(container.querySelector("wbr")).toBeNull();
    expect(container.textContent).toBe("ดูแลครบ ก่อนและหลังการขาย");
  });

  it("cuts the text at a zero-width space: a phrase, a <wbr />, a phrase — and the mark itself is gone", () => {
    const { container } = render(<Phrases text={`ไม่แน่ใจว่า${ZWSP}ต้องใช้เครื่องไหน`} />);
    expect(shape(container)).toEqual(["ไม่แน่ใจว่า", "<wbr>", "ต้องใช้เครื่องไหน"]);
    expect(container.textContent).toBe("ไม่แน่ใจว่าต้องใช้เครื่องไหน");
    expect(container.innerHTML).not.toContain(ZWSP);
    expect(container.textContent).not.toContain(ZWSP);
  });

  it("makes every phrase an inline-block span: it moves to the next line whole, and still wraps inside a line that is too short", () => {
    const { container } = render(<Phrases text={`a b${ZWSP}c`} />);
    const spans = Array.from(container.querySelectorAll("span"));
    expect(spans.map((s) => s.textContent)).toEqual(["a", "b", "c"]);
    for (const span of spans) {
      const classes = (span.getAttribute("class") ?? "").split(/\s+/);
      expect(classes).toContain("inline-block");
      // not nowrap: a phrase longer than the screen (Chinese has no spaces) must wrap inside itself
      expect(classes).not.toContain("whitespace-nowrap");
    }
  });

  it("draws a text with no mark at all as one phrase", () => {
    const { container } = render(<Phrases text="售前售后，全程支持" />);
    expect(shape(container)).toEqual(["售前售后，全程支持"]);
    expect(container.querySelectorAll("span")).toHaveLength(1);
    expect(container.querySelector("wbr")).toBeNull();
  });

  it("draws an empty text as nothing", () => {
    const { container } = render(<Phrases text="" />);
    expect(container.innerHTML).toBe("");
  });

  it("draws a text of marks only as nothing", () => {
    const { container } = render(<Phrases text={` ${ZWSP}  `} />);
    expect(container.innerHTML).toBe("");
  });

  it("joins two zero-width marks in a row with ONE <wbr />, and makes no empty phrase between them", () => {
    const { container } = render(<Phrases text={`a${ZWSP}${ZWSP}b`} />);
    expect(shape(container)).toEqual(["a", "<wbr>", "b"]);
    expect(container.querySelectorAll("wbr")).toHaveLength(1);
    expect(container.innerHTML).not.toContain(ZWSP);
  });

  it("joins two spaces in a row with ONE plain space", () => {
    const { container } = render(<Phrases text="a  b" />);
    expect(shape(container)).toEqual(["a", " ", "b"]);
  });

  it("where a space and a zero-width mark meet, the plain space wins", () => {
    for (const text of [`a ${ZWSP}b`, `a${ZWSP} b`, `a ${ZWSP} b`]) {
      const { container } = render(<Phrases text={text} />);
      expect(shape(container), JSON.stringify(text)).toEqual(["a", " ", "b"]);
      cleanup();
    }
  });

  it("mixes the two: spaces and marks in one text keep their order", () => {
    const { container } = render(<Phrases text={`a b${ZWSP}c d`} />);
    expect(shape(container)).toEqual(["a", " ", "b", "<wbr>", "c", " ", "d"]);
  });

  it("leaves nothing at either end: a mark or a space at the start or the end is dropped", () => {
    const { container } = render(<Phrases text={`${ZWSP}a b${ZWSP} `} />);
    expect(shape(container)).toEqual(["a", " ", "b"]);
  });

  it("leaves everything else in a phrase as it is: letters, digits, punctuation, a non-breaking space", () => {
    const { container } = render(<Phrases text={"4\u00a0ขั้นตอน ง่าย?"} />);
    expect(shape(container)).toEqual(["4\u00a0ขั้นตอน", " ", "ง่าย?"]);
  });
});

describe("Phrases — the source", () => {
  const dir = path.resolve(__dirname, "../../app");
  const source = fs.readFileSync(path.join(dir, "components/home/Phrases.tsx"), "utf8");

  it("writes the zero-width space only as an escape, never as the invisible character itself", () => {
    expect(source).not.toContain(ZWSP);
    expect(source).toContain("\\u200b");
    const translations = fs.readFileSync(path.join(dir, "i18n/translations.ts"), "utf8");
    expect(translations).not.toContain(ZWSP);
  });

  it("says in a comment why an inline-block and not a no-wrap span", () => {
    const comment = source.slice(0, source.indexOf("export default"));
    expect(comment).toMatch(/inline-block/);
    expect(comment).toMatch(/wrap/i);
    expect(comment).toMatch(/Chinese/i);
  });

  it("is plain: no hook, no 'use client'", () => {
    expect(source).not.toMatch(/^"use client"/m);
    expect(source).not.toMatch(/\buse[A-Z]\w+\(/);
  });
});
