/**
 * The quotation builder's customer section: ONE search over contacts and
 * companies (instead of two pickers), and — after a pick made on this page — a
 * summary card in place of the five typed fields.
 * (The option list itself is pinned in __tests__/lib/partyOptions.test.ts; the
 * id rules of a pick — task 14 — in quotationToSale.test.ts.)
 */
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/quotation",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false, user: null }),
}));
const pdfSave = vi.hoisted(() => vi.fn());
vi.mock("html2canvas-pro", () => ({ default: vi.fn(async () => ({ toDataURL: () => "data:image/jpeg;base64,AA==" })) }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    addImage() {}
    addPage() {}
    save = pdfSave;
  },
}));

import QuotationPage from "@/app/quotation/page";
import { DRAFTS_STORAGE_KEY } from "@/app/quotation/quoteDraft";

// ── Fixtures ────────────────────────────────────────────────────────────────
const COMPANIES = [
  {
    id: "k1", name: "บริษัท เอ จำกัด", addressNo: "99", moo: "", soi: "", road: "สุขุมวิท",
    subDistrict: "คลองเตย", district: "คลองเตย", province: "กรุงเทพมหานคร", postalCode: "10110", phone: "02-111-2222",
  },
  {
    id: "k2", name: "บริษัท บี จำกัด", addressNo: "5", moo: "", soi: "", road: "มิตรภาพ",
    subDistrict: "ในเมือง", district: "เมือง", province: "ขอนแก่น", postalCode: "40000", phone: "043-222-3333",
  },
];
const ADDRESS_K1 = "99 ถ.สุขุมวิท ต.คลองเตย อ.คลองเตย จ.กรุงเทพมหานคร 10110";
const ADDRESS_K2 = "5 ถ.มิตรภาพ ต.ในเมือง อ.เมือง จ.ขอนแก่น 40000";

const CUSTOMERS = [
  { id: "c1", name: "คุณสมชาย ใจดี", companyId: "k1", companyName: "บริษัท เอ จำกัด", phone: "081-234-5678", email: "somchai@a.co.th" },
  { id: "c2", name: "คุณสมหญิง รักงาน", companyId: "k2", companyName: "บริษัท บี จำกัด", phone: "089-999-0000", email: "" },
];
/** Its company's name was typed by hand on the customer — it is not the stored one. */
const C_FREE_TEXT = { id: "c4", name: "คุณอิสระ", companyId: "k1", companyName: "ชื่อที่พิมพ์เอง", phone: "", email: "" };
/** A contact with nothing but a phone. */
const C_NAMELESS = { id: "c9", name: "", companyId: "", companyName: "", phone: "090-000-0000", email: "" };
/** A second contact of บริษัท บี (k2), so that company has TWO and the page has to ask which one. */
const C_B2 = { id: "c5", name: "คุณกานดา แสนดี", companyId: "k2", companyName: "บริษัท บี จำกัด", phone: "", email: "kanda@b.co.th" };
/** A second contact of บริษัท เอ (k1). */
const C_A2 = { id: "c6", name: "คุณอีกคน เอ", companyId: "k1", companyName: "บริษัท เอ จำกัด", phone: "", email: "" };

const SAVED = {
  id: "q1",
  docNo: "QT031126-30",
  data: {
    docNo: "QT031126-30", docDate: "2026-11-03", validDays: 30,
    sellerName: "คุณสมศรี เดิม", sellerPhone: "", sellerEmail: "",
    companyPhone: "", companyEmail: "", companyTaxId: "",
    customerContact: "คุณลูกค้า เดิม", customerCompany: "บริษัท เดิม", customerAddress: "", customerPhone: "", customerEmail: "",
    items: [{ id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 }],
    discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "",
  },
};

let customers: unknown[] = CUSTOMERS;
let posts: { body: { id: string; docNo: string; data: Record<string, unknown> } }[] = [];

function installFetch() {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") {
      posts.push({ body: JSON.parse(String(init.body)) });
      return json({ ok: true });
    }
    if (url === "/api/quotations/q1") return json(SAVED);
    if (url === "/api/customers?fields=list") return json(customers);
    if (url === "/api/companies") return json(COMPANIES);
    if (url === "/api/quotations/company-defaults") return json({ error: "x" }, 500);
    if (url === "/api/product-specs") return json({ data: [] });
    return json([]);
  }));
}

/** Scoped to the FORM: the printed sheet repeats some labels verbatim. */
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const lab = Array.from(document.querySelectorAll(".quote-form label")).find((l) => l.textContent?.trim() === label);
  const el = lab?.parentElement?.querySelector("input, textarea");
  if (!el) throw new Error(`no field under ${label}`);
  return el as HTMLInputElement;
}
const FIELD_LABELS = ["ชื่อผู้ติดต่อ", "บริษัทลูกค้า", "ที่อยู่บริษัทลูกค้า", "โทร", "อีเมล"];
const fieldsShown = () => FIELD_LABELS.every((l) => { try { field(l); return true; } catch { return false; } });
const noFieldsShown = () => FIELD_LABELS.every((l) => { try { field(l); return false; } catch { return true; } });

const PLACEHOLDER = "ค้นหาลูกค้า บริษัท หรือเบอร์โทร…";
const searchTrigger = () => screen.getByRole("button", { name: PLACEHOLDER });
const card = () => screen.getByTestId("customer-card");
const cardOrNull = () => screen.queryByTestId("customer-card");
/** The quotation paper in the preview (all its text is there twice: its sheets and the hidden copy it measures). */
const sheet = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
const drafts = () => JSON.parse(window.localStorage.getItem(DRAFTS_STORAGE_KEY) || "{}");

async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}

/** The list's rows (the dropdown panel is portaled to <body>). */
const panel = () => document.querySelector<HTMLElement>("[data-dropdown-panel]");
const rows = () =>
  Array.from(panel()?.querySelectorAll<HTMLButtonElement>("button") ?? []).map((b) => {
    const spans = b.querySelectorAll("span");
    return { button: b, label: spans[0]?.textContent ?? "", sub: spans[1]?.textContent ?? "" };
  });

/** Open the search and wait until the systems's customers and companies are in it. */
async function openSearch() {
  fireEvent.click(searchTrigger());
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
}
function typeInSearch(text: string) {
  fireEvent.change(screen.getByPlaceholderText("ค้นหา..."), { target: { value: text } });
}
/** Pick the row with this name and the start of this sub-line (ผู้ติดต่อ / บริษัท). */
async function pick(label: string, kind: "ผู้ติดต่อ" | "บริษัท") {
  await openSearch();
  const row = rows().find((r) => r.label === label && r.sub.startsWith(kind));
  if (!row) throw new Error(`no ${kind} row named ${label}; there are: ${rows().map((r) => r.label).join(", ")}`);
  fireEvent.click(row.button);
}
const pickContact = (name: string) => pick(name, "ผู้ติดต่อ");
const pickCompany = (name: string) => pick(name, "บริษัท");

async function saveAndRead() {
  const before = posts.length;
  fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
  await waitFor(() => expect(posts.length).toBe(before + 1));
  return posts[posts.length - 1].body.data;
}

/** What the page holds, read from its autosaved draft — for a document that cannot be SAVED
 *  yet because a name is still missing (a quotation needs both the contact's name and the
 *  company's; the draft keeps unfinished work as it is).
 *
 *  The page writes the draft half a second after the LAST change, so an earlier change may
 *  already have been written by the time the test reads (a slow machine: the steps of one test
 *  are more than 500 ms apart) — a draft that exists is therefore not yet THE draft. This waits
 *  until the draft holds what the test expects, then returns it. */
async function draftState(expected: Record<string, unknown>) {
  let state: Record<string, unknown> = {};
  await waitFor(
    () => {
      state = drafts().new?.state as Record<string, unknown>;
      expect(state).toMatchObject(expected);
    },
    { timeout: 3000 },
  );
  return state;
}

beforeEach(() => {
  window.localStorage.clear();
  customers = CUSTOMERS;
  nav.push.mockClear();
  nav.replace.mockClear();
  pdfSave.mockClear();
  installFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

// ── The one search ──────────────────────────────────────────────────────────
describe("one search instead of two pickers", () => {
  it("the old pickers are gone; the search is in the form's fieldset, a button — never a native <select>", async () => {
    await openNew();
    expect(screen.queryByText("เลือกลูกค้าจากระบบ")).toBeNull();
    expect(screen.queryByText("เลือกบริษัทจากระบบ")).toBeNull();
    expect(document.querySelector(".quote-form select")).toBeNull();
    expect(document.querySelector(".quote-form datalist")).toBeNull();
    expect(searchTrigger().closest("fieldset")).not.toBeNull();
    expect(document.getElementById("quote-section-customer")!.contains(searchTrigger())).toBe(true);
    // Exactly one of them.
    expect(screen.getAllByRole("button", { name: PLACEHOLDER })).toHaveLength(1);
  });

  it("lists the contacts and then the companies, each with its sub-line", async () => {
    await openNew();
    await openSearch();
    expect(rows().map((r) => [r.label, r.sub])).toEqual([
      ["คุณสมชาย ใจดี", "ผู้ติดต่อ · บริษัท เอ จำกัด · 081-234-5678"],
      ["คุณสมหญิง รักงาน", "ผู้ติดต่อ · บริษัท บี จำกัด · 089-999-0000"],
      // (Thai order: บี before เอ — the leading vowel เ does not count.)
      ["บริษัท บี จำกัด", "บริษัท · ขอนแก่น · 043-222-3333"],
      ["บริษัท เอ จำกัด", "บริษัท · กรุงเทพมหานคร · 02-111-2222"],
    ]);
  });

  it("finds a contact by its phone as stored", async () => {
    await openNew();
    await openSearch();
    typeInSearch("089-999");
    expect(rows().map((r) => r.label)).toEqual(["คุณสมหญิง รักงาน"]);
  });

  it("finds a company by its province — and the contacts of that company", async () => {
    await openNew();
    await openSearch();
    typeInSearch("ขอนแก่น");
    expect(rows().map((r) => [r.label, r.sub.split(" · ")[0]])).toEqual([
      ["คุณสมหญิง รักงาน", "ผู้ติดต่อ"],
      ["บริษัท บี จำกัด", "บริษัท"],
    ]);
  });

  it("finds a contact by its phone typed as digits (0812345678 for the stored 081-234-5678), or with +66", async () => {
    await openNew();
    await openSearch();
    for (const q of ["0812345678", "081 234 5678", "+66 81 234 5678"]) {
      typeInSearch(q);
      expect(rows().map((r) => r.label), q).toEqual(["คุณสมชาย ใจดี"]);
    }
    // …and a company by its phone's digits
    typeInSearch("043222 3333");
    expect(rows().map((r) => r.label)).toEqual(["บริษัท บี จำกัด"]);
  });

  it("finds the Bangkok company, and its contact, by กทม or bangkok", async () => {
    await openNew();
    await openSearch();
    for (const q of ["กทม", "bangkok"]) {
      typeInSearch(q);
      expect(rows().map((r) => r.label), q).toEqual(["คุณสมชาย ใจดี", "บริษัท เอ จำกัด"]);
    }
  });

  it("two words across the fields: a contact's name and its company's province", async () => {
    await openNew();
    await openSearch();
    typeInSearch("สมชาย กทม");
    expect(rows().map((r) => r.label)).toEqual(["คุณสมชาย ใจดี"]);
    typeInSearch("สมชาย ขอนแก่น");
    expect(rows()).toHaveLength(0);
  });

  it("a search found by digits can be picked like any other", async () => {
    await openNew();
    await openSearch();
    typeInSearch("0899990000");
    fireEvent.click(rows()[0].button);
    expect(card().textContent).toContain("คุณสมหญิง รักงาน");
    const data = await saveAndRead();
    expect(data).toMatchObject({ customerId: "c2", companyId: "k2" });
  });

  it("each opening starts from the whole list: after a pick, and after closing without one", async () => {
    await openNew();
    await openSearch();
    typeInSearch("ขอนแก่น");
    expect(rows()).toHaveLength(2);
    // closed without picking (the trigger toggles it), then opened again
    fireEvent.click(searchTrigger());
    fireEvent.click(searchTrigger());
    await waitFor(() => expect(rows()).toHaveLength(4));
    // a pick from a narrowed list…
    typeInSearch("สมชาย");
    fireEvent.click(rows()[0].button);
    fireEvent.click(within(card()).getByRole("button", { name: "เปลี่ยนลูกค้า" }));
    // …and the search that comes back is not still narrowed
    fireEvent.click(searchTrigger());
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect((screen.getByPlaceholderText("ค้นหา...") as HTMLInputElement).value).toBe("");
  });

  it("finds a contact by its company's name too (that company, and its contact)", async () => {
    await openNew();
    await openSearch();
    typeInSearch("เอ จำกัด");
    expect(rows().map((r) => r.label)).toEqual(["คุณสมชาย ใจดี", "บริษัท เอ จำกัด"]);
  });

  it("says so when nothing matches", async () => {
    await openNew();
    await openSearch();
    typeInSearch("ไม่มีแน่นอน");
    expect(rows()).toHaveLength(0);
    expect(panel()!.textContent).toContain("ไม่พบข้อมูลที่ค้นหา");
  });

  it("nothing of it is printed on the paper — which is still there, in the preview pane", async () => {
    await openNew();
    await pickContact("คุณสมชาย ใจดี");
    expect(sheet()).not.toBeNull();
    expect(document.getElementById("quote-preview-pane")!.contains(sheet())).toBe(true);
    expect(sheet().contains(card())).toBe(false);
    expect(sheet().textContent).not.toContain("แก้ไขรายละเอียด");
    expect(sheet().textContent).not.toContain("เปลี่ยนลูกค้า");
    // …but what was picked is on the paper, as before.
    expect(sheet().textContent).toContain("คุณสมชาย ใจดี");
  });
});

// ── Picking a contact ───────────────────────────────────────────────────────
describe("picking a contact", () => {
  it("fills all five fields and both ids — shown as the card, and saved", async () => {
    await openNew();
    await pickContact("คุณสมชาย ใจดี");
    // The list closes by itself.
    expect(panel()).toBeNull();

    const c = within(card());
    expect(c.getByText("คุณสมชาย ใจดี")).toBeInTheDocument();
    expect(c.getByText("บริษัท เอ จำกัด")).toBeInTheDocument();
    expect(c.getByText(ADDRESS_K1)).toBeInTheDocument();
    expect(card().textContent).toContain("โทร 081-234-5678 · อีเมล somchai@a.co.th");
    // The card is the contact in bold.
    expect(c.getByText("คุณสมชาย ใจดี").className).toMatch(/font-(bold|semibold)/);

    const data = await saveAndRead();
    expect(data).toMatchObject({
      customerContact: "คุณสมชาย ใจดี",
      customerId: "c1",
      customerCompany: "บริษัท เอ จำกัด",
      companyId: "k1",
      customerAddress: ADDRESS_K1,
      customerPhone: "081-234-5678",
      customerEmail: "somchai@a.co.th",
    });
    // Saving does not turn the card back into fields.
    expect(card()).toBeInTheDocument();
  });

  it("the card replaces the five fields AND the search", async () => {
    await openNew();
    expect(fieldsShown()).toBe(true);
    expect(cardOrNull()).toBeNull();
    await pickContact("คุณสมชาย ใจดี");
    expect(noFieldsShown()).toBe(true);
    expect(screen.queryByRole("button", { name: PLACEHOLDER })).toBeNull();
  });

  it("only the parts that exist are in the card — no 'โทร' / 'อีเมล' without a value", async () => {
    await openNew();
    await pickContact("คุณสมหญิง รักงาน"); // no e-mail
    expect(card().textContent).toContain("โทร 089-999-0000");
    expect(card().textContent).not.toContain("อีเมล");
    expect(card().textContent).not.toMatch(/·\s*$|^\s*·/);
  });

  it("a contact whose company was typed on the customer by hand: the company's id is not kept (task 14)", async () => {
    customers = [...CUSTOMERS, C_FREE_TEXT];
    await openNew();
    await pickContact("คุณอิสระ");
    const data = await saveAndRead();
    expect(data).toMatchObject({
      customerContact: "คุณอิสระ",
      customerId: "c4",
      customerCompany: "ชื่อที่พิมพ์เอง",
      companyId: "", // the name printed is not the stored company's
      customerAddress: ADDRESS_K1, // the stored company's address still fills in
    });
  });

  it("what is not on the picked contact is kept (a contact without a phone keeps its company's)", async () => {
    customers = [{ ...CUSTOMERS[0], phone: "" }];
    await openNew();
    await pickContact("คุณสมชาย ใจดี");
    expect(card().textContent).toContain("โทร 02-111-2222");
  });
});

// ── Picking a company ───────────────────────────────────────────────────────
describe("picking a company", () => {
  it("fills the company, its address and phone, and its id — no contact yet (it has two: the page asks which)", async () => {
    customers = [...CUSTOMERS, C_B2];
    await openNew();
    await pickCompany("บริษัท บี จำกัด");
    const c = within(card());
    expect(c.getByText("บริษัท บี จำกัด")).toBeInTheDocument();
    expect(c.getByText(ADDRESS_K2)).toBeInTheDocument();
    expect(card().textContent).toContain("โทร 043-222-3333");

    const data = await draftState({
      customerContact: "",
      customerCompany: "บริษัท บี จำกัด",
      companyId: "k2",
      customerAddress: ADDRESS_K2,
      customerPhone: "043-222-3333",
    });
    expect(data.customerId || "").toBe(""); // no contact, so no contact id
  });

  it("a company that is not the current contact's company: says so, and the contact goes with its id", async () => {
    customers = [...CUSTOMERS, C_B2]; // two contacts there: nobody is filled in, the page asks
    await openNew();
    await pickContact("คุณสมชาย ใจดี"); // of บริษัท เอ
    fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));
    await pickCompany("บริษัท บี จำกัด");

    expect(await screen.findByText(/ลูกค้า คุณสมชาย ใจดี ไม่ได้อยู่บริษัทนี้/)).toBeInTheDocument();
    await draftState({
      customerContact: "",
      customerId: "",
      customerCompany: "บริษัท บี จำกัด",
      companyId: "k2",
      customerAddress: ADDRESS_K2,
      customerPhone: "043-222-3333",
    });
  });

  it("the contact's OWN company: no warning, the contact stays", async () => {
    await openNew();
    await pickContact("คุณสมชาย ใจดี");
    fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));
    await pickCompany("บริษัท เอ จำกัด");

    expect(screen.queryByText(/ไม่ได้อยู่บริษัทนี้/)).toBeNull();
    const data = await saveAndRead();
    expect(data).toMatchObject({
      customerContact: "คุณสมชาย ใจดี",
      customerId: "c1",
      companyId: "k1",
      customerAddress: ADDRESS_K1,
    });
  });

  it("a contact typed by hand (not in the system) is never 'not in this company'", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณพิมพ์เอง" } });
    await pickCompany("บริษัท บี จำกัด");
    expect(screen.queryByText(/ไม่ได้อยู่บริษัทนี้/)).toBeNull();
    const data = await saveAndRead();
    expect(data).toMatchObject({ customerContact: "คุณพิมพ์เอง", customerId: "", companyId: "k2" });
    expect(card().textContent).toContain("คุณพิมพ์เอง");
  });
});

// ── After a company: the contact ────────────────────────────────────────────
// The owner (2026-12-15): once a company is picked the contact is chosen next —
// unless that company has only one contact, who is then filled in automatically.
describe("after a company is picked: the contact", () => {
  const ask = () => screen.queryByTestId("contact-ask");
  const picker = () => document.getElementById("quote-contact-pick") as HTMLButtonElement | null;
  const TYPED_OWN = "พิมพ์ชื่อเอง (ไม่อยู่ในรายชื่อ)";
  const NONE_HINT = "บริษัทนี้ยังไม่มีรายชื่อผู้ติดต่อ — พิมพ์ชื่อผู้ติดต่อ";
  const openPicker = async () => {
    fireEvent.click(picker()!);
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  };

  describe("a company with exactly ONE contact", () => {
    it("the contact is filled in at once — name, id, their phone — and the company just picked is kept", async () => {
      await openNew(); // บริษัท บี has only คุณสมหญิง รักงาน
      await pickCompany("บริษัท บี จำกัด");
      expect(ask()).toBeNull();
      expect(card().textContent).toContain("คุณสมหญิง รักงาน");
      expect(within(card()).getByText("บริษัท บี จำกัด")).toBeInTheDocument();
      expect(card().textContent).toContain("โทร 089-999-0000");
      const data = await saveAndRead(); // both names are there, so it saves
      expect(data).toMatchObject({
        customerContact: "คุณสมหญิง รักงาน",
        customerId: "c2",
        customerCompany: "บริษัท บี จำกัด",
        companyId: "k2",
        customerAddress: ADDRESS_K2,
        customerPhone: "089-999-0000",
        customerEmail: "",
      });
    });

    it("…the phone and e-mail by the same rules as picking that contact: no phone of their own → the company's; their e-mail", async () => {
      customers = [{ ...CUSTOMERS[1], phone: "", email: "somying@b.co.th" }];
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      const data = await saveAndRead();
      expect(data).toMatchObject({ customerContact: "คุณสมหญิง รักงาน", customerId: "c2", customerPhone: "043-222-3333", customerEmail: "somying@b.co.th" });
    });

    it("…and the company stays the one just picked even when the contact's own company name was typed by hand", async () => {
      customers = [{ ...C_FREE_TEXT, companyId: "k2" }];
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      const data = await saveAndRead();
      expect(data).toMatchObject({ customerContact: "คุณอิสระ", customerId: "c4", customerCompany: "บริษัท บี จำกัด", companyId: "k2", customerAddress: ADDRESS_K2 });
    });

    it("a contact with no name is nobody to fill in: the company has none then", async () => {
      customers = [{ ...C_NAMELESS, companyId: "k2", companyName: "บริษัท บี จำกัด" }];
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      expect(ask()).toBeNull();
      expect(screen.getByText(NONE_HINT)).toBeInTheDocument();
    });
  });

  describe("a company with TWO OR MORE contacts", () => {
    beforeEach(() => {
      customers = [...CUSTOMERS, C_B2];
    });

    it("the section asks for the contact straight away, and the cursor is on that picker", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      expect(card()).toBeInTheDocument(); // the company is picked, shown as the card
      expect(ask()).not.toBeNull();
      expect(within(ask()!).getByText("เลือกผู้ติดต่อของบริษัทนี้")).toBeInTheDocument();
      expect(document.getElementById("quote-section-customer")!.contains(ask())).toBe(true);
      expect(document.activeElement).toBe(picker());
      // A SearchableDropdown (a button), inside the form's fieldset — never a native <select>.
      expect(picker()!.tagName).toBe("BUTTON");
      expect(picker()!.closest("fieldset")).not.toBeNull();
      expect(document.querySelector(".quote-form select")).toBeNull();
      // The contact is still missing: nobody was filled in.
      await draftState({ customerContact: "", customerCompany: "บริษัท บี จำกัด", companyId: "k2" });
    });

    it("lists ONLY that company's contacts, in Thai order, and a way to type a name that is not there", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      await openPicker();
      expect(rows().map((r) => r.label)).toEqual(["คุณกานดา แสนดี", "คุณสมหญิง รักงาน", TYPED_OWN]);
    });

    it("choosing one fills the contact (name and id), keeps the company, and the picker is gone", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      await openPicker();
      fireEvent.click(rows().find((r) => r.label === "คุณสมหญิง รักงาน")!.button);
      expect(ask()).toBeNull();
      expect(card().textContent).toContain("คุณสมหญิง รักงาน");
      const data = await saveAndRead();
      expect(data).toMatchObject({
        customerContact: "คุณสมหญิง รักงาน",
        customerId: "c2",
        customerCompany: "บริษัท บี จำกัด",
        companyId: "k2",
        customerAddress: ADDRESS_K2,
        customerPhone: "089-999-0000",
      });
    });

    it("the second contact: their e-mail, and the company's phone because they have none", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      await openPicker();
      fireEvent.click(rows().find((r) => r.label === "คุณกานดา แสนดี")!.button);
      const data = await saveAndRead();
      expect(data).toMatchObject({ customerContact: "คุณกานดา แสนดี", customerId: "c5", customerPhone: "043-222-3333", customerEmail: "kanda@b.co.th" });
    });

    it("the typed-name choice opens the five fields with the cursor in the contact's box, and the picker goes", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      await openPicker();
      fireEvent.click(rows().find((r) => r.label === TYPED_OWN)!.button);
      expect(cardOrNull()).toBeNull();
      expect(ask()).toBeNull();
      expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
      expect(field("ชื่อผู้ติดต่อ").value).toBe("");
      expect(field("บริษัทลูกค้า").value).toBe("บริษัท บี จำกัด");
      // …and what is typed there is the contact, with no id (it is not a row).
      fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณพิมพ์เอง" } });
      const data = await saveAndRead();
      expect(data).toMatchObject({ customerContact: "คุณพิมพ์เอง", customerId: "", companyId: "k2" });
    });

    it("until a contact is chosen the contact is still missing: a save is stopped, as ever", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 30));
      expect(posts).toHaveLength(0);
    });

    it("typing the contact's name in the fields takes the picker away", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));
      expect(ask()).not.toBeNull(); // the picker stays beside the fields while the contact is empty
      fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณ" } });
      expect(ask()).toBeNull();
      // Emptied again: it does not spring back — it was answered.
      fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "" } });
      expect(ask()).toBeNull();
    });

    it("เปลี่ยนลูกค้า takes the picker away with the customer", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      fireEvent.click(within(card()).getByRole("button", { name: "เปลี่ยนลูกค้า" }));
      expect(ask()).toBeNull();
      expect(searchTrigger()).toBeInTheDocument();
    });

    it("a contact of this company chosen BEFORE: it stays, nothing is asked", async () => {
      customers = [...CUSTOMERS, C_A2]; // บริษัท เอ has two contacts now
      await openNew();
      await pickContact("คุณสมชาย ใจดี");
      fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));
      await pickCompany("บริษัท เอ จำกัด");
      expect(ask()).toBeNull();
      expect(screen.queryByText(/ไม่ได้อยู่บริษัทนี้/)).toBeNull();
      const data = await saveAndRead();
      expect(data).toMatchObject({ customerContact: "คุณสมชาย ใจดี", customerId: "c1", companyId: "k1" });
    });

    it("a contact typed by hand before: kept, nothing is asked", async () => {
      await openNew();
      fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณพิมพ์เอง" } });
      await pickCompany("บริษัท บี จำกัด");
      expect(ask()).toBeNull();
      const data = await saveAndRead();
      expect(data).toMatchObject({ customerContact: "คุณพิมพ์เอง", customerId: "", companyId: "k2" });
    });

    it("a contact of ANOTHER company: told so and cleared, as before — and then the page asks for this company's", async () => {
      await openNew();
      await pickContact("คุณสมชาย ใจดี"); // of บริษัท เอ
      fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));
      await pickCompany("บริษัท บี จำกัด");
      expect(await screen.findByText(/ลูกค้า คุณสมชาย ใจดี ไม่ได้อยู่บริษัทนี้/)).toBeInTheDocument();
      expect(ask()).not.toBeNull();
      expect(document.activeElement).toBe(picker());
      await draftState({ customerContact: "", customerId: "", companyId: "k2" });
    });

    it("the summary bar's contact problem leads to the boxes: both red, the line said once", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      fireEvent.click(screen.getByRole("button", { name: /ยังขาด \d+ อย่าง/ }));
      fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)" }));
      expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
      expect(field("ชื่อผู้ติดต่อ").className).toContain("border-red-400");
      expect(picker()!.className).toContain("border-red-400");
      expect(screen.getAllByText("ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)", { selector: "p" })).toHaveLength(1);
    });
  });

  describe("a company with NO contact", () => {
    beforeEach(() => {
      customers = [CUSTOMERS[0]]; // only บริษัท เอ has anybody
    });

    it("opens the contact's box, with the cursor in it, and says why", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      expect(cardOrNull()).toBeNull();
      expect(ask()).toBeNull();
      expect(fieldsShown()).toBe(true);
      expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
      expect(screen.getByText(NONE_HINT)).toBeInTheDocument();
      // The rest of the company is filled in as ever.
      expect(field("บริษัทลูกค้า").value).toBe("บริษัท บี จำกัด");
      expect(field("ที่อยู่บริษัทลูกค้า").value).toBe(ADDRESS_K2);
      expect(field("โทร").value).toBe("043-222-3333");
      await draftState({ customerContact: "", customerCompany: "บริษัท บี จำกัด", companyId: "k2" });
    });

    it("the hint goes once a name is typed — and what is typed is the contact, with no id", async () => {
      await openNew();
      await pickCompany("บริษัท บี จำกัด");
      fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณคนใหม่" } });
      expect(screen.queryByText(NONE_HINT)).toBeNull();
      const data = await saveAndRead();
      expect(data).toMatchObject({ customerContact: "คุณคนใหม่", customerId: "", companyId: "k2" });
    });

    it("the hint is not on a quotation that merely has a company and no contact (typed, loaded) — only straight after the pick", async () => {
      await openNew();
      fireEvent.change(field("บริษัทลูกค้า"), { target: { value: "บริษัท พิมพ์เอง" } });
      expect(screen.queryByText(NONE_HINT)).toBeNull();
      expect(ask()).toBeNull();
    });

    it("a contact of ANOTHER company: told so and cleared — then the contact's box is open for a name", async () => {
      await openNew();
      await pickContact("คุณสมชาย ใจดี");
      fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));
      await pickCompany("บริษัท บี จำกัด");
      expect(await screen.findByText(/ลูกค้า คุณสมชาย ใจดี ไม่ได้อยู่บริษัทนี้/)).toBeInTheDocument();
      expect(screen.getByText(NONE_HINT)).toBeInTheDocument();
      expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
    });
  });

  it("another contact of the company, picked in the one search: the contact is replaced, as ever (nothing is asked)", async () => {
    customers = [...CUSTOMERS, C_B2];
    await openNew();
    await pickCompany("บริษัท บี จำกัด");
    fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));
    await pickContact("คุณสมหญิง รักงาน");
    expect(ask()).toBeNull();
    expect(card().textContent).toContain("คุณสมหญิง รักงาน");
  });

  it("a saved quotation that is opened is not asked anything", async () => {
    customers = [...CUSTOMERS, C_B2];
    window.history.replaceState(null, "", "/quotation?id=q1");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30"));
    expect(ask()).toBeNull();
    expect(screen.queryByText(NONE_HINT)).toBeNull();
  });
});

// ── The card's two buttons ──────────────────────────────────────────────────
describe("the card's buttons", () => {
  it("แก้ไขรายละเอียด: the five fields are back with what was picked, the card is gone", async () => {
    await openNew();
    await pickContact("คุณสมชาย ใจดี");
    fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));
    expect(cardOrNull()).toBeNull();
    expect(field("ชื่อผู้ติดต่อ").value).toBe("คุณสมชาย ใจดี");
    expect(field("บริษัทลูกค้า").value).toBe("บริษัท เอ จำกัด");
    expect(field("ที่อยู่บริษัทลูกค้า").value).toBe(ADDRESS_K1);
    expect(field("โทร").value).toBe("081-234-5678");
    expect(field("อีเมล").value).toBe("somchai@a.co.th");
    // The search is there too (picking again is allowed from here).
    expect(searchTrigger()).toBeInTheDocument();
  });

  it("แก้ไขรายละเอียด then typing over the name still drops its id (task 14.3)", async () => {
    await openNew();
    await pickContact("คุณสมชาย ใจดี");
    fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณคนอื่น" } });
    const data = await saveAndRead();
    expect(data).toMatchObject({ customerContact: "คุณคนอื่น", customerId: "", companyId: "k1" });
  });

  it("เปลี่ยนลูกค้า: clears the five fields AND both ids, and shows the search with the fields", async () => {
    await openNew();
    await pickContact("คุณสมชาย ใจดี");
    fireEvent.click(within(card()).getByRole("button", { name: "เปลี่ยนลูกค้า" }));

    expect(cardOrNull()).toBeNull();
    expect(searchTrigger()).toBeInTheDocument();
    for (const l of FIELD_LABELS) expect(field(l).value, l).toBe("");
    // The sheet no longer carries the old customer.
    expect(sheet().textContent).not.toContain("คุณสมชาย ใจดี");

    await draftState({
      customerContact: "", customerId: "",
      customerCompany: "", companyId: "",
      customerAddress: "", customerPhone: "", customerEmail: "",
    });
  });

  it("…and another can be picked straight away", async () => {
    await openNew();
    await pickContact("คุณสมชาย ใจดี");
    fireEvent.click(within(card()).getByRole("button", { name: "เปลี่ยนลูกค้า" }));
    await pickContact("คุณสมหญิง รักงาน");
    expect(card().textContent).toContain("คุณสมหญิง รักงาน");
    const data = await saveAndRead();
    expect(data).toMatchObject({ customerId: "c2", companyId: "k2", customerEmail: "" });
  });

  it("picking another party while the fields are open replaces everything", async () => {
    await openNew();
    await pickContact("คุณสมชาย ใจดี");
    fireEvent.click(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }));
    await pickContact("คุณสมหญิง รักงาน");
    expect(card().textContent).toContain("คุณสมหญิง รักงาน");
    expect(card().textContent).not.toContain("คุณสมชาย ใจดี");
    const data = await saveAndRead();
    expect(data).toMatchObject({
      customerContact: "คุณสมหญิง รักงาน", customerId: "c2",
      customerCompany: "บริษัท บี จำกัด", companyId: "k2",
      customerAddress: ADDRESS_K2, customerPhone: "089-999-0000",
    });
  });

  it("both buttons are inside the form's fieldset, so a pending draft offer locks them too", async () => {
    await openNew();
    await pickContact("คุณสมชาย ใจดี");
    expect(within(card()).getByRole("button", { name: "แก้ไขรายละเอียด" }).closest("fieldset")).not.toBeNull();
    expect(within(card()).getByRole("button", { name: "เปลี่ยนลูกค้า" }).closest("fieldset")).not.toBeNull();
  });
});

// ── When the card is NOT shown ──────────────────────────────────────────────
describe("typed, restored and loaded data keep the five fields", () => {
  it("a new quotation starts with the fields and the search, no card", async () => {
    await openNew();
    expect(cardOrNull()).toBeNull();
    expect(fieldsShown()).toBe(true);
    expect(searchTrigger()).toBeInTheDocument();
  });

  it("typing into the fields never turns them into the card", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณพิมพ์เอง" } });
    fireEvent.change(field("บริษัทลูกค้า"), { target: { value: "บริษัท พิมพ์เอง" } });
    fireEvent.change(field("โทร"), { target: { value: "02" } });
    expect(cardOrNull()).toBeNull();
    expect(field("ชื่อผู้ติดต่อ").value).toBe("คุณพิมพ์เอง");
  });

  it("a saved quotation that is opened shows the fields, not the card", async () => {
    window.history.replaceState(null, "", "/quotation?id=q1");
    render(<QuotationPage />);
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30"));
    expect(cardOrNull()).toBeNull();
    expect(field("ชื่อผู้ติดต่อ").value).toBe("คุณลูกค้า เดิม");
    expect(searchTrigger()).toBeInTheDocument();
  });

  it("a restored draft shows the fields, not the card — even though its customer was picked from the system", async () => {
    const first = await openNew();
    await pickContact("คุณสมชาย ใจดี");
    await waitFor(() => expect(drafts().new?.state.customerId).toBe("c1"), { timeout: 2000 });
    first.unmount();

    await openNew();
    fireEvent.click(within(screen.getByTestId("draft-offer")).getByRole("button", { name: "กู้คืน" }));
    expect(cardOrNull()).toBeNull();
    expect(field("ชื่อผู้ติดต่อ").value).toBe("คุณสมชาย ใจดี");
    expect(field("โทร").value).toBe("081-234-5678");
  });

  it("the card is for ONE document: leaving it for the original (editing another) shows that one's fields", async () => {
    window.history.replaceState(null, "", "/quotation?id=q1&action=clone");
    render(<QuotationPage />);
    await screen.findByText(/เวอร์ชันใหม่ QT031126-30v1/);
    await pickContact("คุณสมชาย ใจดี");
    expect(card()).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /แก้ไขใบเดิม \(QT031126-30\) แทน/ }));
    fireEvent.click(await screen.findByRole("button", { name: "แก้ไขใบเดิม QT031126-30" }));
    await waitFor(() => expect(cardOrNull()).toBeNull());
    expect(field("ชื่อผู้ติดต่อ").value).toBe("คุณลูกค้า เดิม");
    expect(searchTrigger()).toBeInTheDocument();
  });
});

// ── The summary bar's jump to the customer ──────────────────────────────────
describe("the summary bar's 'customer' jump when the card is showing", () => {
  it("opens the fields, then focuses the contact", async () => {
    customers = [C_NAMELESS]; // picked, but no name and no company: still lacking
    await openNew();
    await pickContact(""); // the only row has no name
    expect(card()).toBeInTheDocument();
    expect(card().textContent).toContain("โทร 090-000-0000");

    fireEvent.click(screen.getByRole("button", { name: "ยังขาด 5 อย่าง" }));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)" }));
    expect(cardOrNull()).toBeNull();
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
    expect(field("โทร").value).toBe("090-000-0000");
  });

  it("with the fields showing it is the same as ever", async () => {
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: "ยังขาด 5 อย่าง" }));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)" }));
    expect(document.activeElement).toBe(field("ชื่อผู้ติดต่อ"));
  });

  it("a picked customer is no longer lacking", async () => {
    await openNew();
    expect(screen.getByRole("button", { name: "ยังขาด 5 อย่าง" })).toBeInTheDocument();
    await pickContact("คุณสมชาย ใจดี");
    expect(screen.getByRole("button", { name: "ยังขาด 3 อย่าง" })).toBeInTheDocument();
  });
});
