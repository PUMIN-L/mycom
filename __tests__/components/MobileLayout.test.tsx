/**
 * The public pages on a phone. jsdom does no layout, so these pin the class
 * choices the fixes rest on — each test names the phone problem it guards.
 */
import { render, cleanup, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

vi.mock("@/app/i18n/LanguageContext", () => ({
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
}));

// The page the Navbar thinks it is on ("/" is the home page, over the big photo).
const route = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: false, user: null, logout: vi.fn() }),
}));

import Hero from "@/app/components/Hero";
import Contact from "@/app/components/Contact";
import Footer from "@/app/components/Footer";
import Navbar from "@/app/components/Navbar";
import { NavProvider } from "@/app/context/NavContext";
import Services from "@/app/components/Services";
import Clients from "@/app/components/Clients";
import AboutSection from "@/app/components/AboutSection";
import ProductCatalogView from "@/app/components/ProductCatalogView";
import HomeCatalogSkeleton from "@/app/components/home/HomeCatalogSkeleton";

afterEach(() => {
  cleanup();
  route.pathname = "/";
});

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("Hero (home page)", () => {
  // 100vh on a phone is the height WITHOUT the browser's bars: a hero that
  // tall, laid out from the bottom, put its buttons under the toolbar.
  it("is the height of the screen WITH the browser's bars (svh), and never cut off at the top", () => {
    const { container } = render(<Hero />);
    const section = container.querySelector("section#hero");
    expect(classesOf(section)).toContain("supports-[min-height:100svh]:min-h-svh");
    expect(classesOf(section)).not.toContain("max-h-screen");
  });

  // A browser without svh (Chrome < 108, Safari < 15.4, older in-app
  // browsers) drops min-h-svh entirely; the hero must still fill the screen.
  it("keeps min-h-screen as the fallback, svh applied only where supported", () => {
    const { container } = render(<Hero />);
    const classes = classesOf(container.querySelector("section#hero"));
    expect(classes).toContain("min-h-screen");
    expect(classes).not.toContain("min-h-svh"); // bare, it would also apply where unsupported — and be dropped
  });

  it("stacks its buttons at one full width on a phone, side by side from sm", () => {
    render(<Hero />);
    const row = screen.getByRole("link", { name: /./ }).parentElement!;
    expect(classesOf(row)).toEqual(expect.arrayContaining(["flex-col", "items-stretch", "sm:flex-row", "sm:items-center"]));
    expect(classesOf(screen.getByRole("link", { name: /./ }))).toContain("text-center");
  });
});

// Contact page and footer: on a phone, tapping the number should call.
describe("Contact page and footer — the phone number calls when tapped", () => {
  const props = { email: "sales@profinlab.co.th", phone: "02-123-4567, 081-234-5678", address: "บางกอก" };

  it("the contact page links each number with tel:", () => {
    render(<Contact {...props} />);
    expect(screen.getByRole("link", { name: "02-123-4567" })).toHaveAttribute("href", "tel:+6621234567");
    expect(screen.getByRole("link", { name: "081-234-5678" })).toHaveAttribute("href", "tel:+66812345678");
  });

  it("the contact page gives the address as text, with no map to come to", () => {
    // Customers never come to the premises: the equipment is delivered and
    // serviced at theirs. A map and "Open in Google Maps" said otherwise.
    const { container } = render(<Contact {...props} />);
    expect(screen.getByText(props.address)).toBeInTheDocument();
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector('a[href*="google.com/maps"]')).toBeNull();
  });

  it("the footer does too", () => {
    render(<Footer email={props.email} phone={props.phone} address={props.address} maintenanceOn={false} />);
    expect(screen.getByRole("link", { name: "02-123-4567" })).toHaveAttribute("href", "tel:+6621234567");
  });

  // p-12 (48px a side) left ~216px of input on a 360px phone.
  it("the contact form card keeps its padding small on a phone", () => {
    const { container } = render(<Contact {...props} />);
    const box = container.querySelector("form")!.parentElement!;
    expect(classesOf(box)).toEqual(expect.arrayContaining(["p-6", "sm:p-10"]));
    expect(classesOf(box)).not.toContain("p-12");
    // Nothing between the phone's p-6 and a roomy value that would swallow the inputs.
    expect(classesOf(box).filter((c) => /^p-(1[0-9]|[2-9][0-9])$/.test(c))).toEqual([]);
  });
});

// The full menu needs ~1,000px: from md (768px) it crowded an iPad held
// upright. Phones and tablets get the menu button; desktop (lg) the links.
describe("Navbar — phone and tablet menu", () => {
  const renderNav = () =>
    render(
      <NavProvider>
        <Navbar />
        <main>page</main>
      </NavProvider>
    );
  const toggle = () => screen.getByRole("button", { name: "Toggle menu" });

  afterEach(() => {
    document.body.style.overflow = "";
    vi.unstubAllGlobals();
  });

  it("shows the menu button below lg and the full links from lg — not from md", () => {
    const { container } = renderNav();
    expect(classesOf(toggle())).toContain("lg:hidden");
    expect(classesOf(toggle())).not.toContain("md:hidden");
    const desktopLinks = Array.from(container.querySelectorAll("div")).find((d) => classesOf(d).includes("lg:flex"))!;
    expect(classesOf(desktopLinks)).toContain("hidden");
    expect(Array.from(container.querySelectorAll("div")).some((d) => classesOf(d).includes("md:flex"))).toBe(false);
  });

  it("stops the page behind the open menu from scrolling, and gives it back on close", () => {
    renderNav();
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(toggle());
    expect(document.body.style.overflow).toBe("");
  });

  it("closes the menu (and unlocks the page) when the screen widens to desktop", () => {
    let listener: (() => void) | null = null;
    const media = { matches: false, addEventListener: (_: string, cb: () => void) => (listener = cb), removeEventListener: vi.fn() };
    vi.stubGlobal("matchMedia", vi.fn(() => media));
    renderNav();
    fireEvent.click(toggle());
    expect(document.body.style.overflow).toBe("hidden");
    media.matches = true;
    act(() => listener!());
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(document.body.style.overflow).toBe("");
  });

  it("the open menu is as tall as the screen below the bar, and scrolls inside itself", () => {
    const { container } = renderNav();
    fireEvent.click(toggle());
    const panel = Array.from(container.querySelectorAll("div")).find((d) => classesOf(d).includes("overflow-y-auto"))!;
    expect(classesOf(panel)).toEqual(
      expect.arrayContaining([
        "lg:hidden",
        "h-[calc(100vh-5rem)]", // the fallback where dvh is not supported
        "supports-[height:100dvh]:h-[calc(100dvh-5rem)]",
      ])
    );
    expect(classesOf(panel)).not.toContain("h-screen");
  });
});

// The three flags beside TH / EN / CN are decoration: the words stand next to each one. With the
// alt text "th" a screen reader said "th TH" — the language twice, once badly.
describe("Navbar — the flags are decoration", () => {
  const renderNav = () =>
    render(
      <NavProvider>
        <Navbar />
        <main>page</main>
      </NavProvider>
    );
  /** Every flag picture inside the language buttons (desktop button, its list, the phone menu's three). */
  const flagImages = (container: HTMLElement) =>
    Array.from(container.querySelectorAll("button img")).filter((img) => decodeURIComponent(img.getAttribute("src") ?? "").includes("flagcdn.com"));

  afterEach(() => {
    document.body.style.overflow = "";
  });

  it("names the language button by its label alone — TH, not 'th TH'", () => {
    renderNav();
    expect(screen.getByRole("button", { name: "TH" })).toBeInTheDocument();
  });

  it("names each choice of the open list, and each button of the phone menu, by its label alone", () => {
    renderNav();
    fireEvent.click(screen.getByRole("button", { name: "TH" })); // the desktop language list
    fireEvent.click(screen.getByRole("button", { name: "Toggle menu" })); // the phone menu
    // TH twice: the list's and the phone menu's; the desktop button itself is the third
    expect(screen.getAllByRole("button", { name: "TH" })).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: "EN" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "CN" })).toHaveLength(2);
  });

  it("gives every flag an empty alt, so it is skipped, and no alt text of a language code is left", () => {
    const { container } = renderNav();
    fireEvent.click(screen.getByRole("button", { name: "TH" }));
    fireEvent.click(screen.getByRole("button", { name: "Toggle menu" }));
    const flags = flagImages(container);
    expect(flags).toHaveLength(7); // 1 on the button, 3 in the list, 3 in the phone menu
    for (const flag of flags) expect(flag).toHaveAttribute("alt", "");
    expect(screen.queryByAltText(/^(th|en|zh)$/i)).toBeNull();
  });
});

// The gold became the home page's orange (2026-12-21). On the home page the menu is
// white over a dark photo, where the dark orange (the accent as text) cannot be
// read: the two hover words use the lighter orange made for a navy ground. At rest
// the menu must look as it did.
describe("Navbar — the orange", () => {
  const renderNav = () =>
    render(
      <NavProvider>
        <Navbar />
        <main>page</main>
      </NavProvider>
    );
  /** The six words of the desktop menu: the only links with `uppercase`. */
  const menuWords = (container: HTMLElement) =>
    Array.from(container.querySelectorAll("a")).filter((a) => classesOf(a).includes("uppercase"));

  it("over the photo, the company name is white at rest and the light orange on hover", () => {
    renderNav();
    const name = classesOf(screen.getByText("PROFIN LAB SCALE"));
    expect(name).toEqual(expect.arrayContaining(["text-white", "group-hover:text-[var(--brand-orange-on-navy)]"]));
    expect(name).not.toContain("group-hover:text-[var(--accent)]");
  });

  it("over the photo, each menu word is white at rest and the light orange on hover", () => {
    const { container } = renderNav();
    const words = menuWords(container);
    expect(words.length).toBeGreaterThanOrEqual(5);
    for (const word of words) {
      expect(classesOf(word)).toEqual(expect.arrayContaining(["text-white", "hover:text-[var(--brand-orange-on-navy)]"]));
      expect(classesOf(word)).not.toContain("hover:text-[var(--accent)]");
    }
  });

  it("the line that grows under a menu word is a fill, so the bright orange", () => {
    const { container } = renderNav();
    for (const word of menuWords(container)) {
      const line = word.querySelector("span.absolute")!;
      expect(classesOf(line)).toEqual(expect.arrayContaining(["h-[1px]", "w-0", "group-hover:w-full", "bg-[var(--brand-orange)]"]));
      expect(classesOf(line)).not.toContain("bg-[var(--accent)]");
    }
  });

  it("on any other page the name and the words are dark, with no hover colour added", () => {
    route.pathname = "/about";
    const { container } = renderNav();
    expect(classesOf(screen.getByText("PROFIN LAB SCALE"))).toContain("text-black");
    expect(classesOf(screen.getByText("PROFIN LAB SCALE")).filter((c) => /hover:/.test(c))).toEqual([]);
    for (const word of menuWords(container)) {
      expect(classesOf(word)).toContain("text-gray-800");
      expect(classesOf(word).filter((c) => /^hover:text-/.test(c))).toEqual([]);
    }
  });

  it("in the phone menu the picked language is orange with navy words, an orange edge", () => {
    const { container } = renderNav();
    fireEvent.click(screen.getByRole("button", { name: "Toggle menu" }));
    const panel = Array.from(container.querySelectorAll("div")).find((d) => classesOf(d).includes("overflow-y-auto"))!;
    const picked = Array.from(panel.querySelectorAll("button")).filter((b) => b.textContent === "TH");
    expect(picked).toHaveLength(1);
    const classes = classesOf(picked[0]);
    expect(classes).toEqual(
      expect.arrayContaining(["bg-[var(--brand-orange)]", "text-[var(--brand-navy)]", "border-[var(--brand-orange)]", "px-4", "py-2", "font-bold"])
    );
    expect(classes).not.toContain("text-white");
    expect(classes).not.toContain("bg-[var(--accent)]");
    // the other two are as they were
    for (const other of Array.from(panel.querySelectorAll("button")).filter((b) => b.textContent !== "TH")) {
      expect(classesOf(other)).toEqual(expect.arrayContaining(["text-gray-600", "border-gray-200"]));
    }
  });
});

// Desktop gaps (112–128px between sections, ~100px under each heading) made
// the home and contact pages long and empty on a phone. Desktop keeps them.
describe("section spacing on a phone", () => {
  it.each([
    ["Services", () => render(<Services />), "section#services", "py-14", "min-[760px]:py-24"],
    ["Clients", () => render(<Clients />), "section#clients", "py-16", "md:py-48"],
  ])("%s: smaller on a phone, the desktop value from its width (md, or 760px on the home page)", (_name, renderIt, selector, phone, desktop) => {
    const { container } = renderIt();
    const classes = classesOf(container.querySelector(selector));
    expect(classes).toEqual(expect.arrayContaining([phone, desktop]));
    expect(classes.filter((c) => /^py-(2[0-9]|3[0-9])$/.test(c))).toEqual([]);
  });

  // The heading sits under the menu bar by the header band's own padding —
  // never by a negative margin (the old -100px pull-up is gone), on a phone or
  // anywhere else. The band is small on a phone and roomier from md.
  it("Contact: no negative margin anywhere, a small header band on a phone and a roomier one from md", () => {
    const { container } = render(<Contact email="a@b.co" phone="02-123-4567" address="x" />);
    const section = container.querySelector("section#contact")!;
    const band = section.firstElementChild!;
    expect(classesOf(band)).toEqual(expect.arrayContaining(["py-12", "md:py-20"]));
    expect(classesOf(band).filter((c) => /^(md:)?py-(4[0-9]|[5-9][0-9])$/.test(c))).toEqual([]);
    const pulledUp = [section, ...Array.from(section.querySelectorAll("*"))].filter((el) =>
      classesOf(el).some((c) => /(^|:)-mt-|mt-\[-/.test(c))
    );
    expect(pulledUp).toEqual([]);
  });
});

describe("small things on a phone", () => {
  // 21:9 across a 360px phone is a strip ~150px tall.
  it("About: the header image is 4:3 on a phone, 21:9 only on a wide screen", () => {
    const { container } = render(<AboutSection />);
    const box = container.querySelector('img[alt="Modern Laboratory"]')!.parentElement!;
    expect(classesOf(box)).toEqual(expect.arrayContaining(["aspect-[4/3]", "sm:aspect-[16/9]", "lg:aspect-[21/9]"]));
  });

  // A long category name wraps on a phone; a full pill bent it into a blob.
  it("Products: the other-category links are rounded boxes, not pills", () => {
    render(
      <ProductCatalogView
        mode="category"
        sections={[]}
        contentIdByProduct={{}}
        otherCategories={[{ id: 2, path: "/products/2-x", name_th: "เครื่องทดสอบความแข็งแรงของวัสดุและบรรจุภัณฑ์", name_en: "", name_zh: "" }]}
      />
    );
    const link = screen.getByRole("link", { name: /เครื่องทดสอบความแข็งแรง/ });
    expect(classesOf(link)).toContain("rounded-2xl");
    expect(classesOf(link)).not.toContain("rounded-full");
  });
});

// The menu links to /#services and /#products under a fixed 80px (md: 96px)
// bar. With the phone padding now smaller than the bar, the jump landed with
// the section's heading underneath it — unless the section says to stop short.
describe("anchor jumps stop below the fixed menu bar", () => {
  it("Services carries the bar's height as its scroll margin, and no stray comment text", () => {
    const { container } = render(<Services />);
    const section = container.querySelector("section#services")!;
    expect(classesOf(section)).toEqual(expect.arrayContaining(["scroll-mt-20", "md:scroll-mt-24"]));
    expect(section.textContent).not.toContain("scroll-mt");
  });

  // The home page's category section is the target of the menu's /#products.
  // Its class list is read from the source: the component itself is mounted in
  // HomeCategories.test.
  it("the home page's categories section (#products) does too", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/home/HomeCategories.tsx"), "utf8");
    const tag = src.match(/<section id="products" className="([^"]*)"/)!;
    expect(tag[1].split(/\s+/)).toEqual(expect.arrayContaining(["scroll-mt-20", "md:scroll-mt-24"]));
    // a JS comment written inside JSX renders as text — none next to it
    const after = src.slice(src.indexOf('<section id="products"'), src.indexOf('<section id="products"') + 400);
    expect(after).not.toMatch(/^\s*\/\/ /m);
  });

  // The phone padding stays smaller than the bar's 80px, as on Services and
  // Clients above: nothing from the 40s up without a width in front of it.
  it("and keeps a small padding on a phone, the roomy one only from 760px", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/home/HomeCategories.tsx"), "utf8");
    const tag = src.match(/<section id="products" className="([^"]*)"/)!;
    const classes = tag[1].split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(["py-14", "min-[760px]:py-24"]));
    expect(classes.filter((c) => /^py-(2[0-9]|3[0-9]|4[0-9]|[5-9][0-9])$/.test(c))).toEqual([]);
  });
});

// The skeleton stands in for the products section while it loads; its box
// must match the real one, or the page jumps when the products arrive — and
// an anchor jump to /#products made during loading lands under the menu bar.
describe("the home page's catalog skeleton matches the real section", () => {
  it("same padding at every width, and the same scroll margin", () => {
    const src = (file: string) => fs.readFileSync(path.resolve(__dirname, "../..", file), "utf8");
    const real = src("app/components/home/HomeCategories.tsx").match(/<section id="products" className="([^"]*)"/)![1].split(/\s+/);
    const { container } = render(<HomeCatalogSkeleton />);
    const skeleton = classesOf(container.querySelector("section#products"));
    const layout = (classes: string[]) =>
      classes.filter((c) => /^((sm|md|lg|xl|min-\[\d+px\]):)?(py|pt|pb|scroll-mt)-/.test(c)).sort();
    expect(layout(skeleton)).toEqual(layout(real));
    expect(layout(skeleton).length).toBeGreaterThan(0);
  });

  it("the search box's place is level with the heading on a wide screen, as in the real section", () => {
    const { container } = render(<HomeCatalogSkeleton />);
    const top = container.querySelector("section#products > div > div")!;
    expect(classesOf(top)).toEqual(expect.arrayContaining(["min-[1000px]:flex-row", "min-[1000px]:items-start"]));
    expect(classesOf(top)).not.toContain("min-[1000px]:items-end");
  });

  it("is busy, and has the one id the menu links to", () => {
    const { container } = render(<HomeCatalogSkeleton />);
    const section = container.querySelector("section#products")!;
    expect(section.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelectorAll("#products")).toHaveLength(1);
  });
});
