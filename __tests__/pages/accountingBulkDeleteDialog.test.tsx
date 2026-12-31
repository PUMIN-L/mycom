/**
 * Q8.2 — BulkDeleteDialog, the window "ลบที่เลือก" opens, alone (fetch mocked):
 *  • on open it asks for a PREVIEW of exactly the selected ids and shows two lists — what will be deleted (in the
 *    server's delete order, with the sum) and what is skipped, with the reason — and it asks for NO code;
 *  • nothing deletable → the skipped list, the message, and only "ปิด";
 *  • only drafts (needsCode false) → one red button, one DELETE with no code;
 *  • needsCode → the Q6.2 window (send the code → 6 digits → DELETE { ids, code }), the lists updating from the code
 *    answer's preview;
 *  • the result view, and that closing it any way calls onDone with what the server said;
 *  • the errors (a failed preview and its retry, a refused code, a wrong code, a dead network) and the busy window.
 */
import { render, screen, fireEvent, waitFor, within, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import BulkDeleteDialog from "@/app/accounting/BulkDeleteDialog";

// Every wait here is for the window to change after a (mocked) round trip; on a starved machine the default 1 s is
// too tight, and a test that is only slow must not fail.
configure({ asyncUtilTimeout: 5_000 });

const PREVIEW_URL = "/api/accounting/documents/bulk-delete/preview";
const CODE_URL = "/api/accounting/documents/bulk-delete/code";
const DELETE_URL = "/api/accounting/documents/bulk-delete";
const CONNECTION = "ส่งข้อมูลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่";
const NOTE = "ระบบจะลบตามลำดับนี้เอง (เช่น ลบใบเสร็จก่อนใบแจ้งหนี้ของมัน) และลบแล้วกู้คืนไม่ได้";
const NOTHING = "ไม่มีเอกสารที่ลบได้ในรายการที่เลือก";
const PAID = "มีรายการรับชำระแล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบได้";

interface Item {
  id: string;
  docType: string;
  docNo: string | null;
  customerPoNo: string;
  buyerName: string;
  totalSatang: number;
  status: string;
}
const item = (over: Partial<Item> & { id: string }): Item => ({
  docType: "INV",
  docNo: null,
  customerPoNo: "",
  buyerName: "บริษัท เอ จำกัด",
  totalSatang: 100000,
  status: "issued",
  ...over,
});
const RE1 = item({ id: "re1", docType: "RE", docNo: "RE2026120002", totalSatang: 107000 });
const INV1 = item({ id: "inv1", docType: "INV", docNo: "INV2026120001", buyerName: "ร้าน บี", totalSatang: 214000 });
const INV2 = item({ id: "inv2", docType: "INV", docNo: "INV2026110009", totalSatang: 535000 });
const SKIP = { ...INV2, reason: PAID };
const GHOST = { id: "ghost", docType: "", docNo: null, customerPoNo: "", buyerName: "", totalSatang: 0, status: "", reason: "ไม่พบเอกสารนี้ (อาจถูกลบไปแล้ว)" };
const DRAFT_BN = item({ id: "bn1", docType: "BN", status: "draft", totalSatang: 50000 });
const DRAFT_SO = item({ id: "so1", docType: "SO", customerPoNo: "PO-778", buyerName: "บริษัท ซี จำกัด", status: "draft", totalSatang: 321000 });
const ISSUED_SO = item({ id: "so2", docType: "SO", customerPoNo: "PO-900", buyerName: "บริษัท ดี จำกัด", totalSatang: 100000 });

/** Three selected, in this order: a receipt, an invoice (both go) and one invoice that stays. */
const IDS = ["re1", "inv1", "inv2"];
const WITH_CODE = { deleted: [RE1, INV1], skipped: [SKIP], needsCode: true };
const DRAFTS_ONLY = { deleted: [DRAFT_BN, DRAFT_SO], skipped: [], needsCode: false };
const DRAFT_IDS = ["bn1", "so1"];
const SENT = { sent: true, email: "a***@gmail.com", minutes: 10 };

type Reply = { ok: boolean; status: number; json: () => Promise<unknown> };
const json = (body: unknown, status = 200): Reply => ({ ok: status < 400, status, json: async () => body });

/** What each of the three routes answers; a test replaces the ones it cares about. */
let routes: { preview: () => Reply | Promise<Reply>; code: () => Reply | Promise<Reply>; del: () => Reply | Promise<Reply> };
let fetchMock: ReturnType<typeof vi.fn>;

const callsTo = (url: string) => fetchMock.mock.calls.filter(([u]) => String(u) === url) as [string, RequestInit][];
const bodyOf = (call: [string, RequestInit]) => JSON.parse(String(call[1].body));

beforeEach(() => {
  routes = {
    preview: () => json(WITH_CODE),
    code: () => json({ ...SENT, preview: WITH_CODE }),
    del: () => json({ deleted: [RE1, INV1], skipped: [SKIP] }),
  };
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === PREVIEW_URL) return routes.preview();
    if (url === CODE_URL) return routes.code();
    if (url === DELETE_URL) return routes.del();
    throw new Error(`unexpected fetch ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(ids: string[] = IDS) {
  const onCancel = vi.fn();
  const onDone = vi.fn();
  render(<BulkDeleteDialog ids={ids} onCancel={onCancel} onDone={onDone} />);
  return { onCancel, onDone };
}
const dialog = () => screen.getByRole("dialog");
const deleteList = () => within(screen.getByTestId("bulk-delete-list"));
const skipList = () => within(screen.getByTestId("bulk-skipped-list"));
/** Open the window and wait for its two lists. */
async function opened(ids: string[] = IDS) {
  const handlers = setup(ids);
  await waitFor(() => expect(screen.queryByText("กำลังตรวจสอบเอกสารที่เลือก…")).not.toBeInTheDocument());
  return handlers;
}
const codeInput = () => screen.getByLabelText("รหัส 6 หลักจากอีเมล") as HTMLInputElement;
/** Press "ส่งรหัสไปที่อีเมล" and wait for the code field. */
async function askCode() {
  fireEvent.click(screen.getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
  await screen.findByLabelText("รหัส 6 หลักจากอีเมล");
}
const typeCode = (value: string) => fireEvent.change(codeInput(), { target: { value } });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("on open", () => {
  it("asks for the preview of exactly the selected ids, once — and sends no code, deletes nothing", async () => {
    setup();
    expect(screen.getByText("กำลังตรวจสอบเอกสารที่เลือก…")).toBeInTheDocument();
    await screen.findByText("จะลบ 2 ใบ");
    expect(callsTo(PREVIEW_URL)).toHaveLength(1);
    const call = callsTo(PREVIEW_URL)[0];
    expect(call[1].method).toBe("POST");
    expect(bodyOf(call)).toEqual({ ids: IDS });
    expect(callsTo(CODE_URL)).toHaveLength(0);
    expect(callsTo(DELETE_URL)).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("is a modal dialog named by its title, with a way out while it checks", async () => {
    const { onCancel } = setup();
    expect(dialog()).toHaveAttribute("aria-modal", "true");
    expect(dialog()).toHaveAccessibleName("ลบเอกสารที่เลือก");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ยกเลิก" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await screen.findByText("จะลบ 2 ใบ");
  });

  it("works from the ids it was opened with, even if the parent hands it others later", async () => {
    const onCancel = vi.fn();
    const onDone = vi.fn();
    const { rerender } = render(<BulkDeleteDialog ids={IDS} onCancel={onCancel} onDone={onDone} />);
    await screen.findByText("จะลบ 2 ใบ");
    rerender(<BulkDeleteDialog ids={["other"]} onCancel={onCancel} onDone={onDone} />);
    await askCode();
    typeCode("123456");
    fireEvent.click(screen.getByRole("button", { name: "ลบ 2 ใบ" }));
    await screen.findByText("ลบแล้ว 2 ใบ");
    expect(bodyOf(callsTo(CODE_URL)[0])).toEqual({ ids: IDS });
    expect(bodyOf(callsTo(DELETE_URL)[0])).toEqual({ ids: IDS, code: "123456" });
    expect(callsTo(PREVIEW_URL)).toHaveLength(1);
  });
});

describe("when the preview fails", () => {
  it("shows the server's words with ลองอีกครั้ง and ปิด; ปิด leaves", async () => {
    routes.preview = () => json({ error: "ตรวจสอบเอกสารไม่สำเร็จ ลองใหม่อีกครั้ง" }, 500);
    const { onCancel } = setup();
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("ตรวจสอบเอกสารไม่สำเร็จ ลองใหม่อีกครั้ง");
    expect(within(dialog()).getByRole("button", { name: "ลองอีกครั้ง" })).toBeEnabled();
    expect(screen.queryByText("กำลังตรวจสอบเอกสารที่เลือก…")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ส่งรหัสไปที่อีเมล" })).not.toBeInTheDocument();
    fireEvent.click(within(dialog()).getByRole("button", { name: "ปิด" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("ลองอีกครั้ง asks again, with the same ids, and then shows the lists", async () => {
    const answers = [() => json({ error: "ตรวจสอบเอกสารไม่สำเร็จ" }, 500), () => json(WITH_CODE)];
    routes.preview = () => answers.shift()!();
    setup();
    await within(dialog()).findByRole("alert");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลองอีกครั้ง" }));
    await screen.findByText("จะลบ 2 ใบ");
    expect(callsTo(PREVIEW_URL)).toHaveLength(2);
    expect(bodyOf(callsTo(PREVIEW_URL)[1])).toEqual({ ids: IDS });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(callsTo(CODE_URL)).toHaveLength(0);
  });

  it("a dead network says so", async () => {
    routes.preview = () => {
      throw new Error("offline");
    };
    setup();
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(CONNECTION);
  });

  it("an answer without the lists is an error too, not a blank window", async () => {
    routes.preview = () => json({ nonsense: true });
    setup();
    expect(await within(dialog()).findByRole("alert")).toBeInTheDocument();
    expect(within(dialog()).getByRole("button", { name: "ลองอีกครั้ง" })).toBeInTheDocument();
  });
});

describe("the two lists", () => {
  it("what will go: in the server's order, each with its Thai type and number, customer and total — and the sum", async () => {
    await opened();
    expect(dialog()).toHaveAccessibleName("ลบเอกสาร 2 ใบ?");
    expect(screen.getByText("จะลบ 2 ใบ")).toBeInTheDocument();
    const rows = deleteList().getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("ใบเสร็จรับเงิน RE2026120002");
    expect(rows[0]).toHaveTextContent("บริษัท เอ จำกัด");
    expect(rows[0]).toHaveTextContent("1,070.00 บาท");
    expect(rows[1]).toHaveTextContent("ใบแจ้งหนี้ INV2026120001");
    expect(rows[1]).toHaveTextContent("ร้าน บี");
    expect(rows[1]).toHaveTextContent("2,140.00 บาท");
    expect(screen.getByText("ยอดรวม 3,210.00 บาท")).toBeInTheDocument();
  });

  it("what stays: amber, each with the reason it cannot go", async () => {
    await opened();
    expect(screen.getByText("ลบไม่ได้ — จะข้ามไป 1 ใบ")).toBeInTheDocument();
    const rows = skipList().getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("ใบแจ้งหนี้ INV2026110009");
    expect(rows[0]).toHaveTextContent(PAID);
    expect(screen.getByTestId("bulk-skipped-list").parentElement!.className).toMatch(/amber/);
  });

  it("says the order is the system's and that a delete cannot be undone", async () => {
    await opened();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("each list scrolls when it is long", async () => {
    await opened();
    for (const id of ["bulk-delete-list", "bulk-skipped-list"]) {
      const list = screen.getByTestId(id);
      expect(list.className).toContain("overflow-y-auto");
      expect(list.className).toMatch(/max-h-/);
    }
  });

  it("names a draft '‹type› (ร่าง)', a customer PO by the customer's number, and a document that is not there plainly", async () => {
    routes.preview = () => json({ deleted: [DRAFT_BN, DRAFT_SO, ISSUED_SO], skipped: [GHOST], needsCode: true });
    await opened(["bn1", "so1", "so2", "ghost"]);
    const rows = deleteList().getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("ใบวางบิล (ร่าง)");
    expect(rows[1]).toHaveTextContent("PO ลูกค้า PO-778 (ร่าง)");
    expect(rows[2]).toHaveTextContent("PO ลูกค้า PO-900");
    expect(rows[2]).not.toHaveTextContent("(ร่าง)");
    const skipped = skipList().getAllByRole("listitem");
    expect(skipped[0]).toHaveTextContent("เอกสารที่ไม่พบ");
    expect(skipped[0]).toHaveTextContent("ไม่พบเอกสารนี้ (อาจถูกลบไปแล้ว)");
  });

  it("with nothing skipped, there is no amber list", async () => {
    routes.preview = () => json({ deleted: [RE1, INV1], skipped: [], needsCode: true });
    await opened();
    expect(screen.queryByTestId("bulk-skipped-list")).not.toBeInTheDocument();
    expect(screen.queryByText(/จะข้ามไป/)).not.toBeInTheDocument();
  });
});

describe("when nothing can be deleted", () => {
  beforeEach(() => {
    routes.preview = () => json({ deleted: [], skipped: [SKIP, GHOST], needsCode: true });
  });

  it("shows what is skipped and why, says nothing can go, and offers only ปิด", async () => {
    const { onCancel } = await opened(["inv2", "ghost"]);
    expect(within(dialog()).getByText(NOTHING)).toBeInTheDocument();
    expect(screen.getByText("ลบไม่ได้ — จะข้ามไป 2 ใบ")).toBeInTheDocument();
    expect(skipList().getAllByRole("listitem")[0]).toHaveTextContent(PAID);
    expect(screen.queryByText(/จะลบ \d+ ใบ/)).not.toBeInTheDocument();
    expect(within(dialog()).getAllByRole("button").map((b) => b.textContent)).toEqual(["ปิด"]);
    fireEvent.click(within(dialog()).getByRole("button", { name: "ปิด" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(callsTo(CODE_URL)).toHaveLength(0);
    expect(callsTo(DELETE_URL)).toHaveLength(0);
  });

  it("Escape and the backdrop close it too", async () => {
    const { onCancel } = await opened(["inv2", "ghost"]);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("bulk-delete-backdrop"));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});

describe("drafts only — no code", () => {
  beforeEach(() => {
    routes.preview = () => json(DRAFTS_ONLY);
    routes.del = () => json({ deleted: [DRAFT_BN, DRAFT_SO], skipped: [] });
  });

  it("offers a red ลบ 2 ใบ and no code at all", async () => {
    await opened(DRAFT_IDS);
    const button = within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" });
    expect(button).toBeEnabled();
    expect(button.className).toContain("bg-red-");
    expect(screen.queryByRole("button", { name: "ส่งรหัสไปที่อีเมล" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("รหัส 6 หลักจากอีเมล")).not.toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("sends ONE delete with the ids and NO code, then shows the result; ปิด hands it to onDone", async () => {
    const { onDone, onCancel } = await opened(DRAFT_IDS);
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    await screen.findByText("ลบแล้ว 2 ใบ");
    expect(callsTo(DELETE_URL)).toHaveLength(1);
    const call = callsTo(DELETE_URL)[0];
    expect(call[1].method).toBe("POST");
    expect(bodyOf(call)).toEqual({ ids: DRAFT_IDS });
    expect("code" in bodyOf(call)).toBe(false);
    expect(callsTo(CODE_URL)).toHaveLength(0);
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.queryByText(/ข้ามไป/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog()).getByRole("button", { name: "ปิด" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith({ deleted: [DRAFT_BN, DRAFT_SO], skipped: [] });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("a failed delete says why and leaves the button to try again", async () => {
    const answers = [() => json({ error: "ลบเอกสารหลายใบไม่สำเร็จ" }, 500), () => json({ deleted: [DRAFT_BN, DRAFT_SO], skipped: [] })];
    routes.del = () => answers.shift()!();
    const { onDone } = await opened(DRAFT_IDS);
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("ลบเอกสารหลายใบไม่สำเร็จ");
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    await screen.findByText("ลบแล้ว 2 ใบ");
    expect(callsTo(DELETE_URL)).toHaveLength(2);
  });

  it("a dead network says so and does not close", async () => {
    routes.del = () => {
      throw new Error("offline");
    };
    const { onDone } = await opened(DRAFT_IDS);
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(CONNECTION);
    expect(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" })).toBeEnabled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("while it deletes: every button is off, Escape and the backdrop do nothing", async () => {
    const pending = deferred<Reply>();
    routes.del = () => pending.promise;
    const { onCancel, onDone } = await opened(DRAFT_IDS);
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    expect(await within(dialog()).findByText("กำลังลบ…")).toBeInTheDocument();
    for (const button of within(dialog()).getAllByRole("button")) expect(button).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("bulk-delete-backdrop"));
    expect(onCancel).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    pending.resolve(json({ deleted: [DRAFT_BN, DRAFT_SO], skipped: [] }));
    await screen.findByText("ลบแล้ว 2 ใบ");
  });

  it("ยกเลิก before pressing delete leaves with nothing deleted", async () => {
    const { onCancel } = await opened(DRAFT_IDS);
    fireEvent.click(within(dialog()).getByRole("button", { name: "ยกเลิก" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(callsTo(DELETE_URL)).toHaveLength(0);
  });
});

describe("with the emailed code", () => {
  it("opens on the lists and ONE button, ส่งรหัสไปที่อีเมล — asking for nothing", async () => {
    await opened();
    expect(within(dialog()).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" })).toBeEnabled();
    expect(screen.queryByLabelText("รหัส 6 หลักจากอีเมล")).not.toBeInTheDocument();
    expect(callsTo(CODE_URL)).toHaveLength(0);
    expect(callsTo(DELETE_URL)).toHaveLength(0);
    // The lists are inside the Q6.2 window, so they sit above the button that asks for the code.
    expect(within(dialog()).getByText("จะลบ 2 ใบ")).toBeInTheDocument();
    expect(within(dialog()).getByText("ลบไม่ได้ — จะข้ามไป 1 ใบ")).toBeInTheDocument();
  });

  it("send the code → where it went → 6 digits → DELETE { ids, code } → the result → onDone", async () => {
    const { onDone, onCancel } = await opened();
    await askCode();
    expect(callsTo(CODE_URL)).toHaveLength(1);
    expect(callsTo(CODE_URL)[0][1].method).toBe("POST");
    expect(bodyOf(callsTo(CODE_URL)[0])).toEqual({ ids: IDS });
    expect(within(dialog()).getByText("ส่งรหัส 6 หลักไปที่ a***@gmail.com แล้ว ใช้ได้ 10 นาที")).toBeInTheDocument();
    const confirm = () => within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" });
    expect(confirm().className).toContain("bg-red-");
    expect(confirm()).toBeDisabled();
    typeCode("12345");
    expect(confirm()).toBeDisabled();
    typeCode("123456");
    expect(confirm()).toBeEnabled();
    expect(callsTo(DELETE_URL)).toHaveLength(0);

    fireEvent.click(confirm());
    await screen.findByText("ลบแล้ว 2 ใบ");
    expect(callsTo(DELETE_URL)).toHaveLength(1);
    const call = callsTo(DELETE_URL)[0];
    expect(call[1].method).toBe("POST");
    expect(bodyOf(call)).toEqual({ ids: IDS, code: "123456" });
    // The server skipped the paid invoice: the result says so, with the reason.
    expect(screen.getByText("ข้ามไป 1 ใบ")).toBeInTheDocument();
    expect(screen.getByText(PAID)).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()).getByRole("button", { name: "ปิด" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith({ deleted: [RE1, INV1], skipped: [SKIP] });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("the result counts what the SERVER deleted (not what the preview promised) and lists what it skipped", async () => {
    routes.del = () => json({ deleted: [RE1], skipped: [SKIP, { ...INV1, reason: "เอกสารนี้ถูกอ้างถึงโดยเอกสารอื่น" }] });
    await opened();
    await askCode();
    typeCode("123456");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    await screen.findByText("ลบแล้ว 1 ใบ");
    expect(screen.getByText("ข้ามไป 2 ใบ")).toBeInTheDocument();
    expect(screen.getByText("เอกสารนี้ถูกอ้างถึงโดยเอกสารอื่น")).toBeInTheDocument();
    expect(screen.getByText(PAID)).toBeInTheDocument();
  });

  it("the lists update from the code answer's preview — what will go may have changed since the window opened", async () => {
    routes.code = () => json({ ...SENT, preview: { deleted: [RE1], skipped: [SKIP, { ...INV1, reason: "มีเอกสารอื่นอ้างถึงใบนี้ — ลบเอกสารนั้นก่อน" }], needsCode: true } });
    await opened();
    expect(screen.getByText("จะลบ 2 ใบ")).toBeInTheDocument();
    await askCode();
    expect(screen.getByText("จะลบ 1 ใบ")).toBeInTheDocument();
    expect(screen.getByText("ลบไม่ได้ — จะข้ามไป 2 ใบ")).toBeInTheDocument();
    expect(dialog()).toHaveAccessibleName("ลบเอกสาร 1 ใบ?");
    expect(deleteList().getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("ยอดรวม 1,070.00 บาท")).toBeInTheDocument();
    expect(skipList().getAllByRole("listitem")[1]).toHaveTextContent("มีเอกสารอื่นอ้างถึงใบนี้ — ลบเอกสารนั้นก่อน");
    expect(within(dialog()).getByRole("button", { name: "ลบ 1 ใบ" })).toBeInTheDocument();
    // And the owner is told it changed.
    expect(screen.getByText("รายการที่จะลบเปลี่ยนไปตั้งแต่เปิดหน้าต่างนี้ — ตรวจรายการอีกครั้งก่อนกดลบ")).toBeInTheDocument();
  });

  it("when the code answer's preview is the same, nothing is said to have changed", async () => {
    await opened();
    await askCode();
    expect(screen.getByText("จะลบ 2 ใบ")).toBeInTheDocument();
    expect(screen.queryByText(/เปลี่ยนไปตั้งแต่เปิดหน้าต่างนี้/)).not.toBeInTheDocument();
  });

  it("a code answer without a preview leaves the lists as they were", async () => {
    routes.code = () => json(SENT);
    await opened();
    await askCode();
    expect(screen.getByText("จะลบ 2 ใบ")).toBeInTheDocument();
    expect(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" })).toBeInTheDocument();
  });

  it("ขอรหัสใหม่ asks again with the same ids and takes the newest preview", async () => {
    await opened();
    await askCode();
    fireEvent.click(within(dialog()).getByRole("button", { name: "ขอรหัสใหม่" }));
    await screen.findByText("ส่งรหัสใหม่แล้ว — ใช้รหัสล่าสุดเท่านั้น");
    expect(callsTo(CODE_URL)).toHaveLength(2);
    expect(bodyOf(callsTo(CODE_URL)[1])).toEqual({ ids: IDS });
  });

  it("ยกเลิก leaves without deleting", async () => {
    const { onCancel, onDone } = await opened();
    await askCode();
    fireEvent.click(within(dialog()).getByRole("button", { name: "ยกเลิก" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(callsTo(DELETE_URL)).toHaveLength(0);
  });
});

describe("errors on the code path", () => {
  it("a code asked too soon (Retry-After) counts down, and the button waits", async () => {
    routes.code = () => ({ ...json({ error: "ขอรหัส OTP ถี่เกินไป กรุณารออีก 40 วินาที แล้วลองใหม่" }, 429), headers: new Headers({ "Retry-After": "40" }) }) as Reply;
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
    expect(await screen.findByRole("button", { name: /^ส่งรหัสได้ในอีก \d+ วินาที$/ })).toBeDisabled();
  });

  it("a refused ask (429) shows the server's words and stays on the send button", async () => {
    routes.code = () => json({ error: "ขอรหัส OTP ถี่เกินไป กรุณารออีก 40 วินาที แล้วลองใหม่" }, 429);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("ขอรหัส OTP ถี่เกินไป กรุณารออีก 40 วินาที แล้วลองใหม่");
    expect(screen.queryByLabelText("รหัส 6 หลักจากอีเมล")).not.toBeInTheDocument();
    expect(within(dialog()).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" })).toBeEnabled();
    expect(callsTo(DELETE_URL)).toHaveLength(0);
  });

  it("the server finding nothing to delete (409) is shown as it says it", async () => {
    routes.code = () => json({ error: NOTHING }, 409);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(NOTHING);
  });

  it("a dead network while asking says so", async () => {
    routes.code = () => {
      throw new Error("offline");
    };
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(CONNECTION);
  });

  it("a wrong code shows the server's words, empties the field, and the window stays on the code", async () => {
    routes.del = () => json({ error: "รหัสไม่ถูกต้อง (เหลืออีก 4 ครั้ง)" }, 400);
    const { onDone } = await opened();
    await askCode();
    typeCode("111111");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("รหัสไม่ถูกต้อง (เหลืออีก 4 ครั้ง)");
    await waitFor(() => expect(codeInput()).toHaveValue(""));
    expect(screen.queryByText(/^ลบแล้ว \d+ ใบ$/)).not.toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByText("จะลบ 2 ใบ")).toBeInTheDocument();
  });

  it("a dead network while deleting says so and empties the field", async () => {
    routes.del = () => {
      throw new Error("offline");
    };
    const { onDone } = await opened();
    await askCode();
    typeCode("123456");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(CONNECTION);
    await waitFor(() => expect(codeInput()).toHaveValue(""));
    expect(onDone).not.toHaveBeenCalled();
  });

  it("while the delete runs: Escape and the backdrop do nothing", async () => {
    const pending = deferred<Reply>();
    routes.del = () => pending.promise;
    const { onCancel } = await opened();
    await askCode();
    typeCode("123456");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    await within(dialog()).findByText("กำลังลบ…");
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("email-code-backdrop"));
    expect(onCancel).not.toHaveBeenCalled();
    pending.resolve(json({ deleted: [RE1, INV1], skipped: [SKIP] }));
    await screen.findByText("ลบแล้ว 2 ใบ");
  });
});

describe("closing the result", () => {
  async function deleted() {
    const handlers = await opened();
    await askCode();
    typeCode("123456");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    await screen.findByText("ลบแล้ว 2 ใบ");
    return handlers;
  }
  const RESULT = { deleted: [RE1, INV1], skipped: [SKIP] };

  it("is a dialog of its own, named for what happened", async () => {
    await deleted();
    expect(dialog()).toHaveAttribute("aria-modal", "true");
    expect(dialog()).toHaveAccessibleName("ลบเอกสารเสร็จแล้ว");
    expect(within(dialog()).getAllByRole("button").map((b) => b.textContent)).toEqual(["ปิด"]);
  });

  it("Escape still calls onDone — the list must reload", async () => {
    const { onDone, onCancel } = await deleted();
    // The result window is mounted fresh, and its Esc listener is attached by an effect a moment AFTER it is on
    // screen. On a starved machine the key can land first and is lost (a longer wait would not bring it back; a person
    // is never that quick) — so press it again until the window takes it, and stop at the first call.
    await waitFor(() => {
      if (onDone.mock.calls.length === 0) fireEvent.keyDown(document, { key: "Escape" });
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    expect(onDone).toHaveBeenCalledWith(RESULT);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("the backdrop still calls onDone", async () => {
    const { onDone, onCancel } = await deleted();
    fireEvent.click(screen.getByTestId("bulk-delete-backdrop"));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(RESULT);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("a delete that took nothing (all skipped) says ลบแล้ว 0 ใบ and lists the reasons", async () => {
    routes.del = () => json({ deleted: [], skipped: [SKIP] });
    await opened();
    await askCode();
    typeCode("123456");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ลบ 2 ใบ" }));
    await screen.findByText("ลบแล้ว 0 ใบ");
    expect(screen.getByText("ข้ามไป 1 ใบ")).toBeInTheDocument();
    expect(screen.getByText(PAID)).toBeInTheDocument();
  });
});
