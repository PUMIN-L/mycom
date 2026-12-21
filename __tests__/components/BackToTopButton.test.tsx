/**
 * The "back to top" button at the foot of every page longer than one screen
 * (app/components/BackToTopButton.tsx). Owner, 2026-12-15: "ทุกหน้าเลยที่มีความยาวเกิน 1 หน้า
 * ให้เพิ่มปุ่มข้างล่างให้เด้งกลับขึ้นด้านบน".
 *
 *  • one instance in the root layout; the public pages' footer carries its own, just above
 *    itself, and the layout's yields to it (`data-site-footer`), so there is never a second one;
 *  • drawn only when the page is taller than the window — measured again on a resize and when the
 *    page changes size (pages such as /dashboard load their data after mount);
 *  • one click scrolls to the top (smooth, or at once for reduced motion) and puts keyboard focus
 *    on #page-top without a second jump;
 *  • never printed (the quotation and accounting papers are printed from their pages).
 */
import type { ReactElement } from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import BackToTopButton from "@/app/components/BackToTopButton";
import { LanguageProvider } from "@/app/i18n/LanguageContext";
import { translations } from "@/app/i18n/translations";

let pathname = "/x";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
}));

// The page's height and the window's — jsdom does no layout, so the test says them.
const size = { scrollHeight: 2000, innerHeight: 800, ownHeight: 0 };

/** What the page's ResizeObserver was told to watch, and a way to say "the page changed size". */
class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(private cb: ResizeObserverCallback) {
    MockResizeObserver.instances.push(this);
  }
  observe(el: Element) {
    this.observed.push(el);
  }
  unobserve() {}
  disconnect() {
    this.disconnected = true;
  }
  fire() {
    this.cb([], this as unknown as ResizeObserver);
  }
}
/** Say that the page changed size — what a browser does when content arrives. */
const pageResized = () => act(() => MockResizeObserver.instances.forEach((o) => o.fire()));

const scrollTo = vi.fn();
const realScrollTo = window.scrollTo;
const realInnerHeight = Object.getOwnPropertyDescriptor(window, "innerHeight")!;

beforeEach(() => {
  pathname = "/x";
  size.scrollHeight = 2000;
  size.innerHeight = 800;
  size.ownHeight = 0;
  MockResizeObserver.instances = [];
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, get: () => size.scrollHeight });
  Object.defineProperty(window, "innerHeight", { configurable: true, get: () => size.innerHeight });
  // The button's own box — what it adds to the page when it is drawn.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-back-to-top") ? size.ownHeight : 0;
  });
  scrollTo.mockReset();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
});

afterEach(() => {
  delete (document.documentElement as unknown as { scrollHeight?: number }).scrollHeight;
  Object.defineProperty(window, "innerHeight", realInnerHeight);
  window.scrollTo = realScrollTo;
  // jsdom has no matchMedia of its own: remove whatever a test put there.
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  // What a test added around the render.
  document.querySelectorAll("[data-site-footer], #page-top, #elsewhere").forEach((el) => el.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NAME = "กลับขึ้นด้านบน";
const button = () => screen.getByRole("button", { name: NAME });
const queryButton = () => screen.queryByRole("button", { name: NAME });

describe("BackToTopButton — when it shows", () => {
  it("shows on a page taller than the window", () => {
    render(<BackToTopButton />);
    expect(button()).toBeInTheDocument();
  });

  it("draws nothing on a page that fits in one screen", () => {
    size.scrollHeight = 800;
    const { container } = render(<BackToTopButton />);
    expect(queryButton()).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it("needs the page to be taller than the window by more than a pixel (a rounding error is not a second screen)", () => {
    size.scrollHeight = 801;
    const { unmount } = render(<BackToTopButton />);
    expect(queryButton()).toBeNull();
    unmount();
    size.scrollHeight = 802;
    render(<BackToTopButton />);
    expect(button()).toBeInTheDocument();
  });

  it("draws nothing on the server's first paint — only after it has measured the page (no hydration mismatch)", async () => {
    const { renderToString } = await import("react-dom/server");
    expect(renderToString(<BackToTopButton />)).toBe("");
  });

  it("appears when the page grows past one screen (data arriving after mount), and goes when it shrinks back", () => {
    size.scrollHeight = 800;
    render(<BackToTopButton />);
    expect(queryButton()).toBeNull();
    size.scrollHeight = 1500;
    pageResized();
    expect(button()).toBeInTheDocument();
    size.scrollHeight = 800;
    pageResized();
    expect(queryButton()).toBeNull();
  });

  it("watches the whole page (document.body) for a change of size, and stops when it is removed", () => {
    const { unmount } = render(<BackToTopButton />);
    expect(MockResizeObserver.instances).toHaveLength(1);
    expect(MockResizeObserver.instances[0].observed).toEqual([document.body]);
    unmount();
    expect(MockResizeObserver.instances[0].disconnected).toBe(true);
  });

  it("measures again when the window is resized (a taller window can hold the whole page)", () => {
    size.scrollHeight = 1000;
    render(<BackToTopButton />);
    expect(button()).toBeInTheDocument();
    size.innerHeight = 1200;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(queryButton()).toBeNull();
    size.innerHeight = 600;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(button()).toBeInTheDocument();
  });

  it("works without ResizeObserver (a window resize still re-measures)", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    size.scrollHeight = 800;
    render(<BackToTopButton />);
    expect(queryButton()).toBeNull();
    size.scrollHeight = 2000;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(button()).toBeInTheDocument();
  });

  it("stops listening for resizes when it is removed", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = render(<BackToTopButton />);
    const added = add.mock.calls.filter(([type]) => type === "resize");
    expect(added).toHaveLength(1);
    unmount();
    const removed = remove.mock.calls.filter(([type]) => type === "resize");
    expect(removed.map((c) => c[1])).toEqual(added.map((c) => c[1]));
  });

  it("does not count its own height: a page that is only 'tall' because of the button loses it", () => {
    size.ownHeight = 88;
    size.scrollHeight = 2000;
    render(<BackToTopButton />);
    expect(button()).toBeInTheDocument();
    // The page's own content is 790px (shorter than the 800px window); with the button's 88px
    // the document measures 878px. Without taking the 88 off, the button would hold itself up.
    size.scrollHeight = 878;
    pageResized();
    expect(queryButton()).toBeNull();
  });

  it("measures again when the route changes", () => {
    size.scrollHeight = 800;
    const { rerender } = render(<BackToTopButton />);
    expect(queryButton()).toBeNull();
    size.scrollHeight = 2000; // a new, longer page — and no resize event came with it
    pathname = "/y";
    rerender(<BackToTopButton />);
    expect(button()).toBeInTheDocument();
  });
});

describe("BackToTopButton — one per page: the layout's gives way to the site footer's", () => {
  const addFooter = () => {
    const footer = document.createElement("footer");
    footer.setAttribute("data-site-footer", "");
    document.body.appendChild(footer);
    return footer;
  };

  it("with yieldToSiteFooter, draws nothing while a [data-site-footer] is on the page — even on a tall page", () => {
    addFooter();
    const { container } = render(<BackToTopButton yieldToSiteFooter />);
    expect(queryButton()).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it("with yieldToSiteFooter and no footer on the page, shows as usual", () => {
    render(<BackToTopButton yieldToSiteFooter />);
    expect(button()).toBeInTheDocument();
  });

  it("the footer's own copy (no yieldToSiteFooter) shows beside the footer", () => {
    addFooter();
    render(<BackToTopButton />);
    expect(button()).toBeInTheDocument();
  });

  it("gives way when the footer arrives later, and comes back when it leaves", () => {
    render(<BackToTopButton yieldToSiteFooter />);
    expect(button()).toBeInTheDocument();
    const footer = addFooter();
    pageResized();
    expect(queryButton()).toBeNull();
    footer.remove();
    pageResized();
    expect(button()).toBeInTheDocument();
  });

  it("gives way when a route change brings a footer page, even if the page's size did not change", () => {
    const { rerender } = render(<BackToTopButton yieldToSiteFooter />);
    expect(button()).toBeInTheDocument();
    addFooter();
    pathname = "/about";
    rerender(<BackToTopButton yieldToSiteFooter />);
    expect(queryButton()).toBeNull();
  });
});

describe("BackToTopButton — how it looks", () => {
  it("is a button that reads กลับขึ้นด้านบน, with an arrow before it that a screen reader skips", () => {
    render(<BackToTopButton />);
    const b = button();
    expect(NAME).toBe("กลับขึ้นด้านบน");
    expect(b.getAttribute("type")).toBe("button");
    expect(b.textContent).toBe(NAME);
    const icon = b.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon!.getAttribute("aria-hidden")).toBe("true");
    expect(b.firstElementChild).toBe(icon);
  });

  it("sits in the page's flow, centred — never fixed or floating over the corners other things use", () => {
    render(<BackToTopButton />);
    const box = button().parentElement!;
    expect(box.className).toContain("flex");
    expect(box.className).toContain("justify-center");
    expect(`${box.className} ${button().className}`).not.toMatch(/\b(fixed|sticky|absolute)\b/);
  });

  it("is never printed — the quotation and accounting papers are printed from their pages", () => {
    render(<BackToTopButton />);
    expect(button().parentElement!.className.split(/\s+/)).toContain("print:hidden");
  });

  it("looks like the dashboard's other secondary buttons: white, grey border, rounded, hover grey", () => {
    render(<BackToTopButton />);
    const classes = button().className.split(/\s+/);
    for (const c of ["border", "border-gray-200", "bg-white", "rounded-full", "hover:bg-gray-50", "text-gray-700", "font-semibold"]) {
      expect(classes).toContain(c);
    }
  });

  it("takes extra classes for its place on the page", () => {
    render(<BackToTopButton className="mt-4" />);
    expect(button().parentElement!.className).toContain("mt-4");
  });

  // The layout's copy sits below the page, so on a grey admin page it would be a stray white strip:
  // it is a deliberate footer bar instead — white, full width, a thin line on top.
  it("the layout's copy (yieldToSiteFooter) is a white footer bar with a thin top border", () => {
    render(<BackToTopButton yieldToSiteFooter />);
    const classes = button().parentElement!.className.split(/\s+/);
    for (const c of ["bg-white", "border-t", "border-gray-200", "flex", "justify-center", "py-6", "print:hidden"]) {
      expect(classes).toContain(c);
    }
  });

  it("the footer's copy keeps the page's own background — no white bar, no border", () => {
    render(<BackToTopButton />);
    const classes = button().parentElement!.className.split(/\s+/);
    expect(classes).not.toContain("bg-white");
    expect(classes).not.toContain("border-t");
    expect(classes).not.toContain("border-gray-200");
    // (the button itself is white with its own border — it is the box around it that has neither)
    expect(classes).toEqual(expect.arrayContaining(["flex", "justify-center", "py-6", "print:hidden"]));
  });

  it("the bar still takes extra classes", () => {
    render(<BackToTopButton yieldToSiteFooter className="mt-4" />);
    const classes = button().parentElement!.className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(["mt-4", "bg-white", "border-t"]));
  });

  it("the bar's border counts as its own height: a page only 'tall' because of the bar loses it", () => {
    size.ownHeight = 89; // 88 of padding and button + the 1px border
    render(<BackToTopButton yieldToSiteFooter />);
    expect(button()).toBeInTheDocument();
    size.scrollHeight = 889; // the page's own content is 800px — exactly one screen
    pageResized();
    expect(queryButton()).toBeNull();
  });
});

// The footer's copy is on the public pages, which come in three languages. The layout's copy is drawn under
// the admin pages, which are Thai only, so it stays Thai whatever language is saved. These tests use the
// real LanguageProvider and a saved choice, the way a returning visitor gets their language.
describe("BackToTopButton — the words follow the visitor's language", () => {
  const LANG_KEY = "idkt-lang";
  const inProvider = (ui: ReactElement) => render(<LanguageProvider>{ui}</LanguageProvider>);

  afterEach(() => localStorage.removeItem(LANG_KEY));

  it("has its words in Thai, English and Chinese", () => {
    expect(translations.footer.backToTop).toEqual({ th: "กลับขึ้นด้านบน", en: "Back to top", zh: "返回顶部" });
  });

  it("is Thai when nobody picked a language", () => {
    inProvider(<BackToTopButton />);
    expect(button()).toBeInTheDocument();
  });

  it.each([
    ["en", "Back to top"],
    ["zh", "返回顶部"],
  ] as const)("the footer's copy reads the saved language (%s)", (lang, words) => {
    localStorage.setItem(LANG_KEY, lang);
    inProvider(<BackToTopButton />);
    const b = screen.getByRole("button", { name: words });
    expect(b.textContent).toBe(words);
    expect(queryButton()).toBeNull();
  });

  it.each(["en", "zh"] as const)("the layout's copy stays Thai when the saved language is %s (admin pages are Thai only)", (lang) => {
    localStorage.setItem(LANG_KEY, lang);
    inProvider(<BackToTopButton yieldToSiteFooter />);
    expect(button().textContent).toBe(NAME);
    expect(screen.queryByRole("button", { name: "Back to top" })).toBeNull();
    expect(screen.queryByRole("button", { name: "返回顶部" })).toBeNull();
  });

  it("keeps the arrow hidden from a screen reader in every language", () => {
    localStorage.setItem(LANG_KEY, "en");
    inProvider(<BackToTopButton />);
    const b = screen.getByRole("button", { name: "Back to top" });
    expect(b.firstElementChild!.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("BackToTopButton — the click", () => {
  const withTarget = (id = "page-top") => {
    const top = document.createElement("div");
    top.id = id;
    top.tabIndex = -1;
    document.body.prepend(top);
    return top;
  };

  it("scrolls the window to the top, smoothly, once per click", () => {
    render(<BackToTopButton />);
    fireEvent.click(button());
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  });

  it("scrolls at once for someone who prefers reduced motion", () => {
    const matchMedia = vi.fn((query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
    window.matchMedia = matchMedia as unknown as typeof window.matchMedia;
    render(<BackToTopButton />);
    fireEvent.click(button());
    expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
  });

  it("scrolls smoothly when the system has no preference about motion", () => {
    window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
    render(<BackToTopButton />);
    fireEvent.click(button());
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  });

  it("still scrolls (smoothly) where matchMedia does not exist", () => {
    expect(window.matchMedia).toBeUndefined();
    render(<BackToTopButton />);
    expect(() => fireEvent.click(button())).not.toThrow();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  });

  it("moves keyboard focus to #page-top by default — without scrolling to it, so there is no second jump", () => {
    const top = withTarget();
    render(<BackToTopButton />);
    const focus = vi.spyOn(top, "focus");
    fireEvent.click(button());
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(top);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("focuses another target when it is given one", () => {
    const top = withTarget("elsewhere");
    render(<BackToTopButton targetId="elsewhere" />);
    fireEvent.click(button());
    expect(document.activeElement).toBe(top);
  });

  it("scrolls first and then focuses (the focus must not be what moves the page)", () => {
    const order: string[] = [];
    scrollTo.mockImplementation(() => order.push("scroll"));
    const top = withTarget();
    vi.spyOn(top, "focus").mockImplementation(() => {
      order.push("focus");
    });
    render(<BackToTopButton />);
    fireEvent.click(button());
    expect(order).toEqual(["scroll", "focus"]);
  });

  it("says nothing and breaks nothing when the target is not in the document", () => {
    render(<BackToTopButton targetId="no-such-element" />);
    const before = document.activeElement;
    expect(() => fireEvent.click(button())).not.toThrow();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    expect(document.activeElement).toBe(before);
  });
});

// The layout is a server component (an async function that draws <html>) — it is read, not rendered.
describe("where it is mounted", () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

  it("the root layout draws the focus target at the very top of <body>, and one button after the page", () => {
    const layout = read("app/layout.tsx");
    expect(layout).toContain('import BackToTopButton from "./components/BackToTopButton"');
    const body = layout.indexOf("<body");
    const target = layout.indexOf('<div id="page-top" tabIndex={-1} className="outline-none" />');
    const providers = layout.indexOf("<LanguageProvider>");
    expect(body).toBeGreaterThan(-1);
    expect(target).toBeGreaterThan(body);
    expect(target).toBeLessThan(providers); // before everything else in the body
    // Right after the page, inside the providers — and it gives way to a footer that carries its own.
    expect(layout).toMatch(/<NavProvider>\{children\}<\/NavProvider>\s*(\{\/\*[\s\S]*?\*\/\}\s*)?<BackToTopButton yieldToSiteFooter \/>/);
    expect(layout.match(/<BackToTopButton/g)).toHaveLength(1);
    expect(layout.match(/id="page-top"/g)).toHaveLength(1);
  });

  it("the site footer carries its own button just above itself, and the marker the layout looks for", () => {
    const footer = read("app/components/Footer.tsx");
    expect(footer).toMatch(/<footer[^>]*\bdata-site-footer\b/);
    expect(footer.indexOf("<BackToTopButton")).toBeGreaterThan(-1);
    expect(footer.indexOf("<BackToTopButton")).toBeLessThan(footer.indexOf("<footer"));
    expect(footer).not.toContain("yieldToSiteFooter");
  });

  it("no page mounts one of its own — the dashboard is served by the layout's", () => {
    const owners: string[] = [];
    const walk = (dir: string) => {
      for (const d of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = `${dir}/${d.name}`;
        if (d.isDirectory()) walk(rel);
        else if (rel.endsWith(".tsx") && read(rel).includes("<BackToTopButton")) owners.push(rel);
      }
    };
    walk("app");
    expect(owners.sort()).toEqual(["app/components/Footer.tsx", "app/layout.tsx"]);
  });
});
