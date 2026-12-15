/**
 * The signatures on the quotation (the owner, 2026-12-13; step 5.2): ผู้เสนอราคา and ผู้อนุมัติ each sign with their picture over the
 * line and their name (no date — the owner took it off, 2026-12-13).
 *
 *  - A NEW quotation starts on the default approver and on the remembered salesperson's picture — as the page's own change
 *    (`setQAuto`), so an untouched new quotation is still not "unsaved" and is never kept as a draft for that alone.
 *  - Picking a salesperson snapshots their picture INTO the quotation; a picture changed later on the salesperson changes no old quotation.
 *  - The approver is a picker ("ไม่ใส่ลายเซ็น (เซ็นมือ)" first), and a tick leaves the salesperson's picture off one quotation.
 *  - Every key is written only when it holds something and REMOVED otherwise: a quotation saved before this opens unchanged.
 *  - The picture's address is never an "uploaded image" of the quotation (deleting the quotation must not touch it).
 */
import { render, screen, fireEvent, waitFor, cleanup, act, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/quotation",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const auth = vi.hoisted(() => ({
  isLoggedIn: true,
  isLoading: false,
  user: { userId: "u1", username: "admin" } as null | { userId: string; username: string },
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: auth.isLoggedIn, isLoading: auth.isLoading, user: auth.user }),
}));
vi.mock("html2canvas-pro", () => ({ default: vi.fn(async () => ({ toDataURL: () => "data:image/jpeg;base64,AA==" })) }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    addImage() {}
    addPage() {}
    save() {}
  },
}));

import QuotationPage from "@/app/quotation/page";
import { DRAFTS_STORAGE_KEY } from "@/app/quotation/quoteDraft";

// ── Fixtures ────────────────────────────────────────────────────────────────
const SIG_WICHAI = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/wichai1.png";
const SIG_SOMSRI = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/somsri1.png";
/** What a saved quotation snapshotted earlier — NOT what the salesperson has now. */
const SIG_OLD_SELLER = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/oldseller9.png";
const SIG_OLD_APPROVER = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/oldapprover9.png";

const PEOPLE = [
  { id: "s1", name: "คุณวิชัย ยอดขาย", phone: "086-111-1111", email: "wichai@profinlab.co.th", signatureUrl: SIG_WICHAI },
  { id: "s2", name: "คุณสมศรี อนุมัติ", phone: "", email: "", signatureUrl: SIG_SOMSRI },
  { id: "s3", name: "คุณมานะ ไม่มีลายเซ็น", phone: "081-000-0000", email: "", signatureUrl: null },
];

const BASE_DATA = {
  docNo: "QT031126-30", docDate: "2026-11-03", validDays: 30,
  sellerName: "คุณสมศรี เดิม", sellerPhone: "", sellerEmail: "",
  companyPhone: "", companyEmail: "", companyTaxId: "",
  customerContact: "คุณลูกค้า เดิม", customerCompany: "บริษัท เดิม", customerAddress: "", customerPhone: "", customerEmail: "",
  items: [{ id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 }],
  discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "",
};
/** Saved before the signatures existed: none of the new keys. */
const OLD_SAVED = { id: "q-old", docNo: "QT031126-30", data: BASE_DATA };
/** Saved with a snapshot that differs from what the salespeople have today, and an approver who has since been deleted. */
const SIGNED_SAVED = {
  id: "q-signed",
  docNo: "QT031126-31",
  data: {
    ...BASE_DATA,
    docNo: "QT031126-31",
    sellerId: "s1",
    sellerName: "คุณวิชัย ยอดขาย",
    sellerSignatureUrl: SIG_OLD_SELLER,
    approverId: "gone",
    approverName: "คุณที่ลาออกไปแล้ว",
    approverSignatureUrl: SIG_OLD_APPROVER,
  },
};
/** Saved before 5.2 WITH a salesperson picked (sellerId) — so no snapshot — whose salesperson has a picture on file today. */
const OLD_WITH_SELLER = { id: "q-old-seller", docNo: "QT031126-33", data: { ...BASE_DATA, docNo: "QT031126-33", sellerId: "s1", sellerName: "คุณวิชัย ยอดขาย" } };
/** The same, whose salesperson has NO picture on file. */
const OLD_WITH_PICTURELESS_SELLER = { id: "q-old-nopic", docNo: "QT031126-34", data: { ...BASE_DATA, docNo: "QT031126-34", sellerId: "s3", sellerName: "คุณมานะ ไม่มีลายเซ็น" } };
/** The same, whose salesperson is no longer among the salespeople at all. */
const OLD_WITH_GONE_SELLER = { id: "q-old-gone", docNo: "QT031126-35", data: { ...BASE_DATA, docNo: "QT031126-35", sellerId: "deleted-long-ago", sellerName: "คุณที่ลาออก" } };
const SAVED_BY_ID: Record<string, { id: string; docNo: string; data: Record<string, unknown> }> = {
  "q-old": OLD_SAVED,
  "q-signed": SIGNED_SAVED,
  "q-old-seller": OLD_WITH_SELLER,
  "q-old-nopic": OLD_WITH_PICTURELESS_SELLER,
  "q-old-gone": OLD_WITH_GONE_SELLER,
};

type Answer = { ok: boolean; status: number; json: () => Promise<unknown> };
type ApproverReply = { salespersonId: string | null } | "http-500" | "network-error";
let approverReply: ApproverReply = { salespersonId: "s2" };
/** When set, the default approver's answer waits for this to be called. */
let holdApprover: Promise<void> | null = null;
/** When set, the salespeople list waits for this to be called. */
let holdPeople: Promise<void> | null = null;
/** When true, the salespeople list fails (500). */
let peopleFail = false;
let people: typeof PEOPLE = PEOPLE;
let posts: { id: string; docNo: string; data: Record<string, unknown>; uploadedImages: string[] }[] = [];

function installFetch() {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Answer> => {
    const url = String(input);
    const json = (body: unknown, status = 200): Answer => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return json({ ok: true });
    }
    if (url === "/api/salespeople/default-approver") {
      if (holdApprover) await holdApprover;
      if (approverReply === "network-error") throw new TypeError("Failed to fetch");
      if (approverReply === "http-500") return json({ error: "x" }, 500);
      return json(approverReply);
    }
    if (url === "/api/quotations/company-defaults") return json({});
    const saved = /^\/api\/quotations\/([^/?]+)$/.exec(url);
    if (saved && SAVED_BY_ID[saved[1]]) return json(SAVED_BY_ID[saved[1]]);
    if (url === "/api/salespeople") {
      if (holdPeople) await holdPeople;
      if (peopleFail) return json({ error: "x" }, 500);
      return json(people);
    }
    if (url === "/api/product-specs") return json({ data: [] });
    return json([]);
  }));
}

function visit(search: string) {
  window.history.replaceState(null, "", `/quotation${search}`);
}

/** Scoped to the FORM: the printed paper repeats some labels verbatim. */
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const lab = Array.from(document.querySelectorAll(".quote-form label")).find((l) => l.textContent?.trim() === label);
  const el = lab?.parentElement?.querySelector("input, textarea");
  if (!el) throw new Error(`no field under ${label}`);
  return el as HTMLInputElement;
}
const status = () => screen.getByTestId("quote-status").textContent;
const drafts = () => JSON.parse(window.localStorage.getItem(DRAFTS_STORAGE_KEY) || "{}");
/** The quotation paper's ORIGINAL — one copy of everything. */
const original = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-copy-original"]')!;
const signatureBlocks = () => [...original().querySelectorAll<HTMLElement>('[data-testid="quotation-signatures"] > .bn-sig-3')];
/** A blank name row (the owner, 2026-12-15): a row of dots to write over, no brackets. */
const DOTS = /^\.{20,}$/;
/** What the paper prints in each of the three blocks: the picture's alt (or null), its address, the name row. */
const printed = () =>
  signatureBlocks().map((b) => ({
    picture: b.querySelector("img")?.getAttribute("alt") ?? null,
    pictureSrc: b.querySelector("img")?.getAttribute("src") ?? null,
    name: b.querySelector(".bn-sig-name")?.textContent ?? null,
  }));
const seller = () => document.getElementById("quote-seller-pick") as HTMLButtonElement;
const approver = () => document.getElementById("quote-approver") as HTMLButtonElement;
/** The two things the hint under the tick can say — see the describe below. */
const HINT_NO_PICTURE = "พนักงานขายคนนี้ยังไม่มีรูปลายเซ็น — จะเว้นเส้นให้เซ็นมือ";
const HINT_NO_SNAPSHOT = "ใบนี้ยังไม่มีรูปลายเซ็นของพนักงานขาย — จะเว้นเส้นให้เซ็นมือ (เลือกพนักงานขายอีกครั้งเพื่อใส่รูปลายเซ็น)";
const hintTexts = () => [HINT_NO_PICTURE, HINT_NO_SNAPSHOT].filter((t) => screen.queryByText(t) !== null);
const hideTick = () => screen.getByRole("checkbox", { name: "ไม่แสดงลายเซ็นผู้เสนอราคา" }) as HTMLInputElement;

/** Open the folded "ผู้เสนอราคา" section (it is open by itself with no salesperson). */
function openSeller() {
  const t = screen.getByRole("button", { name: /ผู้เสนอราคา/ });
  if (t.getAttribute("aria-expanded") !== "true") fireEvent.click(t);
}

/** Open a SearchableDropdown by its trigger and click the row whose text contains `text`. */
async function pick(trigger: () => HTMLElement, text: string) {
  fireEvent.click(trigger());
  let row: HTMLElement | undefined;
  await waitFor(() => {
    row = [...document.querySelectorAll<HTMLElement>("[data-dropdown-panel] button")].find((b) => b.textContent!.includes(text));
    expect(row, `a row with "${text}"`).toBeDefined();
  });
  fireEvent.click(row!);
}
/** The rows of the open dropdown, as [label, sub-line]. */
function openRows(trigger: () => HTMLElement) {
  fireEvent.click(trigger());
  const rows = [...document.querySelectorAll<HTMLElement>("[data-dropdown-panel] button")].map((b) => {
    const [label, sub] = [...b.querySelectorAll("span")].map((s) => s.textContent ?? "");
    return [label, sub ?? ""];
  });
  fireEvent.click(trigger()); // close it
  return rows;
}

async function openNew() {
  visit("?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}
async function openSaved(id: string, extra = "") {
  visit(`?id=${id}${extra}`);
  const utils = render(<QuotationPage />);
  await waitFor(() => expect(document.body.textContent).toContain(SAVED_BY_ID[id].docNo));
  return utils;
}
function nameTheCustomer() {
  fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
}
/** Press บันทึก and return the data the page sent. */
async function saveNow() {
  const before = posts.length;
  fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
  await waitFor(() => expect(posts).toHaveLength(before + 1));
  return posts[before];
}
/** The keys of a saved document that belong to the signatures. */
const signatureKeys = (data: Record<string, unknown>) => Object.keys(data).filter((k) => /signature|approver/i.test(k)).sort();
const rememberSeller = (value: Record<string, unknown>) => window.localStorage.setItem("quotation-last-seller-v1:u1", JSON.stringify(value));
const REMEMBERED_WICHAI = { sellerId: "s1", sellerName: "คุณวิชัย ยอดขาย", sellerPhone: "086-111-1111", sellerEmail: "wichai@profinlab.co.th" };
/** Let the half-second draft timer fire (and the effects settle), as the "not kept as a draft" tests need. */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 700)); });

beforeEach(() => {
  window.localStorage.clear();
  auth.isLoggedIn = true;
  auth.isLoading = false;
  auth.user = { userId: "u1", username: "admin" };
  approverReply = { salespersonId: "s2" };
  holdApprover = null;
  holdPeople = null;
  peopleFail = false;
  people = PEOPLE;
  nav.push.mockClear();
  nav.replace.mockClear();
  installFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

// ── A new quotation ─────────────────────────────────────────────────────────
describe("a NEW quotation", () => {
  it("starts on the default approver: the picker says who, and the paper prints the name and the picture — and no date", async () => {
    await openNew();
    openSeller();
    await waitFor(() => expect(approver().textContent).toContain("คุณสมศรี อนุมัติ"));
    const [, , right] = printed();
    expect(right.picture).toBe("ลายเซ็น คุณสมศรี อนุมัติ");
    expect(right.pictureSrc).toContain("signatures/somsri1.png");
    expect(right.name).toBe("คุณสมศรี อนุมัติ");
    expect(signatureBlocks()[2].textContent).not.toContain("วันที่");
    expect(signatureBlocks()[2].textContent).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
  });

  it("…and is still a clean new quotation: not 'unsaved', and nothing is kept as a draft for that alone", async () => {
    await openNew();
    openSeller();
    await waitFor(() => expect(approver().textContent).toContain("คุณสมศรี อนุมัติ"));
    await settle();
    expect(status()).toBe("ใบใหม่");
    expect(drafts()).toEqual({});
  });

  it("the remembered salesperson's picture is snapshotted too — and that is not an edit either", async () => {
    rememberSeller(REMEMBERED_WICHAI);
    await openNew();
    await waitFor(() => expect(printed()[1].picture).toBe("ลายเซ็น คุณวิชัย ยอดขาย"));
    expect(printed()[1].pictureSrc).toContain("signatures/wichai1.png");
    expect(printed()[1].name).toBe("คุณวิชัย ยอดขาย");
    await settle();
    expect(status()).toBe("ใบใหม่");
    expect(drafts()).toEqual({});
  });

  it("…saved, it carries both snapshots", async () => {
    rememberSeller(REMEMBERED_WICHAI);
    await openNew();
    await waitFor(() => expect(printed()[2].picture).not.toBeNull());
    nameTheCustomer();
    const sent = await saveNow();
    expect(sent.data.sellerSignatureUrl).toBe(SIG_WICHAI);
    expect(sent.data.approverId).toBe("s2");
    expect(sent.data.approverName).toBe("คุณสมศรี อนุมัติ");
    expect(sent.data.approverSignatureUrl).toBe(SIG_SOMSRI);
  });

  it("a remembered salesperson the list no longer has gets no picture (nothing is invented)", async () => {
    rememberSeller({ ...REMEMBERED_WICHAI, sellerId: "gone", sellerName: "คุณที่ลาออก" });
    await openNew();
    openSeller();
    await waitFor(() => expect(approver().textContent).toContain("คุณสมศรี อนุมัติ"));
    expect(printed()[1].picture).toBeNull();
    expect(printed()[1].name).toBe("คุณที่ลาออก");
  });

  it("a default approver with no picture: their name, the line above left empty", async () => {
    approverReply = { salespersonId: "s3" };
    await openNew();
    openSeller();
    await waitFor(() => expect(approver().textContent).toContain("คุณมานะ ไม่มีลายเซ็น"));
    expect(printed()[2].picture).toBeNull();
    expect(printed()[2].name).toBe("คุณมานะ ไม่มีลายเซ็น");
  });

  it("no default approver: the block stays blank — ไม่ใส่ลายเซ็น (เซ็นมือ) — and nothing is saved for it", async () => {
    approverReply = { salespersonId: null };
    await openNew();
    openSeller();
    await waitFor(() => expect(seller()).not.toBeNull());
    await settle();
    expect(approver().textContent).toContain("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(printed()[2]).toEqual({ picture: null, pictureSrc: null, name: expect.stringMatching(DOTS) });
    nameTheCustomer();
    expect(signatureKeys((await saveNow()).data)).toEqual([]);
  });

  it.each([
    ["an answer that is not ok (500)", "http-500" as const],
    ["no connection at all", "network-error" as const],
  ])("%s: the approver stays blank, silently — no message, nothing changed", async (_what, reply) => {
    approverReply = reply;
    await openNew();
    openSeller();
    await settle();
    expect(approver().textContent).toContain("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(printed()[2].name).toMatch(DOTS);
    expect(screen.queryByText(/ไม่สำเร็จ|ผิดพลาด|error/i)).toBeNull();
    expect(status()).toBe("ใบใหม่");
  });

  it("an answer in some other shape is no default either (never a crash)", async () => {
    approverReply = [] as unknown as ApproverReply;
    await openNew();
    openSeller();
    await settle();
    expect(approver().textContent).toContain("ไม่ใส่ลายเซ็น (เซ็นมือ)");
  });

  it("a default who is no longer among the salespeople (deleted since) is ignored", async () => {
    approverReply = { salespersonId: "deleted-long-ago" };
    await openNew();
    openSeller();
    await settle();
    expect(approver().textContent).toContain("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    nameTheCustomer();
    expect(signatureKeys((await saveNow()).data)).toEqual([]);
  });

  it("the default arriving AFTER the admin picked someone else never overwrites that pick", async () => {
    let release: () => void = () => {};
    holdApprover = new Promise<void>((r) => { release = r; });
    await openNew();
    openSeller();
    await pick(approver, "คุณมานะ ไม่มีลายเซ็น");
    await act(async () => { release(); });
    await settle();
    expect(approver().textContent).toContain("คุณมานะ ไม่มีลายเซ็น");
    expect(printed()[2].name).toBe("คุณมานะ ไม่มีลายเซ็น");
  });

  it("…nor after the admin chose ไม่ใส่ลายเซ็น (เซ็นมือ) — blank stays blank", async () => {
    let release: () => void = () => {};
    holdApprover = new Promise<void>((r) => { release = r; });
    await openNew();
    openSeller();
    await pick(approver, "ไม่ใส่ลายเซ็น (เซ็นมือ)");
    await act(async () => { release(); });
    await settle();
    expect(approver().textContent).toContain("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(printed()[2].name).toMatch(DOTS);
  });

  it("the collapsed section's summary names the approver", async () => {
    rememberSeller(REMEMBERED_WICHAI);
    await openNew();
    await waitFor(() => expect(screen.getByTestId("seller-summary").textContent).toContain("ผู้อนุมัติ คุณสมศรี อนุมัติ"));
    expect(screen.getByTestId("seller-summary").textContent).toContain("คุณวิชัย ยอดขาย");
  });

  it("a restored draft keeps what it was saved with — it is never refilled from the default", async () => {
    // A draft of a new quotation that has NO approver (the admin had chosen ไม่ใส่ลายเซ็น).
    const draft = { savedAt: new Date().toISOString(), autoDocNo: true, state: { ...BASE_DATA, id: "d1", customerContact: "คุณร่าง", items: BASE_DATA.items } };
    window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify({ "u1/new": draft }));
    await openNew();
    fireEvent.click(within(screen.getByTestId("draft-offer")).getByRole("button", { name: "กู้คืน" }));
    openSeller();
    await settle();
    expect(approver().textContent).toContain("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(printed()[2].name).toMatch(DOTS);
  });
});

// ── The salesperson's picture, as picked ───────────────────────────────────
describe("picking the salesperson", () => {
  it("one with a picture snapshots it into the quotation — the paper shows it and the save sends it", async () => {
    approverReply = { salespersonId: null };
    await openNew();
    await pick(seller, "คุณวิชัย ยอดขาย");
    expect(printed()[1].picture).toBe("ลายเซ็น คุณวิชัย ยอดขาย");
    expect(printed()[1].pictureSrc).toContain("signatures/wichai1.png");
    expect(status()).toBe("ยังไม่ได้บันทึก");
    nameTheCustomer();
    expect((await saveNow()).data.sellerSignatureUrl).toBe(SIG_WICHAI);
  });

  it("one WITHOUT a picture removes the earlier one — the key is gone, not empty", async () => {
    approverReply = { salespersonId: null };
    await openNew();
    await pick(seller, "คุณวิชัย ยอดขาย");
    await pick(seller, "คุณมานะ ไม่มีลายเซ็น");
    expect(printed()[1].picture).toBeNull();
    expect(printed()[1].name).toBe("คุณมานะ ไม่มีลายเซ็น");
    nameTheCustomer();
    const sent = await saveNow();
    expect("sellerSignatureUrl" in sent.data).toBe(false);
    expect(JSON.stringify(sent.data)).not.toContain("sellerSignatureUrl");
  });

  it("typing in the name box does not touch the picture (as it does not touch the salesperson's id)", async () => {
    approverReply = { salespersonId: null };
    await openNew();
    await pick(seller, "คุณวิชัย ยอดขาย");
    fireEvent.change(field("ชื่อเซลล์"), { target: { value: "คุณวิชัย (แก้ชื่อ)" } });
    expect(printed()[1].picture).toBe("ลายเซ็น คุณวิชัย (แก้ชื่อ)");
    expect(printed()[1].pictureSrc).toContain("signatures/wichai1.png");
    nameTheCustomer();
    const sent = await saveNow();
    expect(sent.data.sellerSignatureUrl).toBe(SIG_WICHAI);
    expect(sent.data.sellerId).toBe("s1");
  });
});

// ── The approver picker ────────────────────────────────────────────────────
describe("the ผู้อนุมัติ picker", () => {
  it("is labelled ผู้อนุมัติ, in the ผู้เสนอราคา section under the seller's fields", async () => {
    await openNew();
    const label = [...document.querySelectorAll(".quote-form label")].find((l) => l.textContent?.trim() === "ผู้อนุมัติ") as HTMLLabelElement;
    expect(label).toBeDefined();
    expect(label.htmlFor).toBe("quote-approver");
    expect(approver().tagName).toBe("BUTTON");
    // After the seller's own fields (our tax id — now fixed, shown as text, the owner 2026-12-15 — is the last of them).
    const taxId = screen.getByTestId("quote-company-tax-id");
    expect(taxId.compareDocumentPosition(approver()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(approver().closest("#quote-section-seller")).not.toBeNull();
  });

  it("the options: ไม่ใส่ลายเซ็น (เซ็นมือ) first, then every salesperson ก→ฮ, each saying whether there is a picture", async () => {
    await openNew();
    await waitFor(() => expect(openRows(approver).length).toBe(4));
    expect(openRows(approver)).toEqual([
      ["ไม่ใส่ลายเซ็น (เซ็นมือ)", ""],
      ["คุณมานะ ไม่มีลายเซ็น", "ยังไม่มีรูปลายเซ็น — จะเว้นเส้นให้เซ็นมือ"],
      ["คุณวิชัย ยอดขาย", "มีรูปลายเซ็น"],
      ["คุณสมศรี อนุมัติ", "มีรูปลายเซ็น"],
    ]);
  });

  it("picking someone with a picture: id, name and picture are written, the paper prints them, the document is 'unsaved'", async () => {
    approverReply = { salespersonId: null };
    await openNew();
    await pick(approver, "คุณวิชัย ยอดขาย");
    expect(approver().textContent).toContain("คุณวิชัย ยอดขาย");
    expect(printed()[2].picture).toBe("ลายเซ็น คุณวิชัย ยอดขาย");
    expect(status()).toBe("ยังไม่ได้บันทึก");
    nameTheCustomer();
    const { data } = await saveNow();
    expect([data.approverId, data.approverName, data.approverSignatureUrl]).toEqual(["s1", "คุณวิชัย ยอดขาย", SIG_WICHAI]);
  });

  it("picking someone with NO picture: id and name only — the signature key is not there", async () => {
    await openNew();
    openSeller();
    await waitFor(() => expect(approver().textContent).toContain("คุณสมศรี อนุมัติ"));
    await pick(approver, "คุณมานะ ไม่มีลายเซ็น");
    expect(printed()[2].picture).toBeNull();
    expect(printed()[2].name).toBe("คุณมานะ ไม่มีลายเซ็น");
    nameTheCustomer();
    const { data } = await saveNow();
    expect([data.approverId, data.approverName]).toEqual(["s3", "คุณมานะ ไม่มีลายเซ็น"]);
    expect("approverSignatureUrl" in data).toBe(false);
  });

  it("ไม่ใส่ลายเซ็น (เซ็นมือ) removes all three keys — nothing named approver is left in the saved document", async () => {
    await openNew();
    openSeller();
    await waitFor(() => expect(approver().textContent).toContain("คุณสมศรี อนุมัติ"));
    await pick(approver, "ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(approver().textContent).toContain("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(printed()[2]).toEqual({ picture: null, pictureSrc: null, name: expect.stringMatching(DOTS) });
    nameTheCustomer();
    const { data } = await saveNow();
    expect(signatureKeys(data)).toEqual([]);
    expect(JSON.stringify(data)).not.toContain("approver");
  });

  it("an approver who is no longer in the list is still shown by the name stored, and the paper prints what was stored", async () => {
    await openSaved("q-signed");
    openSeller();
    expect(approver().textContent).toContain("คุณที่ลาออกไปแล้ว");
    expect(printed()[2].name).toBe("คุณที่ลาออกไปแล้ว");
    expect(printed()[2].pictureSrc).toContain("signatures/oldapprover9.png");
    // The stored one is also a row of the open list, so it can be seen and kept.
    expect(openRows(approver).map(([label]) => label)).toContain("คุณที่ลาออกไปแล้ว");
  });

  it("changing an approver who was deleted to someone else works, and the stored picture goes with the old one", async () => {
    await openSaved("q-signed");
    openSeller();
    await pick(approver, "คุณมานะ ไม่มีลายเซ็น");
    const { data } = await saveNow();
    expect([data.approverId, data.approverName]).toEqual(["s3", "คุณมานะ ไม่มีลายเซ็น"]);
    expect("approverSignatureUrl" in data).toBe(false);
  });
});

// ── The tick ───────────────────────────────────────────────────────────────
describe("the tick ไม่แสดงลายเซ็นผู้เสนอราคา", () => {
  it("is a real checkbox with a label, off by default", async () => {
    await openNew();
    expect(hideTick().type).toBe("checkbox");
    expect(hideTick().checked).toBe(false);
    expect(hideTick().id).not.toBe("");
    expect(document.querySelector(`label[for="${hideTick().id}"]`)!.textContent).toContain("ไม่แสดงลายเซ็นผู้เสนอราคา");
  });

  it("ticking leaves the picture off the paper — the name stays — and writes true; unticking brings it back and REMOVES the key", async () => {
    approverReply = { salespersonId: null };
    await openNew();
    await pick(seller, "คุณวิชัย ยอดขาย");
    expect(printed()[1].picture).not.toBeNull();
    fireEvent.click(hideTick());
    expect(hideTick().checked).toBe(true);
    expect(printed()[1].picture).toBeNull();
    expect(printed()[1].name).toBe("คุณวิชัย ยอดขาย");
    nameTheCustomer();
    expect((await saveNow()).data.hideSellerSignature).toBe(true);

    fireEvent.click(hideTick());
    expect(hideTick().checked).toBe(false);
    expect(printed()[1].picture).toBe("ลายเซ็น คุณวิชัย ยอดขาย");
    const sent = await saveNow();
    expect("hideSellerSignature" in sent.data).toBe(false);
    expect(JSON.stringify(sent.data)).not.toContain("hideSellerSignature");
  });

  it("the tick is the salesperson's only — the approver's picture stays", async () => {
    await openNew();
    openSeller();
    await waitFor(() => expect(approver().textContent).toContain("คุณสมศรี อนุมัติ"));
    await pick(seller, "คุณวิชัย ยอดขาย");
    fireEvent.click(hideTick());
    expect(printed()[1].picture).toBeNull();
    expect(printed()[2].picture).toBe("ลายเซ็น คุณสมศรี อนุมัติ");
  });

  it("with a salesperson who has no picture a hint says the line will be left for a hand signature", async () => {
    approverReply = { salespersonId: null };
    await openNew();
    await pick(seller, "คุณมานะ ไม่มีลายเซ็น");
    expect(screen.getByText("พนักงานขายคนนี้ยังไม่มีรูปลายเซ็น — จะเว้นเส้นให้เซ็นมือ")).toBeInTheDocument();
  });

  it("…and no hint for one who has a picture", async () => {
    approverReply = { salespersonId: null };
    await openNew();
    await pick(seller, "คุณวิชัย ยอดขาย");
    expect(screen.queryByText("พนักงานขายคนนี้ยังไม่มีรูปลายเซ็น — จะเว้นเส้นให้เซ็นมือ")).toBeNull();
  });
});

// ── The hint under the tick says what is TRUE ──────────────────────────────
// Two different reasons a quotation can print no picture for the salesperson, and the admin does something different about each:
// the person has none on file (upload one on the salespeople tab), or the person has one but THIS quotation — saved before 5.2 —
// never took a copy of it (pick the person again).
describe("the hint under ไม่แสดงลายเซ็นผู้เสนอราคา", () => {
  it("a salesperson with no picture on file: the first text", async () => {
    approverReply = { salespersonId: null };
    await openSaved("q-old-nopic");
    openSeller();
    expect(await screen.findByText(HINT_NO_PICTURE)).toBeInTheDocument();
    expect(hintTexts()).toEqual([HINT_NO_PICTURE]);
  });

  it("a salesperson who is no longer in the list at all has no picture either: the first text", async () => {
    approverReply = { salespersonId: null };
    await openSaved("q-old-gone");
    openSeller();
    expect(await screen.findByText(HINT_NO_PICTURE)).toBeInTheDocument();
    expect(hintTexts()).toEqual([HINT_NO_PICTURE]);
  });

  it("an OLD quotation (no snapshot) whose salesperson HAS a picture today: the second text, never the claim that there is none", async () => {
    approverReply = { salespersonId: null };
    await openSaved("q-old-seller");
    openSeller();
    expect(await screen.findByText(HINT_NO_SNAPSHOT)).toBeInTheDocument();
    expect(hintTexts()).toEqual([HINT_NO_SNAPSHOT]);
    expect(printed()[1].picture).toBeNull();
  });

  it("…and picking the same salesperson AGAIN puts the picture in (the dropdown answers a click on the row already chosen)", async () => {
    approverReply = { salespersonId: null };
    await openSaved("q-old-seller");
    openSeller();
    await screen.findByText(HINT_NO_SNAPSHOT);
    expect(status()).toBe("บันทึกแล้ว");
    await pick(seller, "คุณวิชัย ยอดขาย");
    expect(printed()[1].picture).toBe("ลายเซ็น คุณวิชัย ยอดขาย");
    expect(printed()[1].pictureSrc).toContain("signatures/wichai1.png");
    expect(hintTexts()).toEqual([]);
    expect(status()).toBe("ยังไม่ได้บันทึก");
    expect((await saveNow()).data.sellerSignatureUrl).toBe(SIG_WICHAI);
  });

  it("a quotation that holds the snapshot: no hint at all", async () => {
    approverReply = { salespersonId: null };
    await openSaved("q-signed");
    openSeller();
    await waitFor(() => expect(approver()).not.toBeNull());
    expect(hintTexts()).toEqual([]);
  });

  it("a new quotation whose remembered salesperson has a picture: no hint (the picture is filled in by itself)", async () => {
    approverReply = { salespersonId: null };
    rememberSeller(REMEMBERED_WICHAI);
    await openNew();
    openSeller();
    await waitFor(() => expect(printed()[1].picture).not.toBeNull());
    expect(hintTexts()).toEqual([]);
  });

  it("with the tick ON: neither text, whichever reason there was", async () => {
    approverReply = { salespersonId: null };
    await openSaved("q-old-seller");
    openSeller();
    await screen.findByText(HINT_NO_SNAPSHOT);
    fireEvent.click(hideTick());
    expect(hintTexts()).toEqual([]);
    fireEvent.click(hideTick());
    expect(hintTexts()).toEqual([HINT_NO_SNAPSHOT]);

    await pick(seller, "คุณมานะ ไม่มีลายเซ็น");
    expect(hintTexts()).toEqual([HINT_NO_PICTURE]);
    fireEvent.click(hideTick());
    expect(hintTexts()).toEqual([]);
  });

  it("no salesperson picked (a name only, no id): neither text", async () => {
    approverReply = { salespersonId: null };
    await openSaved("q-old");
    openSeller();
    await waitFor(() => expect(approver()).not.toBeNull());
    await settle();
    expect(hintTexts()).toEqual([]);
  });

  it("while the salespeople are still loading it claims nothing; then it says the true one", async () => {
    approverReply = { salespersonId: null };
    let release: () => void = () => {};
    holdPeople = new Promise<void>((r) => { release = r; });
    await openSaved("q-old-seller");
    openSeller();
    await settle();
    expect(hintTexts()).toEqual([]);
    await act(async () => { release(); });
    expect(await screen.findByText(HINT_NO_SNAPSHOT)).toBeInTheDocument();
  });

  it("a salespeople list that FAILED to load is not 'nobody has a picture': no hint", async () => {
    approverReply = { salespersonId: null };
    peopleFail = true;
    await openSaved("q-old-seller");
    openSeller();
    await settle();
    expect(hintTexts()).toEqual([]);
  });
});

// ── A saved quotation keeps what it was saved with ─────────────────────────
describe("a SAVED quotation", () => {
  it("keeps its own snapshot even when the salesperson's picture is different today — and is not 'unsaved' on opening", async () => {
    await openSaved("q-signed");
    await settle();
    expect(status()).toBe("บันทึกแล้ว");
    expect(printed()[1].pictureSrc).toContain("signatures/oldseller9.png");
    expect(printed()[1].pictureSrc).not.toContain("wichai1.png");
    expect(printed()[2].pictureSrc).toContain("signatures/oldapprover9.png");
    // Saved again, still the same pictures — nothing is refreshed from the salespeople.
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].data.sellerSignatureUrl).toBe(SIG_OLD_SELLER);
    expect(posts[0].data.approverSignatureUrl).toBe(SIG_OLD_APPROVER);
    expect(posts[0].data.approverId).toBe("gone");
  });

  it("an OLD one without any of the keys opens unchanged: not 'unsaved', no approver filled in from the default, no picture invented", async () => {
    await openSaved("q-old");
    await settle();
    expect(status()).toBe("บันทึกแล้ว");
    openSeller();
    expect(approver().textContent).toContain("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    expect(printed()[1].picture).toBeNull();
    expect(printed()[2].name).toMatch(DOTS);
    // The paper still prints the salesperson's name, as it always could — and, since the owner's change, no date under it.
    expect(printed()[1].name).toBe("คุณสมศรี เดิม");
    expect(signatureBlocks()[1].textContent).not.toContain("03/11/2026");
    expect(signatureBlocks()[1].querySelectorAll(".bn-sig-box")).toHaveLength(1);
    expect(status()).toBe("บันทึกแล้ว");
    expect(drafts()).toEqual({});
  });

  it("…and saved again it still has none of the keys", async () => {
    await openSaved("q-old");
    await settle();
    const sent = await saveNow();
    expect(signatureKeys(sent.data)).toEqual([]);
  });

  it("re-picking the salesperson on an old one gives it the picture (the admin's own edit)", async () => {
    approverReply = { salespersonId: null };
    await openSaved("q-old");
    openSeller();
    await pick(seller, "คุณวิชัย ยอดขาย");
    expect(status()).toBe("ยังไม่ได้บันทึก");
    expect((await saveNow()).data.sellerSignatureUrl).toBe(SIG_WICHAI);
  });

  it("only looked at (view): the stored pictures print; the form, and so the picker, is not there", async () => {
    await openSaved("q-signed", "&view=1");
    expect(printed()[1].pictureSrc).toContain("signatures/oldseller9.png");
    expect(printed()[2].pictureSrc).toContain("signatures/oldapprover9.png");
    expect(approver()).toBeNull();
    expect(status()).toBe("ดูอย่างเดียว");
  });

  it("a new version (แก้ไข New Ver.) carries the stored snapshots over untouched", async () => {
    await openSaved("q-signed", "&action=clone");
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-31v1"));
    expect(printed()[1].pictureSrc).toContain("signatures/oldseller9.png");
    expect(printed()[2].pictureSrc).toContain("signatures/oldapprover9.png");
    expect(printed()[2].name).toBe("คุณที่ลาออกไปแล้ว");
  });

  it("a new version of an OLD one is not given the default approver either", async () => {
    await openSaved("q-old", "&action=clone");
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30v1"));
    await settle();
    expect(printed()[2].name).toMatch(DOTS);
  });
});

// ── Saving ─────────────────────────────────────────────────────────────────
describe("saving", () => {
  it("the signature addresses are NEVER listed as the quotation's uploaded images (deleting it must not touch them)", async () => {
    rememberSeller(REMEMBERED_WICHAI);
    await openNew();
    await waitFor(() => expect(printed()[2].picture).not.toBeNull());
    nameTheCustomer();
    const sent = await saveNow();
    expect(sent.data.sellerSignatureUrl).toBe(SIG_WICHAI);
    expect(sent.data.approverSignatureUrl).toBe(SIG_SOMSRI);
    expect(sent.uploadedImages).toEqual([]);
    expect(JSON.stringify(sent.uploadedImages)).not.toContain("signatures");
  });

  it("an opened saved quotation does not list them either", async () => {
    await openSaved("q-signed");
    const sent = await saveNow();
    expect(sent.uploadedImages).toEqual([]);
  });

  it("a line picture uploaded for the quotation is still listed — and alone", async () => {
    // A saved quotation whose one line carries an uploaded picture.
    SAVED_BY_ID["q-pic"] = {
      id: "q-pic",
      docNo: "QT031126-32",
      data: {
        ...SIGNED_SAVED.data,
        docNo: "QT031126-32",
        items: [{ ...BASE_DATA.items[0], imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/line1.jpg", imageUploaded: true }],
      },
    };
    await openSaved("q-pic");
    const sent = await saveNow();
    expect(sent.uploadedImages).toEqual(["https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/line1.jpg"]);
    delete SAVED_BY_ID["q-pic"];
  });
});

// ── Click on the paper ─────────────────────────────────────────────────────
describe("a click on the paper's signatures", () => {
  it.each([
    ["ผู้เสนอราคา", 1],
    ["ผู้อนุมัติ", 2],
  ])("on %s opens the seller's section and puts the cursor in it", async (_who, index) => {
    rememberSeller(REMEMBERED_WICHAI);
    await openNew();
    const toggle = screen.getByRole("button", { name: /ผู้เสนอราคา/ });
    await waitFor(() => expect(toggle).toHaveAttribute("aria-expanded", "false"));
    fireEvent.click(signatureBlocks()[index].querySelector(".bn-sig-line")!);
    await waitFor(() => expect(toggle).toHaveAttribute("aria-expanded", "true"));
    await waitFor(() => expect(document.activeElement?.id).toBe("quote-seller-name"));
  });

  it("on the customer's block does nothing (they sign by hand)", async () => {
    rememberSeller(REMEMBERED_WICHAI);
    await openNew();
    const toggle = screen.getByRole("button", { name: /ผู้เสนอราคา/ });
    await waitFor(() => expect(toggle).toHaveAttribute("aria-expanded", "false"));
    fireEvent.click(signatureBlocks()[0].querySelector(".bn-sig-line")!);
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});
