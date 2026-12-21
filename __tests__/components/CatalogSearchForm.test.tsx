/**
 * The search box on the home page and on /products
 * (app/components/CatalogSearchForm.tsx). A plain GET form to /products?q=…, so
 * it works without JavaScript; next/form makes it a client-side navigation when
 * JavaScript is there.
 */
import { render, screen, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

let currentLang: "th" | "en" | "zh" = "th";
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: currentLang, setLang: vi.fn() }),
  useT: () => (o: Record<"th" | "en" | "zh", string> | undefined) => (o ? o[currentLang] || o.th : ""),
}));

import CatalogSearchForm from "@/app/components/CatalogSearchForm";

afterEach(() => {
  cleanup();
  currentLang = "th";
});

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);
const form = (container: HTMLElement) => container.querySelector("form")!;

describe("CatalogSearchForm — works without JavaScript", () => {
  it("is a search form that goes to /products with the words as ?q=", () => {
    const { container } = render(<CatalogSearchForm />);
    const f = form(container);
    expect(f.getAttribute("action")).toBe("/products");
    expect(f.getAttribute("role")).toBe("search");
    // GET is a form's default: no method, so a native submit puts the input in the URL.
    expect((f.getAttribute("method") ?? "get").toLowerCase()).toBe("get");
    const input = screen.getByRole("searchbox");
    expect(input).toHaveAttribute("type", "search");
    expect(input).toHaveAttribute("name", "q");
    expect(f.contains(input)).toBe(true);
    const button = screen.getByRole("button", { name: "ค้นหา" });
    expect(button).toHaveAttribute("type", "submit");
    expect(f.contains(button)).toBe(true);
  });

  it("uses next/form and does not prefetch /products from every page it is on", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/CatalogSearchForm.tsx"), "utf8");
    expect(src).toMatch(/import Form from "next\/form"/);
    expect(src).toMatch(/action="\/products"/);
    expect(src).toMatch(/prefetch=\{false\}/);
  });
});

describe("CatalogSearchForm — the words", () => {
  it("has a real label, visually hidden, tied to the input", () => {
    render(<CatalogSearchForm />);
    const input = screen.getByRole("searchbox", { name: "ค้นหาสินค้า" });
    const label = screen.getByText("ค้นหาสินค้า", { selector: "label" });
    expect(label).toHaveAttribute("for", input.id);
    expect(input.id).not.toBe("");
    expect(classesOf(label)).toContain("sr-only");
  });

  it("has a placeholder and a button in the reader's language", () => {
    render(<CatalogSearchForm />);
    expect(screen.getByRole("searchbox")).toHaveAttribute("placeholder", "พิมพ์ชื่อเครื่อง รุ่น หรือแบรนด์");
    cleanup();

    currentLang = "en";
    render(<CatalogSearchForm />);
    expect(screen.getByRole("searchbox", { name: "Search products" })).toHaveAttribute("placeholder", "Machine, model or brand");
    expect(screen.getByRole("button", { name: "Search" })).toBeInTheDocument();
    cleanup();

    currentLang = "zh";
    render(<CatalogSearchForm />);
    expect(screen.getByRole("searchbox", { name: "搜索产品" })).toHaveAttribute("placeholder", "输入仪器名称、型号或品牌");
    expect(screen.getByRole("button", { name: "搜索" })).toBeInTheDocument();
  });

  it("shows the query it is given, and nothing when it is given none", () => {
    const { rerender } = render(<CatalogSearchForm />);
    expect(screen.getByRole("searchbox")).toHaveValue("");
    rerender(<CatalogSearchForm key="dls07" defaultQuery="dls07" />);
    expect(screen.getByRole("searchbox")).toHaveValue("dls07");
  });

  it("two forms on a page get ids of their own", () => {
    render(
      <>
        <CatalogSearchForm />
        <CatalogSearchForm />
      </>
    );
    const [a, b] = screen.getAllByRole("searchbox");
    expect(a.id).not.toBe(b.id);
    expect(screen.getAllByText("ค้นหาสินค้า", { selector: "label" }).map((l) => l.getAttribute("for"))).toEqual([a.id, b.id]);
  });

  it("takes a className for where it sits, on the form itself", () => {
    const { container } = render(<CatalogSearchForm className="mt-8 w-full" />);
    expect(classesOf(form(container))).toEqual(expect.arrayContaining(["mt-8", "w-full"]));
  });
});

describe("CatalogSearchForm — the look and the touch targets", () => {
  it("the button says ค้นหา from 760px and is the magnifier under it, with a name either way", () => {
    render(<CatalogSearchForm />);
    const button = screen.getByRole("button", { name: "ค้นหา" });
    expect(button).toHaveAttribute("aria-label", "ค้นหา");
    const word = Array.from(button.querySelectorAll("span")).find((s) => s.textContent === "ค้นหา")!;
    expect(classesOf(word)).toEqual(expect.arrayContaining(["hidden", "min-[760px]:inline"]));
    const icon = button.querySelector("svg")!;
    expect(classesOf(icon)).toContain("min-[760px]:hidden");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    // a square 46px on a phone, a roomy pill from 760px
    expect(classesOf(button)).toEqual(expect.arrayContaining(["w-[46px]", "min-[760px]:w-auto"]));
  });

  it("the input is at least 16px (iOS zooms in on less) and every target at least 44px tall", () => {
    render(<CatalogSearchForm />);
    const input = screen.getByRole("searchbox");
    expect(classesOf(input)).toContain("text-base"); // 16px
    expect(classesOf(input).filter((c) => /^text-(xs|sm|\[1[0-5]px\])$/.test(c))).toEqual([]);
    expect(classesOf(input)).toContain("h-11"); // 44px
    expect(classesOf(screen.getByRole("button", { name: "ค้นหา" }))).toContain("h-11");
  });

  it("the whole box shows the orange focus ring, not just the input", () => {
    const { container } = render(<CatalogSearchForm />);
    expect(classesOf(form(container))).toEqual(
      expect.arrayContaining(["focus-within:outline-3", "focus-within:outline-[var(--brand-orange)]"])
    );
    expect(classesOf(screen.getByRole("searchbox"))).toContain("outline-none");
  });

  it("is round, on the tint ground, with an orange button and navy words on it", () => {
    const { container } = render(<CatalogSearchForm />);
    expect(classesOf(form(container))).toEqual(
      expect.arrayContaining(["rounded-full", "bg-[var(--brand-tint)]", "border-[var(--brand-line)]", "h-14"])
    );
    const button = screen.getByRole("button", { name: "ค้นหา" });
    expect(classesOf(button)).toEqual(
      expect.arrayContaining(["bg-[var(--brand-orange)]", "text-[var(--brand-navy)]", "hover:bg-[var(--brand-orange-hover)]", "rounded-full"])
    );
  });

  it("has the magnifier of the design at the left INSIDE the box, on every width", () => {
    const { container } = render(<CatalogSearchForm />);
    const f = form(container);
    const input = screen.getByRole("searchbox");
    const icon = Array.from(f.children).find((child) => child.tagName.toLowerCase() === "svg")!;
    expect(icon).toBeDefined();
    // a direct child of the form, before the input, with no breakpoint on it
    expect(icon.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon).toHaveAttribute("width", "22");
    expect(icon).toHaveAttribute("height", "22");
    expect(icon).toHaveAttribute("stroke-width", "2.2");
    expect(classesOf(icon)).toEqual(expect.arrayContaining(["shrink-0", "text-[var(--brand-text-soft)]", "mr-2.5"]));
    expect(classesOf(icon).filter((c) => /^(min-\[\d+px\]|sm|md|lg):/.test(c))).toEqual([]);
    expect(icon.querySelector("circle")).toHaveAttribute("cx", "11");
    expect(icon.querySelector("circle")).toHaveAttribute("cy", "11");
    expect(icon.querySelector("circle")).toHaveAttribute("r", "7");
    expect(icon.querySelector("path")).toHaveAttribute("d", "M20 20l-4-4");
  });

  it("the phone's button has the same drawing at 22px, written once", () => {
    render(<CatalogSearchForm />);
    const icon = screen.getByRole("button", { name: "ค้นหา" }).querySelector("svg")!;
    expect(icon).toHaveAttribute("width", "22");
    expect(icon).toHaveAttribute("height", "22");
    expect(icon).toHaveAttribute("stroke-width", "2.2");
    expect(icon.querySelector("circle")).toHaveAttribute("r", "7");
    expect(icon.querySelector("path")).toHaveAttribute("d", "M20 20l-4-4");
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/CatalogSearchForm.tsx"), "utf8");
    expect(src.match(/<circle/g)).toHaveLength(1);
    expect(src.match(/M20 20l-4-4/g)).toHaveLength(1);
  });

  it("the words are 17px from 760px (the input and the button), 16px on a phone", () => {
    render(<CatalogSearchForm />);
    for (const el of [screen.getByRole("searchbox"), screen.getByRole("button", { name: "ค้นหา" })]) {
      expect(classesOf(el)).toContain("min-[760px]:text-[17px]");
    }
    expect(classesOf(screen.getByRole("searchbox"))).toContain("text-base");
  });

  it("the input can shrink and takes all the room that is left, so the placeholder is not cut at 360px", () => {
    render(<CatalogSearchForm />);
    expect(classesOf(screen.getByRole("searchbox"))).toEqual(expect.arrayContaining(["min-w-0", "flex-1"]));
  });

  it("uses the colour variables, never the hex codes", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/CatalogSearchForm.tsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
