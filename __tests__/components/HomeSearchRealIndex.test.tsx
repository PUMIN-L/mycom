/**
 * The home page's search box (app/components/home/HomeSearch.tsx) with the REAL
 * useCatalogIndex and a stand-in for fetch: when the request is made, what the
 * panel shows while it is on its way, and that a request that failed is tried
 * again by the next search. (HomeSearch.test.tsx drives the hook by hand.) Every
 * test starts from a fresh module, because the copy of the catalog lives at
 * module level.
 */
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

import { SEARCH_DELAY_MS } from "@/app/lib/catalogSearch";

type Component = typeof import("@/app/components/home/HomeSearch").default;
let HomeSearch: Component;

const INDEX = {
  sections: [
    {
      id: 1,
      path: "/products/1-balances",
      name_th: "เครื่องชั่ง",
      name_en: "Balances",
      name_zh: "",
      products: [
        { id: "pr", image: "", title_th: "OHAUS PR Series", title_en: "", title_zh: "", desc_th: "", desc_en: "", desc_zh: "" },
      ],
    },
  ],
  contentIdByProduct: { pr: "c-pr" },
  texts: {},
};

const answer = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const fetchMock = vi.fn();

beforeEach(async () => {
  vi.resetModules();
  ({ default: HomeSearch } = await import("@/app/components/home/HomeSearch"));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const box = () => screen.getByRole("searchbox");
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const links = () => screen.queryAllByRole("link") as HTMLAnchorElement[];
const flush = () => act(async () => {});
/** The person goes into the box: it has the focus and React hears it. */
const focusBox = () =>
  act(() => {
    box().focus();
  });

describe("HomeSearch with the real catalog hook", () => {
  it("requests nothing on its own: not on render, not after a long time, only on the focus", async () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<HomeSearch className="" />);
    await flush();
    wait(60_000);
    expect(fetchMock).not.toHaveBeenCalled();

    act(() => box().focus());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/catalog-search");
  });

  it("the request is on its way while somebody types: the panel says 'searching…' (never 'could not load'), then lists", async () => {
    const request = deferred<Response>();
    fetchMock.mockReturnValue(request.promise);
    render(<HomeSearch className="" />);
    focusBox();
    type("ohaus");
    wait(SEARCH_DELAY_MS);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("กำลังค้นหา…");
    expect(links()).toEqual([]); // not the one link of a catalog that could not be loaded

    await act(async () => request.resolve(answer(INDEX)));
    expect(links().map((a) => a.getAttribute("href"))).toEqual(["/showcase/c-pr", "/products?q=ohaus"]);
    expect(screen.getByRole("status")).toHaveTextContent("พบ 1 รายการ");
    // one request for all of it
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a request that failed leaves only the link to the results page, and the next search tries again", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    render(<HomeSearch className="" />);
    focusBox(); // the first request, which fails
    await flush();
    type("ohaus");
    wait(SEARCH_DELAY_MS); // the search asks again, and that fails too
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(links().map((a) => a.getAttribute("href"))).toEqual(["/products?q=ohaus"]);
    expect(links()[0]).toHaveTextContent("ผลการค้นหา “ohaus”");

    fetchMock.mockResolvedValue(answer(INDEX));
    type("ohaus pr");
    wait(SEARCH_DELAY_MS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await flush();
    expect(links().map((a) => a.getAttribute("href"))).toEqual(["/showcase/c-pr", "/products?q=ohaus+pr"]);
  });

  it("a copy that has arrived is not asked for again by the next focus or search", async () => {
    fetchMock.mockResolvedValue(answer(INDEX));
    render(<HomeSearch className="" />);
    act(() => box().focus());
    await flush();
    type("ohaus");
    wait(SEARCH_DELAY_MS);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(links()).toHaveLength(2);
  });

  it("words put back into the box with no focus in it (a reload, Back) request nothing and open nothing; the focus then does both", async () => {
    fetchMock.mockResolvedValue(answer(INDEX));
    render(<HomeSearch className="" />);
    type("ohaus");
    wait(SEARCH_DELAY_MS * 2);
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(links()).toEqual([]);

    focusBox();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(links().map((a) => a.getAttribute("href"))).toEqual(["/showcase/c-pr", "/products?q=ohaus"]);
  });

  it("words typed before React had started, with the focus in the box, are searched and requested once the page is alive", async () => {
    fetchMock.mockResolvedValue(answer(INDEX));
    const container = document.createElement("div");
    container.innerHTML = renderToString(<HomeSearch className="w-full" />);
    document.body.appendChild(container);
    const input = container.querySelector("input")!;
    input.value = "ohaus";
    input.focus(); // React has heard nothing of it
    let root: Root | undefined;
    act(() => {
      root = hydrateRoot(container, <HomeSearch className="w-full" />);
    });
    try {
      expect(fetchMock).not.toHaveBeenCalled();
      wait(SEARCH_DELAY_MS);
      await flush();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(links().map((a) => a.getAttribute("href"))).toEqual(["/showcase/c-pr", "/products?q=ohaus"]);
    } finally {
      act(() => root?.unmount());
      container.remove();
    }
  });
});

