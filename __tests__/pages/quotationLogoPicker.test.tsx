/**
 * The quotation picks and prints its own logo (step E.3, the owner, 2026-12-16).
 *
 *  - The page loads the library (GET /api/settings/quotation-logos) once logged in, and AGAIN when the window regains focus or the tab
 *    becomes visible — the owner edits the library in another tab (the settings page opens in a NEW tab, so the work here is never lost).
 *  - A NEW quotation takes the library's default logo as the page's own change (`setQAuto`): not "unsaved", never kept as a draft. A saved
 *    or reopened quotation, a new version, a restored draft and a quotation whose logo the admin has picked are never touched.
 *  - Section 1 has a picker "โลโก้บนใบเสนอราคา": thumbnails, the built-in first, the quotation's own selected; a pick is the admin's edit.
 *  - The key `logoUrl` is written only for an uploaded logo and REMOVED for the built-in one; a saved quotation prints what it was saved with.
 *  - A click on the paper's logo leads to the picker.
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
import { BUILTIN_LOGO_NAME, BUILTIN_LOGO_URL } from "@/app/lib/quotationLogo";
import { cloudinaryResized } from "@/app/lib/cloudinaryUrl";

// ── Fixtures ────────────────────────────────────────────────────────────────
const CLD = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/logos";
const LOGO_A = `${CLD}/acme1.png`;
const LOGO_B = `${CLD}/beta2.jpg`;
const LOGO_C = `${CLD}/gamma3.png`;
/** Valid in shape, but in nobody's library any more. */
const LOGO_GONE = `${CLD}/gone9.png`;
const SIGNATURE = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/aaa111.png";
const resized = (url: string) => cloudinaryResized(url, 1000)!;
const GONE_NAME = "โลโก้ที่ใช้อยู่ (ลบออกจากคลังแล้ว)";
const LINK_TEXT = "แก้ไขโลโก้ / อัปโหลดโลโก้ใหม่";

type Entry = { id: string; url: string; name: string; builtin: boolean };
const BUILTIN: Entry = { id: "builtin", url: BUILTIN_LOGO_URL, name: BUILTIN_LOGO_NAME, builtin: true };
const A: Entry = { id: "a", url: LOGO_A, name: "ACME", builtin: false };
const B: Entry = { id: "b", url: LOGO_B, name: "Beta", builtin: false };
const C: Entry = { id: "c", url: LOGO_C, name: "Gamma", builtin: false };
const library = (logos: Entry[], defaultId: string) => ({ logos: [BUILTIN, ...logos], defaultId });

const BASE_DATA = {
  docNo: "QT031126-30", docDate: "2026-11-03", validDays: 30,
  sellerName: "คุณสมศรี เดิม", sellerPhone: "", sellerEmail: "",
  companyPhone: "", companyEmail: "", companyTaxId: "",
  customerContact: "คุณลูกค้า เดิม", customerCompany: "บริษัท เดิม", customerAddress: "", customerPhone: "", customerEmail: "",
  items: [{ id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 }],
  discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "",
};
const saved = (id: string, docNo: string, extra: Record<string, unknown> = {}) => ({ id, docNo, data: { ...BASE_DATA, docNo, ...extra } });
/** Saved before the logo library: no `logoUrl` key at all. */
const OLD_SAVED = saved("q-old", "QT031126-30");
/** Saved with logo B. */
const B_SAVED = saved("q-b", "QT031126-31", { logoUrl: LOGO_B });
/** Saved with a logo that is no longer in the library. */
const GONE_SAVED = saved("q-gone", "QT031126-32", { logoUrl: LOGO_GONE });
/** Saved with a stored value that is not one of our logos (a hand-edited document). */
const ODD_SAVED = saved("q-odd", "QT031126-33", { logoUrl: SIGNATURE });
const SAVED_BY_ID: Record<string, { id: string; docNo: string; data: Record<string, unknown> }> = {
  "q-old": OLD_SAVED,
  "q-b": B_SAVED,
  "q-gone": GONE_SAVED,
  "q-odd": ODD_SAVED,
};

type Answer = { ok: boolean; status: number; json: () => Promise<unknown> };
/** What GET /api/settings/quotation-logos answers: a body, or a failure. */
type LibraryReply = unknown | "http-500" | "network-error";
let libraryReply: LibraryReply = library([A, B], "a");
/** When set, the library's answer waits for this to be called (captured when the request is made). */
let holdLibrary: Promise<void> | null = null;
let libraryGets = 0;
let posts: { id: string; docNo: string; data: Record<string, unknown>; uploadedImages: string[] }[] = [];

function installFetch() {
  posts = [];
  libraryGets = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Answer> => {
    const url = String(input);
    const json = (body: unknown, status = 200): Answer => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/settings/quotation-logos") {
      libraryGets++;
      const gate = holdLibrary;
      const reply = libraryReply;
      if (gate) await gate;
      if (reply === "network-error") throw new TypeError("Failed to fetch");
      if (reply === "http-500") return json({ error: "x" }, 500);
      return json(reply);
    }
    if (url === "/api/quotations" && init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return json({ ok: true });
    }
    if (url === "/api/salespeople/default-approver") return json({ salespersonId: null });
    if (url === "/api/quotations/company-defaults") return json({});
    const one = /^\/api\/quotations\/([^/?]+)$/.exec(url);
    if (one && SAVED_BY_ID[one[1]]) return json(SAVED_BY_ID[one[1]]);
    if (url === "/api/salespeople") return json([]);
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
const paperLogo = () => original().querySelector<HTMLImageElement>("img.bn-logo-above")!;
const group = () => screen.getByRole("radiogroup", { name: "โลโก้บนใบเสนอราคา" });
const radios = () => within(group()).getAllByRole("radio") as HTMLInputElement[];
const radioNamed = (name: string) => within(group()).getByRole("radio", { name }) as HTMLInputElement;
/** The names of the choices, in order. */
const choiceNames = () => radios().map((r) => r.closest("label")!.textContent);
/** The name of the one that is selected (there is exactly one). */
const selectedName = () => {
  const on = radios().filter((r) => r.checked);
  expect(on).toHaveLength(1);
  return on[0].closest("label")!.textContent;
};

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
/** The library has arrived and been read: the picker lists `count` choices. */
const libraryIn = (count: number) => waitFor(() => expect(radios()).toHaveLength(count));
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
/** Let the half-second draft timer fire (and the effects settle). */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 700)); });
/** The window regains focus (the admin comes back from the settings tab). */
const windowFocus = () => act(async () => { window.dispatchEvent(new Event("focus")); });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  auth.isLoggedIn = true;
  auth.isLoading = false;
  auth.user = { userId: "u1", username: "admin" };
  libraryReply = library([A, B], "a");
  holdLibrary = null;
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

// ── Loading the library ─────────────────────────────────────────────────────
describe("the library is loaded", () => {
  it("once the admin is logged in: GET /api/settings/quotation-logos", async () => {
    await openNew();
    await waitFor(() => expect(libraryGets).toBeGreaterThanOrEqual(1));
    expect(vi.mocked(fetch).mock.calls.map((c) => String(c[0]))).toContain("/api/settings/quotation-logos");
  });

  it("not before: a visitor who is not logged in makes no such request", async () => {
    auth.isLoggedIn = false;
    visit("?new=1");
    render(<QuotationPage />);
    await flush();
    expect(libraryGets).toBe(0);
  });

  it("…and again, as often as the window regains focus", async () => {
    await openNew();
    await libraryIn(3);
    const before = libraryGets;
    await windowFocus();
    expect(libraryGets).toBe(before + 1);
    await windowFocus();
    expect(libraryGets).toBe(before + 2);
  });

  it("…and when the tab becomes visible again — not when it is hidden", async () => {
    await openNew();
    await libraryIn(3);
    const before = libraryGets;
    try {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
      expect(libraryGets).toBe(before);
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
      expect(libraryGets).toBe(before + 1);
    } finally {
      delete (document as unknown as Record<string, unknown>).visibilityState;
    }
  });

  it("the listeners go when the page goes: no request after it is closed", async () => {
    const { unmount } = await openNew();
    await libraryIn(3);
    unmount();
    const before = libraryGets;
    await windowFocus();
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(libraryGets).toBe(before);
  });

  it("the refetch brings what the owner changed in the other tab: a new logo is in the picker", async () => {
    await openNew();
    await libraryIn(3);
    expect(choiceNames()).toEqual([BUILTIN_LOGO_NAME, "ACME", "Beta"]);
    libraryReply = library([A, B, C], "a");
    await windowFocus();
    await libraryIn(4);
    expect(choiceNames()).toEqual([BUILTIN_LOGO_NAME, "ACME", "Beta", "Gamma"]);
  });

  it("a failure is silent: the list stays as it was, no message, nothing marked unsaved", async () => {
    await openNew();
    await libraryIn(3);
    for (const reply of ["http-500", "network-error", { nonsense: true }, []] as LibraryReply[]) {
      libraryReply = reply;
      await windowFocus();
      await flush();
      expect(choiceNames(), String(reply)).toEqual([BUILTIN_LOGO_NAME, "ACME", "Beta"]);
    }
    expect(screen.queryByRole("alert")).toBeNull();
    expect(status()).toBe("ใบใหม่");
  });

  it("when the answers overtake each other, the NEWEST request wins (an old, slow answer never replaces a newer one)", async () => {
    await openNew();
    await libraryIn(3);
    // Request 2: slow, and it will say the library is just A.
    let release: () => void = () => {};
    holdLibrary = new Promise<void>((r) => { release = r; });
    libraryReply = library([A], "a");
    await windowFocus();
    // Request 3: quick, and it says A, B and C.
    holdLibrary = null;
    libraryReply = library([A, B, C], "a");
    await windowFocus();
    await libraryIn(4);
    // The slow one finally arrives.
    await act(async () => { release(); });
    await flush();
    expect(choiceNames()).toEqual([BUILTIN_LOGO_NAME, "ACME", "Beta", "Gamma"]);
  });
});

// ── A new quotation ─────────────────────────────────────────────────────────
describe("a NEW quotation", () => {
  it("takes the library's default logo: the paper prints it (Cloudinary's resized copy), the picker has it selected", async () => {
    await openNew();
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A)));
    await libraryIn(3);
    expect(selectedName()).toBe("ACME");
  });

  it("…and is still a clean new quotation: not 'unsaved', and nothing is kept as a draft for that alone", async () => {
    await openNew();
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A)));
    await settle();
    expect(status()).toBe("ใบใหม่");
    expect(drafts()).toEqual({});
  });

  it("…saved, it carries the logo's own address (not the resized copy) and lists no uploaded image for it", async () => {
    await openNew();
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A)));
    nameTheCustomer();
    const sent = await saveNow();
    expect(sent.data.logoUrl).toBe(LOGO_A);
    expect(sent.uploadedImages).toEqual([]);
    expect(JSON.stringify(sent.uploadedImages)).not.toContain("logos");
  });

  it("with the built-in as the default: the built-in prints, and the saved document has NO logoUrl key", async () => {
    libraryReply = library([A, B], "builtin");
    await openNew();
    await libraryIn(3);
    await settle();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(selectedName()).toBe(BUILTIN_LOGO_NAME);
    expect(status()).toBe("ใบใหม่");
    nameTheCustomer();
    const sent = await saveNow();
    expect("logoUrl" in sent.data).toBe(false);
    expect(JSON.stringify(sent.data)).not.toContain("logoUrl");
  });

  it.each([
    ["an answer that is not ok (500)", "http-500" as const],
    ["no connection at all", "network-error" as const],
    ["an answer that is not a library", { error: "?" } as unknown],
    ["a library of the wrong shape (a list)", [] as unknown],
  ])("%s: the built-in prints, silently — no key, no message, not 'unsaved'", async (_what, reply) => {
    libraryReply = reply as LibraryReply;
    await openNew();
    await settle();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(radios()).toHaveLength(1);
    expect(selectedName()).toBe(BUILTIN_LOGO_NAME);
    expect(status()).toBe("ใบใหม่");
    expect(screen.queryByRole("alert")).toBeNull();
    nameTheCustomer();
    expect("logoUrl" in (await saveNow()).data).toBe(false);
  });

  it("an untouched new quotation FOLLOWS the default when the owner changes it in the other tab (the refetch), still not 'unsaved'", async () => {
    await openNew();
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A)));
    libraryReply = library([A, B], "b");
    await windowFocus();
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_B)));
    expect(selectedName()).toBe("Beta");
    await settle();
    expect(status()).toBe("ใบใหม่");
    expect(drafts()).toEqual({});
  });

  it("…and goes back to the built-in when the default becomes the built-in (the key is removed)", async () => {
    await openNew();
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A)));
    libraryReply = library([A, B], "builtin");
    await windowFocus();
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL));
    nameTheCustomer();
    expect("logoUrl" in (await saveNow()).data).toBe(false);
  });

  it("…but not after the admin has picked one: the default no longer moves it", async () => {
    await openNew();
    await libraryIn(3);
    fireEvent.click(radioNamed("Beta"));
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_B)));
    libraryReply = library([A, B, C], "c");
    await windowFocus();
    await libraryIn(4);
    await flush();
    expect(paperLogo()).toHaveAttribute("src", resized(LOGO_B));
    expect(selectedName()).toBe("Beta");
  });

  it("…nor once it is saved: a saved quotation keeps its logo, whatever the default becomes", async () => {
    await openNew();
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A)));
    nameTheCustomer();
    await saveNow();
    libraryReply = library([A, B], "b");
    await windowFocus();
    await flush();
    await flush();
    expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A));
  });

  it("an answer that arrives AFTER the admin chose the built-in does not override it — even though the built-in was already the one shown", async () => {
    let release: () => void = () => {};
    holdLibrary = new Promise<void>((r) => { release = r; });
    await openNew();
    expect(radios()).toHaveLength(1);
    // The one choice there is, already the selected one: pressing it is still a pick.
    fireEvent.click(radioNamed(BUILTIN_LOGO_NAME));
    await act(async () => { release(); });
    await libraryIn(3);
    await flush();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(selectedName()).toBe(BUILTIN_LOGO_NAME);
    nameTheCustomer();
    expect("logoUrl" in (await saveNow()).data).toBe(false);
  });

  it("an answer that arrives before anyone picks anything is applied (the normal order)", async () => {
    let release: () => void = () => {};
    holdLibrary = new Promise<void>((r) => { release = r; });
    await openNew();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
    await act(async () => { release(); });
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A)));
    expect(status()).toBe("ใบใหม่");
  });

  it("a draft that is restored keeps what it was kept with — it is never given the default", async () => {
    const draft = { savedAt: new Date().toISOString(), autoDocNo: true, state: { ...BASE_DATA, id: "d1", customerContact: "คุณร่าง" } };
    window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify({ "u1/new": draft }));
    await openNew();
    await libraryIn(3);
    fireEvent.click(within(screen.getByTestId("draft-offer")).getByRole("button", { name: "กู้คืน" }));
    await settle();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(selectedName()).toBe(BUILTIN_LOGO_NAME);
  });

  it("…and a draft that holds a logo keeps THAT one, not the default", async () => {
    const draft = { savedAt: new Date().toISOString(), autoDocNo: true, state: { ...BASE_DATA, id: "d2", customerContact: "คุณร่าง", logoUrl: LOGO_B } };
    window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify({ "u1/new": draft }));
    await openNew();
    await libraryIn(3);
    fireEvent.click(within(screen.getByTestId("draft-offer")).getByRole("button", { name: "กู้คืน" }));
    await settle();
    expect(paperLogo()).toHaveAttribute("src", resized(LOGO_B));
    expect(selectedName()).toBe("Beta");
  });
});

// ── The picker ──────────────────────────────────────────────────────────────
describe("the picker in section 1", () => {
  it("is a radio group named โลโก้บนใบเสนอราคา in the document section, under the date and the credit boxes", async () => {
    await openNew();
    await libraryIn(3);
    const section = document.getElementById("quote-section-document")!;
    expect(section.contains(group())).toBe(true);
    // Under the boxes: it comes after the credit-days box in the document.
    const credit = document.getElementById("quote-credit-days")!;
    expect(credit.compareDocumentPosition(group()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group()).toHaveAttribute("aria-labelledby");
    const labelId = group().getAttribute("aria-labelledby")!;
    expect(document.getElementById(labelId)!.textContent).toBe("โลโก้บนใบเสนอราคา");
  });

  it("lists the built-in FIRST, then the uploaded logos in the library's order, each with its name", async () => {
    await openNew();
    await libraryIn(3);
    expect(choiceNames()).toEqual([BUILTIN_LOGO_NAME, "ACME", "Beta"]);
  });

  it("each choice is a real radio (name quote-logo) in a label, hidden visually; the FIRST one has id quote-logo", async () => {
    await openNew();
    await libraryIn(3);
    const all = radios();
    for (const r of all) {
      expect(r.tagName).toBe("INPUT");
      expect(r.type).toBe("radio");
      expect(r.name).toBe("quote-logo");
      expect(r.className).toContain("sr-only");
      expect(r.closest("label")).not.toBeNull();
    }
    expect(all.map((r) => r.id)).toEqual(["quote-logo", "", ""]);
    expect(document.querySelectorAll("#quote-logo")).toHaveLength(1);
  });

  it("each choice shows the logo's picture (an empty alt — the name is written under it) and exactly one is selected", async () => {
    await openNew();
    await libraryIn(3);
    const pictures = radios().map((r) => r.closest("label")!.querySelector("img")!);
    expect(pictures.map((img) => img.getAttribute("src"))).toEqual([BUILTIN_LOGO_URL, LOGO_A, LOGO_B]);
    for (const img of pictures) expect(img.getAttribute("alt")).toBe("");
    expect(radios().filter((r) => r.checked)).toHaveLength(1);
  });

  it("the selected choice wears the orange ring, the others do not", async () => {
    await openNew();
    await libraryIn(3);
    await waitFor(() => expect(selectedName()).toBe("ACME"));
    const ringed = radios().filter((r) => r.closest("label")!.querySelector(".ring-orange-500") !== null);
    expect(ringed.map((r) => r.closest("label")!.textContent)).toEqual(["ACME"]);
  });

  it("with the library not loaded yet it offers just the built-in, selected", async () => {
    holdLibrary = new Promise<void>(() => {});
    await openNew();
    expect(choiceNames()).toEqual([BUILTIN_LOGO_NAME]);
    expect(selectedName()).toBe(BUILTIN_LOGO_NAME);
  });

  it("picking another logo puts it on the paper (Cloudinary's resized copy) and makes the quotation 'unsaved' — it is the admin's edit", async () => {
    libraryReply = library([A, B], "builtin");
    await openNew();
    await libraryIn(3);
    await settle();
    expect(status()).toBe("ใบใหม่");
    fireEvent.click(radioNamed("Beta"));
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_B)));
    expect(status()).toBe("ยังไม่ได้บันทึก");
    expect(selectedName()).toBe("Beta");
    expect(radioNamed("Beta").checked).toBe(true);
    expect(radioNamed(BUILTIN_LOGO_NAME).checked).toBe(false);
  });

  it("…and the save sends that logo's own address", async () => {
    libraryReply = library([A, B], "builtin");
    await openNew();
    await libraryIn(3);
    fireEvent.click(radioNamed("Beta"));
    nameTheCustomer();
    const sent = await saveNow();
    expect(sent.data.logoUrl).toBe(LOGO_B);
  });

  it("picking the built-in REMOVES the key: nothing under logoUrl is sent — not undefined, not empty", async () => {
    await openNew();
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A)));
    fireEvent.click(radioNamed(BUILTIN_LOGO_NAME));
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL));
    expect(status()).toBe("ยังไม่ได้บันทึก");
    nameTheCustomer();
    const sent = await saveNow();
    expect("logoUrl" in sent.data).toBe(false);
    expect(JSON.stringify(sent.data)).not.toContain("logoUrl");
  });

  it("pick, then pick back: the document is what it was and is not 'unsaved' any more", async () => {
    libraryReply = library([A, B], "builtin");
    await openNew();
    await libraryIn(3);
    await settle();
    fireEvent.click(radioNamed("ACME"));
    await waitFor(() => expect(status()).toBe("ยังไม่ได้บันทึก"));
    fireEvent.click(radioNamed(BUILTIN_LOGO_NAME));
    await waitFor(() => expect(status()).toBe("ใบใหม่"));
  });

  it("a picture can be picked by clicking its label (the radio inside it is hidden)", async () => {
    libraryReply = library([A, B], "builtin");
    await openNew();
    await libraryIn(3);
    fireEvent.click(screen.getByText("ACME"));
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A)));
    expect(selectedName()).toBe("ACME");
  });
});

// ── A saved quotation keeps what it was saved with ──────────────────────────
describe("a SAVED quotation", () => {
  it("keeps its own logo even when the default is another one — and is not 'unsaved' on opening", async () => {
    libraryReply = library([A, B], "a");
    await openSaved("q-b");
    await libraryIn(3);
    await settle();
    expect(paperLogo()).toHaveAttribute("src", resized(LOGO_B));
    expect(selectedName()).toBe("Beta");
    expect(status()).toBe("บันทึกแล้ว");
    expect(drafts()).toEqual({});
  });

  it("…and saved again it still has its own logo", async () => {
    await openSaved("q-b");
    await libraryIn(3);
    await settle();
    expect((await saveNow()).data.logoUrl).toBe(LOGO_B);
  });

  it("an OLD one (no logoUrl) is NOT given the default: the built-in, not 'unsaved', and still no key when saved again", async () => {
    libraryReply = library([A, B], "a");
    await openSaved("q-old");
    await libraryIn(3);
    await settle();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(selectedName()).toBe(BUILTIN_LOGO_NAME);
    expect(status()).toBe("บันทึกแล้ว");
    expect(drafts()).toEqual({});
    const sent = await saveNow();
    expect("logoUrl" in sent.data).toBe(false);
    expect(JSON.stringify(sent.data)).not.toContain("logoUrl");
  });

  it("…not even after the library is fetched again with another default", async () => {
    await openSaved("q-old");
    await libraryIn(3);
    libraryReply = library([A, B], "b");
    await windowFocus();
    await flush();
    await flush();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(status()).toBe("บันทึกแล้ว");
  });

  it("re-picking on an old one is the admin's own edit", async () => {
    await openSaved("q-old");
    await libraryIn(3);
    fireEvent.click(radioNamed("ACME"));
    expect(status()).toBe("ยังไม่ได้บันทึก");
    expect((await saveNow()).data.logoUrl).toBe(LOGO_A);
  });

  it("a logo that has since been removed from the library: its picture still prints, and the picker shows it as an extra choice, selected", async () => {
    await openSaved("q-gone");
    await libraryIn(4);
    expect(paperLogo()).toHaveAttribute("src", resized(LOGO_GONE));
    expect(choiceNames()).toEqual([BUILTIN_LOGO_NAME, "ACME", "Beta", GONE_NAME]);
    expect(selectedName()).toBe(GONE_NAME);
    expect(status()).toBe("บันทึกแล้ว");
  });

  it("…the extra choice is there before the library has arrived, too (the quotation's own logo is never lost from view)", async () => {
    holdLibrary = new Promise<void>(() => {});
    await openSaved("q-gone");
    expect(choiceNames()).toEqual([BUILTIN_LOGO_NAME, GONE_NAME]);
    expect(selectedName()).toBe(GONE_NAME);
  });

  it("…pressing the extra choice (already the quotation's own) changes nothing; once another logo is picked, the extra choice goes", async () => {
    await openSaved("q-gone");
    await libraryIn(4);
    fireEvent.click(radioNamed(GONE_NAME));
    expect(status()).toBe("บันทึกแล้ว");
    expect((await saveNow()).data.logoUrl).toBe(LOGO_GONE);
    fireEvent.click(radioNamed("ACME"));
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_A)));
    // The old logo is no longer the quotation's own, so the extra choice is gone.
    await waitFor(() => expect(choiceNames()).toEqual([BUILTIN_LOGO_NAME, "ACME", "Beta"]));
  });

  it("a stored value that is not one of our logos (a signature address) prints the built-in and selects it — and the document is not 'unsaved'", async () => {
    await openSaved("q-odd");
    await libraryIn(3);
    await settle();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(document.body.innerHTML).not.toContain(SIGNATURE);
    expect(selectedName()).toBe(BUILTIN_LOGO_NAME);
    expect(status()).toBe("บันทึกแล้ว");
  });

  it("a new version (แก้ไข New Ver.) carries the stored logo over untouched", async () => {
    libraryReply = library([A, B], "a");
    await openSaved("q-b", "&action=clone");
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-31v1"));
    await libraryIn(3);
    await settle();
    expect(paperLogo()).toHaveAttribute("src", resized(LOGO_B));
    expect(selectedName()).toBe("Beta");
  });

  it("a new version of an OLD one is not given the default either", async () => {
    libraryReply = library([A, B], "a");
    await openSaved("q-old", "&action=clone");
    await waitFor(() => expect(document.body.textContent).toContain("QT031126-30v1"));
    await libraryIn(3);
    await settle();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
  });

  it("only looked at (view): the stored logo prints; the form, and so the picker, is not there", async () => {
    await openSaved("q-b", "&view=1");
    await waitFor(() => expect(paperLogo()).toHaveAttribute("src", resized(LOGO_B)));
    expect(screen.queryByRole("radiogroup", { name: "โลโก้บนใบเสนอราคา" })).toBeNull();
    expect(status()).toBe("ดูอย่างเดียว");
  });

  it("a saved quotation that has no logo is only looked at with the built-in, even with a default set", async () => {
    await openSaved("q-old", "&view=1");
    await flush();
    await flush();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
  });
});

// ── The link to the settings page ───────────────────────────────────────────
describe("the link แก้ไขโลโก้ / อัปโหลดโลโก้ใหม่", () => {
  it("opens /settings/quotation-logo?from=quotation in a NEW tab, without handing the tab our window", async () => {
    await openNew();
    const link = screen.getByRole("link", { name: LINK_TEXT });
    expect(link).toHaveAttribute("href", "/settings/quotation-logo?from=quotation");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toMatch(/noopener/);
  });

  it("is in the document section, with a small hint that the work here is not lost", async () => {
    await openNew();
    const link = screen.getByRole("link", { name: LINK_TEXT });
    expect(document.getElementById("quote-section-document")!.contains(link)).toBe(true);
    expect(screen.getByText("เปิดในแท็บใหม่ งานในใบนี้ไม่หาย")).toBeInTheDocument();
  });

  it("leaves this page where it is: no navigation, nothing asked about unsaved work", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
    expect(status()).toBe("ยังไม่ได้บันทึก");
    fireEvent.click(screen.getByRole("link", { name: LINK_TEXT }));
    await flush();
    expect(nav.push).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalledWith(expect.stringContaining("/settings"));
    expect(screen.queryByText(/ออกจากหน้านี้/)).toBeNull();
    expect((field("ชื่อผู้ติดต่อ") as HTMLInputElement).value).toBe("คุณลูกค้า");
  });
});

// ── A click on the paper's logo ─────────────────────────────────────────────
describe("a click on the paper's logo", () => {
  it("leads to the picker: the cursor goes to its first radio (#quote-logo)", async () => {
    await openNew();
    await libraryIn(3);
    expect(document.activeElement?.id).not.toBe("quote-logo");
    fireEvent.click(paperLogo());
    await waitFor(() => expect(document.activeElement?.id).toBe("quote-logo"));
  });

  it("…whichever logo the quotation has (the built-in too)", async () => {
    libraryReply = library([A, B], "builtin");
    await openNew();
    await libraryIn(3);
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
    expect(paperLogo()).toHaveAttribute("data-jump", "logo");
    fireEvent.click(paperLogo());
    await waitFor(() => expect(document.activeElement?.id).toBe("quote-logo"));
  });

  it("…and a click on the logo of a quotation with its own logo", async () => {
    await openSaved("q-b");
    await libraryIn(3);
    fireEvent.click(paperLogo());
    await waitFor(() => expect(document.activeElement?.id).toBe("quote-logo"));
  });
});
