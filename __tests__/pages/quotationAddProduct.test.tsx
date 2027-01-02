/**
 * The quotation builder's item list: adding a catalog product in ONE step (a
 * picker under the list that fills the untouched last line, or appends a line
 * already filled in), the
 * "+ รายการพิมพ์เอง" buttons for a hand-typed line, the in-card picker's wording
 * once a product is applied, and the unit chips under a line's number boxes.
 * (The thumbnail in the dropdown's rows is pinned in
 * __tests__/components/SearchableDropdown.test.tsx.)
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

// ── Fixtures ────────────────────────────────────────────────────────────────
const PRODUCTS = [
  { id: "p1", title_th: "🐧 เครื่องชั่งดิจิทัล รุ่น A", title_en: "Digital scale A", image: "https://img.example/p1.jpg" },
  { id: "p2", title_th: "", title_en: "pH meter B", image: "https://img.example/p2.jpg" },
  { id: "p3", title_th: "ตู้อบลมร้อน", title_en: "Oven", image: "" },
];
const NAME_P1 = "เครื่องชั่งดิจิทัล รุ่น A"; // the penguin (and the space after it) goes

let posts: { body: { id: string; docNo: string; data: { items: Record<string, unknown>[] } & Record<string, unknown> } }[] = [];

function installFetch() {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") {
      posts.push({ body: JSON.parse(String(init.body)) });
      return json({ ok: true });
    }
    if (url === "/api/products") return json(PRODUCTS);
    if (url === "/api/quotations/company-defaults") return json({ error: "x" }, 500);
    if (url === "/api/product-specs") return json({ data: [] });
    return json([]);
  }));
}

/** Scoped to the FORM: the printed paper repeats some labels verbatim. */
function field(label: string, scope: ParentNode = document): HTMLInputElement | HTMLTextAreaElement {
  const lab = Array.from(scope.querySelectorAll(".quote-form label")).find((l) => l.textContent?.trim() === label);
  const el = lab?.parentElement?.querySelector("input, textarea");
  if (!el) throw new Error(`no field under ${label}`);
  return el as HTMLInputElement;
}
/** The quotation paper in the preview (it holds every text twice: its sheets and the hidden copy it measures). */
const sheet = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
const cards = () => screen.getAllByTestId("quote-item");
const idOf = (card: HTMLElement) => card.id.replace(/^item-/, "");
/** A line's row on the paper (marked for the click-to-jump, which only the sheets carry — never the measuring copy)… */
const sheetRow = (id: string) => sheet().querySelector<HTMLElement>(`tr.bn-row[data-jump="item:${id}"]`)!;
/** …and its picture: a new line's stands right of the spec, inside the row (absent when the line has none). */
const sheetPicture = (id: string) => sheet().querySelector<HTMLElement>(`tr.bn-row[data-jump="item:${id}"] img.bn-pic-right`);

const ADD_FROM_SYSTEM = "+ เพิ่มสินค้าจากระบบ (ค้นหาชื่อรุ่น)…";
const ADD_BY_HAND = "+ รายการพิมพ์เอง";
const IN_CARD = "เลือกจากสินค้าในระบบ (เติมชื่อ + รูปให้)…";
const IN_CARD_CHANGE = "เปลี่ยนเป็นสินค้าในระบบ…";
const addFromSystem = () => screen.getByRole("button", { name: ADD_FROM_SYSTEM });

/** The open list's rows (the dropdown panel is portaled to <body>). */
const panel = () => document.querySelector<HTMLElement>("[data-dropdown-panel]");
const rows = () => Array.from(panel()?.querySelectorAll<HTMLButtonElement>("button") ?? []);
const rowLabel = (b: HTMLElement) => b.querySelector("span.font-semibold")?.textContent ?? "";

async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  const utils = render(<QuotationPage />);
  await waitFor(() => expect((field("เลขที่ (No.)") as HTMLInputElement).value).not.toBe(""));
  return utils;
}
/** A quotation cannot be saved without the customer's name and the company's (or the
 *  "ไม่มีบริษัท" tick): these tests are about the lines, so the customer is named first. */
function nameTheCustomer() {
  fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "ไม่มีบริษัท" }));
}
/** Open a picker's list and wait until the catalog is in it. */
async function openList(trigger: HTMLElement) {
  fireEvent.click(trigger);
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
}
async function pickFromSystem(label: string) {
  await openList(addFromSystem());
  const row = rows().find((r) => rowLabel(r) === label);
  if (!row) throw new Error(`no product row ${label}; there are: ${rows().map(rowLabel).join(" | ")}`);
  fireEvent.click(row);
}
const nameBox = (card: HTMLElement) => within(card).getByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement;
const unitChips = (card: HTMLElement) => within(card).getByRole("group", { name: /^หน่วยที่ใช้บ่อย รายการที่ \d+$/ });
const chip = (card: HTMLElement, unit: string) => within(unitChips(card)).getByRole("button", { name: unit });
const unitInput = (card: HTMLElement) => field("หน่วย", card) as HTMLInputElement;
const sheetUnit = (card: HTMLElement) => sheetRow(idOf(card)).querySelectorAll("td")[3].textContent;

const scrolled = vi.fn();
const realScrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  window.localStorage.clear();
  nav.push.mockClear();
  nav.replace.mockClear();
  pdfSave.mockClear();
  scrolled.mockClear();
  // jsdom has no scrollIntoView.
  Element.prototype.scrollIntoView = scrolled as unknown as typeof Element.prototype.scrollIntoView;
  installFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Element.prototype.scrollIntoView = realScrollIntoView;
  window.history.replaceState(null, "", "/");
});

// ── The picker under the list ───────────────────────────────────────────────
describe("+ เพิ่มสินค้าจากระบบ — a catalog product as a new line in one step", () => {
  it("sits under the cards, inside the items section and the form's fieldset — a dropdown button, never a native <select>", async () => {
    await openNew();
    const trigger = addFromSystem();
    const section = document.getElementById("quote-section-items")!;
    expect(section.contains(trigger)).toBe(true);
    expect(trigger.closest("fieldset")).not.toBeNull();
    // After the last card in the document order.
    const last = cards().at(-1)!;
    expect(last.compareDocumentPosition(trigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector(".quote-form select")).toBeNull();
    expect(document.querySelector(".quote-form datalist")).toBeNull();
    // Nothing of it on the printed sheet.
    expect(sheet().textContent).not.toContain("เพิ่มสินค้าจากระบบ");
    expect(sheet().textContent).not.toContain(ADD_BY_HAND);
  });

  it("lists the catalog with each product's picture, named the way the in-card picker names them", async () => {
    await openNew();
    await openList(addFromSystem());
    expect(rows().map(rowLabel)).toEqual([NAME_P1, "pH meter B", "ตู้อบลมร้อน"]);
    const imgs = Array.from(panel()!.querySelectorAll("img")).map((i) => i.getAttribute("src"));
    expect(imgs).toEqual(["https://img.example/p1.jpg", "https://img.example/p2.jpg"]); // p3 has none
  });

  it("on a new quotation the blank first line is FILLED — one line, not a blank one above the new one", async () => {
    await openNew();
    expect(cards()).toHaveLength(1);
    const first = idOf(cards()[0]);
    await pickFromSystem(NAME_P1);

    expect(cards()).toHaveLength(1);
    expect(panel()).toBeNull(); // the list closed
    const card = cards()[0];
    expect(idOf(card)).toBe(first); // the same line, filled
    expect(nameBox(card).value).toBe(NAME_P1);
    expect((field("จำนวน", card) as HTMLInputElement).value).toBe("1");
    expect(unitInput(card).value).toBe("เครื่อง");
    // The paper has exactly that one line: the name, the picture under it, 1 × เครื่อง.
    expect(sheet().querySelectorAll("tr.bn-row[data-jump]")).toHaveLength(1);
    const row = sheetRow(first);
    expect(row.textContent).toContain(NAME_P1);
    expect(sheetPicture(first)).toHaveAttribute("src", "https://img.example/p1.jpg");
    expect(row.querySelectorAll("td")[2].textContent).toBe("1");
    expect(sheetUnit(card)).toBe("เครื่อง");
    // The heading counts one.
    expect(screen.getByRole("heading", { name: "รายการสินค้า (1)" })).toBeInTheDocument();
    // The cursor is in its price box, scrolled to.
    const price = document.getElementById(`item-${first}-price`)!;
    expect(price).toBe(field("ราคา/หน่วย (฿)", card));
    expect(document.activeElement).toBe(price);
    expect(scrolled.mock.contexts.at(-1)).toBe(price);
  });

  it("the filled line no longer says nothing is missing for it: no \"ยังไม่มีชื่อ\" for line 1", async () => {
    await openNew();
    await pickFromSystem(NAME_P1);
    fireEvent.click(screen.getByRole("button", { name: /^ยังขาด \d+ อย่าง$/ }));
    expect(screen.queryByRole("button", { name: "รายการที่ 1: ยังไม่มีชื่อ" })).toBeNull();
    expect(screen.getByRole("button", { name: "รายการที่ 1: ราคาเป็น 0" })).toBeInTheDocument();
  });

  it("an emptied list gets the product as its one line", async () => {
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: "ลบรายการ" }));
    expect(screen.queryAllByTestId("quote-item")).toHaveLength(0);
    await pickFromSystem(NAME_P1);
    expect(cards()).toHaveLength(1);
    expect(nameBox(cards()[0]).value).toBe(NAME_P1);
    expect(document.activeElement).toBe(document.getElementById(`item-${idOf(cards()[0])}-price`));
  });

  it("once the last line has been typed on, a pick APPENDS exactly ONE line, filled in, and leaves the others alone", async () => {
    await openNew();
    const first = idOf(cards()[0]);
    fireEvent.change(nameBox(cards()[0]), { target: { value: "ค่าติดตั้ง" } });
    await pickFromSystem(NAME_P1);

    expect(cards()).toHaveLength(2);
    expect(panel()).toBeNull();
    expect(idOf(cards()[0])).toBe(first);
    expect(nameBox(cards()[0]).value).toBe("ค่าติดตั้ง");

    const card = cards()[1];
    expect(nameBox(card).value).toBe(NAME_P1);
    expect((field("จำนวน", card) as HTMLInputElement).value).toBe("1");
    expect(unitInput(card).value).toBe("เครื่อง");
    const row = sheetRow(idOf(card));
    expect(row.textContent).toContain(NAME_P1);
    expect(sheetPicture(idOf(card))).toHaveAttribute("src", "https://img.example/p1.jpg");
    expect(row.querySelectorAll("td")[2].textContent).toBe("1");
    expect(sheetUnit(card)).toBe("เครื่อง");
    expect(screen.getByRole("heading", { name: "รายการสินค้า (2)" })).toBeInTheDocument();
    // …and the cursor is in the NEW line's price box.
    const price = document.getElementById(`item-${idOf(card)}-price`)!;
    expect(price).toBe(field("ราคา/หน่วย (฿)", card));
    expect(card.contains(price)).toBe(true);
    expect(document.activeElement).toBe(price);
    expect(scrolled).toHaveBeenCalled();
    expect(scrolled.mock.contexts.at(-1)).toBe(price);
  });

  describe("a last line that was touched in ANY way is never overwritten", () => {
    const touches: [string, (card: HTMLElement) => void][] = [
      ["only a price typed", (c) => fireEvent.change(field("ราคา/หน่วย (฿)", c), { target: { value: "500" } })],
      ["only a unit chip pressed", (c) => fireEvent.click(chip(c, "ชุด"))],
      ["only a unit typed", (c) => fireEvent.change(unitInput(c), { target: { value: "กล่อง" } })],
      ["only the quantity changed", (c) => fireEvent.change(field("จำนวน", c), { target: { value: "3" } })],
      ["only a description typed", (c) => fireEvent.change(within(c).getByPlaceholderText("รายละเอียด / สเปค (ถ้ามี)"), { target: { value: "สเปค" } })],
      ["only a discount typed", (c) => { fireEvent.change(field("ส่วนลดรายการนี้", c), { target: { value: "100" } }); fireEvent.blur(field("ส่วนลดรายการนี้", c)); }],
    ];
    it.each(touches)("%s", async (_what, touch) => {
      await openNew();
      const first = cards()[0];
      touch(first);
      const firstId = idOf(first);
      await pickFromSystem(NAME_P1);
      expect(cards()).toHaveLength(2);
      expect(idOf(cards()[0])).toBe(firstId);
      expect(nameBox(cards()[0]).value).toBe(""); // the touched line kept being blank in its name
      expect(nameBox(cards()[1]).value).toBe(NAME_P1);
    });

    it("a line the in-card picker or an earlier pick filled is touched too", async () => {
      await openNew();
      await pickFromSystem(NAME_P1);
      await pickFromSystem("pH meter B");
      expect(cards()).toHaveLength(2);
      expect(nameBox(cards()[0]).value).toBe(NAME_P1);
      expect(nameBox(cards()[1]).value).toBe("pH meter B");
    });
  });

  it("only the LAST line counts: a blank line in the middle is left blank, a blank last line is filled", async () => {
    await openNew();
    fireEvent.click(screen.getAllByRole("button", { name: ADD_BY_HAND })[0]); // line 2, blank
    fireEvent.change(nameBox(cards()[1]), { target: { value: "ค่าขนส่ง" } }); // line 2 typed, line 1 blank
    await pickFromSystem(NAME_P1);
    expect(cards()).toHaveLength(3); // appended — line 1 was not reused
    expect(cards().map((c) => nameBox(c).value)).toEqual(["", "ค่าขนส่ง", NAME_P1]);

    cleanup();
    installFetch();
    await openNew();
    fireEvent.change(nameBox(cards()[0]), { target: { value: "ค่าติดตั้ง" } }); // line 1 typed
    fireEvent.click(screen.getAllByRole("button", { name: ADD_BY_HAND })[0]); // line 2 blank
    const lastId = idOf(cards()[1]);
    await pickFromSystem(NAME_P1);
    expect(cards()).toHaveLength(2); // filled — the blank last line
    expect(idOf(cards()[1])).toBe(lastId);
    expect(cards().map((c) => nameBox(c).value)).toEqual(["ค่าติดตั้ง", NAME_P1]);
  });

  it("a blank last line that is folded is opened, so the cursor can reach its price box", async () => {
    await openNew();
    const first = cards()[0];
    fireEvent.click(within(first).getByRole("button", { name: /^รายการใหม่$/ })); // fold it
    expect(within(first).queryByPlaceholderText("ชื่อเครื่อง / รุ่น")).toBeNull();
    await pickFromSystem(NAME_P1);
    expect(cards()).toHaveLength(1);
    expect(nameBox(cards()[0]).value).toBe(NAME_P1);
    expect(document.activeElement).toBe(document.getElementById(`item-${idOf(cards()[0])}-price`));
  });

  it("falls back to the English title, and a product with no picture adds a line with no picture", async () => {
    await openNew();
    await pickFromSystem("pH meter B"); // fills the blank first line
    expect(cards()).toHaveLength(1);
    expect(nameBox(cards()[0]).value).toBe("pH meter B");
    await pickFromSystem("ตู้อบลมร้อน"); // that line is filled now: this one appends
    expect(cards()).toHaveLength(2);
    expect(sheetRow(idOf(cards()[1]))).not.toBeNull();
    expect(sheetPicture(idOf(cards()[1]))).toBeNull();
  });

  it("each pick adds its own line; the same product twice gives two lines with their own ids", async () => {
    await openNew();
    await pickFromSystem(NAME_P1); // fills the blank line
    await pickFromSystem(NAME_P1);
    await pickFromSystem(NAME_P1);
    expect(cards()).toHaveLength(3);
    const ids = cards().map(idOf);
    expect(new Set(ids).size).toBe(3);
    expect(document.activeElement).toBe(document.getElementById(`item-${ids[2]}-price`));
  });

  it("the saved line is filled exactly the way the in-card picker fills one", async () => {
    await openNew();
    // Line 1: filled by the in-card picker.
    await openList(screen.getByRole("button", { name: IN_CARD }));
    fireEvent.click(rows().find((r) => rowLabel(r) === NAME_P1)!);
    // Line 2: appended by the picker under the list.
    await pickFromSystem(NAME_P1);
    nameTheCustomer();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    const [viaCard, viaList] = posts[0].body.data.items;
    const { id: idA, ...restA } = viaCard;
    const { id: idB, ...restB } = viaList;
    expect(idA).not.toBe(idB);
    expect(restB).toEqual(restA);
    expect(restB).toMatchObject({
      productId: "p1",
      name: NAME_P1,
      description: "",
      imageUrl: "https://img.example/p1.jpg",
      imageUploaded: false, // a shared catalog picture: deleting the quotation must not delete it
      qty: 1,
      unit: "เครื่อง",
      unitPrice: 0,
    });
  });

  it("is searchable by the product's name", async () => {
    await openNew();
    await openList(addFromSystem());
    fireEvent.change(screen.getByPlaceholderText("ค้นหา..."), { target: { value: "ตู้อบ" } });
    expect(rows().map(rowLabel)).toEqual(["ตู้อบลมร้อน"]);
  });
});

// ── + รายการพิมพ์เอง ────────────────────────────────────────────────────────
describe("+ รายการพิมพ์เอง — a line typed by hand", () => {
  it("the header button is renamed (same id), and the old name is gone", async () => {
    await openNew();
    expect(screen.queryByRole("button", { name: "+ เพิ่มรายการ" })).toBeNull();
    const buttons = screen.getAllByRole("button", { name: ADD_BY_HAND });
    expect(buttons).toHaveLength(2); // one in the header, one under the list
    expect(buttons[0].id).toBe("quote-add-item");
    expect(buttons[1].id).toBe("");
    expect(buttons[0].closest("fieldset")).not.toBeNull();
    expect(buttons[1].closest("fieldset")).not.toBeNull();
    expect(buttons[1].closest("#quote-section-items")).not.toBeNull();
  });

  it.each([
    ["the header button", 0],
    ["the button under the list", 1],
  ])("%s adds a blank line and puts the cursor in its name", async (_name, which) => {
    await openNew();
    fireEvent.click(screen.getAllByRole("button", { name: ADD_BY_HAND })[which]);
    expect(cards()).toHaveLength(2);
    const card = cards()[1];
    const name = within(card).getByPlaceholderText("ชื่อเครื่อง / รุ่น") as HTMLInputElement;
    expect(name.value).toBe("");
    expect(name.id).toBe(`item-${idOf(card)}-name`);
    expect(document.activeElement).toBe(name);
    expect(scrolled.mock.contexts.at(-1)).toBe(name);
    // Blank, with the defaults a new line has always had.
    expect((field("จำนวน", card) as HTMLInputElement).value).toBe("1");
    expect(unitInput(card).value).toBe("เครื่อง");
    expect((field("ราคา/หน่วย (฿)", card) as HTMLInputElement).value).toBe("");
    expect(sheetRow(idOf(card))).not.toBeNull();
    expect(sheetPicture(idOf(card))).toBeNull();
    expect(within(card).getByRole("button", { name: IN_CARD })).toBeInTheDocument(); // no product behind it
  });

  it("always APPENDS, even when the last line is still blank (it is not the product picker)", async () => {
    await openNew();
    const first = idOf(cards()[0]);
    const buttons = screen.getAllByRole("button", { name: ADD_BY_HAND });
    fireEvent.click(buttons[1]);
    fireEvent.click(screen.getAllByRole("button", { name: ADD_BY_HAND })[0]);
    expect(cards()).toHaveLength(3);
    expect(idOf(cards()[0])).toBe(first);
    expect(new Set(cards().map(idOf)).size).toBe(3);
  });

  it("a line typed by hand saves with no productId and no picture", async () => {
    await openNew();
    fireEvent.click(screen.getAllByRole("button", { name: ADD_BY_HAND })[1]);
    fireEvent.change(within(cards()[1]).getByPlaceholderText("ชื่อเครื่อง / รุ่น"), { target: { value: "ค่าบริการ" } });
    nameTheCustomer();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    const item = posts[0].body.data.items[1];
    expect(item).toMatchObject({ name: "ค่าบริการ", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 0 });
    expect(item.productId).toBeUndefined();
  });

  it("the step-A jump for 'no lines at all' still focuses the header button (id quote-add-item)", async () => {
    await openNew();
    fireEvent.change(field("ชื่อผู้ติดต่อ"), { target: { value: "คุณลูกค้า" } });
    fireEvent.click(screen.getByRole("button", { name: "ลบรายการ" }));
    expect(screen.queryAllByTestId("quote-item")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /^ยังขาด \d+ อย่าง$/ }));
    fireEvent.click(screen.getByRole("button", { name: "ยังไม่มีรายการสินค้า" }));
    const target = document.getElementById("quote-add-item")!;
    expect(document.activeElement).toBe(target);
    expect(target).toHaveTextContent(ADD_BY_HAND);
    // With no cards the picker under the list is still there to use.
    expect(addFromSystem()).toBeInTheDocument();
  });
});

// ── The in-card picker ──────────────────────────────────────────────────────
describe("the in-card product picker", () => {
  it("says เลือกจาก… on a line with no product, and เปลี่ยนเป็น… once a product is applied", async () => {
    await openNew();
    fireEvent.click(screen.getAllByRole("button", { name: ADD_BY_HAND })[0]); // a second, blank line
    const [a, b] = cards();
    expect(within(a).getByRole("button", { name: IN_CARD })).toBeInTheDocument();
    expect(within(b).getByRole("button", { name: IN_CARD })).toBeInTheDocument();

    await openList(within(a).getByRole("button", { name: IN_CARD }));
    fireEvent.click(rows().find((r) => rowLabel(r) === "pH meter B")!);

    expect(within(a).getByRole("button", { name: IN_CARD_CHANGE })).toBeInTheDocument();
    expect(within(a).queryByRole("button", { name: IN_CARD })).toBeNull();
    // The other line is untouched.
    expect(within(b).getByRole("button", { name: IN_CARD })).toBeInTheDocument();
    expect(within(b).queryByRole("button", { name: IN_CARD_CHANGE })).toBeNull();
  });

  it("a line filled from the picker under the list already says เปลี่ยนเป็น…, and changing it re-fills the same line", async () => {
    await openNew();
    await pickFromSystem(NAME_P1);
    const card = cards()[0];
    await openList(within(card).getByRole("button", { name: IN_CARD_CHANGE }));
    fireEvent.click(rows().find((r) => rowLabel(r) === "pH meter B")!);
    expect(cards()).toHaveLength(1);
    expect(nameBox(cards()[0]).value).toBe("pH meter B");
    expect(sheetPicture(idOf(cards()[0]))).toHaveAttribute("src", "https://img.example/p2.jpg");
  });

  it("shows the pictures in its list too", async () => {
    await openNew();
    await openList(screen.getByRole("button", { name: IN_CARD }));
    expect(rows().map(rowLabel)).toEqual([NAME_P1, "pH meter B", "ตู้อบลมร้อน"]);
    expect(Array.from(panel()!.querySelectorAll("img")).map((i) => i.getAttribute("src"))).toEqual([
      "https://img.example/p1.jpg",
      "https://img.example/p2.jpg",
    ]);
  });
});

// ── The unit chips ──────────────────────────────────────────────────────────
describe("unit chips under the quantity / unit / price boxes", () => {
  const UNITS = ["เครื่อง", "ชุด", "ชิ้น", "ตัว", "อัน", "ครั้ง", "งาน"];

  it("a labelled group per line, with the seven usual units in order, as buttons inside the fieldset", async () => {
    await openNew();
    fireEvent.click(screen.getAllByRole("button", { name: ADD_BY_HAND })[0]);
    const [a, b] = cards();
    const groupA = within(a).getByRole("group", { name: "หน่วยที่ใช้บ่อย รายการที่ 1" });
    const groupB = within(b).getByRole("group", { name: "หน่วยที่ใช้บ่อย รายการที่ 2" });
    expect(within(groupA).getAllByRole("button").map((x) => x.textContent)).toEqual(UNITS);
    expect(within(groupB).getAllByRole("button").map((x) => x.textContent)).toEqual(UNITS);
    expect(groupA.closest("fieldset")).not.toBeNull();
    // Chips are plain buttons: they never submit anything, and the unit box is still an input.
    for (const x of within(groupA).getAllByRole("button")) expect(x).toHaveAttribute("type", "button");
    expect(unitInput(a).tagName).toBe("INPUT");
    // Nothing of them on the paper.
    expect(sheet().querySelector("[role='group']")).toBeNull();
  });

  it("highlights the current unit with aria-pressed — เครื่อง on a new line", async () => {
    await openNew();
    const card = cards()[0];
    for (const u of UNITS) expect(chip(card, u)).toHaveAttribute("aria-pressed", u === "เครื่อง" ? "true" : "false");
  });

  it("a click sets the unit (the box, the sheet) and the highlight follows", async () => {
    await openNew();
    const card = cards()[0];
    fireEvent.click(chip(card, "ชุด"));
    expect(unitInput(card).value).toBe("ชุด");
    expect(sheetUnit(card)).toBe("ชุด");
    for (const u of UNITS) expect(chip(card, u)).toHaveAttribute("aria-pressed", u === "ชุด" ? "true" : "false");

    fireEvent.click(chip(card, "งาน"));
    expect(unitInput(card).value).toBe("งาน");
    expect(sheetUnit(card)).toBe("งาน");
    expect(chip(card, "งาน")).toHaveAttribute("aria-pressed", "true");
    expect(chip(card, "ชุด")).toHaveAttribute("aria-pressed", "false");
    // Clicking the one already chosen keeps it.
    fireEvent.click(chip(card, "งาน"));
    expect(unitInput(card).value).toBe("งาน");
    expect(chip(card, "งาน")).toHaveAttribute("aria-pressed", "true");
  });

  it("follows a unit typed by hand: none lit for an unusual word, the chip lit again when it is typed out", async () => {
    await openNew();
    const card = cards()[0];
    fireEvent.change(unitInput(card), { target: { value: "กล่อง" } });
    expect(sheetUnit(card)).toBe("กล่อง");
    for (const u of UNITS) expect(chip(card, u)).toHaveAttribute("aria-pressed", "false");

    fireEvent.change(unitInput(card), { target: { value: "ชิ้น" } });
    expect(chip(card, "ชิ้น")).toHaveAttribute("aria-pressed", "true");
    expect(chip(card, "เครื่อง")).toHaveAttribute("aria-pressed", "false");

    // And a chip still works after typing.
    fireEvent.click(chip(card, "ตัว"));
    expect(unitInput(card).value).toBe("ตัว");
    expect(sheetUnit(card)).toBe("ตัว");
  });

  it("each line has its own unit: a click changes only that line", async () => {
    await openNew();
    fireEvent.click(screen.getAllByRole("button", { name: ADD_BY_HAND })[1]);
    const [a, b] = cards();
    fireEvent.click(chip(b, "ครั้ง"));
    expect(sheetUnit(a)).toBe("เครื่อง");
    expect(sheetUnit(b)).toBe("ครั้ง");
    expect(chip(a, "เครื่อง")).toHaveAttribute("aria-pressed", "true");
    expect(chip(b, "เครื่อง")).toHaveAttribute("aria-pressed", "false");
    expect(chip(b, "ครั้ง")).toHaveAttribute("aria-pressed", "true");
  });

  it("the quantity and price boxes and their labels are as before (label and box still siblings)", async () => {
    await openNew();
    const card = cards()[0];
    expect(field("จำนวน", card)).toHaveAttribute("type", "number");
    expect(field("หน่วย", card)).toBe(unitInput(card));
    expect(field("ราคา/หน่วย (฿)", card).id).toBe(`item-${idOf(card)}-price`);
  });

  it("a unit chosen by a chip is what is saved", async () => {
    await openNew();
    fireEvent.click(chip(cards()[0], "งาน"));
    nameTheCustomer();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body.data.items[0]).toMatchObject({ unit: "งาน" });
  });
});

// ── The paper holds only the quotation ──────────────────────────────────────
describe("the paper is untouched by the form's controls", () => {
  it("the paper is there once, with its sheet, and no control leaked into it", async () => {
    await openNew();
    await pickFromSystem(NAME_P1);
    expect(document.querySelectorAll('[data-testid="quotation-paper"]')).toHaveLength(1);
    expect(sheet().querySelectorAll('[data-testid="quotation-sheet"]').length).toBeGreaterThanOrEqual(1);
    expect(sheet().querySelectorAll("button")).toHaveLength(0);
    expect(sheet().querySelectorAll("[data-dropdown-panel], [aria-pressed]")).toHaveLength(0);
  });
});
