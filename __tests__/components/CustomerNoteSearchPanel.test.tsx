/**
 * ค้นหาในบันทึกลูกค้า — the search block on /customers, and its guided word
 * change ("เปลี่ยนคำนี้…", with the undo "เลิกทำ").
 *
 * The network is mocked in every test: this file is about what the SCREEN does
 * with a response, never about SQL (that is `__tests__/lib/noteSearch.test.ts`,
 * `__tests__/lib/customerNoteSearchStore.test.ts` and the route tests).
 *
 * THE FIXTURES ARE BUILT WITH THE REAL MATCHER. `buildMatcher` + `findMatches`
 * from `app/lib/noteSearch.ts` produce the rows these tests feed back in, so
 * the snippets, the offsets and the counts are the ones the server would
 * actually send — a fixture hand-written with guessed offsets would let the
 * highlight drift without a test noticing.
 *
 * The rules worth pinning are the ones a refactor would quietly break:
 *   • searching only ever issues a GET to note-search — there is no write and
 *     no replace box until "เปลี่ยนคำนี้…" is pressed, and the old "แทนที่"
 *     wording is gone for good (the old replace was removed on 2026-12-04 at
 *     the owner's request; the guided change replaced it the same day);
 *   • a refused pattern (`.*`, an empty term) never leaves the browser;
 *   • a capped result says how many more matched;
 *   • a note containing `<script>` is TEXT on the screen, not an element;
 *   • when the page bumps `refreshKey` (a note was saved from the customer
 *     window opened out of the results) the last term is searched again —
 *     once, and never when nothing has been searched;
 *   • the page's own ชื่อลูกค้า/ชื่อบริษัท box still filters exactly as before.
 */

import { render, screen, fireEvent, waitFor, within, cleanup, act, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Under the full parallel run with coverage (the pre-push hook) a starved
// worker has missed testing-library's 1 s default wait. No test in this file
// waits for something to NOT appear through `waitFor`, so a longer ceiling
// costs the passing tests nothing. The test's own limit is raised with it: a
// wait allowed 5 s inside a test limited to vitest's default 5 s just trades
// one timeout for the other.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });
import { useState } from "react";
import CustomerNoteSearchPanel from "@/app/components/CustomerNoteSearchPanel";
import type {
  CustomerNoteSearchResponse,
  CustomerNoteSearchRow,
} from "@/app/components/CustomerNoteSearchPanel";
import { buildMatcher, findMatches } from "@/app/lib/noteSearch";
import Customers from "@/app/customers/page";

// The customers page pulls in tabs and modals that own their own data and
// network; none of them is the subject here.
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
vi.mock("@/app/customers/EquipmentTab", () => ({
  default: () => <div data-testid="equipment-tab" />,
}));
vi.mock("@/app/components/modals/CustomerCallScheduleSection", () => ({
  default: () => <div data-testid="call-schedule" />,
}));
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn() }));

// The real `previewNoteChange`, except in the one test that needs it to fail
// with a spent time budget (the real clock cannot be made to run out here; the
// budget itself is proved in __tests__/lib/noteChange.test.ts).
const previewFailure = vi.hoisted(() => ({ message: null as string | null }));
vi.mock("@/app/lib/noteChange", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/lib/noteChange")>();
  return {
    ...actual,
    previewNoteChange: (...args: Parameters<typeof actual.previewNoteChange>) =>
      previewFailure.message
        ? { ok: false as const, message: previewFailure.message }
        : actual.previewNoteChange(...args),
  };
});

// ── Fixtures ────────────────────────────────────────────────────────────────

const TERM = "เวอร์เนีย";

const NOTE_A = "6/9/26 ส่งเวอร์เนีย 2 ตัว ให้ลูกค้าแล้ว";
const NOTE_B = "1/8/26 ลูกค้าถามราคาเวอร์เนีย\n3/8/26 ส่งใบเสนอราคาเวอร์เนียแล้ว";
/** A note that reads as markup. Notes are typed by hand over years; this is the
 *  kind of thing that ends up in one. */
const NOTE_SCRIPTY = "ลูกค้าส่งมาว่า <script>alert(1)</script> เวอร์เนีย ราคาเท่าไร";

/** A row exactly as `searchNotes` builds it — real counts, real snippets, real
 *  highlight offsets, produced by the same two functions the server calls. */
function searchRow(
  customerId: string,
  customerName: string,
  companyName: string,
  note: string,
  options?: { term?: string; matchCase?: boolean; useRegex?: boolean }
): CustomerNoteSearchRow {
  const built = buildMatcher({
    term: options?.term ?? TERM,
    matchCase: options?.matchCase,
    useRegex: options?.useRegex,
  });
  if (!built.ok) throw new Error(`fixture term refused: ${built.reason}`);
  const summary = findMatches(note, built.matcher);
  return {
    customerId,
    customerName,
    companyName,
    note,
    matchCount: summary.count,
    countCapped: summary.countCapped,
    matches: summary.matches,
  };
}

const ROW_A = searchRow("c1", "สมชาย ใจดี", "บริษัท ก จำกัด", NOTE_A);
const ROW_B = searchRow("c2", "สมหญิง รักดี", "บริษัท ข จำกัด", NOTE_B);

function searchResponse(
  rows: CustomerNoteSearchRow[],
  overrides?: Partial<CustomerNoteSearchResponse>
): CustomerNoteSearchResponse {
  return {
    term: TERM,
    matchCase: false,
    useRegex: false,
    rows,
    total: rows.length,
    hidden: 0,
    cap: 100,
    totalMatches: rows.reduce((sum, r) => sum + r.matchCount, 0),
    skippedOversize: 0,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status < 400, status, json: async () => body } as unknown as Response;
}

/** What a real fetch rejects with when its signal is aborted. A plain Error
 *  carrying the name, because jsdom's DOMException is not `instanceof` the
 *  Error of the test realm (in a browser it is). */
function abortError(): Error {
  return Object.assign(new Error("The operation was aborted."), { name: "AbortError" });
}

// ── Harness ─────────────────────────────────────────────────────────────────

interface Harness {
  onToast: ReturnType<typeof vi.fn>;
  onOpenCustomer: ReturnType<typeof vi.fn>;
  onUnauthorized: ReturnType<typeof vi.fn>;
  onNotesChanged: ReturnType<typeof vi.fn>;
  fetchMock: ReturnType<typeof vi.fn>;
  /** Re-renders the same panel with a new `refreshKey` — what the page does
   *  when a note is saved. */
  setRefreshKey: (key: number) => void;
}

function renderPanel(options?: {
  search?: () => Response;
  /** Answers POST /api/customers/note-replace. */
  replace?: (body: Record<string, unknown>) => Response;
  /** Answers POST /api/customers/note-replace/undo. */
  undo?: (body: Record<string, unknown>) => Response;
}): Harness {
  const onToast = vi.fn();
  const onOpenCustomer = vi.fn();
  const onUnauthorized = vi.fn();
  const onNotesChanged = vi.fn();

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/customers/note-search")) {
      return options?.search
        ? options.search()
        : jsonResponse(searchResponse([ROW_A, ROW_B]));
    }
    if (url === "/api/customers/note-replace" && options?.replace) {
      return options.replace(JSON.parse(String(init?.body)));
    }
    if (url === "/api/customers/note-replace/undo" && options?.undo) {
      return options.undo(JSON.parse(String(init?.body)));
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);

  const element = (refreshKey: number) => (
    <CustomerNoteSearchPanel
      onToast={onToast}
      onOpenCustomer={onOpenCustomer}
      onUnauthorized={onUnauthorized}
      onNotesChanged={onNotesChanged}
      refreshKey={refreshKey}
    />
  );
  const { rerender } = render(element(0));
  return {
    onToast,
    onOpenCustomer,
    onUnauthorized,
    onNotesChanged,
    fetchMock,
    setRefreshKey: (key) => rerender(element(key)),
  };
}

/** Types a term and presses ค้นหา, then waits for the results table. */
async function search(term = TERM) {
  fireEvent.change(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"), {
    target: { value: term },
  });
  fireEvent.submit(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"));
  await screen.findByRole("table");
}

function searchCalls(fetchMock: Harness["fetchMock"]) {
  return fetchMock.mock.calls.filter((call) =>
    String(call[0]).startsWith("/api/customers/note-search")
  );
}

/** The term a recorded GET asked for. */
function termOf(call: unknown[]): string | null {
  return new URL(String(call[0]), "http://localhost").searchParams.get("term");
}

function normalised(el: HTMLElement): string {
  return (el.textContent ?? "").replace(/\s+/g, " ");
}

/** Long enough for the 200ms debounce to fire twice over if anything
 *  re-scheduled it. Real timers: the component's own fetches are promises and
 *  mixing them with a fake clock would prove less than it looks. */
async function letTheDebounceRun(ms = 500) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  previewFailure.message = null;
});

// ── Searching never writes ──────────────────────────────────────────────────

describe("การค้นหา", () => {
  it("ยิงแค่ GET ไปที่ note-search และไม่มีคำขอเขียนใดๆ", async () => {
    const { fetchMock } = renderPanel();
    await search();

    expect(screen.getByText("สมชาย ใจดี")).toBeInTheDocument();
    expect(screen.getByText("สมหญิง รักดี")).toBeInTheDocument();

    // Every call this screen made — button click and possibly the 200ms auto-
    // search debounce — goes to note-search and nothing else.
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.length).toBeGreaterThanOrEqual(1);
    for (const url of urls) {
      expect(url).toContain("/api/customers/note-search");
      expect(url).not.toContain("note-replace");
    }
    // All are GETs: either no init, or an init with only a signal. No body.
    for (const call of fetchMock.mock.calls) {
      expect(call[1]?.method ?? "GET").toBe("GET");
      expect(call[1]?.body).toBeUndefined();
    }
  });

  it("ส่งปุ่ม Aa และ .* ไปกับคำขอ และค่าเริ่มต้นคือปิดทั้งคู่", async () => {
    const { fetchMock } = renderPanel({
      search: () => jsonResponse(searchResponse([ROW_A], { matchCase: true })),
    });

    fireEvent.change(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"), {
      target: { value: "Company" },
    });
    fireEvent.submit(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"));
    await screen.findByRole("table");
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("matchCase");
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("useRegex");
  });

  it("คำค้นว่างถูกปฏิเสธในเบราว์เซอร์ ไม่ยิงคำขอ และไม่แสดงผลว่าง “ไม่พบ”", () => {
    const { fetchMock } = renderPanel();
    fireEvent.submit(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("กรุณาพิมพ์คำที่ต้องการค้นหาก่อน");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/ไม่พบคำว่า/)).not.toBeInTheDocument();
  });
});

// ── The replace is gone ─────────────────────────────────────────────────────

describe("ไม่มีส่วนแทนที่แล้ว (ลบเมื่อ 2026-12-04)", () => {
  it("หลังค้นเจอผล ไม่มีช่อง “แทนที่ด้วย” และไม่มีปุ่ม “แทนที่ทั้งหมด” หรือ “แทนที่รายนี้”", async () => {
    renderPanel();
    await search();

    expect(screen.queryByLabelText("แทนที่ด้วย")).not.toBeInTheDocument();
    expect(document.getElementById("customer-note-replacement")).toBeNull();
    expect(screen.queryByRole("button", { name: "แทนที่ทั้งหมด (2 ราย)" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "แทนที่รายนี้" })).not.toBeInTheDocument();
    // Not under any other wording either: no button on this panel says แทนที่.
    expect(screen.queryByRole("button", { name: /แทนที่/ })).not.toBeInTheDocument();
    // The panel's own text never mentions it — hints and help lines included.
    expect(normalised(screen.getByLabelText("ค้นหาคำในบันทึกลูกค้า"))).not.toContain("แทนที่");
    // The one thing left to do on a row is open the customer.
    expect(screen.getAllByRole("button", { name: "เปิดดูลูกค้า" })).toHaveLength(2);
  });

  it("ไม่มีหน้ายืนยัน (dialog) ให้เปิด และการกด เปิดดูลูกค้า ไม่เขียนอะไร", async () => {
    const { fetchMock, onOpenCustomer } = renderPanel();
    await search();
    fireEvent.click(screen.getAllByRole("button", { name: "เปิดดูลูกค้า" })[0]);

    expect(onOpenCustomer).toHaveBeenCalledWith("c1");
    expect(document.querySelector('div[class*="z-[100]"]')).toBeNull();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    for (const call of fetchMock.mock.calls) {
      expect(call[1]?.method ?? "GET").toBe("GET");
    }
  });
});

// ── The results table ───────────────────────────────────────────────────────

describe("ตารางผลการค้นหา", () => {
  it("มีคอลัมน์ชื่อ · บริษัท · จำนวนที่เจอ · ข้อความรอบๆ และทางเข้าไปดูลูกค้า", async () => {
    const { onOpenCustomer } = renderPanel();
    await search();

    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual([
      "ชื่อลูกค้า",
      "บริษัท",
      "จำนวนที่เจอ",
      "ข้อความรอบๆ คำที่เจอ",
      "จัดการ",
    ]);

    const rowB = screen.getAllByRole("row")[2];
    expect(normalised(rowB)).toContain("บริษัท ข จำกัด");
    // NOTE_B holds the term twice, and the row says so rather than showing one
    // snippet and letting it read as the whole story.
    expect(normalised(rowB)).toContain("2 ครั้ง");
    expect(normalised(rowB)).toContain("ส่งใบเสนอราคา");

    fireEvent.click(within(rowB).getByRole("button", { name: "เปิดดูลูกค้า" }));
    expect(onOpenCustomer).toHaveBeenCalledWith("c2");
  });

  it("ไฮไลต์คำที่เจอโดยตัดสตริงเป็นส่วนๆ ไม่ใช่ฝัง HTML", async () => {
    renderPanel();
    await search();

    const marks = screen.getAllByText(TERM, { selector: "mark" });
    expect(marks.length).toBeGreaterThan(0);
    for (const mark of marks) expect(mark.textContent).toBe(TERM);
  });

  it("บันทึกที่มี <script> แสดงเป็นตัวหนังสือ ไม่กลายเป็นแท็ก", async () => {
    const scripty = searchRow("c9", "ลูกค้าเจ้าปัญหา", "บริษัท ค จำกัด", NOTE_SCRIPTY);
    renderPanel({ search: () => jsonResponse(searchResponse([scripty])) });
    await search();

    // Visible as characters …
    expect(normalised(screen.getByRole("table"))).toContain("<script>alert(1)</script>");
    // … and never as an element. React escaped it; nothing here uses
    // dangerouslySetInnerHTML.
    expect(document.querySelectorAll("script")).toHaveLength(0);
    expect(screen.getByRole("table").querySelector("script")).toBeNull();
  });

  it("เมื่อชนเพดานแถว บอกว่ายังเหลืออีกกี่ราย ไม่ตัดทิ้งเงียบๆ และไม่พูดถึงการแทนที่", async () => {
    renderPanel({
      search: () =>
        jsonResponse(
          searchResponse([ROW_A, ROW_B], { total: 42, hidden: 40, cap: 2, totalMatches: 60 })
        ),
    });
    await search();

    const text = normalised(screen.getByLabelText("ค้นหาคำในบันทึกลูกค้า"));
    expect(text).toContain("พบใน 42 ราย รวม 60 จุด");
    expect(text).toContain("แสดงได้ 2 ราย ยังมีอีก 40 ราย ที่ไม่ได้แสดง");
    expect(text).toContain("กรุณาระบุคำค้นให้แคบลงแล้วค้นอีกครั้ง");
    // The old clause about what "แทนที่ทั้งหมด" would cover is gone with it.
    expect(text).not.toContain("แทนที่");
    expect(text).not.toContain("จะแก้เฉพาะ");
  });

  it("ไม่พบเลย: บอกว่าไม่พบคำนั้น ไม่มีตาราง", async () => {
    renderPanel({ search: () => jsonResponse(searchResponse([])) });
    fireEvent.change(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"), {
      target: { value: TERM },
    });
    fireEvent.submit(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"));
    await screen.findByText(/ไม่พบคำว่า/);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("บันทึกที่ยาวเกินจนค้นไม่ได้ถูกรายงาน ไม่ถูกนับเป็น “ไม่เจอ”", async () => {
    renderPanel({
      search: () => jsonResponse(searchResponse([ROW_A], { skippedOversize: 3 })),
    });
    await search();
    expect(normalised(screen.getByLabelText("ค้นหาคำในบันทึกลูกค้า"))).toContain(
      "มีบันทึกของ 3 ราย ที่ยาวเกินกว่าจะค้นได้อย่างปลอดภัย"
    );
  });
});

// ── Results follow a note edited from them ──────────────────────────────────

describe("ผลค้นหาตามหลังการแก้บันทึก (refreshKey)", () => {
  it("เมื่อ refreshKey เปลี่ยน ค้นคำเดิมใหม่ 1 ครั้ง — แถวที่ไม่มีคำนั้นแล้วหายไป และไม่วนซ้ำ", async () => {
    let rows = [ROW_A, ROW_B];
    const { fetchMock, setRefreshKey } = renderPanel({
      search: () => jsonResponse(searchResponse(rows)),
    });
    await search();
    expect(searchCalls(fetchMock)).toHaveLength(1);
    expect(screen.getByText("สมชาย ใจดี")).toBeInTheDocument();

    // The admin opened สมชาย from the results and took the word out of his
    // note: the database now answers with the other customer only.
    rows = [ROW_B];
    setRefreshKey(1);

    await waitFor(() => expect(searchCalls(fetchMock)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText("สมชาย ใจดี")).not.toBeInTheDocument());
    expect(screen.getByText("สมหญิง รักดี")).toBeInTheDocument();
    // The SAME term, byte for byte.
    expect(termOf(searchCalls(fetchMock)[1])).toBe(TERM);

    // And it stops there — one bump, one re-search, no loop.
    await letTheDebounceRun();
    expect(searchCalls(fetchMock)).toHaveLength(2);
  });

  it("แก้บันทึกแล้วตัวอย่างข้อความ (snippet) ของรายนั้นเปลี่ยนตาม", async () => {
    const NOTE_A2 = "7/9/26 ลูกค้าถามเรื่องเวอร์เนียรุ่นใหม่ ส่งแคตตาล็อกไปแล้ว";
    let rows = [ROW_A];
    const { fetchMock, setRefreshKey } = renderPanel({
      search: () => jsonResponse(searchResponse(rows)),
    });
    await search();
    expect(normalised(screen.getByRole("table"))).toContain("ส่งเวอร์เนีย 2 ตัว");

    rows = [searchRow("c1", "สมชาย ใจดี", "บริษัท ก จำกัด", NOTE_A2)];
    setRefreshKey(1);

    await waitFor(() => expect(searchCalls(fetchMock)).toHaveLength(2));
    await waitFor(() => expect(normalised(screen.getByRole("table"))).toContain("รุ่นใหม่"));
    expect(normalised(screen.getByRole("table"))).not.toContain("ส่งเวอร์เนีย 2 ตัว");
  });

  it("ค้นเจอไม่มีแถวเหลือ → บอกว่าไม่พบคำนั้นแล้ว", async () => {
    let rows = [ROW_A];
    const { setRefreshKey } = renderPanel({ search: () => jsonResponse(searchResponse(rows)) });
    await search();

    rows = [];
    setRefreshKey(1);

    await screen.findByText(/ไม่พบคำว่า/);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("ยังไม่เคยค้นอะไร → refreshKey เปลี่ยนก็ไม่ยิงคำขอ", async () => {
    const { fetchMock, setRefreshKey } = renderPanel();
    setRefreshKey(1);
    setRefreshKey(2);
    await letTheDebounceRun();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("ช่องค้นว่างอยู่ (ลบคำออกแล้ว) → refreshKey เปลี่ยนก็ไม่ยิงคำขอ", async () => {
    const { fetchMock, setRefreshKey } = renderPanel();
    await search();
    expect(searchCalls(fetchMock)).toHaveLength(1);

    fireEvent.change(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"), {
      target: { value: "" },
    });
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    setRefreshKey(1);
    await letTheDebounceRun();
    expect(searchCalls(fetchMock)).toHaveLength(1);
  });

  it("การค้นที่ยังค้างอยู่ตอนบันทึก (ผลเก่า) ถูกยกเลิก แล้วค้นใหม่ แทนที่จะโชว์ข้อมูลก่อนแก้", async () => {
    // A fetch that stays open until the test settles it, and rejects the way a
    // real one does when its signal is aborted.
    const pending: Array<(r: Response) => void> = [];
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          pending.push(resolve);
          init?.signal?.addEventListener("abort", () =>
            reject(abortError())
          );
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    const props = {
      onToast: vi.fn(),
      onOpenCustomer: vi.fn(),
      onUnauthorized: vi.fn(),
    };
    const { rerender } = render(<CustomerNoteSearchPanel {...props} refreshKey={0} />);

    fireEvent.change(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"), {
      target: { value: TERM },
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const firstSignal = (fetchMock.mock.calls[0][1] as RequestInit).signal as AbortSignal;
    expect(firstSignal.aborted).toBe(false);

    // The note is saved while that first answer is still on its way: it can
    // only describe the note as it was BEFORE the save.
    rerender(<CustomerNoteSearchPanel {...props} refreshKey={1} />);
    expect(firstSignal.aborted).toBe(true);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    pending[1](jsonResponse(searchResponse([ROW_B])));
    await screen.findByRole("table");
    expect(screen.getByText("สมหญิง รักดี")).toBeInTheDocument();
    expect(screen.queryByText("สมชาย ใจดี")).not.toBeInTheDocument();
    expect(props.onToast).not.toHaveBeenCalled(); // an abort is not an error
  });
});

// ── The page's own search is untouched ──────────────────────────────────────

describe("หน้ารายชื่อลูกค้า", () => {
  const CUSTOMERS = [
    {
      id: "c1",
      companyId: "co1",
      companyName: "บริษัท ก จำกัด",
      name: "สมชาย ใจดี",
      department: "ฝ่ายแล็บ",
      phone: "020000001",
      email: "somchai@example.com",
      note: NOTE_A,
    },
    {
      id: "c2",
      companyId: "co2",
      companyName: "บริษัท ข จำกัด",
      name: "สมหญิง รักดี",
      department: "จัดซื้อ",
      phone: "020000002",
      email: "somying@example.com",
      note: NOTE_B,
    },
  ];

  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/customers") {
          return { ok: true, status: 200, json: async () => CUSTOMERS };
        }
        return { ok: true, status: 200, json: async () => [] };
      })
    );
  });

  it("ช่องค้นชื่อลูกค้า/ชื่อบริษัทเดิมยังกรองเหมือนเดิมทุกประการ", async () => {
    render(<Customers />);
    await waitFor(() => expect(screen.getByText("สมชาย ใจดี")).toBeInTheDocument());

    const box = screen.getByRole("textbox", { name: "ค้นหาลูกค้า" });

    // By customer name.
    fireEvent.change(box, { target: { value: "สมหญิง" } });
    expect(screen.queryByText("สมชาย ใจดี")).not.toBeInTheDocument();
    expect(screen.getByText("สมหญิง รักดี")).toBeInTheDocument();

    // By company name — the same one box, exactly as before.
    fireEvent.change(box, { target: { value: "บริษัท ก" } });
    expect(screen.getByText("สมชาย ใจดี")).toBeInTheDocument();
    expect(screen.queryByText("สมหญิง รักดี")).not.toBeInTheDocument();

    // Cleared: everybody is back.
    fireEvent.change(box, { target: { value: "" } });
    expect(screen.getByText("สมชาย ใจดี")).toBeInTheDocument();
    expect(screen.getByText("สมหญิง รักดี")).toBeInTheDocument();
  });
});

// ════════════════════════════════════════════════════════════════════════════
// The panel under the props the REAL page passes
//
// `renderPanel` above hands the component `vi.fn()`s, which are stable for the
// life of the test — and stable props are exactly what hid a bug once.
// `app/customers/page.tsx` passes `onToast={showToast}` and
// `onUnauthorized={() => router.replace(…)}`: functions that are NEW on every
// render of the page. Held in `runSearch`'s dependency list they made ANY page
// re-render tear down the debounce effect, re-fire the search and abort a
// request the admin was waiting on. The props are held in refs now.
// ════════════════════════════════════════════════════════════════════════════

/** The prop shapes `app/customers/page.tsx` really uses: nothing memoised, and
 *  a toast that re-renders the parent. */
function UnstableParent() {
  const [toast, setToast] = useState<string | null>(null);
  const [renders, setRenders] = useState(0);
  return (
    <div>
      {toast && <p data-testid="page-toast">{toast}</p>}
      <button type="button" onClick={() => setRenders((n) => n + 1)}>
        re-render parent ({renders})
      </button>
      <CustomerNoteSearchPanel
        onToast={(message) => setToast(message)}
        onOpenCustomer={(customerId) => setToast(customerId)}
        onUnauthorized={() => setToast("unauthorized")}
      />
    </div>
  );
}

describe("หน้าแม่เรนเดอร์ใหม่ ผลค้นหาต้องไม่ถูกค้นซ้ำหรือถูกยกเลิก", () => {
  it("ไม่ยิงค้นหาซ้ำเพิ่มเพราะหน้าแม่เรนเดอร์ใหม่ (โทสต์ / ปุ่มอื่นในหน้า)", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/customers/note-search")) {
        return jsonResponse(searchResponse([ROW_A, ROW_B]));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<UnstableParent />);

    fireEvent.change(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"), {
      target: { value: TERM },
    });
    await screen.findByRole("table");

    // A toast (the page re-renders with brand-new prop identities) …
    fireEvent.click(screen.getAllByRole("button", { name: "เปิดดูลูกค้า" })[0]);
    expect(screen.getByTestId("page-toast").textContent).toBe("c1");
    // … and an unrelated state change in the parent.
    fireEvent.click(screen.getByRole("button", { name: /re-render parent/ }));
    await letTheDebounceRun();

    // Exactly the one search the debounce made. A second would be the parent's
    // re-render leaking into this component.
    expect(searchCalls(fetchMock)).toHaveLength(1);
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("การค้นที่กำลังรออยู่ไม่ถูกยกเลิกเพราะหน้าแม่เรนเดอร์ใหม่", async () => {
    let settle!: (r: Response) => void;
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          settle = resolve;
          init?.signal?.addEventListener("abort", () =>
            reject(abortError())
          );
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<UnstableParent />);

    fireEvent.change(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"), {
      target: { value: TERM },
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const signal = (fetchMock.mock.calls[0][1] as RequestInit).signal as AbortSignal;

    // The page's 3-second toast timer, a save, anything: the parent re-renders
    // while the admin is still waiting for the answer.
    fireEvent.click(screen.getByRole("button", { name: /re-render parent/ }));
    await letTheDebounceRun();
    expect(signal.aborted).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    settle(jsonResponse(searchResponse([ROW_A])));
    await screen.findByRole("table");
    expect(screen.getByText("สมชาย ใจดี")).toBeInTheDocument();
  });
});

// ════════════════════════════════════════════════════════════════════════════
// เปลี่ยนคำนี้… — the guided word change (owner 2026-12-04)
//
//   ค้นหาในบันทึก: [ เวอร์ ]
//   พบใน 3 ราย รวม 4 จุด                         [ เปลี่ยนคำนี้… ]
//   ── after pressing it ──
//   เปลี่ยน “เวอร์” เป็น [ เวอร์เนีย ]
//   ☑ คุณสมชาย (บริษัท A)  …ขอใบเสนอราคา ~~เวอร์~~ เวอร์เนีย 23
//   ☑ คุณสมศรี (บริษัท B)  …ส่ง ~~เวอร์~~ เวอร์เนีย ให้ลูกค้าแล้ว
//      (ข้าม 1 จุดที่เป็น “เวอร์เนีย” อยู่แล้ว)
//   ☐ คุณสมปอง (บริษัท C)  ไม่มีจุดต้องเปลี่ยน
//                                    [ ยกเลิก ]  [ เปลี่ยน 2 ราย ]
//   ── after ──
//   ✓ เปลี่ยนแล้ว 2 ราย   [ เลิกทำ ]
// ════════════════════════════════════════════════════════════════════════════

const WORD = "เวอร์";
const NEW_WORD = "เวอร์เนีย";

const NOTE_1 = "ขอใบเสนอราคา เวอร์ 23";
const NOTE_2 = "ส่ง เวอร์ ให้ลูกค้าแล้ว และส่งเวอร์เนีย ไปแล้ว";
const NOTE_3 = "ส่งเวอร์เนีย ให้ลูกค้าแล้ว";

const fixtureRow = (id: string, name: string, company: string, note: string) =>
  searchRow(id, name, company, note, { term: WORD });

const ROW_1 = fixtureRow("c1", "คุณสมชาย", "บริษัท A", NOTE_1);
const ROW_2 = fixtureRow("c2", "คุณสมศรี", "บริษัท B", NOTE_2);
const ROW_3 = fixtureRow("c3", "คุณสมปอง", "บริษัท C", NOTE_3);

const wordResponse = (rows: CustomerNoteSearchRow[], overrides?: Partial<CustomerNoteSearchResponse>) =>
  searchResponse(rows, { term: WORD, ...overrides });

const NEW_NOTE_1 = "ขอใบเสนอราคา เวอร์เนีย 23";
const NEW_NOTE_2 = "ส่ง เวอร์เนีย ให้ลูกค้าแล้ว และส่งเวอร์เนีย ไปแล้ว";

function replacedResult(id: string, name: string, note: string, revisionId: string) {
  return {
    customerId: id,
    customerName: name,
    status: "replaced",
    matchCount: 1,
    resultLength: note.length,
    code: null,
    reason: "",
    revisionId,
    note,
  };
}

function refusedResult(id: string, name: string, code: string, reason: string) {
  return {
    customerId: id,
    customerName: name,
    status: "refused",
    matchCount: 0,
    resultLength: 0,
    code,
    reason,
    revisionId: null,
    note: null,
  };
}

const replaceReport = (results: Array<Record<string, unknown>>) => ({
  replacedCount: results.filter((r) => r.status === "replaced").length,
  unchangedCount: results.filter((r) => r.status === "unchanged").length,
  refusedCount: results.filter((r) => r.status === "refused").length,
  results,
});

const undoReport = (results: Array<Record<string, unknown>>) => ({
  restoredCount: results.filter((r) => r.status === "restored").length,
  refusedCount: results.filter((r) => r.status === "refused").length,
  results,
});

const STRIP = "ผลการเปลี่ยนคำในบันทึก";

/** The search box, then the results the mocked server answers with. */
async function searchWord(): Promise<void> {
  await search(WORD);
}

const changeButton = () => screen.getByRole("button", { name: "เปลี่ยนคำนี้…" });
const wordBox = () => screen.getByLabelText(/เปลี่ยน “เวอร์” เป็น/) as HTMLInputElement;
const typeWord = (value: string) => fireEvent.change(wordBox(), { target: { value } });
const rowOf = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
const tick = (name: string) => screen.getByRole("checkbox", { name: `เลือก ${name}` }) as HTMLInputElement;
const footerButton = (name: string | RegExp) => screen.getByRole("button", { name });
const confirmBox = () =>
  screen.getByText("เปลี่ยนคำในบันทึกลูกค้า").closest('div[class*="z-[100]"]') as HTMLElement;

async function enterChangeMode() {
  await searchWord();
  fireEvent.click(changeButton());
}

function bodyOf(fetchMock: Harness["fetchMock"], url: string) {
  const call = fetchMock.mock.calls.find((c) => String(c[0]) === url);
  return call
    ? { init: call[1] as RequestInit, body: JSON.parse(String((call[1] as RequestInit).body)) }
    : null;
}
const replaceCall = (fetchMock: Harness["fetchMock"]) => bodyOf(fetchMock, "/api/customers/note-replace");
const undoCall = (fetchMock: Harness["fetchMock"]) => bodyOf(fetchMock, "/api/customers/note-replace/undo");

describe("เปลี่ยนคำนี้… — two beats: search first, change only from the button", () => {
  it("ค้นเจอแล้วมีปุ่ม “เปลี่ยนคำนี้…” ข้างจำนวน — และยังไม่มีช่องคำใหม่ ไม่มีช่องติ๊ก จนกว่าจะกด", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await searchWord();

    const button = changeButton();
    // Secondary, not alarming: an orange outline — never a red button.
    expect(button.className).toContain("border-orange");
    expect(button.className).not.toContain("bg-red");
    expect(button.className).not.toContain("text-red");

    expect(screen.queryByLabelText(/เปลี่ยน “เวอร์” เป็น/)).not.toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /^เปลี่ยน \d+ ราย$/ })).not.toBeInTheDocument();
    // The count line is still there, and the button sits with it.
    expect(normalised(screen.getByLabelText("ค้นหาคำในบันทึกลูกค้า"))).toContain("พบใน 3 ราย รวม 4 จุด");
  });

  it("ยังไม่ได้ค้น / ไม่พบเลย → ไม่มีปุ่ม", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([])) });
    expect(screen.queryByRole("button", { name: "เปลี่ยนคำนี้…" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"), { target: { value: WORD } });
    await screen.findByText(/ไม่พบคำว่า/);
    expect(screen.queryByRole("button", { name: "เปลี่ยนคำนี้…" })).not.toBeInTheDocument();
  });

  it("การค้นหาอย่างเดียวยังยิงแค่ GET — ไม่มีคำขอเขียนจนกว่าจะกดยืนยัน", async () => {
    const { fetchMock } = renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(NEW_WORD);
    for (const call of fetchMock.mock.calls) {
      expect(String(call[0])).toContain("/api/customers/note-search");
      expect(call[1]?.method ?? "GET").toBe("GET");
    }
  });
});

describe("เปลี่ยนคำนี้… — the change mode", () => {
  it("กดแล้ว: แถบ “เปลี่ยน “เวอร์” เป็น [ช่อง]” โฟกัสอยู่ที่ช่อง ทุกแถวถูกติ๊ก ปุ่มยืนยันยังกดไม่ได้", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();

    const box = wordBox();
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("");
    expect(box.maxLength).toBe(500);
    // "เปลี่ยนคำนี้…" has done its job and gives way to the bar.
    expect(screen.queryByRole("button", { name: "เปลี่ยนคำนี้…" })).not.toBeInTheDocument();

    for (const name of ["คุณสมชาย", "คุณสมศรี", "คุณสมปอง"]) expect(tick(name).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: "เลือกทั้งหมด" }) as HTMLInputElement).checked).toBe(true);

    // The word is empty, so it says what to do — as a hint, not a red error.
    const hint = screen.getByText(/กรุณาพิมพ์คำใหม่/);
    expect(hint.textContent).toContain("ถ้าต้องการลบคำ ให้เปิดแก้ในหน้าต่างลูกค้าทีละราย");
    expect(hint).not.toHaveAttribute("role", "alert");

    expect(footerButton("เปลี่ยน 3 ราย")).toBeDisabled();
    expect(footerButton("ยกเลิก")).toBeEnabled();
  });

  it("ตารางมีคอลัมน์ติ๊ก (หัวตาราง “เลือกทั้งหมด”) แล้วตามด้วยคอลัมน์เดิม", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["", "ชื่อลูกค้า", "บริษัท", "จำนวนที่เจอ", "ข้อความรอบๆ คำที่เจอ", "จัดการ"]);
    // ... and the way into the customer is still on the row.
    expect(within(rowOf("คุณสมชาย")).getByRole("button", { name: "เปิดดูลูกค้า" })).toBeInTheDocument();
  });

  it("ก่อนพิมพ์คำใหม่ แถวยังแสดงข้อความที่ค้นเจอ (ไฮไลต์) ไม่ใช่ช่องว่าง", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    expect(within(rowOf("คุณสมชาย")).getByText(WORD, { selector: "mark" })).toBeInTheDocument();
    expect(rowOf("คุณสมชาย").querySelector("del")).toBeNull();
  });

  it("ยกเลิก → กลับไปหน้าค้นหาเฉยๆ ผลยังอยู่ และกดใหม่คำใหม่ว่างอีกครั้ง", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(NEW_WORD);
    fireEvent.click(footerButton("ยกเลิก"));

    expect(screen.queryByLabelText(/เปลี่ยน “เวอร์” เป็น/)).not.toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.getByText("คุณสมศรี")).toBeInTheDocument();
    fireEvent.click(changeButton());
    expect(wordBox().value).toBe("");
  });

  it("เริ่มค้นคำใหม่ (พิมพ์ในช่องค้นหา) = ออกจากโหมดเปลี่ยนคำ", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    expect(screen.getByLabelText(/เปลี่ยน “เวอร์” เป็น/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"), { target: { value: "เวอร์เ" } });
    expect(screen.queryByLabelText(/เปลี่ยน “เวอร์” เป็น/)).not.toBeInTheDocument();
  });

  it("ผลค้นเกินเพดาน → บอกว่าจะเปลี่ยนเฉพาะรายที่เห็นบนจอนี้", async () => {
    renderPanel({
      search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3], { total: 140, hidden: 137, cap: 3 })),
    });
    await enterChangeMode();
    expect(normalised(screen.getByLabelText("ค้นหาคำในบันทึกลูกค้า"))).toContain(
      "จะเปลี่ยนเฉพาะ 3 รายที่เห็นบนจอนี้"
    );
  });

  it("ไม่มี <select> ในหน้านี้ — ไม่ใช้ dropdown ของระบบปฏิบัติการ", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(NEW_WORD);
    expect(document.querySelector("select")).toBeNull();
  });
});

describe("เปลี่ยนคำนี้… — the live preview, inside each customer's own text", () => {
  it("พิมพ์คำใหม่ → คำเก่าขีดฆ่าสีแดง คำใหม่สีเขียว อยู่ในข้อความของรายนั้นเอง", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(NEW_WORD);

    const row = rowOf("คุณสมชาย");
    const del = within(row).getByText(WORD, { selector: "del" });
    const ins = within(row).getByText(NEW_WORD, { selector: "ins" });
    expect(del.className).toContain("line-through");
    expect(del.className).toContain("text-red");
    expect(ins.className).toContain("text-green");
    expect(ins.className).toContain("no-underline");
    // The words around it are the customer's own.
    expect(normalised(row)).toContain("ขอใบเสนอราคา");
    expect(normalised(row)).toContain("23");
    // The search highlight gives way to the preview in a row that will change.
    expect(row.querySelector("mark")).toBeNull();
  });

  it("แก้คำใหม่ทีละตัว → ตัวอย่างเปลี่ยนตามทันที", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1])) });
    await enterChangeMode();
    typeWord("เวอร์เ");
    expect(within(rowOf("คุณสมชาย")).getByText("เวอร์เ", { selector: "ins" })).toBeInTheDocument();
    typeWord("คาลิปเปอร์");
    const row = rowOf("คุณสมชาย");
    expect(within(row).getByText("คาลิปเปอร์", { selector: "ins" })).toBeInTheDocument();
    expect(within(row).queryByText("เวอร์เ", { selector: "ins" })).not.toBeInTheDocument();
  });

  it("จุดที่เป็นคำใหม่อยู่แล้ว (“เวอร์” ใน “เวอร์เนีย”) ถูกข้าม และแถวบอกว่าข้ามกี่จุด", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(NEW_WORD);

    // คุณสมศรี: one bare เวอร์ (changed), one inside เวอร์เนีย (skipped).
    const row2 = rowOf("คุณสมศรี");
    expect(within(row2).getAllByText(WORD, { selector: "del" })).toHaveLength(1);
    expect(normalised(row2)).toContain("(ข้าม 1 จุดที่เป็น “เวอร์เนีย” อยู่แล้ว)");
    // Never "เวอร์เนียเนีย" anywhere on screen.
    expect(normalised(screen.getByRole("table"))).not.toContain("เนียเนีย");
  });

  it("แถวที่ไม่มีจุดต้องเปลี่ยนเลย: ติ๊กไม่ได้ ไม่ถูกติ๊ก และบอกเหตุผล", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(NEW_WORD);

    const row3 = rowOf("คุณสมปอง");
    expect(tick("คุณสมปอง").checked).toBe(false);
    expect(tick("คุณสมปอง")).toBeDisabled();
    expect(normalised(row3)).toContain("ไม่มีจุดต้องเปลี่ยน");
    expect(normalised(row3)).toContain("(ข้าม 1 จุดที่เป็น “เวอร์เนีย” อยู่แล้ว)");
    // The other two stay ticked, and the button counts only them.
    expect(tick("คุณสมชาย").checked).toBe(true);
    expect(tick("คุณสมศรี").checked).toBe(true);
    expect(footerButton("เปลี่ยน 2 ราย")).toBeEnabled();
  });

  it("เกิน 2 จุดในรายเดียว → แสดง 2 จุดแล้วบอก “…และอีก n จุด”", async () => {
    const many = fixtureRow("c4", "คุณสมบัติ", "บริษัท D", "เวอร์ ก เวอร์ ข เวอร์ ค เวอร์ ง");
    renderPanel({ search: () => jsonResponse(wordResponse([many])) });
    await enterChangeMode();
    typeWord("คาลิปเปอร์");
    const row = rowOf("คุณสมบัติ");
    expect(row.querySelectorAll("del")).toHaveLength(2);
    expect(normalised(row)).toContain("…และอีก 2 จุด");
  });

  it("ข้อความที่หน้าตาเป็น HTML แสดงเป็นตัวหนังสือ ไม่กลายเป็นแท็ก", async () => {
    const scripty = fixtureRow("c9", "คุณเจ้าปัญหา", "บริษัท Z", "ส่งมาว่า <script>alert(1)</script> เวอร์ ราคาเท่าไร");
    renderPanel({ search: () => jsonResponse(wordResponse([scripty])) });
    await enterChangeMode();
    typeWord(NEW_WORD);

    expect(normalised(screen.getByRole("table"))).toContain("<script>alert(1)</script>");
    expect(document.querySelectorAll("script")).toHaveLength(0);
    expect(screen.getByRole("table").querySelector("script")).toBeNull();
    // The new word is text too: typing markup does not make an element.
    typeWord("<img src=x onerror=alert(1)>");
    expect(document.querySelector("img")).toBeNull();
    expect(normalised(screen.getByRole("table"))).toContain("<img src=x onerror=alert(1)>");
  });

  it("คำแทนที่ที่หน้าตาเป็นแท็ก HTML → เตือนใต้ช่องว่าผลจริงอาจต่างจากตัวอย่าง", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1])) });
    await enterChangeMode();
    typeWord("<b>เวอร์เนีย</b>");
    expect(screen.getByText(/ดูเหมือนแท็ก HTML/)).toBeInTheDocument();
    typeWord("เวอร์เนีย");
    expect(screen.queryByText(/ดูเหมือนแท็ก HTML/)).not.toBeInTheDocument();
  });
});

describe("เปลี่ยนคำนี้… — the new word is checked before anything can be sent", () => {
  it("คำว่าง: ปุ่มยืนยันกดไม่ได้ และบอกวิธีลบคำ (ไม่ใช่ toast)", async () => {
    const { onToast } = renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(NEW_WORD);
    expect(footerButton("เปลี่ยน 2 ราย")).toBeEnabled();
    typeWord("");
    expect(footerButton(/^เปลี่ยน \d+ ราย$/)).toBeDisabled();
    expect(screen.getByText(/กรุณาพิมพ์คำใหม่/)).toBeInTheDocument();
    expect(onToast).not.toHaveBeenCalled();
  });

  it("คำใหม่เหมือนคำเดิม → ข้อความสีแดงใต้ช่อง และปุ่มกดไม่ได้", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(WORD);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("คำใหม่เหมือนคำเดิม");
    expect(footerButton(/^เปลี่ยน \d+ ราย$/)).toBeDisabled();
  });

  it("คำใหม่ยาวเกินเพดาน → ปฏิเสธด้วยข้อความเดียวกับเซิร์ฟเวอร์", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1])) });
    await enterChangeMode();
    // The input stops typing at 500, but a paste can still reach the handler.
    typeWord("ก".repeat(501));
    expect(screen.getByRole("alert").textContent).toContain("ยาวเกินไป");
    expect(footerButton(/^เปลี่ยน \d+ ราย$/)).toBeDisabled();
  });

  it("คำนวณตัวอย่างไม่สำเร็จ (เช่นหมดเวลา) → ข้อความไทยในแถบ ปุ่มกดไม่ได้ และหน้าไม่พัง", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    previewFailure.message = "คำค้นนี้ใช้เวลาประมวลผลนานผิดปกติ ขณะกำลังตรวจบันทึกของ “คุณสมชาย”";
    typeWord(NEW_WORD);

    expect(screen.getByRole("alert").textContent).toContain("นานผิดปกติ");
    expect(footerButton(/^เปลี่ยน \d+ ราย$/)).toBeDisabled();
    // The table is still there, as search results.
    expect(screen.getByText("คุณสมศรี")).toBeInTheDocument();
  });
});

describe("เปลี่ยนคำนี้… — choosing who", () => {
  it("เอาติ๊กออกจากรายใด → ปุ่มนับน้อยลง และ “เลือกทั้งหมด” หลุดจากติ๊ก", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(NEW_WORD);
    expect(footerButton("เปลี่ยน 2 ราย")).toBeEnabled();

    fireEvent.click(tick("คุณสมชาย"));
    expect(tick("คุณสมชาย").checked).toBe(false);
    expect(footerButton("เปลี่ยน 1 ราย")).toBeEnabled();
    expect((screen.getByRole("checkbox", { name: "เลือกทั้งหมด" }) as HTMLInputElement).checked).toBe(false);

    fireEvent.click(tick("คุณสมศรี"));
    expect(footerButton("เปลี่ยน 0 ราย")).toBeDisabled();
  });

  it("“เลือกทั้งหมด”: ติ๊กทุกแถวที่เปลี่ยนได้ / เอาออกทั้งหมด — ไม่แตะแถวที่ไม่มีจุดต้องเปลี่ยน", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(NEW_WORD);

    const all = screen.getByRole("checkbox", { name: "เลือกทั้งหมด" }) as HTMLInputElement;
    expect(all.checked).toBe(true);
    fireEvent.click(all);
    expect(tick("คุณสมชาย").checked).toBe(false);
    expect(tick("คุณสมศรี").checked).toBe(false);
    expect(tick("คุณสมปอง").checked).toBe(false); // it never was, and still is not
    expect(footerButton("เปลี่ยน 0 ราย")).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "เลือกทั้งหมด" }));
    expect(tick("คุณสมชาย").checked).toBe(true);
    expect(tick("คุณสมศรี").checked).toBe(true);
    expect(tick("คุณสมปอง").checked).toBe(false);
    expect(footerButton("เปลี่ยน 2 ราย")).toBeEnabled();
  });

  it("แถวที่ถูกเอาติ๊กออกยังคงไม่ติ๊กเมื่อแก้คำใหม่ต่อ", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord("เวอร์เ");
    fireEvent.click(tick("คุณสมชาย"));
    typeWord(NEW_WORD);
    expect(tick("คุณสมชาย").checked).toBe(false);
    expect(tick("คุณสมศรี").checked).toBe(true);
  });
});

describe("เปลี่ยนคำนี้… — the short confirm", () => {
  it("หนึ่งบรรทัด: เปลี่ยน “เวอร์” เป็น “เวอร์เนีย” ใน 2 ราย (2 จุด) — ข้าม 1 จุด และปุ่มบอกจำนวน", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2, ROW_3])) });
    await enterChangeMode();
    typeWord(NEW_WORD);
    fireEvent.click(footerButton("เปลี่ยน 2 ราย"));

    const box = confirmBox();
    expect(within(box).getByRole("heading", { name: "เปลี่ยนคำในบันทึกลูกค้า" })).toBeInTheDocument();
    // Ticked rows: คุณสมชาย (1 point) and คุณสมศรี (1 point, 1 skipped).
    // คุณสมปอง has nothing to change and is not ticked.
    expect(normalised(box)).toContain("เปลี่ยน “เวอร์” เป็น “เวอร์เนีย” ใน 2 ราย (2 จุด)");
    expect(normalised(box)).toContain("ข้าม 1 จุดที่เป็นคำใหม่อยู่แล้ว");
    expect(within(box).getByRole("button", { name: "เปลี่ยน 2 ราย" })).toBeInTheDocument();
    expect(within(box).getByRole("button", { name: "ยกเลิก" })).toBeInTheDocument();
  });

  it("ไม่มีจุดที่ข้าม → ไม่พูดถึงการข้าม", async () => {
    renderPanel({ search: () => jsonResponse(wordResponse([ROW_1])) });
    await enterChangeMode();
    typeWord("คาลิปเปอร์");
    fireEvent.click(footerButton("เปลี่ยน 1 ราย"));
    expect(normalised(confirmBox())).toContain("เปลี่ยน “เวอร์” เป็น “คาลิปเปอร์” ใน 1 ราย (1 จุด)");
    expect(normalised(confirmBox())).not.toContain("ข้าม");
  });

  it("ยกเลิกในหน้ายืนยัน → ปิด ไม่ส่งอะไร และยังอยู่ในโหมดเปลี่ยนคำ", async () => {
    const { fetchMock } = renderPanel({ search: () => jsonResponse(wordResponse([ROW_1, ROW_2])) });
    await enterChangeMode();
    typeWord(NEW_WORD);
    fireEvent.click(footerButton("เปลี่ยน 2 ราย"));
    fireEvent.click(within(confirmBox()).getByRole("button", { name: "ยกเลิก" }));

    expect(screen.queryByText("เปลี่ยนคำในบันทึกลูกค้า")).not.toBeInTheDocument();
    expect(replaceCall(fetchMock)).toBeNull();
    expect(wordBox().value).toBe(NEW_WORD);
  });
});

describe("เปลี่ยนคำนี้… — sending it, and the strip afterwards", () => {
  /** Runs the happy path up to and including the confirm. */
  async function change(options: {
    rows?: CustomerNoteSearchRow[];
    untick?: string[];
    replace: (body: Record<string, unknown>) => Response;
    undo?: (body: Record<string, unknown>) => Response;
    afterRows?: CustomerNoteSearchRow[];
  }) {
    let rows = options.rows ?? [ROW_1, ROW_2, ROW_3];
    const harness = renderPanel({
      search: () => jsonResponse(wordResponse(rows)),
      replace: (body) => {
        rows = options.afterRows ?? [ROW_3];
        return options.replace(body);
      },
      undo: options.undo,
    });
    await enterChangeMode();
    typeWord(NEW_WORD);
    for (const name of options.untick ?? []) fireEvent.click(tick(name));
    fireEvent.click(footerButton(/^เปลี่ยน \d+ ราย$/));
    await act(async () => {
      fireEvent.click(within(confirmBox()).getByRole("button", { name: /^เปลี่ยน \d+ ราย$/ }));
    });
    return harness;
  }

  const bothReplaced = () =>
    jsonResponse(
      replaceReport([
        replacedResult("c1", "คุณสมชาย", NEW_NOTE_1, "rev-1"),
        replacedResult("c2", "คุณสมศรี", NEW_NOTE_2, "rev-2"),
      ])
    );

  const undoButton = () => within(screen.getByRole("status", { name: STRIP })).getByRole("button", { name: "เลิกทำ" });
  const pressUndo = async () => {
    await act(async () => {
      fireEvent.click(undoButton());
    });
  };
  const stripText = () => normalised(screen.getByRole("status", { name: STRIP }));

  it("POST ไป note-replace: เฉพาะแถวที่ติ๊ก + expectedNote = บันทึกที่เห็นบนจอ + คำค้นที่เซิร์ฟเวอร์ตอบกลับมา", async () => {
    const { fetchMock } = await change({ untick: ["คุณสมชาย"], replace: () => bothReplaced() });
    await screen.findByRole("status", { name: STRIP });

    const call = replaceCall(fetchMock)!;
    expect(call.init.method).toBe("POST");
    expect((call.init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(call.body).toEqual({
      term: WORD,
      matchCase: false,
      useRegex: false,
      replacement: NEW_WORD,
      items: [{ customerId: "c2", expectedNote: NOTE_2 }],
    });
  });

  it("สำเร็จ: ออกจากโหมดเปลี่ยนคำ, โทสต์, แถบ “✓ เปลี่ยนแล้ว 2 ราย [เลิกทำ]”, ค้นใหม่, แจ้งหน้าให้โหลดรายชื่อใหม่", async () => {
    const { fetchMock, onToast, onNotesChanged } = await change({ replace: () => bothReplaced() });
    const strip = await screen.findByRole("status", { name: STRIP });

    expect(normalised(strip)).toContain("✓ เปลี่ยนแล้ว 2 ราย");
    expect(undoButton()).toBeEnabled();
    expect(onToast).toHaveBeenCalledWith(expect.stringContaining("เปลี่ยนคำในบันทึกแล้ว 2 ราย"), "success");

    // Out of change mode.
    expect(screen.queryByLabelText(/เปลี่ยน “เวอร์” เป็น/)).not.toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);

    // Searched again (keeping the strip): the changed customers are gone from
    // the list, the one that was already เวอร์เนีย is still there.
    await waitFor(() => expect(searchCalls(fetchMock)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText("คุณสมชาย")).not.toBeInTheDocument());
    expect(screen.getByText("คุณสมปอง")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: STRIP })).toBeInTheDocument();
    // The page is told its customer list is stale (the customer window would
    // otherwise open the OLD note).
    expect(onNotesChanged).toHaveBeenCalledTimes(1);
  });

  it("ลูกค้าที่ทำไม่ได้ถูกระบุชื่อพร้อมเหตุผล และจำนวนที่ไม่มีอะไรเปลี่ยนก็บอก", async () => {
    await change({
      replace: () =>
        jsonResponse(
          replaceReport([
            replacedResult("c1", "คุณสมชาย", NEW_NOTE_1, "rev-1"),
            refusedResult("c2", "คุณสมศรี", "stale", "บันทึกของรายนี้ถูกแก้ไขไปแล้ว"),
            {
              customerId: "c3",
              customerName: "คุณสมปอง",
              status: "unchanged",
              matchCount: 1,
              resultLength: 10,
              code: null,
              reason: "ไม่มีอะไรถูกเปลี่ยน",
              revisionId: null,
              note: null,
            },
          ])
        ),
    });
    await screen.findByRole("status", { name: STRIP });
    expect(stripText()).toContain("✓ เปลี่ยนแล้ว 1 ราย");
    expect(stripText()).toContain("คุณสมศรี");
    expect(stripText()).toContain("บันทึกของรายนี้ถูกแก้ไขไปแล้ว");
    expect(stripText()).toContain("ไม่มีอะไรเปลี่ยน 1 ราย");
  });

  it("ทำไม่ได้ทุกราย (400 ที่มีรายงาน) → ไม่มี ✓ ไม่มีปุ่มเลิกทำ แต่ระบุชื่อทุกราย", async () => {
    const { onToast, onNotesChanged } = await change({
      replace: () =>
        jsonResponse(
          replaceReport([
            refusedResult("c1", "คุณสมชาย", "stale", "บันทึกถูกแก้ไขไปแล้ว"),
            refusedResult("c2", "คุณสมศรี", "too_long", "บันทึกใหม่จะยาวเกินเพดาน"),
          ]),
          400
        ),
    });
    await screen.findByRole("status", { name: STRIP });
    expect(stripText()).toContain("ไม่ได้เปลี่ยนรายใดเลย");
    expect(stripText()).not.toContain("✓");
    expect(screen.queryByRole("button", { name: "เลิกทำ" })).not.toBeInTheDocument();
    expect(stripText()).toContain("คุณสมชาย");
    expect(stripText()).toContain("บันทึกใหม่จะยาวเกินเพดาน");
    expect(onToast).toHaveBeenCalledWith(expect.any(String), "error");
    // Nothing changed, so there is nothing for the page to re-read.
    expect(onNotesChanged).not.toHaveBeenCalled();
  });

  it("ข้อผิดพลาดที่ไม่ใช่รายงาน (เช่น 500) → โทสต์ผิดพลาด อยู่ในโหมดเปลี่ยนคำต่อ ไม่มีแถบ", async () => {
    const { onToast } = await change({
      replace: () => jsonResponse({ error: "แทนที่คำในบันทึกลูกค้าไม่สำเร็จ" }, 500),
    });
    await waitFor(() => expect(onToast).toHaveBeenCalledWith("แทนที่คำในบันทึกลูกค้าไม่สำเร็จ", "error"));
    expect(screen.queryByRole("status", { name: STRIP })).not.toBeInTheDocument();
    expect(wordBox().value).toBe(NEW_WORD);
    expect(screen.queryByText("เปลี่ยนคำในบันทึกลูกค้า")).not.toBeInTheDocument(); // the dialog closed
  });

  it("401 → ส่งต่อให้หน้าพาไปล็อกอิน", async () => {
    const { onUnauthorized } = await change({ replace: () => jsonResponse({ error: "Unauthorized" }, 401) });
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalled());
  });

  it("เลิกทำ → POST ไป note-replace/undo ด้วย customerId + revisionId + expectedNote (บันทึกที่เปลี่ยนแล้ว) ของรายที่เปลี่ยนเท่านั้น", async () => {
    const { fetchMock, onToast, onNotesChanged } = await change({
      replace: () =>
        jsonResponse(
          replaceReport([
            replacedResult("c1", "คุณสมชาย", NEW_NOTE_1, "rev-1"),
            replacedResult("c2", "คุณสมศรี", NEW_NOTE_2, "rev-2"),
            refusedResult("c3", "คุณสมปอง", "stale", "ถูกแก้ไขไปแล้ว"),
          ])
        ),
      undo: () =>
        jsonResponse(
          undoReport([
            { customerId: "c1", customerName: "คุณสมชาย", status: "restored", code: null, reason: "" },
            { customerId: "c2", customerName: "คุณสมศรี", status: "restored", code: null, reason: "" },
          ])
        ),
      afterRows: [ROW_1, ROW_2, ROW_3],
    });
    await screen.findByRole("status", { name: STRIP });
    await pressUndo();
    await waitFor(() => expect(stripText()).toContain("เลิกทำแล้ว 2 ราย"));

    const call = undoCall(fetchMock)!;
    expect(call.init.method).toBe("POST");
    expect(call.body).toEqual({
      items: [
        { customerId: "c1", revisionId: "rev-1", expectedNote: NEW_NOTE_1 },
        { customerId: "c2", revisionId: "rev-2", expectedNote: NEW_NOTE_2 },
      ],
    });

    // Undone: no second เลิกทำ.
    expect(screen.queryByRole("button", { name: "เลิกทำ" })).not.toBeInTheDocument();
    expect(onToast).toHaveBeenCalledWith(expect.stringContaining("เลิกทำแล้ว 2 ราย"), "success");
    // The list is searched again AFTER the undo (a bump right on the heels of
    // the change's own bump is one debounced search, not two) and the page
    // re-reads its customers.
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map((c) => String(c[0]));
      const undoAt = urls.indexOf("/api/customers/note-replace/undo");
      expect(urls.slice(undoAt + 1).some((u) => u.startsWith("/api/customers/note-search"))).toBe(true);
    });
    expect(onNotesChanged).toHaveBeenCalledTimes(2);
  });

  it("เลิกทำแล้วมีรายที่ถูกแก้ต่อ → ระบุชื่อ และไม่ถูกเขียนทับ", async () => {
    await change({
      replace: () => bothReplaced(),
      undo: () =>
        jsonResponse(
          undoReport([
            { customerId: "c1", customerName: "คุณสมชาย", status: "restored", code: null, reason: "" },
            {
              customerId: "c2",
              customerName: "คุณสมศรี",
              status: "refused",
              code: "stale",
              reason: "มีคนแก้บันทึกของรายนี้ต่อหลังจากเปลี่ยนคำ ระบบจึงไม่เลิกทำให้",
            },
          ])
        ),
    });
    await screen.findByRole("status", { name: STRIP });
    await pressUndo();
    await waitFor(() => expect(stripText()).toContain("เลิกทำแล้ว 1 ราย"));
    expect(stripText()).toContain("คุณสมศรี");
    expect(stripText()).toContain("มีคนแก้บันทึกของรายนี้ต่อหลังจากเปลี่ยนคำ");
  });

  it("เลิกทำล้มเหลวทั้งหมด (400 ที่มีรายงาน) → ยังบอกชื่อ ไม่ใช่โทสต์สำเร็จ", async () => {
    const { onToast } = await change({
      replace: () => bothReplaced(),
      undo: () =>
        jsonResponse(
          undoReport([
            { customerId: "c1", customerName: "คุณสมชาย", status: "refused", code: "stale", reason: "ถูกแก้ต่อแล้ว" },
            { customerId: "c2", customerName: "คุณสมศรี", status: "refused", code: "stale", reason: "ถูกแก้ต่อแล้ว" },
          ]),
          400
        ),
    });
    await screen.findByRole("status", { name: STRIP });
    onToast.mockClear();
    await pressUndo();
    await waitFor(() => expect(stripText()).toContain("ไม่ได้เลิกทำรายใดเลย"));
    expect(onToast).not.toHaveBeenCalledWith(expect.anything(), "success");
  });

  it("✕ ปิดแถบ → เลิกทำไม่ได้อีก", async () => {
    await change({ replace: () => bothReplaced() });
    const strip = await screen.findByRole("status", { name: STRIP });
    fireEvent.click(within(strip).getByRole("button", { name: "ปิด" }));
    expect(screen.queryByRole("status", { name: STRIP })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "เลิกทำ" })).not.toBeInTheDocument();
  });

  it("แถบอยู่ต่อแม้เริ่มค้นคำอื่น — เลิกทำยังใช้ได้จนกว่าจะปิด หรือเปลี่ยนคำใหม่", async () => {
    await change({ replace: () => bothReplaced() });
    await screen.findByRole("status", { name: STRIP });
    fireEvent.change(screen.getByLabelText("คำที่ต้องการค้นในบันทึกลูกค้า"), { target: { value: "อย่างอื่น" } });
    expect(screen.getByRole("button", { name: "เลิกทำ" })).toBeInTheDocument();
  });

  it("เปลี่ยนอีกครั้ง → แถบใหม่แทนแถบเก่า (เลิกทำของครั้งเก่าไม่ค้างอยู่)", async () => {
    let call = 0;
    const { onNotesChanged, fetchMock } = renderPanel({
      search: () => jsonResponse(wordResponse([ROW_1, ROW_2])),
      replace: () => {
        call += 1;
        return jsonResponse(
          replaceReport([replacedResult("c1", "คุณสมชาย", NEW_NOTE_1, call === 1 ? "rev-A" : "rev-B")])
        );
      },
      undo: () => jsonResponse(undoReport([])),
    });
    for (let i = 0; i < 2; i++) {
      await searchWord();
      if (i === 1) await screen.findAllByText("คุณสมศรี");
      fireEvent.click(changeButton());
      typeWord("คาลิปเปอร์");
      fireEvent.click(footerButton("เปลี่ยน 2 ราย"));
      await act(async () => {
        fireEvent.click(within(confirmBox()).getByRole("button", { name: "เปลี่ยน 2 ราย" }));
      });
      await waitFor(() => expect(onNotesChanged).toHaveBeenCalledTimes(i + 1));
    }
    expect(screen.getAllByRole("status", { name: STRIP })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "เลิกทำ" })).toHaveLength(1);
    // The undo that is on offer is the NEWER change's.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "เลิกทำ" }));
    });
    expect(undoCall(fetchMock)!.body.items[0].revisionId).toBe("rev-B");
  });
});

describe("เปลี่ยนคำนี้… — the results follow a save while changing (refreshKey, step 1)", () => {
  it("refreshKey เปลี่ยนระหว่างอยู่ในโหมดเปลี่ยนคำ: ค้นใหม่ ตัวอย่างคำนวณจากบันทึกใหม่ คำที่พิมพ์ไว้และติ๊กที่เอาออกยังอยู่", async () => {
    let rows = [ROW_1, ROW_2, ROW_3];
    const { fetchMock, setRefreshKey } = renderPanel({ search: () => jsonResponse(wordResponse(rows)) });
    await enterChangeMode();
    typeWord(NEW_WORD);
    fireEvent.click(tick("คุณสมชาย"));
    expect(footerButton("เปลี่ยน 1 ราย")).toBeEnabled();

    // คุณสมชาย's note is edited in the customer window and saved.
    rows = [fixtureRow("c1", "คุณสมชาย", "บริษัท A", "ขอใบเสนอราคา เวอร์ 99 ชุด"), ROW_2, ROW_3];
    setRefreshKey(1);

    await waitFor(() => expect(searchCalls(fetchMock)).toHaveLength(2));
    await waitFor(() => expect(normalised(rowOf("คุณสมชาย"))).toContain("99 ชุด"));
    // Still in change mode, with the word the admin typed.
    expect(wordBox().value).toBe(NEW_WORD);
    // The preview is built from the NEW note ...
    expect(within(rowOf("คุณสมชาย")).getByText(NEW_WORD, { selector: "ins" })).toBeInTheDocument();
    // ... and the row stays unticked: the admin's choice survives the refresh.
    expect(tick("คุณสมชาย").checked).toBe(false);
    expect(footerButton("เปลี่ยน 1 ราย")).toBeEnabled();
  });

  it("แถวที่หายไปจากผลค้น ก็หายจากรายการที่จะเปลี่ยน — ไม่ส่ง expectedNote เก่า", async () => {
    let rows = [ROW_1, ROW_2];
    const { fetchMock, setRefreshKey } = renderPanel({
      search: () => jsonResponse(wordResponse(rows)),
      replace: () => jsonResponse(replaceReport([replacedResult("c2", "คุณสมศรี", NEW_NOTE_2, "rev-2")])),
    });
    await enterChangeMode();
    typeWord(NEW_WORD);

    rows = [ROW_2];
    setRefreshKey(1);
    await waitFor(() => expect(screen.queryByText("คุณสมชาย")).not.toBeInTheDocument());
    expect(footerButton("เปลี่ยน 1 ราย")).toBeEnabled();

    fireEvent.click(footerButton("เปลี่ยน 1 ราย"));
    await act(async () => {
      fireEvent.click(within(confirmBox()).getByRole("button", { name: "เปลี่ยน 1 ราย" }));
    });
    await screen.findByRole("status", { name: STRIP });
    expect(replaceCall(fetchMock)!.body.items).toEqual([{ customerId: "c2", expectedNote: NOTE_2 }]);
  });

  it("ผลค้นใหม่ไม่เหลือแถวเลย → ออกจากโหมดเปลี่ยนคำ ไม่ค้างอยู่ในสภาพไม่มีแถว", async () => {
    let rows = [ROW_1];
    const { setRefreshKey } = renderPanel({ search: () => jsonResponse(wordResponse(rows)) });
    await enterChangeMode();
    typeWord(NEW_WORD);

    rows = [];
    setRefreshKey(1);
    await screen.findByText(/ไม่พบคำว่า/);
    expect(screen.queryByLabelText(/เปลี่ยน “เวอร์” เป็น/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^เปลี่ยน \d+ ราย$/ })).not.toBeInTheDocument();
  });
});
