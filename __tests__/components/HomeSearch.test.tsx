/**
 * The home page's search box and the list of products that opens under it
 * (app/components/home/HomeSearch.tsx). Type, stop for half a second, and up to
 * five products appear, each a link to its page; Enter or the button goes to all
 * the results on /products?q=…. Nothing jumps to another page while somebody types.
 *
 * useCatalogIndex (its own tests are in __tests__/hooks) is a stand-in the tests
 * drive, so what is checked is WHEN the box asks for the catalog and what it
 * draws from the answer. The router is a stand-in too.
 *
 * The list opens only for a person who is IN the box (the focus is inside it): a
 * browser that puts old words back on a reload must not open it, request the
 * catalog or scroll the page. Where the panel opens, the page is scrolled just
 * enough to bring it into sight; the rectangles and the visual viewport are
 * stand-ins (jsdom lays nothing out).
 */
import { render, screen, cleanup, fireEvent, act, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot, type Root } from "react-dom/client";
import { Suspense, use, useEffect, useState } from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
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

// The router: push calls whatever the test hung on `state.onPush` (a test that
// wants the navigation to take time makes it suspend).
const nav = vi.hoisted(() => {
  const state: { onPush: (href: string) => void; arrival: Promise<void> | null } = {
    onPush: () => {},
    arrival: null,
  };
  return {
    state,
    router: {
      push: vi.fn((href: string) => state.onPush(href)),
      replace: vi.fn(),
      prefetch: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
    },
  };
});
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

// What useCatalogIndex answers: the copy (null until it arrives), whether a request
// is running, and a load() the tests count.
const catalogIndex = vi.hoisted(() => {
  type Snapshot = { index: import("@/app/lib/catalogIndex").CatalogIndex | null; loading: boolean };
  const listeners = new Set<() => void>();
  let snapshot: Snapshot = { index: null, loading: false };
  return {
    load: vi.fn(),
    get: () => snapshot,
    set(next: Snapshot) {
      snapshot = next;
      for (const listener of Array.from(listeners)) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
});
vi.mock("@/app/hooks/useCatalogIndex", async () => {
  const React = await import("react");
  return {
    useCatalogIndex: () => {
      const state = React.useSyncExternalStore(catalogIndex.subscribe, catalogIndex.get, catalogIndex.get);
      return { index: state.index, loading: state.loading, load: catalogIndex.load };
    },
  };
});

import HomeSearch from "@/app/components/home/HomeSearch";
import { SEARCH_DELAY_MS } from "@/app/lib/catalogSearch";
import type { CatalogIndex } from "@/app/lib/catalogIndex";
import type { CatalogProduct, CatalogSection } from "@/app/lib/catalogPages";

const IMAGE = "https://res.cloudinary.com/demo/image/upload/v1/pr.jpg";
const product = (id: string, title_th: string, over: Partial<CatalogProduct> = {}): CatalogProduct => ({
  id,
  image: "",
  title_th,
  title_en: "",
  title_zh: "",
  desc_th: "",
  desc_en: "",
  desc_zh: "",
  ...over,
});

// Seven products have "ohaus" in their title (catalog order: pr, ek, ex, sc, o1, o2, o3)
// and one has it only in the text of its pages (dls): eight in all.
const SECTIONS: CatalogSection[] = [
  {
    id: 1,
    path: "/products/1-balances",
    name_th: "เครื่องชั่ง",
    name_en: "Balances",
    name_zh: "天平",
    products: [
      product("pr", "OHAUS PR Series", { image: IMAGE, title_en: "OHAUS PR Series Balance", title_zh: "奥豪斯 PR 天平" }),
      product("ek", "OHAUS EK-i Series"),
      product("ex", "OHAUS Explorer"),
      product("sc", "OHAUS Scout"),
      product("ad", "A&D EK Series"),
    ],
  },
  {
    id: 2,
    path: "/products/2-torque",
    name_th: "เครื่องวัดแรงบิด",
    name_en: "Torque Testers",
    name_zh: "扭矩测试仪",
    products: [
      product("o1", "OHAUS Torque One"),
      product("o2", "OHAUS Torque Two"),
      product("o3", "OHAUS Torque Three"),
      product("dls", "DLS-07 Torque Gauge"),
    ],
  },
];
const makeIndex = (over: Partial<CatalogIndex> = {}): CatalogIndex => ({
  sections: SECTIONS,
  contentIdByProduct: { pr: "c-pr", dls: "c-dls" },
  texts: { dls: "works with ohaus indicators" },
  ...over,
});

// jsdom lays nothing out: where the box and the panel are is whatever `layout` says
// (px from the top of the visible page), and every page scroll is recorded.
const layout = { wrapperTop: 300, panelBottom: 400 };
const scrolled = vi.fn<(x: number, y: number) => void>();
const rect = (top: number, bottom: number) =>
  ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
/** The part of the page that can be seen, as a phone's keyboard makes it smaller than the window. */
const setViewport = (viewport: { offsetTop: number; height: number }) =>
  Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  layout.wrapperTop = 300;
  layout.panelBottom = 400;
  scrolled.mockReset();
  vi.spyOn(window, "scrollBy").mockImplementation(((x: number, y: number) => scrolled(x, y)) as typeof window.scrollBy);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    // the box that carries the form (its first child is the form) and the panel in it
    if (this.firstElementChild?.tagName === "FORM") return rect(layout.wrapperTop, layout.wrapperTop + 56);
    if (this.tagName === "DIV" && !this.hasAttribute("role") && this.parentElement?.firstElementChild?.tagName === "FORM") {
      return rect(layout.wrapperTop + 64, layout.panelBottom);
    }
    return rect(0, 0);
  });
  catalogIndex.load.mockReset();
  catalogIndex.set({ index: makeIndex(), loading: false });
  nav.router.push.mockClear();
  nav.state.onPush = () => {};
  nav.state.arrival = null;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "visualViewport");
  currentLang = "th";
});

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);
const box = () => screen.getByRole("searchbox") as HTMLInputElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
/** The person goes into the box (a click, a Tab): it has the focus and React hears it. */
const focusBox = () =>
  act(() => {
    box().focus();
  });
/** Go into the box, type the words and stop for the pause: the box searches. */
const search = (words: string) => {
  if (document.activeElement !== box()) focusBox();
  type(words);
  wait(SEARCH_DELAY_MS);
};
/** The box that carries the form, the status region and the list. */
const wrapper = () => screen.getByRole("search").parentElement as HTMLElement;
/** The list's panel, null while it is closed. */
const panel = () =>
  (Array.from(wrapper().children).find((el) => el.tagName === "DIV" && el.getAttribute("role") !== "status") as
    | HTMLElement
    | undefined) ?? null;
const status = () => screen.getByRole("status");
const links = () => screen.queryAllByRole("link") as HTMLAnchorElement[];
const hrefs = () => links().map((a) => a.getAttribute("href"));
/** A click on a link must not make jsdom try to navigate. */
const press = (el: HTMLElement) => {
  el.addEventListener("click", (event) => event.preventDefault());
  fireEvent.click(el);
};

describe("HomeSearch — nothing is asked before the box is used", () => {
  it("is the search form and nothing else at first: no list, an empty status region, no request", () => {
    render(<HomeSearch className="w-full" />);
    expect(screen.getByRole("search")).toHaveAttribute("action", "/products");
    expect(box()).toHaveAttribute("name", "q");
    expect(panel()).toBeNull();
    expect(links()).toEqual([]);
    expect(status()).toHaveTextContent("");
    expect(catalogIndex.load).not.toHaveBeenCalled();
    expect(nav.router.push).not.toHaveBeenCalled();
  });

  it("asks for the catalog when the box gets the focus, and not before", () => {
    render(<HomeSearch className="" />);
    expect(catalogIndex.load).not.toHaveBeenCalled();
    box().focus();
    expect(catalogIndex.load).toHaveBeenCalledTimes(1);
  });

  it("the focus alone opens no list when there are no words", () => {
    render(<HomeSearch className="" />);
    box().focus();
    expect(panel()).toBeNull();
  });

  it("asks again for every search, so a load that failed is tried again by the next one", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    const afterFirst = catalogIndex.load.mock.calls.length;
    search("ohaus pr");
    expect(catalogIndex.load.mock.calls.length).toBeGreaterThan(afterFirst);
  });

  it("goes to no other page while somebody types", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    type("ohaus pr");
    wait(SEARCH_DELAY_MS * 2);
    expect(nav.router.push).not.toHaveBeenCalled();
  });
});

describe("HomeSearch — the list", () => {
  it("opens after the half second of quiet, not before", () => {
    render(<HomeSearch className="" />);
    focusBox();
    type("ohaus");
    wait(SEARCH_DELAY_MS - 1);
    expect(panel()).toBeNull();
    wait(1);
    expect(panel()).not.toBeNull();
  });

  it("shows five products at most, each a link to its content page or the gateway", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    const items = within(panel()!).getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(hrefs().slice(0, 5)).toEqual([
      "/showcase/c-pr",
      "/showcase/product/ek",
      "/showcase/product/ex",
      "/showcase/product/sc",
      "/showcase/product/o1",
    ]);
    for (const item of items) expect(item.querySelectorAll("a")).toHaveLength(1);
  });

  it("a product found only in the text of its pages comes after the ones found by name", () => {
    const sections: CatalogSection[] = [
      {
        ...SECTIONS[0],
        products: [product("t", "Digital Scale"), product("n", "OHAUS Named")],
      },
    ];
    catalogIndex.set({ index: makeIndex({ sections, contentIdByProduct: {}, texts: { t: "ohaus indicator" } }), loading: false });
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(hrefs()).toEqual(["/showcase/product/n", "/showcase/product/t", "/products?q=ohaus"]);
  });

  it("under the list, one link to every result with the FULL count and the address of the search", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    const all = links();
    expect(all).toHaveLength(6);
    const seeAll = all[5];
    expect(seeAll).toHaveTextContent("ดูผลทั้งหมด 8 รายการ");
    expect(seeAll).toHaveAttribute("href", "/products?q=ohaus");
    expect(panel()!.lastElementChild).toBe(seeAll);
    expect(within(panel()!.querySelector("ul")!).queryByText(/ดูผลทั้งหมด/)).toBeNull();
  });

  it("writes the address the way a plain form would: a space is +, & # % are escaped", () => {
    catalogIndex.set({
      index: makeIndex({ sections: [{ ...SECTIONS[0], products: [product("x", "R&D #1 100% pure")] }], texts: {} }),
      loading: false,
    });
    render(<HomeSearch className="" />);
    search("r&d #1 100%");
    expect(hrefs()).toContain("/products?q=r%26d+%231+100%25");
  });

  it("one result is 'see all 1', and a new search replaces the list", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    search("dls");
    expect(hrefs()).toEqual(["/showcase/c-dls", "/products?q=dls"]);
    expect(links()[1]).toHaveTextContent("ดูผลทั้งหมด 1 รายการ");
  });

  it("each product link is at least 56px tall, and 'see all' at least 44px", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    const all = links();
    for (const a of all.slice(0, 5)) expect(classesOf(a)).toContain("min-h-14");
    expect(classesOf(all[5])).toContain("min-h-11");
  });

  it("the product links do not prefetch their pages (five pages for nothing on every pause); 'see all' leaves it alone", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/home/HomeSearch.tsx"), "utf8");
    expect(src.match(/prefetch=\{false\}/g)).toHaveLength(1);
    expect(src).not.toMatch(/prefetch=\{true\}/);
  });

  it("the title is ONE line: its line breaks are spaces and the rest is cut with an ellipsis", () => {
    catalogIndex.set({
      index: makeIndex({
        sections: [{ ...SECTIONS[0], products: [product("m", "OHAUS PR Series\nPrecision balance\r\n\r\n0.1 g")] }],
        texts: {},
      }),
      loading: false,
    });
    render(<HomeSearch className="" />);
    search("ohaus");
    const title = within(links()[0]).getByText("OHAUS PR Series Precision balance 0.1 g");
    expect(title.textContent).toBe("OHAUS PR Series Precision balance 0.1 g");
    expect(title.textContent).not.toMatch(/[\r\n]/);
    expect(classesOf(title)).toContain("truncate");
  });

  it("under the title is the name of its category, small and quiet", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    const [pr, , , , o1] = links();
    const balances = within(pr).getByText("เครื่องชั่ง");
    expect(classesOf(balances)).toEqual(expect.arrayContaining(["text-sm", "text-[var(--brand-text-soft)]", "truncate"]));
    expect(within(o1).getByText("เครื่องวัดแรงบิด")).toBeInTheDocument();
  });

  it("the picture is a 48px box with a trimmed, decorative image; a product with none has an empty box", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    const [pr, ek] = links();
    const img = pr.querySelector("img")!;
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("sizes")).toBe("48px");
    expect(img.getAttribute("src")).toContain("/e_trim/");
    expect(classesOf(img)).toContain("object-contain");
    expect(classesOf(img.parentElement)).toEqual(expect.arrayContaining(["relative", "h-12", "w-12", "shrink-0"]));
    expect(ek.querySelector("img")).toBeNull();
  });

  it("is white, rounded and bordered, drawn over the page under the box, and made of the colour variables", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(classesOf(panel())).toEqual(
      expect.arrayContaining([
        "absolute",
        "left-0",
        "right-0",
        "top-full",
        "z-20",
        "mt-2",
        "overflow-hidden",
        "rounded-[14px]",
        "border",
        "border-[var(--brand-line)]",
        "bg-white",
      ])
    );
    expect(classesOf(wrapper())).toContain("relative");
    expect(classesOf(links()[5])).toContain("text-[var(--brand-orange-text)]");
    // thin lines between the rows
    for (const item of within(panel()!).getAllByRole("listitem")) {
      expect(classesOf(item)).toEqual(expect.arrayContaining(["border-t", "border-[var(--brand-line)]", "first:border-t-0"]));
    }
  });

  it("the box keeps the classes it is given, and the form fills it", () => {
    render(<HomeSearch className="w-full max-w-[560px]" />);
    expect(classesOf(wrapper())).toEqual(expect.arrayContaining(["relative", "w-full", "max-w-[560px]"]));
    expect(classesOf(screen.getByRole("search"))).toContain("w-full");
  });
});

describe("HomeSearch — only a person who is in the box gets the list", () => {
  // A browser can put old words back into the box on a reload or on Back (Firefox
  // does): the box then searches by itself half a second after the mount, and
  // nobody is there.
  it("words in the box with no focus in it: nothing is requested, no list opens, the page does not scroll", () => {
    layout.wrapperTop = 600;
    layout.panelBottom = window.innerHeight + 500;
    render(<HomeSearch className="" />);
    type("ohaus");
    wait(SEARCH_DELAY_MS * 2);
    expect(catalogIndex.load).not.toHaveBeenCalled();
    expect(panel()).toBeNull();
    expect(status()).toHaveTextContent("");
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("the focus coming to the box later asks for the catalog and opens the list with those words", () => {
    render(<HomeSearch className="" />);
    type("ohaus");
    wait(SEARCH_DELAY_MS);
    expect(panel()).toBeNull();
    focusBox();
    expect(catalogIndex.load).toHaveBeenCalledTimes(1);
    expect(panel()).not.toBeNull();
    expect(links()).toHaveLength(6);
    expect(links()[5]).toHaveAttribute("href", "/products?q=ohaus");
  });

  it("somebody types and goes elsewhere within the half second: no list, no new request, no scroll", () => {
    layout.wrapperTop = 600;
    layout.panelBottom = window.innerHeight + 500;
    render(<HomeSearch className="" />);
    focusBox();
    expect(catalogIndex.load).toHaveBeenCalledTimes(1); // the focus's own
    type("ohaus");
    act(() => box().blur());
    wait(SEARCH_DELAY_MS);
    expect(panel()).toBeNull();
    expect(catalogIndex.load).toHaveBeenCalledTimes(1);
    expect(scrolled).not.toHaveBeenCalled();
    // coming back brings the list of what was typed
    focusBox();
    expect(panel()).not.toBeNull();
  });

  it("the focus on the button of the box counts as being in it", () => {
    render(<HomeSearch className="" />);
    focusBox();
    type("ohaus");
    act(() => screen.getByRole("button", { name: "ค้นหา" }).focus());
    wait(SEARCH_DELAY_MS);
    expect(panel()).not.toBeNull();
  });

  describe("words typed before React had started (real hydration)", () => {
    /** The server's HTML in a page, a person who types (and maybe has the focus), and then React hydrating it. */
    function hydrateWith(typed: string, focused: boolean) {
      const container = document.createElement("div");
      container.innerHTML = renderToString(<HomeSearch className="w-full" />);
      document.body.appendChild(container);
      const input = container.querySelector("input")!;
      input.value = typed;
      if (focused) input.focus();
      let root: Root | undefined;
      act(() => {
        root = hydrateRoot(container, <HomeSearch className="w-full" />);
      });
      return {
        input,
        cleanUp: () => {
          act(() => root?.unmount());
          container.remove();
        },
      };
    }

    it("with the focus in the box (React heard no focus event): searched, requested and listed once the page is alive", () => {
      const { input, cleanUp } = hydrateWith("dls07", true);
      try {
        expect(document.activeElement).toBe(input);
        expect(catalogIndex.load).not.toHaveBeenCalled(); // no focus event was heard
        wait(SEARCH_DELAY_MS - 1);
        expect(panel()).toBeNull();
        wait(1);
        expect(catalogIndex.load).toHaveBeenCalled();
        expect(panel()).not.toBeNull();
        expect(hrefs()).toEqual(["/showcase/c-dls", "/products?q=dls07"]);
        expect(input).toHaveValue("dls07");
      } finally {
        cleanUp();
      }
    });

    it("with no focus in the box: nothing is requested, nothing opens, nothing scrolls; the focus then does both", () => {
      layout.wrapperTop = 600;
      layout.panelBottom = window.innerHeight + 500;
      const { input, cleanUp } = hydrateWith("dls07", false);
      try {
        wait(SEARCH_DELAY_MS * 2);
        expect(catalogIndex.load).not.toHaveBeenCalled();
        expect(panel()).toBeNull();
        expect(scrolled).not.toHaveBeenCalled();
        expect(input).toHaveValue("dls07");

        act(() => input.focus());
        expect(catalogIndex.load).toHaveBeenCalledTimes(1);
        expect(panel()).not.toBeNull();
        expect(hrefs()).toEqual(["/showcase/c-dls", "/products?q=dls07"]);
      } finally {
        cleanUp();
      }
    });
  });
});

// Opened near the bottom of the window (or above a phone's keyboard) the panel
// would be out of sight and nothing would seem to happen. The page is scrolled by
// the hidden part — but never so far that the box goes under the fixed bar.
describe("HomeSearch — the list is not left below the edge of the screen", () => {
  const BAR = 112; // the fixed bar and a little air
  const AIR = 16;
  const bottomEdge = () => window.innerHeight;

  it("a panel that ends below the edge: the page scrolls by exactly the hidden part (and a little air)", () => {
    layout.wrapperTop = 600;
    layout.panelBottom = bottomEdge() + 40;
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled).toHaveBeenCalledWith(0, 40 + AIR); // no third argument: the page's own smooth scrolling decides
  });

  it("not enough room above the box: only as far as the box may go", () => {
    layout.wrapperTop = BAR + 88;
    layout.panelBottom = bottomEdge() + 400;
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled).toHaveBeenCalledWith(0, 88);
  });

  it("a panel that is in sight: no scroll, even right at the edge", () => {
    layout.panelBottom = bottomEdge() - 200;
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).not.toHaveBeenCalled();
    cleanup();

    layout.panelBottom = bottomEdge() - AIR; // the air is just there
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("a box that is at the top already (under the bar's reach): no scroll", () => {
    layout.panelBottom = bottomEdge() + 300;
    layout.wrapperTop = BAR;
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).not.toHaveBeenCalled();
    cleanup();

    layout.wrapperTop = 40;
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("with a visual viewport smaller than the window (a keyboard) it is counted from the viewport", () => {
    setViewport({ offsetTop: 0, height: 400 });
    layout.wrapperTop = 450;
    layout.panelBottom = 500; // in sight of the window, below the keyboard's edge
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled).toHaveBeenCalledWith(0, 500 + AIR - 400);
  });

  it("the viewport's own top counts too: room above the box is measured from it, so is the bottom", () => {
    setViewport({ offsetTop: 50, height: 400 }); // sees 50 … 450
    layout.wrapperTop = 300;
    layout.panelBottom = 500;
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).toHaveBeenLastCalledWith(0, 500 + AIR - 450); // 66, and there is room (138)
    cleanup();
    scrolled.mockReset();

    layout.wrapperTop = 200; // room: 200 - (50 + 112) = 38
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled).toHaveBeenCalledWith(0, 38);
  });

  it("the 'searching…' line that grows into the list is measured again", () => {
    catalogIndex.set({ index: null, loading: true });
    layout.wrapperTop = 600;
    layout.panelBottom = 650; // one line: in sight
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).not.toHaveBeenCalled();

    layout.panelBottom = bottomEdge() + 100; // the list is taller
    act(() => catalogIndex.set({ index: makeIndex(), loading: false }));
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled).toHaveBeenCalledWith(0, 100 + AIR);
  });

  it("new words are measured again too, and an unchanged panel is not scrolled twice", () => {
    layout.wrapperTop = 600;
    layout.panelBottom = 650;
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(scrolled).not.toHaveBeenCalled();

    layout.panelBottom = bottomEdge() + 20;
    search("dls");
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled).toHaveBeenCalledWith(0, 20 + AIR);
    wait(SEARCH_DELAY_MS * 4);
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it("a closed panel is never measured: no scroll for the focus alone, or after Escape", () => {
    layout.wrapperTop = 600;
    layout.panelBottom = bottomEdge() + 500;
    render(<HomeSearch className="" />);
    focusBox();
    expect(scrolled).not.toHaveBeenCalled();
    search("ohaus");
    expect(scrolled).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(box(), { key: "Escape" });
    wait(SEARCH_DELAY_MS * 2);
    expect(scrolled).toHaveBeenCalledTimes(1);
  });
});

describe("HomeSearch — the reader's language", () => {
  it("Thai", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    const [pr] = links();
    expect(pr).toHaveTextContent("OHAUS PR Series");
    expect(pr).toHaveTextContent("เครื่องชั่ง");
    expect(links()[5]).toHaveTextContent("ดูผลทั้งหมด 8 รายการ");
    expect(status()).toHaveTextContent("พบ 8 รายการ");
  });

  it("English", () => {
    currentLang = "en";
    render(<HomeSearch className="" />);
    search("ohaus");
    const [pr, ek] = links();
    expect(pr).toHaveTextContent("OHAUS PR Series Balance");
    expect(pr).toHaveTextContent("Balances");
    // no English title: the Thai one, as everywhere on the site
    expect(ek).toHaveTextContent("OHAUS EK-i Series");
    expect(links()[5]).toHaveTextContent("See all 8 results");
    expect(status()).toHaveTextContent("8 found");
    expect(screen.getByRole("button", { name: "Search" })).toBeInTheDocument();
  });

  it("Chinese", () => {
    currentLang = "zh";
    render(<HomeSearch className="" />);
    search("ohaus");
    const [pr] = links();
    expect(pr).toHaveTextContent("奥豪斯 PR 天平");
    expect(pr).toHaveTextContent("天平");
    expect(links()[5]).toHaveTextContent("查看全部 8 条结果");
    expect(status()).toHaveTextContent("找到 8 款");
  });
});

describe("HomeSearch — while the catalog is on its way, when nothing is found, when it could not be loaded", () => {
  it("one line 'searching…' while the copy is coming, then the list when it is there", () => {
    catalogIndex.set({ index: null, loading: true });
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(within(panel()!).getByText("กำลังค้นหา…")).toBeInTheDocument();
    expect(links()).toEqual([]);
    expect(panel()!.querySelector("ul")).toBeNull();
    expect(status()).toHaveTextContent("กำลังค้นหา…");

    act(() => catalogIndex.set({ index: makeIndex(), loading: false }));
    expect(within(panel()!).queryByText("กำลังค้นหา…")).toBeNull();
    expect(links()).toHaveLength(6);
    expect(status()).toHaveTextContent("พบ 8 รายการ");
  });

  it("'searching…' is said in each language", () => {
    catalogIndex.set({ index: null, loading: true });
    currentLang = "en";
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(within(panel()!).getByText("Searching…")).toBeInTheDocument();
    cleanup();

    currentLang = "zh";
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(within(panel()!).getByText("正在搜索…")).toBeInTheDocument();
  });

  it("nothing found: says so with the words, gives the hint, and has no 'see all' link", () => {
    render(<HomeSearch className="" />);
    search("zzzzz");
    const p = panel()!;
    expect(p).toHaveTextContent("ไม่พบสินค้าที่ตรงกับ “zzzzz”");
    expect(p).toHaveTextContent("ลองใช้คำที่สั้นลง");
    expect(links()).toEqual([]);
    expect(p.querySelector("ul")).toBeNull();
    expect(status()).toHaveTextContent("ไม่พบสินค้าที่ตรงกับ “zzzzz”");
  });

  it("the words of a search that finds nothing are shown as TEXT: no markup, no replacement pattern", () => {
    render(<HomeSearch className="" />);
    search("<b>x</b> $& $1");
    const p = panel()!;
    expect(p.querySelector("b")).toBeNull();
    expect(p.textContent).toContain("“<b>x</b> $& $1”");
    expect(status().textContent).toContain("<b>x</b> $& $1");
  });

  it("words with no letter or digit in them find nothing", () => {
    render(<HomeSearch className="" />);
    search("--");
    expect(panel()).toHaveTextContent("ไม่พบสินค้าที่ตรงกับ “--”");
    expect(links()).toEqual([]);
  });

  it("the catalog could not be loaded: only a link to the results page, which can still search", () => {
    catalogIndex.set({ index: null, loading: false });
    render(<HomeSearch className="" />);
    search("ohaus pr");
    expect(links()).toHaveLength(1);
    expect(links()[0]).toHaveAttribute("href", "/products?q=ohaus+pr");
    expect(links()[0]).toHaveTextContent("ผลการค้นหา “ohaus pr”");
    expect(panel()!.querySelector("ul")).toBeNull();
    expect(panel()).not.toHaveTextContent("ไม่พบ");
  });
});

describe("HomeSearch — the status region", () => {
  it("is empty while the list is closed and the ONLY live region of the box", () => {
    render(<HomeSearch className="" />);
    expect(status()).toHaveTextContent("");
    expect(classesOf(status())).toContain("sr-only");
    search("ohaus");
    expect(wrapper().querySelectorAll("[role='status'], [aria-live], [role='alert']")).toHaveLength(1);
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(status()).toHaveTextContent("");
  });
});

describe("HomeSearch — closing and opening the list", () => {
  it("Escape closes it, keeps the words, and stops the browser from emptying the box", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(fireEvent.keyDown(box(), { key: "Escape" })).toBe(false); // preventDefault was called
    expect(panel()).toBeNull();
    expect(box()).toHaveValue("ohaus");
  });

  it("a second Escape is the browser's own: nothing is prevented when the list is closed", () => {
    render(<HomeSearch className="" />);
    expect(fireEvent.keyDown(box(), { key: "Escape" })).toBe(true);
    search("ohaus");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(fireEvent.keyDown(box(), { key: "Escape" })).toBe(true);
  });

  it("Escape on a link closes the list and puts the focus back in the box", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    links()[1].focus();
    expect(fireEvent.keyDown(links()[1], { key: "Escape" })).toBe(false);
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it("a press outside closes it; a press in the box or on the list does not", () => {
    render(
      <>
        <p>elsewhere</p>
        <HomeSearch className="" />
      </>
    );
    search("ohaus");
    fireEvent.pointerDown(box());
    fireEvent.pointerDown(links()[0]);
    expect(panel()).not.toBeNull();
    fireEvent.pointerDown(screen.getByText("elsewhere"));
    expect(panel()).toBeNull();
    expect(box()).toHaveValue("ohaus");
  });

  it("listens to the document only while the list is open", () => {
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    const names = (spy: typeof added) => spy.mock.calls.map((call) => call[0]);
    render(<HomeSearch className="" />);
    expect(names(added)).not.toContain("pointerdown");
    search("ohaus");
    expect(names(added)).toContain("pointerdown");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(names(removed)).toContain("pointerdown");
  });

  it("the focus going to something OUTSIDE closes it", () => {
    render(
      <>
        <button type="button">outside</button>
        <HomeSearch className="" />
      </>
    );
    search("ohaus");
    fireEvent.blur(box(), { relatedTarget: screen.getByRole("button", { name: "outside" }) });
    expect(panel()).toBeNull();
  });

  it("the focus going nowhere (Safari: a press on a link focuses nothing) keeps it, so the link can be pressed", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    fireEvent.blur(box(), { relatedTarget: null });
    expect(panel()).not.toBeNull();
    expect(links()).toHaveLength(6);
  });

  it("the focus going to a link of the list, or to the button, keeps it", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    fireEvent.blur(box(), { relatedTarget: links()[0] });
    expect(panel()).not.toBeNull();
    fireEvent.blur(box(), { relatedTarget: screen.getByRole("button", { name: "ค้นหา" }) });
    expect(panel()).not.toBeNull();
    fireEvent.blur(links()[0], { relatedTarget: links()[1] });
    expect(panel()).not.toBeNull();
  });

  it("the focus leaving a link to something outside closes it", () => {
    render(
      <>
        <button type="button">outside</button>
        <HomeSearch className="" />
      </>
    );
    search("ohaus");
    fireEvent.blur(links()[5], { relatedTarget: screen.getByRole("button", { name: "outside" }) });
    expect(panel()).toBeNull();
  });

  it("the focus coming back to the box opens it again, when there are words", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(panel()).toBeNull();
    fireEvent.focus(box());
    expect(panel()).not.toBeNull();
    expect(links()).toHaveLength(6);
  });

  it("a click on the box opens it again too (the focus is there already)", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    fireEvent.keyDown(box(), { key: "Escape" });
    fireEvent.click(box());
    expect(panel()).not.toBeNull();
  });

  it("a click that is not on the box does not open it", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    fireEvent.keyDown(box(), { key: "Escape" });
    fireEvent.click(wrapper());
    expect(panel()).toBeNull();
  });

  it("new words open it again after it was closed", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    fireEvent.keyDown(box(), { key: "Escape" });
    search("ohaus pr");
    expect(panel()).not.toBeNull();
    expect(hrefs()[0]).toBe("/showcase/c-pr");
  });

  it("a press on a link closes it", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    press(links()[0]);
    expect(panel()).toBeNull();
  });

  it("a press on 'see all' closes it too", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    press(links()[5]);
    expect(panel()).toBeNull();
  });

  it("an emptied box closes it", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(panel()).not.toBeNull();
    search("");
    expect(panel()).toBeNull();
    expect(status()).toHaveTextContent("");
    // and the focus does not bring back the list of words that are gone
    fireEvent.focus(box());
    expect(panel()).toBeNull();
  });
});

describe("HomeSearch — the arrow keys", () => {
  it("ArrowDown goes from the box to the first link, and on down the links, stopping at the last", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    const all = links();
    expect(fireEvent.keyDown(box(), { key: "ArrowDown" })).toBe(false); // the page does not scroll
    expect(document.activeElement).toBe(all[0]);
    for (let i = 1; i < all.length; i++) {
      expect(fireEvent.keyDown(all[i - 1], { key: "ArrowDown" })).toBe(false);
      expect(document.activeElement).toBe(all[i]);
    }
    expect(fireEvent.keyDown(all[all.length - 1], { key: "ArrowDown" })).toBe(false);
    expect(document.activeElement).toBe(all[all.length - 1]);
    expect(panel()).not.toBeNull();
  });

  it("ArrowUp goes back up the links, and from the first one to the box", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    const all = links();
    all[2].focus();
    expect(fireEvent.keyDown(all[2], { key: "ArrowUp" })).toBe(false);
    expect(document.activeElement).toBe(all[1]);
    fireEvent.keyDown(all[1], { key: "ArrowUp" });
    expect(document.activeElement).toBe(all[0]);
    expect(fireEvent.keyDown(all[0], { key: "ArrowUp" })).toBe(false);
    expect(document.activeElement).toBe(box());
    expect(panel()).not.toBeNull();
  });

  it("leaves the keys alone when the list is closed, for ArrowUp in the box, with a modifier, and on the button", () => {
    render(<HomeSearch className="" />);
    expect(fireEvent.keyDown(box(), { key: "ArrowDown" })).toBe(true);
    search("ohaus");
    expect(fireEvent.keyDown(box(), { key: "ArrowUp" })).toBe(true);
    expect(fireEvent.keyDown(box(), { key: "ArrowDown", shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(box(), { key: "ArrowDown", altKey: true })).toBe(true);
    expect(fireEvent.keyDown(screen.getByRole("button", { name: "ค้นหา" }), { key: "ArrowDown" })).toBe(true);
    expect(document.activeElement).not.toBe(links()[0]);
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(fireEvent.keyDown(box(), { key: "ArrowDown" })).toBe(true);
  });

  it("a keyboard that is composing a word keeps its arrow keys and its Escape", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    expect(fireEvent.keyDown(box(), { key: "ArrowDown", isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(box(), { key: "Escape", isComposing: true })).toBe(true);
    expect(panel()).not.toBeNull();
  });

  it("the links stay ordinary links: real hrefs, in the Tab order, in a plain list (no listbox, no options)", () => {
    const { container } = render(<HomeSearch className="" />);
    search("ohaus");
    for (const a of links()) {
      expect(a.getAttribute("href")).toMatch(/^\//);
      expect(a.getAttribute("tabindex")).toBeNull();
      expect(a.getAttribute("role")).toBeNull();
    }
    expect(panel()!.querySelector("ul")).not.toBeNull();
    expect(container.querySelector("[role='listbox'], [role='option'], [role='combobox'], [aria-activedescendant]")).toBeNull();
  });
});

describe("HomeSearch — Enter and the button", () => {
  it("go to all the results: the router gets the address of the search, and the list closes", () => {
    render(<HomeSearch className="" />);
    search("ohaus pr");
    fireEvent.submit(screen.getByRole("search"));
    expect(nav.router.push).toHaveBeenCalledTimes(1);
    expect(nav.router.push).toHaveBeenCalledWith("/products?q=ohaus+pr");
    expect(panel()).toBeNull();
  });

  it("the button does the same, with words that are still waiting for their pause", () => {
    render(<HomeSearch className="" />);
    type("  dls07 ");
    fireEvent.click(screen.getByRole("button", { name: "ค้นหา" }));
    expect(nav.router.push).toHaveBeenCalledWith("/products?q=dls07");
  });

  it("goes also with the very words that were searched already, every time", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    fireEvent.submit(screen.getByRole("search"));
    fireEvent.submit(screen.getByRole("search"));
    expect(nav.router.push).toHaveBeenCalledTimes(2);
    expect(nav.router.push).toHaveBeenNthCalledWith(1, "/products?q=ohaus");
    expect(nav.router.push).toHaveBeenNthCalledWith(2, "/products?q=ohaus");
  });

  it("remembers the words of the submit: the box, pressed again, lists THOSE words and not the ones searched before", () => {
    render(<HomeSearch className="" />);
    search("dls");
    expect(hrefs()).toEqual(["/showcase/c-dls", "/products?q=dls"]);
    type("ohaus"); // typed, and Enter at once: no pause was waited for
    fireEvent.submit(screen.getByRole("search"));
    expect(nav.router.push).toHaveBeenCalledWith("/products?q=ohaus");
    expect(panel()).toBeNull(); // still closed by the submit
    expect(document.activeElement).not.toBe(box()); // the form blurs the box

    fireEvent.click(box());
    expect(panel()).not.toBeNull();
    expect(links()).toHaveLength(6);
    expect(links()[5]).toHaveAttribute("href", "/products?q=ohaus");
    expect(links()[5]).toHaveTextContent("ดูผลทั้งหมด 8 รายการ");

    // the focus does the same
    fireEvent.keyDown(box(), { key: "Escape" });
    fireEvent.focus(box());
    expect(links()[5]).toHaveAttribute("href", "/products?q=ohaus");
  });

  it("an empty box submitted leaves nothing to open", () => {
    render(<HomeSearch className="" />);
    search("ohaus");
    type("");
    fireEvent.submit(screen.getByRole("search"));
    fireEvent.click(box());
    expect(nav.router.push).toHaveBeenCalledWith("/products");
    expect(panel()).toBeNull();
  });

  it("an empty box goes to /products", () => {
    render(<HomeSearch className="" />);
    fireEvent.submit(screen.getByRole("search"));
    expect(nav.router.push).toHaveBeenCalledWith("/products");
  });

  it("closes the list even when nothing was found", () => {
    render(<HomeSearch className="" />);
    search("zzzzz");
    expect(panel()).not.toBeNull();
    fireEvent.submit(screen.getByRole("search"));
    expect(panel()).toBeNull();
    expect(nav.router.push).toHaveBeenCalledWith("/products?q=zzzzz");
  });

  it("the router is called inside a transition: the button says it is searching until the page has arrived, and stays pressable", async () => {
    let arrive!: () => void;
    nav.state.arrival = new Promise<void>((resolve) => {
      arrive = resolve;
    });

    function Arrives({ address }: { address: string }) {
      use(nav.state.arrival!);
      return <p>arrived at {address}</p>;
    }
    function Navigation() {
      const [target, setTarget] = useState<string | null>(null);
      useEffect(() => {
        nav.state.onPush = (href) => setTarget(href);
        return () => {
          nav.state.onPush = () => {};
        };
      }, []);
      return (
        <>
          <HomeSearch className="" />
          <Suspense fallback={<p>route loading</p>}>{target !== null && <Arrives address={target} />}</Suspense>
        </>
      );
    }

    render(<Navigation />);
    expect(screen.getByRole("button", { name: "ค้นหา" })).not.toHaveAttribute("aria-busy");
    search("ohaus");
    // the page suspends while it is on its way, so the act is awaited
    await act(async () => {
      fireEvent.submit(screen.getByRole("search"));
    });

    const busy = screen.getByRole("button", { name: "กำลังค้นหา…" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).not.toBeDisabled();
    expect(screen.queryByText("route loading")).toBeNull(); // the page stays as it is, not a fallback

    await act(async () => {
      arrive();
    });
    expect(screen.getByText("arrived at /products?q=ohaus")).toBeInTheDocument();
    const idle = screen.getByRole("button", { name: "ค้นหา" });
    expect(idle).not.toHaveAttribute("aria-busy");
  });
});

describe("HomeSearch — how it is built", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/home/HomeSearch.tsx"), "utf8");

  it("the server HTML is the form only: no list, no product, nothing of the catalog", () => {
    catalogIndex.set({ index: makeIndex(), loading: false });
    const html = renderToString(<HomeSearch className="w-full" />);
    expect(html).toContain('role="search"');
    expect(html).toContain('action="/products"');
    expect(html).not.toContain("/showcase");
    expect(html).not.toMatch(/OHAUS|Balances|เครื่องชั่ง/);
    expect(html).toMatch(/<div role="status" class="sr-only"><\/div>/);
  });

  it("takes its colours from the variables, never hex codes; never สินค้าขายดี or the LINE ID", () => {
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toContain("สินค้าขายดี");
    expect(src).not.toMatch(/598bhfvv/);
    expect(src).not.toMatch(/section-wrapper/);
    expect(src).toContain("var(--brand-");
  });

  it("is a client component that reads no session and no search params, and uses a transition for the navigation", () => {
    expect(src).toMatch(/^"use client";/);
    expect(src).not.toMatch(/useSearchParams|AuthContext|cookies\(|headers\(/);
    expect(src).toMatch(/useTransition/);
    expect(src).toMatch(/startTransition/);
  });

  it("scrolls with scrollBy and no behavior (the page's own smooth scrolling and the person's settings decide), and names the bar's room", () => {
    expect(src).toMatch(/window\.scrollBy\(0, \w+\)/);
    expect(src).not.toMatch(/behavior\s*:/); // no options object: scrollBy(0, by) only
    expect(src).toMatch(/visualViewport/);
    expect(src).toMatch(/const [A-Z_]+ = 112;/);
  });

  it("opens only when the focus is inside the box (document.activeElement)", () => {
    expect(src).toMatch(/activeElement/);
  });

  it("puts the query in as text: a function replacer, never dangerouslySetInnerHTML", () => {
    expect(src).not.toMatch(/dangerouslySetInnerHTML/);
    expect(src).toMatch(/\.replace\("\{q\}", \(\) => query\)/);
  });
});
