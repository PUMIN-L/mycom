/**
 * /purchase-order — step P.5, the automatic draft in the browser (the quotation's draft flow, quoteDraft.ts, on the purchase order's OWN bucket
 * `PO_DRAFTS_STORAGE_KEY`):
 *   • while EDITING (a new PO, or a replacement) and DIRTY the PO is kept half a second after the last keystroke, and at once on pagehide — one draft
 *     per document: "new", or "supersede:<id>", each under the signed-in user's id; a viewed PO has none; never while a draft is on offer;
 *   • opening a new PO (or starting a replacement) with a draft found shows "พบใบสั่งซื้อที่ยังไม่ได้บันทึก (บันทึกร่างไว้เมื่อ …)" with กู้คืน / ทิ้ง,
 *     and the form waits for the answer;
 *   • กู้คืน brings the state back under the PO's NEW id — and a number the page itself had issued is minted again, so a number someone else has taken
 *     since is never restored; ทิ้ง forgets the draft; a save (or leaving on purpose) removes it;
 *   • quotation drafts and purchase-order drafts never meet; logout clears the PO bucket (components/AuthLogoutDrafts.test.tsx).
 */
import { render, screen, fireEvent, waitFor, within, configure, act, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DRAFTS_STORAGE_KEY } from "@/app/quotation/quoteDraft";
import { PO_DRAFTS_STORAGE_KEY, poDraftTimeLabel } from "@/app/purchase-order/poDraft";
import { SAVED_PO, stubPoFetch, type PoFetchOptions } from "../helpers/poPageFetch";

const pushMock = vi.fn();
const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/purchase-order",
  useSearchParams: () => new URLSearchParams(),
}));

let auth = { isLoggedIn: true, isLoading: false, user: { username: "admin", userId: "u1" } };
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => auth,
}));

vi.mock("@/app/quotation/paperPdf", () => ({
  paperToPdf: async () => ({ save: () => {} }),
}));

import PurchaseOrderPage from "@/app/purchase-order/page";

// Under the full parallel run with coverage (the pre-push hook) a starved
// worker has missed testing-library's 1 s default wait, e.g. for a save that
// is still running. A few tests here wait for a draft or the restore banner
// to go away; that wait ends the moment it is gone, and no test relies on a
// wait running out to prove something never appears, so a longer ceiling
// costs the passing tests nothing. The test's own limit is raised with it: a
// test that chains several 5 s waits can outlast even the project's 15 s
// default.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  auth = { isLoggedIn: true, isLoading: false, user: { username: "admin", userId: "u1" } };
});

afterEach(() => {
  window.history.pushState({}, "", "/purchase-order");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const DAY = 24 * 60 * 60 * 1000;
/** A draft the page itself could have kept. */
const DRAFT_STATE = {
  id: "old-id",
  docNo: "PO171226-22",
  docDate: "2026-12-17",
  deliveryDate: "2026-12-30",
  issuedBy: "คุณวิชัย",
  companyTaxId: "",
  supplierCompany: "บริษัท ร่าง จำกัด",
  supplierContact: "สมชาย",
  supplierPhone: "0811111111",
  supplierAddress: "ที่อยู่ร่าง",
  supplierTaxId: "0105500000000",
  items: [{ id: "d1", name: "ท่อเหล็ก", description: "", qty: 4, unit: "ท่อน", unitPrice: 25 }],
  discount: 0,
  discountType: "amount",
  vatEnabled: true,
  totalsVersion: 2,
  paymentTerms: "เครดิต 30 วัน",
  deliveryTerms: "",
  note: "ร่างไว้",
};

const storedDrafts = (): Record<string, { savedAt: string; state: Record<string, unknown> & { items: Array<Record<string, unknown>> }; autoDocNo?: boolean }> =>
  JSON.parse(localStorage.getItem(PO_DRAFTS_STORAGE_KEY) || "{}");
function seedDraft(key: string, state: unknown = DRAFT_STATE, extra: Record<string, unknown> = {}, savedAt = new Date(Date.now() - 60_000).toISOString()) {
  const all = storedDrafts() as Record<string, unknown>;
  all[key] = { savedAt, state, ...extra };
  localStorage.setItem(PO_DRAFTS_STORAGE_KEY, JSON.stringify(all));
  return savedAt;
}

const offer = () => screen.queryByTestId("po-draft-offer");
const supplierBox = () => screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement;
const docNoBox = () => screen.getByLabelText("เลขที่ใบสั่งซื้อ") as HTMLInputElement;
const restoreButton = () => screen.getByRole("button", { name: "กู้คืน" });
const discardButton = () => screen.getByRole("button", { name: "ทิ้ง" });
const settle = (ms = 800) => new Promise((r) => setTimeout(r, ms));

async function freshPo(options: PoFetchOptions = {}) {
  const stub = stubPoFetch(options);
  render(<PurchaseOrderPage />);
  const box = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toMatch(/^PO\d{6}-\d{2}$/));
  return stub;
}

function typeSupplier(value = "บริษัท ทดสอบ จำกัด") {
  fireEvent.change(supplierBox(), { target: { value } });
}
function beforeUnloadAsks(): boolean {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}
async function openViewed(options: PoFetchOptions = {}) {
  window.history.pushState({}, "", "/purchase-order?id=po1");
  const stub = stubPoFetch({ poById: { po1: SAVED_PO }, ...options });
  render(<PurchaseOrderPage />);
  await waitFor(() => expect(screen.getByRole("button", { name: /ออกใบใหม่แทนใบนี้/ })).toBeInTheDocument());
  return stub;
}
const startReplacement = async () => {
  fireEvent.click(screen.getByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
  await waitFor(() => expect(screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์")).toBeInTheDocument());
};

describe("the autosave", () => {
  it("keeps an edited new PO under the signed-in user's own 'new' key, in the PO's own bucket — and never touches the quotation's", async () => {
    localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify({ "u1/new": { savedAt: new Date().toISOString(), state: { items: [] } } }));
    const quotationBefore = localStorage.getItem(DRAFTS_STORAGE_KEY);
    await freshPo();
    typeSupplier();
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());
    const d = storedDrafts()["u1/new"];
    expect(d.state.supplierCompany).toBe("บริษัท ทดสอบ จำกัด");
    expect(Number.isNaN(Date.parse(d.savedAt))).toBe(false);
    // The number on it is the one the page issued.
    expect(d.autoDocNo).toBe(true);
    expect(d.state.docNo).toBe(docNoBox().value);
    expect(Object.keys(storedDrafts())).toEqual(["u1/new"]);
    expect(localStorage.getItem(DRAFTS_STORAGE_KEY)).toBe(quotationBefore);
  });

  it("a number the admin typed by hand is kept as 'not issued by the page'", async () => {
    await freshPo();
    fireEvent.change(docNoBox(), { target: { value: "PO-TYPED-1" } });
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());
    expect(storedDrafts()["u1/new"].autoDocNo).toBe(false);
    expect(storedDrafts()["u1/new"].state.docNo).toBe("PO-TYPED-1");
  });

  it("keeps nothing for a PO nobody has touched — not even with the number, the default approver or the supplier of ?supplierId= the page filled in", async () => {
    window.history.pushState({}, "", "/purchase-order?supplierId=s1");
    await freshPo({ defaultApprover: { salespersonId: "p2" } });
    await waitFor(() => expect(document.getElementById("po-approver")!.textContent).toBe("คุณสมศรี อนุมัติ"));
    await settle();
    expect(localStorage.getItem(PO_DRAFTS_STORAGE_KEY)).toBeNull();
  });

  it("is debounced: a run of keystrokes is one write, half a second after the last", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await freshPo();
    typeSupplier("ก");
    typeSupplier("กข");
    typeSupplier("กขค");
    expect(storedDrafts()["u1/new"]).toBeUndefined();
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());
    await settle(700);
    expect(setItem.mock.calls.filter(([k]) => k === PO_DRAFTS_STORAGE_KEY)).toHaveLength(1);
    expect(storedDrafts()["u1/new"].state.supplierCompany).toBe("กขค");
  });

  it("is kept at once when the page is hidden or closed within that half second (pagehide)", async () => {
    await freshPo();
    typeSupplier();
    expect(storedDrafts()["u1/new"]).toBeUndefined();
    window.dispatchEvent(new Event("pagehide"));
    expect(storedDrafts()["u1/new"].state.supplierCompany).toBe("บริษัท ทดสอบ จำกัด");
  });

  it("an edit put back as it was leaves no draft", async () => {
    await freshPo();
    typeSupplier("ก");
    window.dispatchEvent(new Event("pagehide"));
    expect(storedDrafts()["u1/new"]).toBeDefined();
    typeSupplier("");
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeUndefined());
  });

  it("a replacement is its own document: its draft is 'supersede:<id of the old PO>', not 'new'", async () => {
    await openViewed();
    await startReplacement();
    typeSupplier("บริษัท แทนที่ จำกัด");
    await waitFor(() => expect(storedDrafts()["u1/supersede:po1"]).toBeDefined());
    expect(storedDrafts()["u1/supersede:po1"].state.supplierCompany).toBe("บริษัท แทนที่ จำกัด");
    expect(storedDrafts()["u1/new"]).toBeUndefined();
  });

  it("a PO that is only looked at keeps no draft, and offers none — a draft of another document stays untouched", async () => {
    seedDraft("u1/new");
    const before = localStorage.getItem(PO_DRAFTS_STORAGE_KEY);
    await openViewed();
    await settle();
    expect(offer()).toBeNull();
    expect(localStorage.getItem(PO_DRAFTS_STORAGE_KEY)).toBe(before);
  });
});

describe("a draft found when a PO is opened", () => {
  it("is offered on a new PO: the banner says when it was kept, with กู้คืน and ทิ้ง; the form is locked", async () => {
    const savedAt = seedDraft("u1/new");
    await freshPo();
    const banner = await screen.findByTestId("po-draft-offer");
    expect(banner.textContent).toContain(`พบใบสั่งซื้อที่ยังไม่ได้บันทึก (บันทึกร่างไว้เมื่อ ${poDraftTimeLabel(savedAt)})`);
    expect(within(banner).getByRole("button", { name: "กู้คืน" })).toBeInTheDocument();
    expect(within(banner).getByRole("button", { name: "ทิ้ง" })).toBeInTheDocument();
    // Typing meanwhile could not be kept without overwriting that very draft.
    expect(supplierBox()).toBeDisabled();
    for (const name of [/^บันทึก$/, /พิมพ์/, /ดาวน์โหลด PDF/]) expect(screen.getByRole("button", { name })).toBeDisabled();
  });

  it("is never overwritten meanwhile: nothing is autosaved while it is on offer", async () => {
    const savedAt = seedDraft("u1/new");
    await freshPo();
    await screen.findByTestId("po-draft-offer");
    await settle();
    expect(storedDrafts()["u1/new"].savedAt).toBe(savedAt);
    expect(storedDrafts()["u1/new"].state.supplierCompany).toBe("บริษัท ร่าง จำกัด");
  });

  it("is offered on a replacement too, once it is started — a 'new' draft is not offered there", async () => {
    seedDraft("u1/new", { ...DRAFT_STATE, supplierCompany: "ร่างของใบใหม่" });
    seedDraft("u1/supersede:po1", { ...DRAFT_STATE, supplierCompany: "ร่างของใบแทน" });
    await openViewed();
    expect(offer()).toBeNull();
    await startReplacement();
    const banner = await screen.findByTestId("po-draft-offer");
    fireEvent.click(within(banner).getByRole("button", { name: "กู้คืน" }));
    await waitFor(() => expect(supplierBox().value).toBe("ร่างของใบแทน"));
  });

  it("is offered again by + สร้างใบใหม่ from a PO that is only looked at", async () => {
    seedDraft("u1/new");
    await openViewed();
    fireEvent.click(screen.getByRole("button", { name: "+ สร้างใบใหม่" }));
    await screen.findByTestId("po-draft-offer");
  });

  it("is not offered to another user — and theirs is left where it is", async () => {
    seedDraft("u2/new");
    seedDraft("new");
    await freshPo();
    await settle(300);
    expect(offer()).toBeNull();
    expect(Object.keys(storedDrafts()).sort()).toEqual(["new", "u2/new"]);
    // …and the autosave of this user writes only its own key.
    typeSupplier();
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());
    expect(Object.keys(storedDrafts()).sort()).toEqual(["new", "u1/new", "u2/new"]);
  });

  it("is not offered from the quotation's bucket — the two never meet", async () => {
    localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify({ "u1/new": { savedAt: new Date().toISOString(), state: DRAFT_STATE } }));
    await freshPo();
    await settle(300);
    expect(offer()).toBeNull();
    expect(JSON.parse(localStorage.getItem(DRAFTS_STORAGE_KEY)!)["u1/new"]).toBeDefined();
  });

  it("is not offered when it is older than two weeks", async () => {
    seedDraft("u1/new", DRAFT_STATE, {}, new Date(Date.now() - 15 * DAY).toISOString());
    await freshPo();
    await settle(300);
    expect(offer()).toBeNull();
    expect(supplierBox()).toBeEnabled();
  });

  it("is dropped, never offered, when it is not a PO (it would crash the form)", async () => {
    seedDraft("u1/new", { items: "nope", docNo: 5 });
    await freshPo();
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeUndefined());
    expect(offer()).toBeNull();
    expect(supplierBox()).toBeEnabled();
  });
});

describe("กู้คืน", () => {
  it("brings the draft's boxes and lines back, closes the banner and unlocks the form", async () => {
    seedDraft("u1/new", DRAFT_STATE, { autoDocNo: false });
    await freshPo();
    await screen.findByTestId("po-draft-offer");
    fireEvent.click(restoreButton());
    await waitFor(() => expect(offer()).toBeNull());
    expect(supplierBox().value).toBe("บริษัท ร่าง จำกัด");
    expect(supplierBox()).toBeEnabled();
    expect((document.getElementById("po-supplier-contact") as HTMLInputElement).value).toBe("สมชาย");
    expect((document.getElementById("po-payment-terms") as HTMLInputElement).value).toBe("เครดิต 30 วัน");
    expect((document.getElementById("po-note") as HTMLTextAreaElement).value).toBe("ร่างไว้");
    expect((screen.getByLabelText("ชื่อรายการ 1") as HTMLInputElement).value).toBe("ท่อเหล็ก");
    expect((screen.getByLabelText("จำนวน 1") as HTMLInputElement).value).toBe("4");
    expect((screen.getByLabelText("ราคาต่อหน่วย 1") as HTMLInputElement).value).toBe("25");
    expect(document.getElementById("po-paper-live")!.textContent).toContain("ท่อเหล็ก");
    expect(await screen.findByText(/กู้คืนใบสั่งซื้อที่ยังไม่ได้บันทึกแล้ว/)).toBeInTheDocument();
  });

  it("a number the admin typed is restored as typed", async () => {
    seedDraft("u1/new", DRAFT_STATE, { autoDocNo: false });
    await freshPo({ usedDocNos: ["PO171226-22"] });
    await screen.findByTestId("po-draft-offer");
    fireEvent.click(restoreButton());
    await waitFor(() => expect(supplierBox().value).toBe("บริษัท ร่าง จำกัด"));
    expect(docNoBox().value).toBe("PO171226-22");
  });

  it("a number the PAGE issued is minted again: one someone else has taken since is never restored", async () => {
    seedDraft("u1/new", DRAFT_STATE, { autoDocNo: true });
    // PO171226-22 is taken now.
    await freshPo({ usedDocNos: ["PO171226-22"] });
    await screen.findByTestId("po-draft-offer");
    fireEvent.click(restoreButton());
    await waitFor(() => expect(supplierBox().value).toBe("บริษัท ร่าง จำกัด"));
    await waitFor(() => expect(docNoBox().value).toBe("PO171226-23"));
  });

  it("…and a page-issued number nobody took is the same again", async () => {
    seedDraft("u1/new", DRAFT_STATE, { autoDocNo: true });
    await freshPo({ usedDocNos: [] });
    await screen.findByTestId("po-draft-offer");
    fireEvent.click(restoreButton());
    await waitFor(() => expect(supplierBox().value).toBe("บริษัท ร่าง จำกัด"));
    await waitFor(() => expect(docNoBox().value).toBe("PO171226-22"));
  });

  it("keeps the PO's NEW id — the draft's old one is never used — and saves as an ordinary new PO", async () => {
    seedDraft("u1/new", DRAFT_STATE, { autoDocNo: false });
    const { createCalls } = await freshPo();
    await screen.findByTestId("po-draft-offer");
    fireEvent.click(restoreButton());
    await waitFor(() => expect(supplierBox().value).toBe("บริษัท ร่าง จำกัด"));
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect(createCalls[0].id).not.toBe("old-id");
    expect(createCalls[0].id).not.toBe("");
    expect(createCalls[0].docNo).toBe("PO171226-22");
    expect(createCalls[0].data.supplierCompany).toBe("บริษัท ร่าง จำกัด");
  });

  it("what is restored is still UNSAVED: leaving still asks, and the draft goes on being kept", async () => {
    seedDraft("u1/new", DRAFT_STATE, { autoDocNo: false });
    await freshPo();
    await screen.findByTestId("po-draft-offer");
    expect(beforeUnloadAsks()).toBe(false);
    fireEvent.click(restoreButton());
    await waitFor(() => expect(offer()).toBeNull());
    expect(beforeUnloadAsks()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "📄 ใบสั่งซื้อที่บันทึกไว้" }));
    expect(screen.queryByText("มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก")).not.toBeNull();
    // It is kept again from the restored state — under the PO's new id, not the old one.
    await waitFor(() => expect(storedDrafts()["u1/new"].state.id).not.toBe("old-id"));
    expect(storedDrafts()["u1/new"].state.supplierCompany).toBe("บริษัท ร่าง จำกัด");
  });

  it("the draft keeps its own approver: the default one is not filled in again over it", async () => {
    seedDraft("u1/new", DRAFT_STATE, { autoDocNo: false });
    await freshPo({ defaultApprover: { salespersonId: "p2" } });
    await screen.findByTestId("po-draft-offer");
    await waitFor(() => expect(document.getElementById("po-approver")!.textContent).toBe("คุณสมศรี อนุมัติ"));
    fireEvent.click(restoreButton());
    await waitFor(() => expect(supplierBox().value).toBe("บริษัท ร่าง จำกัด"));
    expect(document.getElementById("po-approver")!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
  });

  it("…not even when the default arrives after กู้คืน", async () => {
    seedDraft("u1/new", DRAFT_STATE, { autoDocNo: false });
    let release!: () => void;
    const holdDefault = new Promise<void>((r) => {
      release = r;
    });
    await freshPo({ defaultApprover: { salespersonId: "p2" }, holdDefault });
    await screen.findByTestId("po-draft-offer");
    fireEvent.click(restoreButton());
    await waitFor(() => expect(supplierBox().value).toBe("บริษัท ร่าง จำกัด"));
    release();
    await settle(200);
    expect(document.getElementById("po-approver")!.textContent).toBe("ไม่ใส่ลายเซ็น (เซ็นมือ)");
  });

  it("restores a draft of a replacement into the replacement", async () => {
    seedDraft("u1/supersede:po1", { ...DRAFT_STATE, supplierCompany: "ร่างของใบแทน" }, { autoDocNo: false });
    const { supersedeCalls } = await openViewed();
    await startReplacement();
    const banner = await screen.findByTestId("po-draft-offer");
    fireEvent.click(within(banner).getByRole("button", { name: "กู้คืน" }));
    await waitFor(() => expect(supplierBox().value).toBe("ร่างของใบแทน"));
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(supersedeCalls).toHaveLength(1));
    expect(supersedeCalls[0].oldId).toBe("po1");
    expect(supersedeCalls[0].body.data.supplierCompany).toBe("ร่างของใบแทน");
    expect(supersedeCalls[0].body.id).not.toBe("old-id");
  });
});

describe("ทิ้ง", () => {
  it("forgets the draft (and only that one), closes the banner, and leaves the PO as it opened", async () => {
    seedDraft("u1/new");
    seedDraft("u1/supersede:po9");
    await freshPo();
    await screen.findByTestId("po-draft-offer");
    fireEvent.click(discardButton());
    expect(offer()).toBeNull();
    expect(storedDrafts()["u1/new"]).toBeUndefined();
    expect(storedDrafts()["u1/supersede:po9"]).toBeDefined();
    expect(supplierBox().value).toBe("");
    expect(supplierBox()).toBeEnabled();
    expect(beforeUnloadAsks()).toBe(false);
  });

  it("after ทิ้ง the autosave works again for what is typed next", async () => {
    seedDraft("u1/new");
    await freshPo();
    await screen.findByTestId("po-draft-offer");
    fireEvent.click(discardButton());
    typeSupplier("บริษัท ใหม่ จำกัด");
    await waitFor(() => expect(storedDrafts()["u1/new"]?.state.supplierCompany).toBe("บริษัท ใหม่ จำกัด"));
  });
});

describe("the draft goes when its work is saved, or thrown away on purpose", () => {
  it("a successful save removes it", async () => {
    const { createCalls } = await freshPo();
    typeSupplier();
    fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อต" } });
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeUndefined());
    // …and it is not written again after the save.
    await settle();
    expect(storedDrafts()["u1/new"]).toBeUndefined();
  });

  it("a save that does not land keeps it", async () => {
    const { createCalls } = await freshPo({ createResponses: [{ status: 500, body: { error: "x" } }] });
    typeSupplier();
    fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อต" } });
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await settle(700);
    expect(storedDrafts()["u1/new"]).toBeDefined();
  });

  // A 409 that is not "docno-taken" (step 4, B1: this PO is saved already as something else, or was cancelled) leaves the page exactly as it is:
  // the draft stays, and it is not rewritten under another number (the old answer to every 409 was to move to the next free number).
  it("a save refused because the PO exists already (409 po-exists) keeps the draft — under the SAME number", async () => {
    const used: string[] = [];
    const { createCalls } = await freshPo({
      usedDocNos: used,
      createResponses: [{ status: 409, body: { error: "ใบสั่งซื้อนี้ถูกยกเลิกไปแล้ว บันทึกทับไม่ได้", code: "po-exists" } }],
    });
    const number = docNoBox().value;
    used.push(number);
    typeSupplier();
    fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อต" } });
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(createCalls).toHaveLength(1));
    expect(await screen.findByText(/ใบสั่งซื้อนี้ถูกยกเลิกไปแล้ว บันทึกทับไม่ได้/)).toBeInTheDocument();
    await settle(700);
    expect(docNoBox().value).toBe(number);
    expect(storedDrafts()["u1/new"]).toBeDefined();
    expect(storedDrafts()["u1/new"].state.docNo).toBe(number);
  });

  it("a replacement saved removes its own draft", async () => {
    const { supersedeCalls } = await openViewed();
    await startReplacement();
    typeSupplier("บริษัท แทนที่ จำกัด");
    await waitFor(() => expect(storedDrafts()["u1/supersede:po1"]).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    fireEvent.click(await screen.findByRole("button", { name: "บันทึกต่อ" }));
    await waitFor(() => expect(supersedeCalls).toHaveLength(1));
    await waitFor(() => expect(storedDrafts()["u1/supersede:po1"]).toBeUndefined());
  });

  it("leaving with ออกโดยไม่บันทึก removes it", async () => {
    await freshPo();
    typeSupplier();
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "📄 ใบสั่งซื้อที่บันทึกไว้" }));
    fireEvent.click(screen.getByRole("button", { name: /ออกโดยไม่บันทึก/ }));
    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");
    expect(storedDrafts()["u1/new"]).toBeUndefined();
  });

  it("starting a new PO with ออกโดยไม่บันทึก removes it, and it does not come back from the half second still to run", async () => {
    await freshPo();
    typeSupplier();
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());
    typeSupplier("บริษัท พิมพ์ต่อ จำกัด");
    fireEvent.click(screen.getByRole("button", { name: "+ สร้างใบใหม่" }));
    fireEvent.click(screen.getByRole("button", { name: /ออกโดยไม่บันทึก/ }));
    await waitFor(() => expect(supplierBox().value).toBe(""));
    await settle();
    expect(storedDrafts()["u1/new"]).toBeUndefined();
    expect(offer()).toBeNull();
  });
});

// The half second of the LAST edit can still be running when the work is saved, or thrown away. The timer is only cancelled when React commits the next render
// (the effect's cleanup), so these tests put the timer's moment exactly between "the draft was removed" and "React commits": only the setTimeout of the page is
// faked (testing-library's waits poll with it, so none is used while it is), and it is put back in `finally`. Whatever waits for something is done before.
describe("the half second still to run when the work is saved, or thrown away", () => {
  /** Run `body` with the page's timeouts faked, so the autosave's half second is ours to advance — and always real again after. */
  async function withFakeTimeouts(body: () => Promise<void>) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await body();
    } finally {
      vi.useRealTimers();
    }
  }
  /** Let every promise that is already settled run what waits for it (React's own work inside `act` is queued until `act` ends). */
  async function flushPromises() {
    for (let i = 0; i < 50; i++) await Promise.resolve();
  }
  /** A supplier of the list: nothing to add or update, so the PO's own POST is the only request of a save. */
  async function pickListedSupplier(name: string) {
    fireEvent.click(screen.getByText("ค้นหาซัพพลายเออร์..."));
    const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
    fireEvent.click(await within(panel).findByText(name));
    await waitFor(() => expect(supplierBox().value).toBe(name));
  }

  it("a successful save: the half second that comes due after the answer but before React renders does not bring the draft back", async () => {
    let answerPost!: () => void;
    const holdCreate = new Promise<void>((resolve) => {
      answerPost = resolve;
    });
    const { createCalls } = await freshPo({ holdCreate });
    await pickListedSupplier("บริษัท ข จำกัด");
    fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อต" } });
    // Nothing is left running: the draft of those edits is already kept.
    await waitFor(() => expect(storedDrafts()["u1/new"]?.state.items[0].name).toBe("น็อต"));

    await withFakeTimeouts(async () => {
      // The last edit: its half second is a fake one now, and the save follows at once.
      fireEvent.change(screen.getByLabelText("ชื่อรายการ 1"), { target: { value: "น็อตหกเหลี่ยม" } });
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
      fireEvent.click(screen.getByRole("button", { name: "บันทึกต่อ" }));
      await act(async () => {
        await flushPromises();
      });
      // The PO's POST is on its way and not answered.
      expect(createCalls).toHaveLength(1);
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      await act(async () => {
        answerPost();
        // The save goes on: the draft is removed…
        await flushPromises();
        expect(storedDrafts()["u1/new"]).toBeUndefined();
        // …and the half second comes due before React has rendered the saved PO.
        vi.advanceTimersByTime(600);
      });
    });

    expect(screen.getByRole("button", { name: /ออกใบใหม่แทนใบนี้/ })).toBeInTheDocument();
    expect(storedDrafts()["u1/new"]).toBeUndefined();
    // A new visit is offered no draft of the PO that is saved.
    cleanup();
    await freshPo();
    await settle(300);
    expect(offer()).toBeNull();
    expect(storedDrafts()["u1/new"]).toBeUndefined();
  });

  it("leaving with ออกโดยไม่บันทึก: the half second that comes due after the draft was removed writes nothing", async () => {
    await freshPo();
    typeSupplier("บริษัท ก่อนหน้า จำกัด");
    await waitFor(() => expect(storedDrafts()["u1/new"]).toBeDefined());

    // What the draft is at two moments of the click, as seen from inside it.
    const seen: { beforeTimer?: unknown; timers?: number; afterTimer?: unknown } = {};
    await withFakeTimeouts(async () => {
      typeSupplier("บริษัท พิมพ์ต่อ จำกัด");
      fireEvent.click(screen.getByRole("button", { name: "📄 ใบสั่งซื้อที่บันทึกไว้" }));
      // The page leaves (the "push") AFTER the draft was removed and BEFORE React renders what the click changed: that is the moment the half second comes
      // due. The render that follows removes a draft again, so only a look right then shows whether the timer wrote one.
      pushMock.mockImplementationOnce(() => {
        seen.beforeTimer = storedDrafts()["u1/new"];
        seen.timers = vi.getTimerCount();
        vi.advanceTimersByTime(600);
        seen.afterTimer = storedDrafts()["u1/new"];
      });
      fireEvent.click(screen.getByRole("button", { name: /ออกโดยไม่บันทึก/ }));
    });

    expect(pushMock).toHaveBeenCalledWith("/purchase-order/saved");
    expect(seen.timers).toBeGreaterThan(0); // the half second was still to run
    expect(seen.beforeTimer).toBeUndefined();
    expect(seen.afterTimer).toBeUndefined();
    expect(storedDrafts()["u1/new"]).toBeUndefined();
    cleanup();
    await freshPo();
    await settle(300);
    expect(offer()).toBeNull();
  });
});
