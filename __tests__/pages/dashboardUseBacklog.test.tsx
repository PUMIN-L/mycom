/**
 * /dashboard — `useBacklog(enabled)`: the ONE place the page reads the backlog
 * ("ยอดรอส่งของ") from `/api/accounting/sales-orders/backlog`. The big card and
 * the section below it both read what this returns, so the endpoint is asked
 * once per load (and once more per ลองใหม่), never once per reader.
 *
 * States: loading → ok / hidden (the module is off: a 404, or `enabled` false)
 * / error (a refusal, a bad answer, a network failure — with the Thai message).
 */
import { renderHook, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { useBacklog } from "@/app/dashboard/useBacklog";
import { SESSION_EXPIRED_MESSAGE } from "@/app/lib/apiErrorMessage";

const URL_BACKLOG = "/api/accounting/sales-orders/backlog";
const ROW = {
  id: "so1", customerPoNo: "PO-6611", buyerName: "บริษัท เอ จำกัด", projectName: "", expectedDeliveryDate: "2026-11-15",
  backlogSatang: 207000, late: false,
};
const BACKLOG = { rows: [ROW], totals: { backlogSatang: 207000, count: 1, lateSatang: 0, lateCount: 0 } };

const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response;
const stub = (impl: () => Promise<Response>) => {
  const fn = vi.fn(impl);
  vi.stubGlobal("fetch", fn);
  return fn;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useBacklog", () => {
  it("is hidden and asks for nothing while the accounting module is off", () => {
    const fetchSpy = stub(async () => reply(200, BACKLOG));
    const { result } = renderHook(() => useBacklog(false));
    expect(result.current.state).toEqual({ status: "hidden" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("starts loading, then holds the answer — and asked exactly once, with no-store", async () => {
    const fetchSpy = stub(async () => reply(200, BACKLOG));
    const { result } = renderHook(() => useBacklog(true));
    expect(result.current.state).toEqual({ status: "loading" });
    await waitFor(() => expect(result.current.state.status).toBe("ok"));
    expect(result.current.state).toEqual({ status: "ok", data: BACKLOG });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(URL_BACKLOG, { cache: "no-store" });
  });

  it("is hidden on a 404 — the module is switched off for this deployment", async () => {
    stub(async () => reply(404, { error: "ไม่พบหน้านี้" }));
    const { result } = renderHook(() => useBacklog(true));
    await waitFor(() => expect(result.current.state).toEqual({ status: "hidden" }));
  });

  it("says the server's own reason when it refuses, and a fixed line when the body says nothing", async () => {
    stub(async () => reply(503, { error: "ฐานข้อมูลไม่ตอบสนอง" }));
    const first = renderHook(() => useBacklog(true));
    await waitFor(() => expect(first.result.current.state).toEqual({ status: "error", message: "ฐานข้อมูลไม่ตอบสนอง" }));
    first.unmount();

    stub(async () => ({ ok: false, status: 500, json: async () => { throw new Error("not json"); } }) as unknown as Response);
    const second = renderHook(() => useBacklog(true));
    await waitFor(() => expect(second.result.current.state).toEqual({ status: "error", message: "โหลดยอดรอส่งของไม่สำเร็จ" }));
  });

  it("says the session ran out on a 401", async () => {
    stub(async () => reply(401, { error: "Unauthorized" }));
    const { result } = renderHook(() => useBacklog(true));
    await waitFor(() => expect(result.current.state).toEqual({ status: "error", message: SESSION_EXPIRED_MESSAGE }));
  });

  it("reads a bad answer as an error — never taking the dashboard down", async () => {
    const bad: unknown[] = [null, [], { rows: "x" }, { rows: [] }, { rows: [], totals: {} }, { rows: [], totals: { backlogSatang: "1" } }];
    for (const body of bad) {
      stub(async () => reply(200, body));
      const { result, unmount } = renderHook(() => useBacklog(true));
      await waitFor(() => expect(result.current.state, JSON.stringify(body)).toEqual({ status: "error", message: "โหลดยอดรอส่งของไม่สำเร็จ" }));
      unmount();
    }
  });

  it("says a failed connection with its own line", async () => {
    stub(async () => { throw new TypeError("network"); });
    const { result } = renderHook(() => useBacklog(true));
    await waitFor(() =>
      expect(result.current.state).toEqual({ status: "error", message: "โหลดยอดรอส่งของไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่" })
    );
  });

  it("retry goes back to loading and asks once more", async () => {
    let answer: Response = reply(200, { rows: "x" });
    const fetchSpy = stub(async () => answer);
    const { result } = renderHook(() => useBacklog(true));
    await waitFor(() => expect(result.current.state.status).toBe("error"));
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    answer = reply(200, BACKLOG);
    act(() => result.current.retry());
    expect(result.current.state).toEqual({ status: "loading" });
    await waitFor(() => expect(result.current.state).toEqual({ status: "ok", data: BACKLOG }));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("ignores an answer that arrives after the page is gone", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    stub(async () => { await held; return reply(200, BACKLOG); });
    const { result, unmount } = renderHook(() => useBacklog(true));
    unmount();
    release();
    await act(async () => { await held; });
    expect(result.current.state).toEqual({ status: "loading" });
  });
});
