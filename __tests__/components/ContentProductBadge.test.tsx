/**
 * ContentProductBadge — the product's badge under a content page's heading, drawn once for the
 * visitor's page, the showcase editor's preview and the create page's preview.
 *
 * It was markup inside ShowcaseClient. It moved out unchanged: a visitor's HTML is byte-for-byte
 * what it was (the literals below were copied from the page before the move).
 */
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";

import ContentProductBadge from "@/app/components/contentBlocks/ContentProductBadge";

afterEach(cleanup);

const PRODUCTS = [
  { id: "p1", title_th: "<p>เครื่องชั่ง</p>", title_en: "<p>Scale A</p>", title_zh: "<p>秤</p>" },
  { id: "p2", title_th: "Same", title_en: "same", title_zh: "" },
  { id: "p3", title_th: "", title_en: "", title_zh: "" },
];

const TAG_ICON =
  '<svg class="mt-0.5 h-4 w-4 shrink-0 text-orange-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"></path></svg>';
const box = (inner: string) =>
  `<span class="inline-flex max-w-full items-start gap-2 rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm font-semibold leading-snug text-gray-800 shadow-sm">${TAG_ICON}<span class="rich-text min-w-0 wrap-break-word">${inner}</span></span>`;
const wrap = (inside: string) => `<div class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">${inside}</div>`;

function badge(productId: string, lang: "th" | "en" | "zh" = "th", products = PRODUCTS) {
  return render(<ContentProductBadge productId={productId} products={products} lang={lang} />).container;
}

describe("ContentProductBadge — the markup a visitor has always had", () => {
  it("Thai: the name in the box, and the English name beside it", () => {
    expect(badge("p1").innerHTML).toBe(wrap(box("เครื่องชั่ง") + '<span class="text-sm text-gray-500">Scale A</span>'));
  });

  it("English: the English name in the box and nothing beside it", () => {
    expect(badge("p1", "en").innerHTML).toBe(wrap(box("Scale A")));
  });

  it("Chinese: the Chinese name in the box (English beside it)", () => {
    expect(badge("p1", "zh").innerHTML).toBe(wrap(box("秤") + '<span class="text-sm text-gray-500">Scale A</span>'));
  });

  it("the same name in the page's language: not repeated beside the box (case ignored)", () => {
    expect(badge("p2").innerHTML).toBe(wrap(box("Same")));
  });

  it("a product with no names at all: an empty box, nothing beside it", () => {
    expect(badge("p3").innerHTML).toBe(wrap(box("")));
  });

  it("an id with no product behind it is shown as TEXT, never as markup", () => {
    expect(badge("<b>zz</b>").innerHTML).toBe(wrap(box("&lt;b&gt;zz&lt;/b&gt;")));
  });

  it("it adds no element of its own: the container's one child is the row", () => {
    const container = badge("p1");
    expect(container.children).toHaveLength(1);
    expect((container.firstElementChild as HTMLElement).className).toBe("mt-4 flex flex-wrap items-center gap-x-3 gap-y-2");
  });
});
