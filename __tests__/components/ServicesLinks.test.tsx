/**
 * The home page's services (app/components/Services.tsx): a picture, a heading
 * and one ROW per service. The whole row is one link to the service's own page
 * (app/services/[slug]) — that link is how people and crawlers find them.
 */
import { render, cleanup, screen, within } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

let currentLang: "th" | "en" | "zh" = "th";
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: currentLang, setLang: vi.fn() }),
  useT: () => (o: Record<"th" | "en" | "zh", string> | undefined) => {
    if (!o) return "";
    if (currentLang === "zh") return o.zh || o.en || o.th;
    if (currentLang === "en") return o.en || o.th;
    return o.th || o.en || o.zh;
  },
}));

import Services from "@/app/components/Services";
import { translations } from "@/app/i18n/translations";
import { CONTENT_WIDTH } from "@/app/components/home/homeStyles";

afterEach(() => {
  cleanup();
  currentLang = "th";
});

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

const PAGES = ["/services/equipment-sales", "/services/calibration-repair", "/services/lab-design-construction"];

describe("Services — the rows", () => {
  it("has three links, one per service, each to its own page", () => {
    render(<Services />);
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(PAGES);
  });

  it("makes the WHOLE row one link: the heading, the description and the label are inside it", () => {
    render(<Services />);
    const links = screen.getAllByRole("link");
    translations.services.items.forEach((item, i) => {
      const link = links[i];
      const h3 = within(link).getByRole("heading", { level: 3 });
      expect(h3).toHaveTextContent(item.title.th);
      expect(link).toHaveTextContent(item.desc.th);
      expect(link).toHaveTextContent(translations.servicePages.learnMore.th);
    });
    // exactly three h3 on the section, and all are inside a link
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3);
  });

  it("has no link inside a link", () => {
    const { container } = render(<Services />);
    expect(container.querySelectorAll("a a")).toHaveLength(0);
    expect(container.querySelectorAll("a")).toHaveLength(3);
  });

  it("puts a line above each row, and one below the last (the brand line colour)", () => {
    render(<Services />);
    const links = screen.getAllByRole("link");
    for (const link of links) {
      expect(classesOf(link)).toEqual(expect.arrayContaining(["border-t", "border-[var(--brand-line)]"]));
    }
    expect(classesOf(links[0])).not.toContain("border-b");
    expect(classesOf(links[1])).not.toContain("border-b");
    expect(classesOf(links[2])).toContain("border-b");
  });

  it("has a 48px round arrow in every row, hidden from screen readers, filled orange on hover", () => {
    render(<Services />);
    for (const link of screen.getAllByRole("link")) {
      const arrow = link.querySelector('[aria-hidden="true"]') as HTMLElement;
      expect(arrow).not.toBeNull();
      const classes = classesOf(arrow);
      expect(classes).toEqual(
        expect.arrayContaining(["size-12", "rounded-full", "border-[var(--brand-navy)]", "group-hover:bg-[var(--brand-orange)]", "group-hover:border-[var(--brand-orange)]"])
      );
      expect(arrow.querySelector("svg")).not.toBeNull();
    }
  });

  it("lays the arrow at the bottom right on a phone and in the middle of the row from 760px", () => {
    render(<Services />);
    const arrow = screen.getAllByRole("link")[0].querySelector('[aria-hidden="true"]')!;
    const classes = classesOf(arrow);
    expect(classes).toEqual(expect.arrayContaining(["absolute", "right-0", "bottom-5", "min-[760px]:static"]));
    const link = screen.getAllByRole("link")[0];
    expect(classesOf(link)).toEqual(expect.arrayContaining(["relative", "min-[760px]:flex", "min-[760px]:items-center"]));
  });

  it("makes the 'ดูรายละเอียดบริการ' line at least 48px tall on a phone", () => {
    render(<Services />);
    const label = screen.getAllByText(translations.servicePages.learnMore.th)[0];
    expect(classesOf(label)).toEqual(
      expect.arrayContaining(["min-h-12", "text-base", "font-bold", "text-[var(--brand-orange-text)]"])
    );
  });

  it("sizes the words: h3 22px bold navy, orange text on hover; the description 17px in the text colour", () => {
    render(<Services />);
    const link = screen.getAllByRole("link")[0];
    const h3 = within(link).getByRole("heading", { level: 3 });
    expect(classesOf(h3)).toEqual(
      expect.arrayContaining(["text-[22px]", "font-bold", "text-[var(--brand-navy)]", "group-hover:text-[var(--brand-orange-text)]"])
    );
    const desc = screen.getByText(translations.services.items[0].desc.th);
    expect(classesOf(desc)).toEqual(expect.arrayContaining(["text-[17px]", "text-[var(--brand-text)]"]));
    expect(classesOf(link)).toContain("group");
  });

  it("has a focus ring on the row, like the home page's other links", () => {
    render(<Services />);
    for (const link of screen.getAllByRole("link")) {
      expect(classesOf(link)).toEqual(
        expect.arrayContaining(["focus-visible:outline-3", "focus-visible:outline-[var(--brand-orange)]"])
      );
    }
  });

  it("writes no arrow character in the words", () => {
    const { container } = render(<Services />);
    expect(container.textContent).not.toMatch(/[→➜➔>]/);
  });
});

describe("Services — the section", () => {
  it("is the target of /#services: the id, and the menu bar's height as its scroll margin", () => {
    const { container } = render(<Services />);
    const section = container.querySelector("section#services")!;
    expect(section).not.toBeNull();
    expect(classesOf(section)).toEqual(expect.arrayContaining(["scroll-mt-20", "md:scroll-mt-24"]));
    expect(section.textContent).not.toContain("scroll-mt");
  });

  it("is a white section with a small padding on a phone and the roomy one from 760px", () => {
    const { container } = render(<Services />);
    const classes = classesOf(container.querySelector("section#services"));
    expect(classes).toEqual(expect.arrayContaining(["bg-white", "py-14", "min-[760px]:py-24"]));
    expect(classes).not.toContain("overflow-hidden"); // the slanted background shape is gone
  });

  it("uses the home page's width, one column on a phone and two from 760px (5fr / 7fr)", () => {
    const { container } = render(<Services />);
    const wrapper = container.querySelector("section#services > div")!;
    const classes = classesOf(wrapper);
    for (const c of CONTENT_WIDTH.split(" ")) expect(classes).toContain(c);
    expect(classes).toEqual(
      expect.arrayContaining(["grid", "grid-cols-1", "min-[760px]:gap-10", "min-[1000px]:gap-18"])
    );
    expect(classes.some((c) => /^min-\[760px\]:grid-cols-\[.*5fr.*7fr.*\]$/.test(c))).toBe(true);
    expect(classes).not.toContain("section-wrapper");
  });

  it("has the h2 with the new words, and the old tag and subtitle are gone", () => {
    render(<Services />);
    const h2 = screen.getByRole("heading", { level: 2 });
    expect(h2).toHaveTextContent("ดูแลครบ ก่อนและหลังการขาย");
    expect(classesOf(h2)).toEqual(
      expect.arrayContaining(["text-[28px]", "min-[760px]:text-[40px]", "font-bold", "text-[var(--brand-navy)]"])
    );
    expect(classesOf(h2)).not.toContain("font-serif");
    expect("sectionTag" in translations.services).toBe(false);
    expect("subtitle" in translations.services).toBe(false);
  });

  it("keeps each phrase of the heading whole, so a phone breaks it between the phrases (ดูแลครบ / ก่อนและหลังการขาย)", () => {
    render(<Services />);
    const h2 = screen.getByRole("heading", { level: 2 });
    const phrases = Array.from(h2.querySelectorAll("span"));
    expect(phrases.map((s) => s.textContent)).toEqual(["ดูแลครบ", "ก่อนและหลังการขาย"]);
    // inline-block, not a no-wrap span: it moves to the next line as a whole, and still wraps inside a short line
    for (const phrase of phrases) {
      expect(classesOf(phrase)).toContain("inline-block");
      expect(classesOf(phrase)).not.toContain("whitespace-nowrap");
    }
    // the words in between are still a plain space, where a line may break
    expect(h2.textContent).toBe("ดูแลครบ ก่อนและหลังการขาย");
    expect(classesOf(h2)).toContain("text-balance");
  });

  it("draws the heading with the shared Phrases, not a copy of its code", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/Services.tsx"), "utf8");
    expect(src).toMatch(/<Phrases text=\{t\(translations\.services\.title\)\} \/>/);
    expect(src).not.toMatch(/\.split\(/);
    expect(src).not.toContain("Fragment");
  });

  it("shows the calibration picture with the new alt text, cover, corners 14px, a box 4:3 on a phone", () => {
    const { container } = render(<Services />);
    const img = container.querySelector("img")!;
    expect(decodeURIComponent(img.getAttribute("src") ?? "")).toContain("/images/service-calibration-new.png");
    expect(img).toHaveAttribute("alt", translations.services.photoAlt.th);
    expect(img.getAttribute("sizes")).toBeTruthy();
    expect(classesOf(img)).toEqual(expect.arrayContaining(["object-cover", "object-[62%_50%]"]));
    const box = img.parentElement!;
    expect(classesOf(box)).toEqual(
      expect.arrayContaining(["relative", "overflow-hidden", "rounded-[14px]", "aspect-[4/3]", "min-[760px]:aspect-auto", "min-[760px]:min-h-[560px]"])
    );
  });

  it("is in all three languages", () => {
    currentLang = "en";
    render(<Services />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Support before and after the sale");
    expect(screen.getAllByRole("img")[0]).toHaveAttribute("alt", "A scientist working with an instrument in a laboratory");
    expect(screen.getAllByRole("link")[0]).toHaveTextContent("Equipment Sales");
    cleanup();
    currentLang = "zh";
    render(<Services />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("售前售后，全程支持");
    expect(screen.getAllByRole("img")[0]).toHaveAttribute("alt", "科学家在实验室操作仪器");
  });

  it("has no hex colour and no old look in its source", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/Services.tsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/section-wrapper|premium-card|font-serif|-skew-x/);
    expect(src).toContain("CONTENT_WIDTH");
  });
});
