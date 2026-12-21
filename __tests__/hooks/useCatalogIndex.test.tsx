/**
 * The catalog the search holds in the browser (app/hooks/useCatalogIndex.ts):
 * one copy per page load, shared by everybody who uses the hook, fetched from
 * /api/catalog-search only when somebody asks (load()), and refreshed in the
 * background when it is a minute old. Every test starts from a fresh module,
 * because the copy lives at module level.
 */
import { renderHook, act, cleanup } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

type Hook = typeof import("@/app/hooks/useCatalogIndex").useCatalogIndex;

const INDEX = { sections: [], contentIdByProduct: { p1: "c-1" }, texts: { p1: "iso 9001" } };
const NEWER = { sections: [], contentIdByProduct: {}, texts: { p1: "iso 9001", p2: "astm d882" } };

const answer = (body: unknown, init: { ok?: boolean; status?: number } = {}) =>
  ({ ok: init.ok ?? true, status: init.status ?? 200, json: async () => body }) as unknown as Response;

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
let useCatalogIndex: Hook;

/** Let the promises of a finished request run, inside act. */
const flush = () => act(async () => {});

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  ({ useCatalogIndex } = await import("@/app/hooks/useCatalogIndex"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useCatalogIndex — nothing until it is asked", () => {
  it("requests nothing when it is used, only when load() is called", async () => {
    const { result } = renderHook(() => useCatalogIndex());
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.index).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("load() asks /api/catalog-search, and loading is true until the answer is in", async () => {
    const request = deferred<Response>();
    fetchMock.mockReturnValue(request.promise);
    const { result } = renderHook(() => useCatalogIndex());

    act(() => result.current.load());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/catalog-search");
    expect(result.current.loading).toBe(true);
    expect(result.current.index).toBeNull();

    await act(async () => request.resolve(answer(INDEX)));
    expect(result.current.index).toEqual(INDEX);
    expect(result.current.loading).toBe(false);
  });

  it("gives a load() that is the same function on every render", async () => {
    const { result, rerender } = renderHook(() => useCatalogIndex());
    const first = result.current.load;
    rerender();
    expect(result.current.load).toBe(first);
  });

  it("an index that is nothing yet is null on the server too", () => {
    const Probe = () => String(useCatalogIndex().index === null);
    expect(renderToString(createElement(Probe))).toBe("true");
  });
});

describe("useCatalogIndex — one copy for everybody", () => {
  it("two load() calls at the same time are one request", async () => {
    const request = deferred<Response>();
    fetchMock.mockReturnValue(request.promise);
    const { result } = renderHook(() => useCatalogIndex());

    act(() => {
      result.current.load();
      result.current.load();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => request.resolve(answer(INDEX)));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("every user of the hook shares the request and the copy", async () => {
    const request = deferred<Response>();
    fetchMock.mockReturnValue(request.promise);
    const a = renderHook(() => useCatalogIndex());
    const b = renderHook(() => useCatalogIndex());

    act(() => {
      a.result.current.load();
      b.result.current.load();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a.result.current.loading).toBe(true);
    expect(b.result.current.loading).toBe(true);

    await act(async () => request.resolve(answer(INDEX)));
    expect(a.result.current.index).toEqual(INDEX);
    expect(b.result.current.index).toBe(a.result.current.index);
  });

  it("a component that mounts later has the copy at once, and its load() asks for nothing", async () => {
    fetchMock.mockResolvedValue(answer(INDEX));
    const first = renderHook(() => useCatalogIndex());
    act(() => first.result.current.load());
    await flush();
    first.unmount(); // the visitor went on to another page and came back

    const later = renderHook(() => useCatalogIndex());
    expect(later.result.current.index).toEqual(INDEX);
    expect(later.result.current.loading).toBe(false);
    act(() => later.result.current.load());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("useCatalogIndex — a copy that gets old", () => {
  it("load() with a copy younger than a minute does nothing", async () => {
    fetchMock.mockResolvedValue(answer(INDEX));
    const { result } = renderHook(() => useCatalogIndex());
    act(() => result.current.load());
    await flush();

    vi.advanceTimersByTime(59_999);
    act(() => result.current.load());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("with an older one it fetches again in the background; the old copy stays in use, and loading stays false", async () => {
    fetchMock.mockResolvedValueOnce(answer(INDEX));
    const { result } = renderHook(() => useCatalogIndex());
    act(() => result.current.load());
    await flush();

    vi.advanceTimersByTime(60_000);
    const refresh = deferred<Response>();
    fetchMock.mockReturnValueOnce(refresh.promise);
    act(() => result.current.load());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.index).toEqual(INDEX);
    expect(result.current.loading).toBe(false);

    // a second ask while it runs is not a third request
    act(() => result.current.load());
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => refresh.resolve(answer(NEWER)));
    expect(result.current.index).toEqual(NEWER);
    expect(result.current.loading).toBe(false);

    // and the new copy is a new minute
    act(() => result.current.load());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the old copy when the refresh fails — and asks again at the next load()", async () => {
    fetchMock.mockResolvedValueOnce(answer(INDEX));
    const { result } = renderHook(() => useCatalogIndex());
    act(() => result.current.load());
    await flush();

    vi.advanceTimersByTime(120_000);
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    act(() => result.current.load());
    await flush();
    expect(result.current.index).toEqual(INDEX);
    expect(result.current.loading).toBe(false);

    fetchMock.mockResolvedValueOnce(answer(NEWER));
    act(() => result.current.load());
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.index).toEqual(NEWER);
  });
});

describe("useCatalogIndex — a request that fails", () => {
  const spies = () => [
    vi.spyOn(console, "error").mockImplementation(() => {}),
    vi.spyOn(console, "warn").mockImplementation(() => {}),
    vi.spyOn(console, "log").mockImplementation(() => {}),
  ];

  const failures: Array<[string, () => Promise<Response>]> = [
    ["the network fails", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["fetch throws at once", () => { throw new TypeError("fetch is not available"); }],
    ["the server answers 500", () => Promise.resolve(answer({ error: "x" }, { ok: false, status: 500 }))],
    ["the server answers 404", () => Promise.resolve(answer(INDEX, { ok: false, status: 404 }))],
    ["the body is not JSON", () => Promise.resolve({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected token <"); } } as unknown as Response)],
    ["the body is null", () => Promise.resolve(answer(null))],
    ["the body is an array", () => Promise.resolve(answer([]))],
    ["the body is a string", () => Promise.resolve(answer("<html>"))],
    ["the body is an empty object", () => Promise.resolve(answer({}))],
    ["the sections are not a list", () => Promise.resolve(answer({ ...INDEX, sections: {} }))],
    ["the texts are not an object", () => Promise.resolve(answer({ ...INDEX, texts: [] }))],
    ["the texts are missing", () => Promise.resolve(answer({ sections: [], contentIdByProduct: {} }))],
    ["a text is not a string", () => Promise.resolve(answer({ ...INDEX, texts: { p1: 5 } }))],
    ["the content map is missing", () => Promise.resolve(answer({ sections: [], texts: {} }))],
  ];

  it.each(failures)("%s: no copy, not loading, nothing said to the visitor", async (_name, request) => {
    const logs = spies();
    fetchMock.mockImplementation(request);
    const { result } = renderHook(() => useCatalogIndex());

    act(() => result.current.load());
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.index).toBeNull();
    expect(result.current.loading).toBe(false);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it("the next load() tries again, and a good answer then is used", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { result } = renderHook(() => useCatalogIndex());
    act(() => result.current.load());
    await flush();
    expect(result.current.index).toBeNull();

    fetchMock.mockResolvedValueOnce(answer(INDEX));
    act(() => result.current.load());
    expect(result.current.loading).toBe(true);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.index).toEqual(INDEX);
    expect(result.current.loading).toBe(false);
  });

  it("an empty index is still an index: a catalog with no text is a good answer", async () => {
    fetchMock.mockResolvedValue(answer({ sections: [], contentIdByProduct: {}, texts: {} }));
    const { result } = renderHook(() => useCatalogIndex());
    act(() => result.current.load());
    await flush();
    expect(result.current.index).toEqual({ sections: [], contentIdByProduct: {}, texts: {} });
  });
});

// A phone that lost its connection never answers; without a limit the request
// would stay set for minutes, `loading` would stay true (so /products would say it
// is still searching the details) and no later load() could try again.
describe("useCatalogIndex — a request that never answers", () => {
  /** A fetch that never answers by itself: it fails only when its signal aborts. */
  const hangUntilAborted = (_url: string, init?: { signal?: AbortSignal }) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation timed out.", "TimeoutError")));
    });

  it("is limited to 20 seconds: fetch gets a timeout signal", async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    fetchMock.mockImplementation(hangUntilAborted);
    const { result } = renderHook(() => useCatalogIndex());

    act(() => result.current.load());
    expect(timeout).toHaveBeenCalledWith(20_000);
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
    expect(result.current.loading).toBe(true);
  });

  it("when the limit is up: no copy, not loading, nothing said — and the next load() asks again", async () => {
    const logs = [vi.spyOn(console, "error"), vi.spyOn(console, "warn"), vi.spyOn(console, "log")].map((spy) =>
      spy.mockImplementation(() => {})
    );
    const first = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(first.signal);
    fetchMock.mockImplementation(hangUntilAborted);
    const { result } = renderHook(() => useCatalogIndex());
    act(() => result.current.load());
    expect(result.current.loading).toBe(true);

    await act(async () => first.abort());
    expect(result.current.index).toBeNull();
    expect(result.current.loading).toBe(false);
    for (const log of logs) expect(log).not.toHaveBeenCalled();

    // the request is no longer "running": a later load() is a new request
    timeout.mockReturnValue(new AbortController().signal);
    fetchMock.mockResolvedValueOnce(answer(INDEX));
    act(() => result.current.load());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(true);
    await flush();
    expect(result.current.index).toEqual(INDEX);
    expect(result.current.loading).toBe(false);
  });

  it("covers the body too: an answer that starts and never ends is given up on", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    fetchMock.mockImplementation(
      async (_url: string, init?: { signal?: AbortSignal }) =>
        ({
          ok: true,
          status: 200,
          json: () =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation timed out.", "TimeoutError")));
            }),
        }) as unknown as Response
    );
    const { result } = renderHook(() => useCatalogIndex());
    act(() => result.current.load());
    await flush();
    expect(result.current.loading).toBe(true); // the headers came, the body has not

    await act(async () => controller.abort());
    expect(result.current.index).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("a refresh that times out keeps the old copy in use", async () => {
    fetchMock.mockResolvedValueOnce(answer(INDEX));
    const { result } = renderHook(() => useCatalogIndex());
    act(() => result.current.load());
    await flush();

    vi.advanceTimersByTime(60_000);
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    fetchMock.mockImplementationOnce(hangUntilAborted);
    act(() => result.current.load());
    expect(result.current.loading).toBe(false);

    await act(async () => controller.abort());
    expect(result.current.index).toEqual(INDEX);
    expect(result.current.loading).toBe(false);
  });

  it("without AbortSignal.timeout (an older browser) it still asks, with no limit", async () => {
    vi.stubGlobal("AbortSignal", {});
    fetchMock.mockResolvedValue(answer(INDEX));
    const { result } = renderHook(() => useCatalogIndex());
    act(() => result.current.load());
    await flush();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/catalog-search");
    expect(result.current.index).toEqual(INDEX);
  });
});
