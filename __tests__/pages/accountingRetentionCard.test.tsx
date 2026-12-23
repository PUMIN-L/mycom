/**
 * The "ลบเอกสารบัญชีอัตโนมัติ (เก็บ 6 ปี)" card on /accounting/settings (Q7 step 7.4b), through the REAL page:
 *  • running: the status, the totals, the next due date ("เลยกำหนดแล้ว" when it has passed), the next round and how many of it
 *    the owner was told about, the earliest delete day, and the sets whose date cannot be read;
 *  • paused: who and when, "nothing is sent, nothing is deleted", and — instead of the stored earliest day, which may be in the
 *    past — the day it would go if the switch were turned on today (never before today + 30 days);
 *  • the pause / resume buttons, each behind the password dialog, one PUT, the card follows the answer;
 *  • the Excel download of the next round;
 *  • a failed or damaged load is a message with "ลองใหม่" in the card and never breaks the rest of the page;
 *  • no native <select>.
 */
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/accounting/settings",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/lib/xlsxExport", async (original) => ({
  ...(await original<typeof import("@/app/lib/xlsxExport")>()),
  downloadExcel: vi.fn(async () => {}),
}));

import AccountingSettingsPage from "@/app/accounting/settings/page";
import { downloadExcel } from "@/app/lib/xlsxExport";

const HEADING = "ลบเอกสารบัญชีอัตโนมัติ (เก็บ 6 ปี)";
const LOAD_FAILED = "โหลดสถานะการลบเอกสารอัตโนมัติไม่สำเร็จ";
const DOWNLOAD = "ดาวน์โหลดรายการที่จะลบ (Excel)";

const SETTINGS = {
  seller: { name: "", address: "93 ซอยงามวงศ์วาน นนทบุรี", taxId: "", branchCode: "00000", phone: "062-012-9895", email: "" },
  sellerVersionId: null as string | null,
  vatRate: 7,
  creditDays: 30,
  bankAccounts: [] as unknown[],
};

// "today" is 15 ธ.ค. 2026, so today + 30 days is 14 ม.ค. 2027.
const RUNNING = {
  paused: false,
  pausedAt: null as string | null,
  pausedBy: null as string | null,
  today: "2026-12-15",
  totalSets: 5,
  totalDocs: 12,
  nextDueDate: "2033-01-01" as string | null,
  roundSets: 2,
  roundDocs: 3,
  notifiedSets: 1,
  earliestDeleteOn: "2033-01-31" as string | null,
  neverDueSets: 0,
};
const status = (patch: Partial<typeof RUNNING> = {}) => ({ ...RUNNING, ...patch });
const PAUSED = status({ paused: true, pausedAt: "2026-12-10T03:30:00.000Z", pausedBy: "admin", earliestDeleteOn: "2026-12-20" });

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let current: unknown;
let override: ((path: string, init?: RequestInit) => unknown) | null;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  current = status();
  override = null;
  vi.mocked(downloadExcel).mockClear();
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const custom = override?.(url.pathname, init);
    if (custom !== undefined) return custom;
    if (url.pathname === "/api/accounting/status") return json({ twoFactorEnabled: true, username: "admin" });
    if (url.pathname === "/api/accounting/settings") return json(SETTINGS);
    if (url.pathname === "/api/accounting/bank-accounts") return json([]);
    if (url.pathname === "/api/accounting/retention") return json(current);
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);

const card = () => within(screen.getByRole("region", { name: HEADING }));

/** The page is open (past its gate and its settings) and the card is on it. */
async function opened() {
  render(<AccountingSettingsPage />);
  await screen.findByRole("region", { name: HEADING });
}

/** The page is open and the card has finished loading its status. */
async function loaded() {
  await opened();
  await waitFor(() => expect(card().queryByText("กำลังโหลด…")).toBeNull());
}

describe("the card, running", () => {
  it("shows the heading, the explanation, that it is on, the totals, the next due date, the round and the earliest delete day", async () => {
    await loaded();
    expect(screen.getByRole("heading", { name: HEADING })).toBeInTheDocument();
    expect(
      card().getByText(
        "ใบแจ้งหนี้/ใบกำกับภาษี ใบเสร็จ ใบวางบิล ใบลดหนี้ และใบเพิ่มหนี้ เก็บไว้ 6 ปีนับจากสิ้นปีของเอกสาร แล้วระบบลบให้อัตโนมัติ — เอกสารที่ผูกกันลบพร้อมกันเป็นชุด และระบบส่งอีเมลพร้อมไฟล์ Excel แจ้งล่วงหน้า 30 วัน",
      ),
    ).toBeInTheDocument();
    expect(card().getByText("เปิดอยู่ — ระบบลบเอกสารที่ครบ 6 ปีให้อัตโนมัติ")).toBeInTheDocument();
    expect(card().getByText("เอกสารบัญชีทั้งหมด 12 ใบ (5 ชุด)")).toBeInTheDocument();
    expect(card().getByText("ชุดแรกครบ 6 ปีวันที่ 1 ม.ค. 2033")).toBeInTheDocument();
    expect(card().getByText("รอบถัดไป 3 ใบ (2 ชุด) · แจ้งทางอีเมลแล้ว 1 จาก 2 ชุด")).toBeInTheDocument();
    expect(card().getByText("ลบได้เร็วที่สุดวันที่ 31 ม.ค. 2033")).toBeInTheDocument();
    expect(card().queryByText(/หยุดอยู่/)).toBeNull();
    expect(card().getByRole("button", { name: "หยุดลบอัตโนมัติ" })).toBeInTheDocument();
    expect(card().queryByRole("button", { name: "เปิดลบอัตโนมัติอีกครั้ง" })).toBeNull();
    expect(calls("/api/accounting/retention")).toHaveLength(1);
    expect((calls("/api/accounting/retention")[0][1] as RequestInit).cache).toBe("no-store");
  });

  it("shows no date line when the round has no earliest day", async () => {
    current = status({ earliestDeleteOn: null });
    await loaded();
    expect(card().getByText(/รอบถัดไป 3 ใบ/)).toBeInTheDocument();
    expect(card().queryByText(/ลบได้เร็วที่สุด/)).toBeNull();
  });

  it("says a due date that has passed is overdue — and a future one is not", async () => {
    current = status({ nextDueDate: "2026-12-01" });
    await loaded();
    expect(card().getByText("ชุดแรกครบ 6 ปีวันที่ 1 ธ.ค. 2026 (เลยกำหนดแล้ว)")).toBeInTheDocument();
  });

  it("counts a due date that is today as overdue too", async () => {
    current = status({ nextDueDate: "2026-12-15" });
    await loaded();
    expect(card().getByText("ชุดแรกครบ 6 ปีวันที่ 15 ธ.ค. 2026 (เลยกำหนดแล้ว)")).toBeInTheDocument();
  });

  it("does not say overdue for a due date in the future", async () => {
    current = status({ nextDueDate: "2026-12-16" });
    await loaded();
    expect(card().getByText("ชุดแรกครบ 6 ปีวันที่ 16 ธ.ค. 2026")).toBeInTheDocument();
    expect(card().queryByText(/เลยกำหนดแล้ว/)).toBeNull();
  });

  it("says there are no accounting documents yet, shows no numbers, and the download is off", async () => {
    current = status({ totalSets: 0, totalDocs: 0, nextDueDate: null, roundSets: 0, roundDocs: 0, notifiedSets: 0, earliestDeleteOn: null });
    await loaded();
    expect(card().getByText("ยังไม่มีเอกสารบัญชีในระบบ")).toBeInTheDocument();
    expect(card().queryByText(/เอกสารบัญชีทั้งหมด/)).toBeNull();
    expect(card().queryByText(/ชุดแรกครบ/)).toBeNull();
    expect(card().queryByText(/รอบถัดไป/)).toBeNull();
    expect(card().getByRole("button", { name: DOWNLOAD })).toBeDisabled();
  });

  it("says no set will reach 6 years when there are sets but no due date, and the download is off", async () => {
    current = status({ totalSets: 3, totalDocs: 4, nextDueDate: null, roundSets: 0, roundDocs: 0, notifiedSets: 0, earliestDeleteOn: null });
    await loaded();
    expect(card().getByText("เอกสารบัญชีทั้งหมด 4 ใบ (3 ชุด)")).toBeInTheDocument();
    expect(card().getByText("ยังไม่มีชุดใดที่จะครบ 6 ปี")).toBeInTheDocument();
    expect(card().queryByText(/รอบถัดไป/)).toBeNull();
    expect(card().getByRole("button", { name: DOWNLOAD })).toBeDisabled();
  });

  it("warns about sets whose date cannot be read, and only then", async () => {
    current = status({ neverDueSets: 2 });
    await loaded();
    expect(card().getByText("มี 2 ชุดที่อ่านวันที่ของเอกสารไม่ได้ — ระบบจะไม่ลบชุดเหล่านี้")).toBeInTheDocument();
  });

  it("shows no such warning when every date can be read", async () => {
    await loaded();
    expect(card().queryByText(/อ่านวันที่ของเอกสารไม่ได้/)).toBeNull();
  });

  it("enables the download when there is a round", async () => {
    await loaded();
    expect(card().getByRole("button", { name: DOWNLOAD })).toBeEnabled();
  });
});

describe("the card, paused", () => {
  it("shows who paused it and when, that nothing is sent or deleted, the resume button — and when it could go if turned on today", async () => {
    current = PAUSED;
    await loaded();
    expect(card().getByText("หยุดอยู่ ตั้งแต่ 10 ธ.ค. 2026 10:30 โดย admin")).toBeInTheDocument();
    expect(card().getByText("ระหว่างนี้ระบบไม่ส่งอีเมลแจ้งและไม่ลบเอกสารใดเลย จนกว่าจะเปิดอีกครั้ง")).toBeInTheDocument();
    expect(card().queryByText(/เปิดอยู่/)).toBeNull();
    expect(card().getByRole("button", { name: "เปิดลบอัตโนมัติอีกครั้ง" })).toBeInTheDocument();
    expect(card().queryByRole("button", { name: "หยุดลบอัตโนมัติ" })).toBeNull();
    // The stored earliest day (20 Dec) has passed while paused: it is not shown as if it were live.
    expect(card().queryByText(/ลบได้เร็วที่สุด/)).toBeNull();
    expect(card().queryByText(/20 ธ.ค. 2026/)).toBeNull();
    expect(card().getByText("ถ้าเปิดอีกครั้งวันนี้ จะลบได้ไม่ก่อนวันที่ 14 ม.ค. 2027")).toBeInTheDocument();
  });

  it("shows the stored earliest day when it is later than today + 30 days", async () => {
    current = { ...PAUSED, earliestDeleteOn: "2027-03-01" };
    await loaded();
    expect(card().getByText("ถ้าเปิดอีกครั้งวันนี้ จะลบได้ไม่ก่อนวันที่ 1 มี.ค. 2027")).toBeInTheDocument();
    expect(card().queryByText(/ลบได้เร็วที่สุด/)).toBeNull();
  });

  it("shows today + 30 days when the round has no earliest day at all", async () => {
    current = { ...PAUSED, earliestDeleteOn: null };
    await loaded();
    expect(card().getByText("ถ้าเปิดอีกครั้งวันนี้ จะลบได้ไม่ก่อนวันที่ 14 ม.ค. 2027")).toBeInTheDocument();
  });

  it("shows no date line when paused with an empty round", async () => {
    current = { ...PAUSED, roundSets: 0, roundDocs: 0, notifiedSets: 0, earliestDeleteOn: null };
    await loaded();
    expect(card().queryByText(/ถ้าเปิดอีกครั้งวันนี้/)).toBeNull();
    expect(card().queryByText(/รอบถัดไป/)).toBeNull();
  });

  it("says only 'paused' when the setting is damaged and who / when are unknown", async () => {
    current = { ...PAUSED, pausedAt: null, pausedBy: null };
    await loaded();
    expect(card().getByText("หยุดอยู่")).toBeInTheDocument();
    expect(card().queryByText(/ตั้งแต่/)).toBeNull();
    expect(card().queryByText(/โดย/)).toBeNull();
    expect(card().getByRole("button", { name: "เปิดลบอัตโนมัติอีกครั้ง" })).toBeInTheDocument();
  });

  it("leaves out only the part that is unknown", async () => {
    current = { ...PAUSED, pausedAt: null };
    await loaded();
    expect(card().getByText("หยุดอยู่ โดย admin")).toBeInTheDocument();
  });
});

describe("pausing and resuming", () => {
  const typePassword = (dialog: HTMLElement, value: string) =>
    fireEvent.change(within(dialog).getByLabelText(/รหัสผ่านของคุณ/), { target: { value } });

  it("pause: asks for the password, sends ONE PUT { paused: true, password }, then the card shows it is paused (from the answer)", async () => {
    override = (path, init) => {
      if (path === "/api/accounting/retention" && init?.method === "PUT") return json({ ...PAUSED, pausedBy: "owner" });
      return undefined;
    };
    await loaded();
    fireEvent.click(card().getByRole("button", { name: "หยุดลบอัตโนมัติ" }));

    const dialog = screen.getByRole("dialog", { name: "หยุดลบเอกสารบัญชีอัตโนมัติ" });
    expect(within(dialog).getByText(/ไม่ส่งอีเมล/)).toBeInTheDocument();
    expect(within(dialog).getByText("ระหว่างที่หยุด ระบบจะไม่ส่งอีเมลแจ้งและไม่ลบเอกสารใดเลย จนกว่าจะกลับมาเปิดอีกครั้ง")).toBeInTheDocument();
    expect(calls("/api/accounting/retention", "PUT")).toHaveLength(0);
    typePassword(dialog, "secret");
    fireEvent.click(within(dialog).getByRole("button", { name: "หยุดลบ" }));

    expect(await screen.findByText("หยุดลบอัตโนมัติแล้ว")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    const puts = calls("/api/accounting/retention", "PUT");
    expect(puts).toHaveLength(1);
    const init = puts[0][1] as RequestInit;
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(init.body))).toEqual({ paused: true, password: "secret" });
    // The card follows the PUT's answer, not a second GET.
    expect(card().getByText("หยุดอยู่ ตั้งแต่ 10 ธ.ค. 2026 10:30 โดย owner")).toBeInTheDocument();
    expect(card().getByRole("button", { name: "เปิดลบอัตโนมัติอีกครั้ง" })).toBeInTheDocument();
    expect(calls("/api/accounting/retention")).toHaveLength(1);
  });

  it("a wrong password: the dialog stays open showing the reason, and the card still says it is on", async () => {
    override = (path, init) => {
      if (path === "/api/accounting/retention" && init?.method === "PUT") return json({ error: "รหัสผ่านปัจจุบันไม่ถูกต้อง" }, 403);
      return undefined;
    };
    await loaded();
    fireEvent.click(card().getByRole("button", { name: "หยุดลบอัตโนมัติ" }));
    const dialog = screen.getByRole("dialog", { name: "หยุดลบเอกสารบัญชีอัตโนมัติ" });
    typePassword(dialog, "wrong");
    fireEvent.click(within(dialog).getByRole("button", { name: "หยุดลบ" }));

    expect(await within(dialog).findByText("รหัสผ่านปัจจุบันไม่ถูกต้อง")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "หยุดลบเอกสารบัญชีอัตโนมัติ" })).toBeInTheDocument();
    expect(card().getByText("เปิดอยู่ — ระบบลบเอกสารที่ครบ 6 ปีให้อัตโนมัติ")).toBeInTheDocument();
    expect(screen.queryByText("หยุดลบอัตโนมัติแล้ว")).toBeNull();
  });

  it("an answer that is not a status is a failure to save: the dialog says so and the card is unchanged", async () => {
    override = (path, init) => {
      if (path === "/api/accounting/retention" && init?.method === "PUT") return json({ ok: true });
      return undefined;
    };
    await loaded();
    fireEvent.click(card().getByRole("button", { name: "หยุดลบอัตโนมัติ" }));
    const dialog = screen.getByRole("dialog", { name: "หยุดลบเอกสารบัญชีอัตโนมัติ" });
    typePassword(dialog, "secret");
    fireEvent.click(within(dialog).getByRole("button", { name: "หยุดลบ" }));

    expect(await within(dialog).findByText("บันทึกไม่สำเร็จ")).toBeInTheDocument();
    expect(card().getByText("เปิดอยู่ — ระบบลบเอกสารที่ครบ 6 ปีให้อัตโนมัติ")).toBeInTheDocument();
  });

  it("a failed save without a reason from the server says 'บันทึกไม่สำเร็จ'", async () => {
    override = (path, init) => {
      if (path === "/api/accounting/retention" && init?.method === "PUT") return { ok: false, status: 502, json: async () => { throw new Error("html"); } };
      return undefined;
    };
    await loaded();
    fireEvent.click(card().getByRole("button", { name: "หยุดลบอัตโนมัติ" }));
    const dialog = screen.getByRole("dialog", { name: "หยุดลบเอกสารบัญชีอัตโนมัติ" });
    typePassword(dialog, "secret");
    fireEvent.click(within(dialog).getByRole("button", { name: "หยุดลบ" }));
    expect(await within(dialog).findByText("บันทึกไม่สำเร็จ")).toBeInTheDocument();
  });

  it("cancelling the dialog sends nothing", async () => {
    await loaded();
    fireEvent.click(card().getByRole("button", { name: "หยุดลบอัตโนมัติ" }));
    const dialog = screen.getByRole("dialog", { name: "หยุดลบเอกสารบัญชีอัตโนมัติ" });
    fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls("/api/accounting/retention", "PUT")).toHaveLength(0);
  });

  it("resume: the dialog names the day of today + 30, ONE PUT { paused: false, password }, then the card shows it is on", async () => {
    current = PAUSED;
    override = (path, init) => {
      if (path === "/api/accounting/retention" && init?.method === "PUT") return json(status({ earliestDeleteOn: "2027-01-14" }));
      return undefined;
    };
    await loaded();
    fireEvent.click(card().getByRole("button", { name: "เปิดลบอัตโนมัติอีกครั้ง" }));

    const dialog = screen.getByRole("dialog", { name: "เปิดลบเอกสารบัญชีอัตโนมัติอีกครั้ง" });
    expect(within(dialog).getByText("ชุดที่แจ้งทางอีเมลไว้แล้วจะลบได้ไม่ก่อนวันที่ 14 ม.ค. 2027 (30 วันหลังจากเปิด)")).toBeInTheDocument();
    expect(within(dialog).getByText("ชุดที่ยังไม่ได้แจ้ง ระบบจะส่งอีเมลพร้อมไฟล์ Excel แจ้งก่อน 30 วันเหมือนเดิม")).toBeInTheDocument();
    typePassword(dialog, "secret");
    fireEvent.click(within(dialog).getByRole("button", { name: "เปิดอีกครั้ง" }));

    expect(await screen.findByText("เปิดลบอัตโนมัติแล้ว")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    const puts = calls("/api/accounting/retention", "PUT");
    expect(puts).toHaveLength(1);
    expect(JSON.parse(String((puts[0][1] as RequestInit).body))).toEqual({ paused: false, password: "secret" });
    expect(card().getByText("เปิดอยู่ — ระบบลบเอกสารที่ครบ 6 ปีให้อัตโนมัติ")).toBeInTheDocument();
    expect(card().getByText("ลบได้เร็วที่สุดวันที่ 14 ม.ค. 2027")).toBeInTheDocument();
    expect(card().getByRole("button", { name: "หยุดลบอัตโนมัติ" })).toBeInTheDocument();
  });
});

describe("the Excel download", () => {
  it("fetches the export once and hands its filename and sheets to downloadExcel", async () => {
    const sheets = [{ name: "รายการที่จะลบ", rows: [{ เลขที่: "INV-1" }] }];
    override = (path) => (path === "/api/accounting/retention/export" ? json({ filename: "รายการที่จะลบ.xlsx", sheets }) : undefined);
    await loaded();
    fireEvent.click(card().getByRole("button", { name: DOWNLOAD }));
    await waitFor(() => expect(downloadExcel).toHaveBeenCalledTimes(1));
    expect(downloadExcel).toHaveBeenCalledWith("รายการที่จะลบ.xlsx", sheets);
    const gets = calls("/api/accounting/retention/export");
    expect(gets).toHaveLength(1);
    expect((gets[0][1] as RequestInit).cache).toBe("no-store");
    await waitFor(() => expect(card().getByRole("button", { name: DOWNLOAD })).toBeEnabled());
    expect(card().queryByRole("alert")).toBeNull();
  });

  it("is busy while the file is being prepared: a spinner message, the button off, and a second click does nothing", async () => {
    let release: (value: unknown) => void = () => {};
    override = (path) => (path === "/api/accounting/retention/export" ? new Promise((resolve) => { release = resolve; }) : undefined);
    await loaded();
    fireEvent.click(card().getByRole("button", { name: DOWNLOAD }));
    expect(await card().findByText("กำลังเตรียมไฟล์…")).toBeInTheDocument();
    expect(card().getByRole("button", { name: /กำลังเตรียมไฟล์/ })).toBeDisabled();
    fireEvent.click(card().getByRole("button", { name: /กำลังเตรียมไฟล์/ }));
    expect(calls("/api/accounting/retention/export")).toHaveLength(1);

    release(json({ filename: "a.xlsx", sheets: [] }));
    await waitFor(() => expect(downloadExcel).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(card().getByRole("button", { name: DOWNLOAD })).toBeEnabled());
    expect(card().queryByText("กำลังเตรียมไฟล์…")).toBeNull();
  });

  it("shows the server's reason in the card and downloads nothing when the export is refused (404: nothing due)", async () => {
    override = (path) => (path === "/api/accounting/retention/export" ? json({ error: "ยังไม่มีเอกสารที่ครบกำหนดลบ" }, 404) : undefined);
    await loaded();
    fireEvent.click(card().getByRole("button", { name: DOWNLOAD }));
    expect(await card().findByRole("alert")).toHaveTextContent("ยังไม่มีเอกสารที่ครบกำหนดลบ");
    expect(downloadExcel).not.toHaveBeenCalled();
    expect(card().getByRole("button", { name: DOWNLOAD })).toBeEnabled();
  });

  it("falls back to 'ดาวน์โหลดไม่สำเร็จ' when the server gave no reason", async () => {
    override = (path) => (path === "/api/accounting/retention/export" ? { ok: false, status: 500, json: async () => { throw new Error("html"); } } : undefined);
    await loaded();
    fireEvent.click(card().getByRole("button", { name: DOWNLOAD }));
    expect(await card().findByRole("alert")).toHaveTextContent("ดาวน์โหลดไม่สำเร็จ");
    expect(downloadExcel).not.toHaveBeenCalled();
  });

  it("says 'ดาวน์โหลดไม่สำเร็จ' for an answer that is not a file", async () => {
    override = (path) => (path === "/api/accounting/retention/export" ? json({ filename: 5, sheets: "x" }) : undefined);
    await loaded();
    fireEvent.click(card().getByRole("button", { name: DOWNLOAD }));
    expect(await card().findByRole("alert")).toHaveTextContent("ดาวน์โหลดไม่สำเร็จ");
    expect(downloadExcel).not.toHaveBeenCalled();
  });

  it("says to check the connection when the request itself fails", async () => {
    override = (path) => {
      if (path === "/api/accounting/retention/export") throw new Error("offline");
      return undefined;
    };
    await loaded();
    fireEvent.click(card().getByRole("button", { name: DOWNLOAD }));
    expect(await card().findByRole("alert")).toHaveTextContent("ดาวน์โหลดไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    expect(card().getByRole("button", { name: DOWNLOAD })).toBeEnabled();
  });

  it("says the same when writing the file fails, and a later success clears the message", async () => {
    let attempt = 0;
    override = (path) => {
      if (path !== "/api/accounting/retention/export") return undefined;
      attempt += 1;
      return json({ filename: "a.xlsx", sheets: [] });
    };
    vi.mocked(downloadExcel).mockRejectedValueOnce(new Error("xlsx"));
    await loaded();
    fireEvent.click(card().getByRole("button", { name: DOWNLOAD }));
    expect(await card().findByRole("alert")).toHaveTextContent("ดาวน์โหลดไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");

    fireEvent.click(card().getByRole("button", { name: DOWNLOAD }));
    await waitFor(() => expect(card().queryByRole("alert")).toBeNull());
    expect(attempt).toBe(2);
    expect(downloadExcel).toHaveBeenCalledTimes(2);
  });
});

describe("when the status cannot be loaded", () => {
  it("shows the server's reason with ลองใหม่, keeps the rest of the page, and loads again on ลองใหม่", async () => {
    let healthy = false;
    override = (path) => {
      if (path === "/api/accounting/retention" && !healthy) return json({ error: "ฐานข้อมูลไม่ตอบสนอง" }, 500);
      return undefined;
    };
    await opened();
    const alert = await card().findByRole("alert");
    expect(alert).toHaveTextContent("ฐานข้อมูลไม่ตอบสนอง");
    // The rest of the settings page is untouched.
    expect(screen.getByRole("heading", { name: "บัญชีธนาคารที่รับเงิน" })).toBeInTheDocument();
    expect(screen.getByLabelText(/ชื่อบริษัทตามที่จดทะเบียน/)).toBeInTheDocument();
    expect(calls("/api/accounting/retention")).toHaveLength(1);

    healthy = true;
    fireEvent.click(within(alert).getByRole("button", { name: "ลองใหม่" }));
    expect(await card().findByText("เปิดอยู่ — ระบบลบเอกสารที่ครบ 6 ปีให้อัตโนมัติ")).toBeInTheDocument();
    expect(calls("/api/accounting/retention")).toHaveLength(2);
    expect(card().queryByRole("alert")).toBeNull();
  });

  it("uses the fixed message when the server's error has no reason", async () => {
    override = (path) => (path === "/api/accounting/retention" ? { ok: false, status: 502, json: async () => { throw new Error("html"); } } : undefined);
    await opened();
    expect(await card().findByRole("alert")).toHaveTextContent(LOAD_FAILED);
  });

  it("says to check the connection when the request fails", async () => {
    override = (path) => {
      if (path === "/api/accounting/retention") throw new Error("offline");
      return undefined;
    };
    await opened();
    expect(await card().findByRole("alert")).toHaveTextContent(`${LOAD_FAILED} ตรวจสอบการเชื่อมต่อแล้วลองใหม่`);
    expect(screen.getByRole("heading", { name: "บัญชีธนาคารที่รับเงิน" })).toBeInTheDocument();
  });

  it.each([
    ["an empty object", {}],
    ["null", null],
    ["a list", []],
    ["a text for a count", { ...RUNNING, totalSets: "5" }],
    ["a missing paused flag", { ...RUNNING, paused: undefined }],
    ["a number for the date", { ...RUNNING, today: 20261215 }],
    ["a number for the next due date", { ...RUNNING, nextDueDate: 20330101 }],
  ])("treats %s as a failed load, not a crash", async (_label, body) => {
    current = body;
    await opened();
    expect(await card().findByRole("alert")).toHaveTextContent(LOAD_FAILED);
    expect(within(card().getByRole("alert")).getByRole("button", { name: "ลองใหม่" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "บัญชีธนาคารที่รับเงิน" })).toBeInTheDocument();
  });
});

describe("no native dropdown", () => {
  it("has no <select> in the card, running or paused, or in its dialog", async () => {
    await loaded();
    expect(screen.getByRole("region", { name: HEADING }).querySelector("select")).toBeNull();
    fireEvent.click(card().getByRole("button", { name: "หยุดลบอัตโนมัติ" }));
    expect(screen.getByRole("dialog").querySelector("select")).toBeNull();
  });

  it("has no <select> in the card when paused", async () => {
    current = PAUSED;
    await loaded();
    expect(screen.getByRole("region", { name: HEADING }).querySelector("select")).toBeNull();
  });
});
