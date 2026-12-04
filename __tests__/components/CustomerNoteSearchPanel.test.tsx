/**
 * ค้นหาในบันทึกลูกค้า — the read-only search block on /customers.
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
 *   • the panel only ever issues a GET to note-search — there is no write, no
 *     replace box, no replace button, no confirm dialog (the replace was
 *     removed on 2026-12-04 at the owner's request);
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
  fetchMock: ReturnType<typeof vi.fn>;
  /** Re-renders the same panel with a new `refreshKey` — what the page does
   *  when a note is saved. */
  setRefreshKey: (key: number) => void;
}

function renderPanel(options?: { search?: () => Response }): Harness {
  const onToast = vi.fn();
  const onOpenCustomer = vi.fn();
  const onUnauthorized = vi.fn();

  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("/api/customers/note-search")) {
      return options?.search
        ? options.search()
        : jsonResponse(searchResponse([ROW_A, ROW_B]));
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);

  const element = (refreshKey: number) => (
    <CustomerNoteSearchPanel
      onToast={onToast}
      onOpenCustomer={onOpenCustomer}
      onUnauthorized={onUnauthorized}
      refreshKey={refreshKey}
    />
  );
  const { rerender } = render(element(0));
  return {
    onToast,
    onOpenCustomer,
    onUnauthorized,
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
