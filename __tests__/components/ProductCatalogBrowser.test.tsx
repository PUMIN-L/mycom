/**
 * /products with a search (app/components/ProductCatalogBrowser.tsx). The page
 * stays ISR and reads no searchParams, so the whole catalog is in its HTML for
 * crawlers; the browser reads ?q= in a tiny child inside its own Suspense and
 * shows the results at once.
 *
 * While somebody types in the box, the address follows (history.pushState the
 * first time, replaceState after) and Next's router hands it to useSearchParams;
 * the results are drawn from the products the page holds, with no request.
 *
 * The one request there is — the text of the product pages, for the words that
 * are not in a name — is made by useCatalogIndex (its own tests are in
 * __tests__/hooks). Here that hook is a stand-in the tests drive, so what is
 * checked is WHEN the page asks for it and what it does with the answer.
 */
import { render, screen, cleanup, within, fireEvent, act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import type { ReactElement } from "react";
import fs from "fs";
import path from "path";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import type { NextRouter } from "next/router";

// The address, as Next's router shows it to useSearchParams: it follows
// window.history (pushState, replaceState, Back), and tells whoever listens.
const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    router: {
      push: vi.fn(),
      replace: vi.fn(),
      prefetch: vi.fn(() => Promise.resolve()),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify() {
      for (const listener of Array.from(listeners)) listener();
    },
  };
});
vi.mock("next/navigation", async () => {
  const React = await import("react");
  const read = () => window.location.search;
  return {
    useRouter: () => nav.router,
    usePathname: () => "/products",
    useSearchParams: () => {
      const search = React.useSyncExternalStore(nav.subscribe, read, read);
      return React.useMemo(() => new URLSearchParams(search), [search]);
    },
  };
});
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));

// What useCatalogIndex answers: the copy (null until it arrives), whether a request
// is running, and a load() the tests count.
const catalogIndex = vi.hoisted(() => {
  type Snapshot = { index: { texts: Record<string, string>; sections: unknown[]; contentIdByProduct: Record<string, string> } | null; loading: boolean };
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

import ProductCatalogBrowser from "@/app/components/ProductCatalogBrowser";
import { SEARCH_DELAY_MS } from "@/app/lib/catalogSearch";
import type { CatalogSection } from "@/app/lib/catalogPages";

// The real history methods, before any test spies on them.
const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

/** Open the page the way a visitor arrives: "q=dls07" for /products?q=dls07, "" for /products. */
const openAt = (queryString: string) => realReplace(null, "", queryString ? `/products?${queryString}` : "/products");
/** The address changes without the box (Back, a link): the router tells the page. */
const go = (queryString: string) =>
  act(() => {
    realPush(null, "", queryString ? `/products?${queryString}` : "/products");
    nav.notify();
  });
const address = () => window.location.pathname + window.location.search;

beforeEach(() => {
  openAt("");
  catalogIndex.load.mockReset();
  catalogIndex.set({ index: null, loading: false });
});
afterEach(cleanup);

const sections: CatalogSection[] = [
  {
    id: 1,
    path: "/products/1-balances",
    name_th: "เครื่องชั่ง",
    name_en: "Balances",
    name_zh: "",
    products: [
      { id: "pr", image: "", title_th: "OHAUS PR Series", title_en: "", title_zh: "", desc_th: "", desc_en: "", desc_zh: "" },
      { id: "ek", image: "", title_th: "A&D EK-i Series", title_en: "", title_zh: "", desc_th: "", desc_en: "", desc_zh: "" },
    ],
  },
  {
    id: 2,
    path: "/products/2-torque",
    name_th: "เครื่องวัดแรงบิด",
    name_en: "Torque Testers",
    name_zh: "",
    products: [
      { id: "dls", image: "", title_th: "DLS-07 Torque Gauge", title_en: "", title_zh: "", desc_th: "", desc_en: "", desc_zh: "" },
    ],
  },
];

const view = () => <ProductCatalogBrowser sections={sections} contentIdByProduct={{ dls: "c-dls" }} />;
// The pages-router context is what next/link and next/form find in a test; it is
// also where a real navigation would show up (router.push / router.replace).
const routerValue = {
  ...nav.router,
  pathname: "/products",
  asPath: "/products",
  query: {},
  basePath: "",
} as unknown as NextRouter;
const withRouter = (ui: ReactElement) => <RouterContext.Provider value={routerValue}>{ui}</RouterContext.Provider>;
const h1 = () => screen.getByRole("heading", { level: 1 });
const productLinks = () =>
  Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href^='/showcase/']")).map((a) => a.getAttribute("href"));

describe("ProductCatalogBrowser — no query", () => {
  it("is the whole catalog, as /products always was, with the search form in its header", () => {
    const { container } = render(view());
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["เครื่องชั่ง", "เครื่องวัดแรงบิด"]);
    expect(productLinks()).toEqual(["/showcase/product/pr", "/showcase/product/ek", "/showcase/c-dls"]);
    expect(screen.getByRole("search")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("");
    // The query reader draws nothing of its own.
    expect(container.firstElementChild!.tagName).toBe("DIV");
  });

  it("a blank ?q= is no query", () => {
    openAt("q=");
    render(view());
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    openAt("q=%20%20%20");
    cleanup();
    render(view());
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
  });

  it("another parameter is no query either", () => {
    openAt("utm_source=line&page=2");
    render(view());
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
  });
});

describe("ProductCatalogBrowser — a query", () => {
  it("shows the results at once, on the first render, with no flash of the full list", () => {
    openAt("q=dls07");
    render(view());
    // render() has flushed the layout effect: the very first thing on screen is the results.
    expect(h1()).toHaveTextContent("ผลการค้นหา “dls07”");
    expect(productLinks()).toEqual(["/showcase/c-dls"]);
    expect(screen.queryByText("OHAUS PR Series")).toBeNull();
  });

  it("says how many it found, and links back to every product", () => {
    openAt("q=series");
    render(view());
    expect(screen.getByText("พบ 2 รายการ")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ดูสินค้าทั้งหมด" })).toHaveAttribute("href", "/products");
    expect(productLinks()).toEqual(["/showcase/product/pr", "/showcase/product/ek"]);
  });

  it("cleans the query before it uses it: spaces, width forms", () => {
    openAt("q=%20%20ＯＨＡＵＳ%20%20pr%20");
    render(view());
    expect(h1()).toHaveTextContent("ผลการค้นหา “OHAUS pr”");
    expect(productLinks()).toEqual(["/showcase/product/pr"]);
  });

  it("puts the query into the form, so it can be changed", () => {
    openAt("q=torque");
    render(view());
    expect(screen.getByRole("searchbox")).toHaveValue("torque");
  });

  it("follows the address when it changes: a new search, and the way back to everything", () => {
    openAt("q=ohaus");
    render(view());
    expect(productLinks()).toEqual(["/showcase/product/pr"]);
    const box = screen.getByRole("searchbox");

    go("q=torque");
    expect(h1()).toHaveTextContent("ผลการค้นหา “torque”");
    expect(productLinks()).toEqual(["/showcase/c-dls"]);
    expect(screen.getByRole("searchbox")).toHaveValue("torque");

    go("");
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    expect(screen.getByRole("searchbox")).toHaveValue("");
    // all along it was the one box: the address does not make a new one
    expect(screen.getByRole("searchbox")).toBe(box);
  });

  it("has nothing found: says so, and still has the way out and the contact block", () => {
    openAt("q=zzzzz");
    render(view());
    expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “zzzzz”")).toBeInTheDocument();
    expect(screen.getByText(/ลองใช้คำที่สั้นลง/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ดูสินค้าทั้งหมด" })).toHaveAttribute("href", "/products");
    expect(screen.getByRole("link", { name: "ติดต่อเรา" })).toHaveAttribute("href", "/contact");
    expect(productLinks()).toEqual([]);
  });

  it("shows what was typed as text, whatever it is: markup and replacement patterns included", () => {
    openAt(`q=${encodeURIComponent("<b>x</b> $& $1 $$")}`);
    const { container } = render(view());
    expect(h1().textContent).toBe("ผลการค้นหา “<b>x</b> $& $1 $$”");
    expect(container.querySelector("h1 b")).toBeNull();
  });
});

// The visitor types; half a second after the last key the address and the results
// follow, with no request: every product is in the page already.
describe("ProductCatalogBrowser — searching while the person types", () => {
  const fetchMock = vi.fn();

  function followHistory() {
    const push = vi.spyOn(window.history, "pushState").mockImplementation((data, unused, url) => {
      realPush(data, unused, url);
      act(() => nav.notify());
    });
    const replace = vi.spyOn(window.history, "replaceState").mockImplementation((data, unused, url) => {
      realReplace(data, unused, url);
      act(() => nav.notify());
    });
    return { push, replace };
  }
  const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    nav.router.push.mockClear();
    nav.router.replace.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("changes the address with pushState the first time (so Back gives everything again), after the pause", () => {
    const history = followHistory();
    render(withRouter(view()));
    type(screen.getByRole("searchbox"), "ohaus");

    wait(SEARCH_DELAY_MS - 1);
    expect(history.push).not.toHaveBeenCalled();
    expect(address()).toBe("/products");

    wait(1);
    expect(history.push).toHaveBeenCalledTimes(1);
    expect(history.push).toHaveBeenCalledWith(null, "", "/products?q=ohaus");
    expect(history.replace).not.toHaveBeenCalled();
    expect(address()).toBe("/products?q=ohaus");
    // the results are drawn from what the page holds
    expect(h1()).toHaveTextContent("ผลการค้นหา “ohaus”");
    expect(productLinks()).toEqual(["/showcase/product/pr"]);
  });

  it("goes from one search to another with replaceState, so Back does not step through half-typed words", () => {
    const history = followHistory();
    render(withRouter(view()));
    const box = screen.getByRole("searchbox");
    type(box, "ohaus");
    wait(SEARCH_DELAY_MS);
    type(box, "ohaus pr");
    wait(SEARCH_DELAY_MS);
    type(box, "torque");
    wait(SEARCH_DELAY_MS);

    expect(history.push).toHaveBeenCalledTimes(1);
    expect(history.replace).toHaveBeenCalledTimes(2);
    expect(history.replace).toHaveBeenNthCalledWith(1, null, "", "/products?q=ohaus+pr");
    expect(history.replace).toHaveBeenNthCalledWith(2, null, "", "/products?q=torque");
    expect(address()).toBe("/products?q=torque");
    expect(productLinks()).toEqual(["/showcase/c-dls"]);
  });

  it("clearing the box goes to /products with replaceState, and shows everything", () => {
    const history = followHistory();
    render(withRouter(view()));
    const box = screen.getByRole("searchbox");
    type(box, "ohaus");
    wait(SEARCH_DELAY_MS);
    type(box, "");
    wait(SEARCH_DELAY_MS);

    expect(history.push).toHaveBeenCalledTimes(1);
    expect(history.replace).toHaveBeenCalledTimes(1);
    expect(history.replace).toHaveBeenCalledWith(null, "", "/products");
    expect(address()).toBe("/products");
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    expect(productLinks()).toEqual(["/showcase/product/pr", "/showcase/product/ek", "/showcase/c-dls"]);
  });

  it("someone who arrived on a search and types another one replaces it, and does not add to Back", () => {
    openAt("q=ohaus");
    const history = followHistory();
    render(withRouter(view()));
    type(screen.getByRole("searchbox"), "torque");
    wait(SEARCH_DELAY_MS);
    expect(history.push).not.toHaveBeenCalled();
    expect(history.replace).toHaveBeenCalledTimes(1);
    expect(history.replace).toHaveBeenCalledWith(null, "", "/products?q=torque");
  });

  it("writes the words the way a native form does: + for a space, escapes for & # +", () => {
    const history = followHistory();
    render(withRouter(view()));
    type(screen.getByRole("searchbox"), "a&b #1 c+d");
    wait(SEARCH_DELAY_MS);
    expect(history.push).toHaveBeenCalledWith(null, "", "/products?q=a%26b+%231+c%2Bd");
    expect(new URLSearchParams(window.location.search).get("q")).toBe("a&b #1 c+d");
  });

  it("does nothing when the words are the ones the page shows already", () => {
    openAt("q=ohaus");
    const history = followHistory();
    render(withRouter(view()));
    const box = screen.getByRole("searchbox");
    expect(box).toHaveValue("ohaus");

    type(box, "ohaus ");
    wait(SEARCH_DELAY_MS * 2);
    expect(history.push).not.toHaveBeenCalled();
    expect(history.replace).not.toHaveBeenCalled();

    // Enter on the same words asks again, and still changes nothing
    fireEvent.submit(box.closest("form")!);
    expect(history.push).not.toHaveBeenCalled();
    expect(history.replace).not.toHaveBeenCalled();
  });

  it("asks nobody for a page: no request of its own, and no navigation by the router", () => {
    const history = followHistory();
    render(withRouter(view()));
    const box = screen.getByRole("searchbox");
    type(box, "ohaus");
    wait(SEARCH_DELAY_MS);
    type(box, "ohaus pr");
    wait(SEARCH_DELAY_MS);
    type(box, "");
    wait(SEARCH_DELAY_MS);
    fireEvent.submit(box.closest("form")!);

    expect(history.push).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(nav.router.push).not.toHaveBeenCalled();
    expect(nav.router.replace).not.toHaveBeenCalled();
  });

  it("the box keeps its element, its focus and its words while the results change under it", () => {
    followHistory();
    render(withRouter(view()));
    const box = screen.getByRole("searchbox") as HTMLInputElement;
    box.focus();
    type(box, "ohaus  ");
    box.setSelectionRange(2, 2);
    wait(SEARCH_DELAY_MS);

    expect(h1()).toHaveTextContent("ผลการค้นหา “ohaus”");
    expect(screen.getByRole("searchbox")).toBe(box);
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("ohaus  "); // not trimmed, not rewritten
    expect(box.selectionStart).toBe(2);

    type(box, "torque");
    wait(SEARCH_DELAY_MS);
    expect(h1()).toHaveTextContent("ผลการค้นหา “torque”");
    expect(screen.getByRole("searchbox")).toBe(box);
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("torque");
  });

  it("Enter and the button search at once, with no wait, and close the keyboard", () => {
    const history = followHistory();
    render(withRouter(view()));
    const box = screen.getByRole("searchbox");
    box.focus();
    type(box, "dls");
    fireEvent.submit(box.closest("form")!);

    expect(history.push).toHaveBeenCalledTimes(1);
    expect(history.push).toHaveBeenCalledWith(null, "", "/products?q=dls");
    expect(productLinks()).toEqual(["/showcase/c-dls"]);
    expect(document.activeElement).not.toBe(box);
    // the wait that was running is called off: nothing follows
    wait(SEARCH_DELAY_MS * 2);
    expect(history.push).toHaveBeenCalledTimes(1);
    expect(history.replace).not.toHaveBeenCalled();
    expect(nav.router.push).not.toHaveBeenCalled();

    type(box, "torque");
    fireEvent.click(screen.getByRole("button", { name: "ค้นหา" }));
    expect(history.replace).toHaveBeenCalledWith(null, "", "/products?q=torque");
    expect(productLinks()).toEqual(["/showcase/c-dls"]);
  });

  it("Enter on an empty box shows everything", () => {
    openAt("q=ohaus");
    const history = followHistory();
    render(withRouter(view()));
    const box = screen.getByRole("searchbox");
    type(box, "");
    fireEvent.submit(box.closest("form")!);
    expect(history.replace).toHaveBeenCalledWith(null, "", "/products");
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
  });

  it("the way back (the address changes without the box) puts the box back too, and asks for nothing", () => {
    const history = followHistory();
    render(withRouter(view()));
    const box = screen.getByRole("searchbox");
    type(box, "ohaus");
    wait(SEARCH_DELAY_MS);
    expect(h1()).toHaveTextContent("ผลการค้นหา “ohaus”");

    go(""); // Back
    expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
    expect(box).toHaveValue("");
    wait(SEARCH_DELAY_MS * 2);
    expect(history.push).toHaveBeenCalledTimes(1); // only the typing's own
    expect(history.replace).not.toHaveBeenCalled();

    go("q=torque"); // Forward, or a link
    expect(box).toHaveValue("torque");
    expect(productLinks()).toEqual(["/showcase/c-dls"]);
  });

  describe("the link to every product", () => {
    it("shows the whole catalog at once with pushState, and does not navigate", () => {
      openAt("q=ohaus");
      const history = followHistory();
      render(withRouter(view()));
      const link = screen.getByRole("link", { name: "ดูสินค้าทั้งหมด" });
      expect(link).toHaveAttribute("href", "/products");

      const notPrevented = fireEvent.click(link);

      expect(notPrevented).toBe(false); // the browser does not follow the href
      expect(history.push).toHaveBeenCalledTimes(1);
      expect(history.push).toHaveBeenCalledWith(null, "", "/products");
      expect(history.replace).not.toHaveBeenCalled();
      expect(nav.router.push).not.toHaveBeenCalled(); // and next's router is not asked for the page
      expect(address()).toBe("/products");
      expect(h1()).toHaveTextContent("เครื่องมือวัดและเครื่องทดสอบทั้งหมด");
      expect(screen.getByRole("searchbox")).toHaveValue("");
      expect(screen.queryByRole("link", { name: "ดูสินค้าทั้งหมด" })).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("a Ctrl/Cmd or middle click is left to the browser, which opens a tab", () => {
      openAt("q=ohaus");
      const history = followHistory();
      render(withRouter(view()));
      const link = screen.getByRole("link", { name: "ดูสินค้าทั้งหมด" });

      expect(fireEvent.click(link, { ctrlKey: true })).toBe(true); // default not prevented
      expect(fireEvent.click(link, { metaKey: true })).toBe(true);
      expect(history.push).not.toHaveBeenCalled();
      expect(h1()).toHaveTextContent("ผลการค้นหา “ohaus”");
    });
  });
});

describe("ProductCatalogBrowser — what the crawler gets", () => {
  it("the server render holds the whole catalog, even when the address has a query: the reader is left out of it", () => {
    openAt("q=dls07");
    const html = renderToString(view());
    // Every product, so every product page is a crawlable link from /products.
    expect(html).toContain("OHAUS PR Series");
    expect(html).toContain("A&amp;D EK-i Series");
    expect(html).toContain("DLS-07 Torque Gauge");
    expect(html).not.toContain("ผลการค้นหา");
  });

  it("reads the query only in a child of its own, inside its own Suspense", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/ProductCatalogBrowser.tsx"), "utf8");
    expect(src).toMatch(/<Suspense fallback=\{null\}>/);
    expect(src).toMatch(/useLayoutEffect/);
    expect(src).toMatch(/useSearchParams/);
    // the one place it is called: not in the exported component itself
    expect(src.match(/useSearchParams\(\)/g)).toHaveLength(1);
  });

  it("changes the address through the History API, not through the router (no request)", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/ProductCatalogBrowser.tsx"), "utf8");
    expect(src).toMatch(/window\.history\.pushState/);
    expect(src).toMatch(/window\.history\.replaceState/);
    expect(src).not.toMatch(/useRouter|router\.(push|replace)/);
    expect(src).not.toMatch(/\bfetch\(/);
  });

  it("the /products page does not read searchParams and stays ISR", () => {
    const page = fs.readFileSync(path.resolve(__dirname, "../../app/products/page.tsx"), "utf8");
    expect(page).toMatch(/export const revalidate = 60;/);
    expect(page).not.toMatch(/searchParams/);
  });
});

// Nothing in the results view may call itself a "best seller" list or print the LINE ID.
describe("ProductCatalogBrowser — words", () => {
  it("has neither สินค้าขายดี nor the LINE ID", () => {
    openAt("q=series");
    const { container } = render(view());
    expect(within(container).queryByText(/สินค้าขายดี/)).toBeNull();
    expect(container.innerHTML).not.toMatch(/598bhfvv/);
  });
});

// The words that are only in a product's own pages (/showcase/{id}): the page
// asks for them the first time somebody goes to the box, or arrives with a query,
// and never before — so the page itself gets no heavier.
describe("ProductCatalogBrowser — the text of the product pages", () => {
  const index = (texts: Record<string, string>) => ({ index: { sections: [], contentIdByProduct: {}, texts }, loading: false });
  const asked = () => catalogIndex.load.mock.calls.length;

  it("asks for nothing while nobody has used the search", () => {
    render(view());
    expect(asked()).toBe(0);
    openAt("q=%20%20");
    cleanup();
    render(view());
    expect(asked()).toBe(0);
  });

  it("asks when the search box gets the focus", () => {
    render(view());
    const box = screen.getByRole("searchbox");
    expect(asked()).toBe(0);
    box.focus();
    expect(asked()).toBe(1);
    expect(document.activeElement).toBe(box);
  });

  it("asks when the page arrives with a query (the home page's box, a link)", () => {
    openAt("q=astm");
    render(view());
    expect(asked()).toBeGreaterThanOrEqual(1);
  });

  it("asks when the first search starts, even if the box never got the focus here", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const push = vi.spyOn(window.history, "pushState").mockImplementation((data, unused, url) => {
        realPush(data, unused, url);
        act(() => nav.notify());
      });
      render(withRouter(view()));
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "astm" } });
      expect(asked()).toBe(0);
      act(() => {
        vi.advanceTimersByTime(SEARCH_DELAY_MS);
      });
      expect(push).toHaveBeenCalledTimes(1);
      expect(asked()).toBeGreaterThanOrEqual(1);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("finds a product by a word that is only in its pages, once the texts are in", () => {
    catalogIndex.set(index({ dls: "measured to astm d882", ek: "astm e18" }));
    openAt("q=astm");
    render(view());
    expect(screen.getByText("พบ 2 รายการ")).toBeInTheDocument();
    expect(productLinks()).toEqual(["/showcase/product/ek", "/showcase/c-dls"]);
  });

  it("uses only the texts of what it was given: a product that is not on this page is not shown", () => {
    catalogIndex.set({
      index: {
        sections: [{ id: 9, path: "/products/9", name_th: "x", name_en: "x", name_zh: "", products: [{ id: "ghost", title_en: "Ghost" }] }],
        contentIdByProduct: { ghost: "c-ghost" },
        texts: { ghost: "astm d882" },
      },
      loading: false,
    });
    openAt("q=astm");
    render(view());
    expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “astm”")).toBeInTheDocument();
    expect(productLinks()).toEqual([]);
    expect(screen.queryByText("Ghost")).toBeNull();
  });

  it("while the texts are on their way and nothing is found by name: says it is looking, not that nothing was found", () => {
    catalogIndex.set({ index: null, loading: true });
    openAt("q=astm");
    render(view());
    expect(screen.getByRole("status")).toHaveTextContent("กำลังค้นหาในรายละเอียดสินค้า…");
    expect(screen.queryByText(/ไม่พบสินค้า/)).toBeNull();
    expect(productLinks()).toEqual([]);
  });

  it("while they are on their way, what is found by name is shown at once, and the rest is added after it", () => {
    catalogIndex.set({ index: null, loading: true });
    openAt("q=series");
    render(view());
    expect(screen.getByText("พบ 2 รายการ")).toBeInTheDocument();
    expect(productLinks()).toEqual(["/showcase/product/pr", "/showcase/product/ek"]);
    expect(screen.queryByText("กำลังค้นหาในรายละเอียดสินค้า…")).toBeNull();

    act(() => catalogIndex.set(index({ dls: "a gauge in the series of torque testers" })));
    expect(screen.getByText("พบ 3 รายการ")).toBeInTheDocument();
    // the ones found by name keep their places; the one found in the text comes last
    expect(productLinks()).toEqual(["/showcase/product/pr", "/showcase/product/ek", "/showcase/c-dls"]);
  });

  it("when the texts arrive for a search that found nothing by name, the results replace the waiting line", () => {
    catalogIndex.set({ index: null, loading: true });
    openAt("q=astm");
    render(view());
    expect(screen.getByRole("status")).toHaveTextContent("กำลังค้นหาในรายละเอียดสินค้า…");

    act(() => catalogIndex.set(index({ dls: "tested to astm d882" })));
    expect(screen.getByRole("status")).toHaveTextContent("พบ 1 รายการ");
    expect(screen.getByRole("status")).not.toHaveTextContent("กำลังค้นหา");
    expect(productLinks()).toEqual(["/showcase/c-dls"]);
  });

  it("when the request failed, the names still work and nothing found is said", () => {
    catalogIndex.set({ index: null, loading: false });
    openAt("q=ohaus");
    const { unmount } = render(view());
    expect(productLinks()).toEqual(["/showcase/product/pr"]);
    unmount();

    openAt("q=astm");
    render(view());
    expect(screen.getByText("ไม่พบสินค้าที่ตรงกับ “astm”")).toBeInTheDocument();
    expect(screen.queryByText("กำลังค้นหาในรายละเอียดสินค้า…")).toBeNull();
  });

  it("the page's HTML does not change: the server render has no query, so no texts are looked at", () => {
    catalogIndex.set(index({ dls: "astm" }));
    openAt("q=astm");
    const html = renderToString(view());
    expect(html).toContain("OHAUS PR Series");
    expect(html).toContain("DLS-07 Torque Gauge");
    expect(html).not.toContain("ผลการค้นหา");
    expect(catalogIndex.load).not.toHaveBeenCalled();
  });

  it("goes through the hook, and never fetches by itself (the page's own source)", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/ProductCatalogBrowser.tsx"), "utf8");
    expect(src).toMatch(/useCatalogIndex/);
    expect(src).not.toMatch(/\bfetch\(/);
  });
});
