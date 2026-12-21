/**
 * The gold of the public pages became the home page's orange (owner,
 * 2026-12-21). Colours only: every test names the colour class that moved and
 * checks that the size, shape and spacing classes beside it did not.
 *
 *  - a filled button is --brand-orange with NAVY words (white on it is 2.98:1),
 *    and hovers to --brand-orange-hover, like the home page's;
 *  - a line or a dot is a fill, so the bright orange; the round ground behind a
 *    number is the peach, the number keeps the accent text colour;
 *  - the outlined button on a service page is navy, like the home page's second.
 *
 * The other pages' own orange tests sit beside their other tests:
 * ContactPage, ProductCatalogView, MobileLayout (Navbar), ShowcaseClientRelated.
 */
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));

import ServicePageView from "@/app/components/ServicePageView";
import AboutSection from "@/app/components/AboutSection";
import NotFound from "@/app/not-found";
import ErrorPage from "@/app/error";
import { SERVICE_PAGES } from "@/app/lib/servicePages";
import { translations } from "@/app/i18n/translations";

afterEach(cleanup);

const classes = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

/** What the home page's filled button wears (HomeLastCall), minus its size. */
const FILLED = ["bg-[var(--brand-orange)]", "text-[var(--brand-navy)]", "hover:bg-[var(--brand-orange-hover)]"];
const NOT_FILLED = ["text-white", "bg-[var(--accent)]", "hover:opacity-90"];

describe("ServicePageView — the orange", () => {
  const service = SERVICE_PAGES[0];
  const contactName = translations.nav.contact.th;

  it("both contact buttons are orange with navy words, the size and shape as before", () => {
    render(<ServicePageView service={service} />);
    const buttons = screen.getAllByRole("link", { name: contactName });
    expect(buttons).toHaveLength(2); // the one beside the title, the one in the closing block
    for (const button of buttons) {
      expect(classes(button)).toEqual(expect.arrayContaining([...FILLED, "px-8", "py-3", "font-bold", "transition"]));
      for (const gone of NOT_FILLED) expect(classes(button), gone).not.toContain(gone);
    }
  });

  it("the 'all products' button keeps its outline but is navy, filling navy with white words on hover", () => {
    render(<ServicePageView service={service} />);
    const button = classes(screen.getByRole("link", { name: translations.servicePages.browseProducts.th }));
    expect(button).toEqual(
      expect.arrayContaining([
        "border-2",
        "border-[var(--brand-navy)]",
        "text-[var(--brand-navy)]",
        "hover:bg-[var(--brand-navy)]",
        "hover:text-white",
        "px-8",
        "py-3",
        "font-bold",
        "transition",
      ])
    );
    expect(button).not.toContain("border-[var(--accent)]");
    expect(button).not.toContain("text-[var(--accent)]");
    expect(button).not.toContain("hover:bg-[var(--accent)]");
  });

  it("every dot of the two lists is a fill, so the bright orange, the same small round size", () => {
    const { container } = render(<ServicePageView service={service} />);
    const dots = Array.from(container.querySelectorAll('li > span[aria-hidden="true"]'));
    const copy = translations.servicePages.pages[service.slug];
    expect(dots).toHaveLength(copy.list.length + copy.list2.length);
    for (const dot of dots) {
      expect(classes(dot)).toEqual(expect.arrayContaining(["mt-2", "h-1.5", "w-1.5", "flex-none", "rounded-full", "bg-[var(--brand-orange)]"]));
      expect(classes(dot)).not.toContain("bg-[var(--accent)]");
    }
  });
});

describe("AboutSection — the orange", () => {
  it("the three numbers sit on the peach, and keep the accent text colour", () => {
    const { container } = render(<AboutSection />);
    const grounds = Array.from(container.querySelectorAll("li > div.rounded-full"));
    expect(grounds.map((g) => g.textContent)).toEqual(["1", "2", "3"]);
    for (const ground of grounds) {
      expect(classes(ground)).toEqual(
        expect.arrayContaining(["w-8", "h-8", "flex", "items-center", "justify-center", "font-bold", "bg-[var(--brand-peach)]", "text-[var(--accent)]"])
      );
      expect(classes(ground)).not.toContain("bg-[var(--accent)]/10");
    }
  });

  it("the small tag over the title is still the accent text colour", () => {
    render(<AboutSection />);
    expect(classes(screen.getByText(translations.aboutPage.tag.th))).toContain("text-[var(--accent)]");
  });

  it("the commented-out figures block was not touched (it is not rendered)", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/AboutSection.tsx"), "utf8");
    expect(src).toContain('<span className="text-3xl md:text-4xl font-bold text-[var(--accent)] block mb-2">10+</span>');
  });
});

describe("the 404 page — the orange", () => {
  it("the way home is orange with navy words; the way to the catalogue is as it was", () => {
    render(<NotFound />);
    const home = classes(screen.getByRole("link", { name: "กลับหน้าแรก" }));
    expect(home).toEqual(expect.arrayContaining([...FILLED, "px-6", "py-3", "rounded-lg", "font-semibold", "transition", "shadow-sm"]));
    for (const gone of NOT_FILLED) expect(home, gone).not.toContain(gone);
    const catalogue = classes(screen.getByRole("link", { name: "ดูแคตตาล็อกสินค้า" }));
    expect(catalogue).toEqual(expect.arrayContaining(["border", "border-gray-300", "text-gray-700", "bg-white"]));
  });

  it("the big 404 is still the accent text colour", () => {
    render(<NotFound />);
    expect(classes(screen.getByText("404"))).toEqual(expect.arrayContaining(["text-7xl", "text-[var(--accent)]"]));
  });
});

describe("the error page — the orange", () => {
  it("the retry button is orange with navy words, and still retries", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const retry = vi.fn();
    render(<ErrorPage error={new Error("boom")} unstable_retry={retry} />);
    const button = screen.getByRole("button", { name: "ลองใหม่อีกครั้ง" });
    expect(classes(button)).toEqual(expect.arrayContaining([...FILLED, "px-6", "py-3", "rounded-lg", "font-semibold", "transition", "shadow-sm"]));
    for (const gone of NOT_FILLED) expect(classes(button), gone).not.toContain(gone);
    fireEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});
