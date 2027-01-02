/**
 * /quotation — where an item's picture sits on the paper and how big it is: the chips under the picture row, the guide
 * that explains 1 · 2 · 3, and what a new line, an old saved quotation and an upload get.
 */
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/quotation",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false, user: null }),
}));
vi.mock("html2canvas-pro", () => ({ default: vi.fn(async () => ({ toDataURL: () => "data:image/jpeg;base64,AA==" })) }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    addImage() {}
    addPage() {}
    save = vi.fn();
  },
}));

import QuotationPage from "@/app/quotation/page";

const IMG = "https://res.cloudinary.com/demo/image/upload/v1/q/line.jpg";
const NEW_URL = "https://res.cloudinary.com/demo/image/upload/v1/q/new.jpg";
const PRODUCTS = [{ id: "p1", title_th: "เครื่องชั่ง A", title_en: "A", image: "https://img.example/p1.jpg" }];
const line = (over: Record<string, unknown>) => ({ id: "i1", name: "เครื่องชั่ง", description: "จอ LCD", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000, ...over });
const saved = (id: string, item: Record<string, unknown>) => ({
  id,
  docNo: "QT031126-30",
  data: {
    docNo: "QT031126-30", docDate: "2026-11-03", validDays: 30,
    sellerName: "คุณสมศรี", sellerPhone: "", sellerEmail: "", companyPhone: "", companyEmail: "", companyTaxId: "",
    customerContact: "คุณลูกค้า", customerCompany: "บริษัท เดิม", customerAddress: "", customerPhone: "", customerEmail: "",
    items: [item], discount: 0, discountType: "amount", vatEnabled: true, conditions: [], note: "",
  },
});

let posts: { data: { items: Record<string, unknown>[] } }[] = [];

beforeEach(() => {
  posts = [];
  window.localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn() as unknown as typeof Element.prototype.scrollIntoView;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/quotations" && init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return json({ ok: true });
    }
    if (url === "/api/upload") return json({ url: NEW_URL });
    if (url === "/api/products") return json(PRODUCTS);
    if (url === "/api/quotations/qold") return json(saved("qold", line({ imageUrl: IMG, imageUploaded: true })));
    if (url === "/api/quotations/qbare") return json(saved("qbare", line({})));
    if (url === "/api/quotations/company-defaults") return json({ error: "x" }, 500);
    if (url === "/api/product-specs") return json({ data: [] });
    return json([]);
  }));
});
const realScrollIntoView = Element.prototype.scrollIntoView;
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Element.prototype.scrollIntoView = realScrollIntoView;
  window.history.replaceState(null, "", "/");
});

const sheet = () => document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]')!;
const original = () => sheet().querySelector<HTMLElement>('[data-testid="quotation-copy-original"]') ?? sheet();
const inRow = () => original().querySelector<HTMLImageElement>("tr.bn-row img[data-bn-picture]");
const below = () => original().querySelector<HTMLImageElement>("tr.bn-pic img");
const card = () => screen.getAllByTestId("quote-item")[0];
const positions = () => within(card()).getByRole("group", { name: "ตำแหน่งรูปในใบ รายการที่ 1" });
const sizes = () => within(card()).getByRole("group", { name: "ขนาดรูป รายการที่ 1" });
const chip = (group: HTMLElement, name: string) => within(group).getByRole("button", { name });
const pressed = (group: HTMLElement) => within(group).getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
const status = () => screen.getByTestId("quote-status").textContent;
const GUIDE = "ดูว่าแต่ละแบบเป็นยังไง";

async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  render(<QuotationPage />);
  await waitFor(() => expect(screen.getAllByTestId("quote-item").length).toBeGreaterThan(0));
}
async function openSaved(id: string) {
  window.history.replaceState(null, "", `/quotation?id=${id}`);
  render(<QuotationPage />);
  await waitFor(() => expect(status()).toBe("บันทึกแล้ว"));
}
async function pickProduct() {
  fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มสินค้าจากระบบ (ค้นหาชื่อรุ่น)…" }));
  const row = await waitFor(() => {
    const b = document.querySelector<HTMLButtonElement>("[data-dropdown-panel] button");
    expect(b).not.toBeNull();
    return b!;
  });
  fireEvent.click(row);
}
function upload() {
  fireEvent.click(within(card()).getByRole("button", { name: "อัปโหลดรูป" }));
  fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
}

describe("a new line", () => {
  it("has no picture choices until it has a picture", async () => {
    await openNew();
    expect(within(card()).queryByRole("button", { name: GUIDE })).toBeNull();
    expect(within(card()).queryByRole("group", { name: /^ตำแหน่งรูปในใบ/ })).toBeNull();
  });

  it("with a catalog product: right of the spec, medium, and the chips say so", async () => {
    await openNew();
    await pickProduct();
    expect(inRow()!.className).toBe("bn-pic-img bn-pic-right bn-pic-m");
    expect(below()).toBeNull();
    expect(pressed(positions())).toEqual(["1 ขวาของสเปค"]);
    expect(pressed(sizes())).toEqual(["กลาง"]);
  });

  it("the chips change the paper", async () => {
    await openNew();
    await pickProduct();
    fireEvent.click(chip(positions(), "2 ใต้ชื่อเครื่อง"));
    expect(inRow()!.className).toBe("bn-pic-img bn-pic-name bn-pic-m");
    fireEvent.click(chip(sizes(), "เล็ก"));
    expect(inRow()!.className).toBe("bn-pic-img bn-pic-name bn-pic-s");
    fireEvent.click(chip(positions(), "3 ใต้สเปค"));
    expect(inRow()).toBeNull();
    expect(below()!.className).toBe("bn-pic-img bn-pic-s");
    fireEvent.click(chip(sizes(), "ใหญ่"));
    expect(below()!.className).toBe("bn-pic-img");
    expect(pressed(positions())).toEqual(["3 ใต้สเปค"]);
  });
});

describe("a quotation saved before this", () => {
  it("opens unchanged: picture under the spec, large, not dirty — and choosing what is in effect changes nothing", async () => {
    await openSaved("qold");
    expect(below()!.className).toBe("bn-pic-img");
    expect(inRow()).toBeNull();
    expect(pressed(positions())).toEqual(["3 ใต้สเปค"]);
    expect(pressed(sizes())).toEqual(["ใหญ่"]);
    fireEvent.click(chip(positions(), "3 ใต้สเปค"));
    fireEvent.click(chip(sizes(), "ใหญ่"));
    expect(status()).toBe("บันทึกแล้ว");
  });

  it("choosing writes only the key chosen", async () => {
    await openSaved("qold");
    fireEvent.click(chip(positions(), "1 ขวาของสเปค"));
    expect(status()).not.toBe("บันทึกแล้ว");
    expect(inRow()!.className).toBe("bn-pic-img bn-pic-right");
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].data.items[0].imagePosition).toBe("right");
    expect("imageSize" in posts[0].data.items[0]).toBe(false);
  });

  it("replacing its picture keeps it where it was", async () => {
    await openSaved("qold");
    upload();
    await waitFor(() => expect(below()!.getAttribute("src")).toContain("new.jpg"));
    expect(inRow()).toBeNull();
    expect(pressed(positions())).toEqual(["3 ใต้สเปค"]);
  });

  it("an upload onto its picture-less line starts right of the spec, medium", async () => {
    await openSaved("qbare");
    upload();
    await waitFor(() => expect(inRow()).not.toBeNull());
    expect(inRow()!.className).toBe("bn-pic-img bn-pic-right bn-pic-m");
  });

  it("…and so does a product picked on it", async () => {
    await openSaved("qbare");
    fireEvent.click(within(card()).getByRole("button", { name: "เลือกจากสินค้าในระบบ (เติมชื่อ + รูปให้)…" }));
    const row = await waitFor(() => {
      const b = document.querySelector<HTMLButtonElement>("[data-dropdown-panel] button");
      expect(b).not.toBeNull();
      return b!;
    });
    fireEvent.click(row);
    expect(inRow()!.className).toBe("bn-pic-img bn-pic-right bn-pic-m");
  });
});

describe("the guide", () => {
  const open = async () => {
    await openNew();
    await pickProduct();
    const button = within(card()).getByRole("button", { name: GUIDE });
    button.focus();
    fireEvent.click(button);
    return { button, dialog: screen.getByRole("dialog") };
  };

  it("is a labelled modal outside the card, with three cards that explain 1, 2, 3", async () => {
    const { dialog } = await open();
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)).not.toBeNull();
    expect(card().contains(dialog)).toBe(false);
    for (const text of [
      "1 ขวาของสเปค (แนะนำ)", "2 ใต้ชื่อเครื่อง", "3 ใต้สเปค",
      "รูปอยู่ข้างชื่อเครื่องเสมอ สเปคยาวแค่ไหนรูปก็ไม่เลื่อนลง และประหยัดที่ที่สุด",
      "ข้อควรรู้: ช่วงที่อยู่ข้างรูป ช่องสเปคจะแคบลง",
      "รูปอยู่ใต้ชื่อ แล้วค่อยเป็นสเปค สเปคกว้างเต็มช่อง",
      "ข้อควรรู้: ใช้ที่ในหน้ามากกว่าแบบ 1",
      "รูปอยู่ท้ายสเปค แบบที่เคยใช้มา",
      "ข้อควรรู้: ถ้าสเปคยาว รูปจะเลื่อนลงล่าง หรือไปอยู่หน้าถัดไป",
    ]) expect(within(dialog).getByText(text)).toBeInTheDocument();
    expect(within(dialog).getAllByRole("button", { name: "ใช้แบบนี้" })).toHaveLength(2);
    expect(within(dialog).getByRole("button", { name: "ใช้อยู่" })).toBeInTheDocument();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(sheet().textContent).not.toContain("แนะนำ");
  });

  it("ใช้แบบนี้ applies it to the line and closes, the focus back on the button", async () => {
    const { button, dialog } = await open();
    fireEvent.click(within(dialog).getAllByRole("button", { name: "ใช้แบบนี้" })[0]); // 2
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(inRow()!.className).toBe("bn-pic-img bn-pic-name bn-pic-m");
    expect(document.activeElement).toBe(button);
  });

  it.each([
    ["ปิด", (d: HTMLElement) => fireEvent.click(within(d).getByRole("button", { name: "ปิด" }))],
    ["Esc", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["a click on the backdrop", (d: HTMLElement) => fireEvent.click(d.parentElement!)],
  ])("%s closes it and changes nothing", async (_how, close) => {
    const { dialog } = await open();
    fireEvent.click(dialog);
    expect(screen.queryByRole("dialog")).not.toBeNull();
    close(dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(inRow()!.className).toBe("bn-pic-img bn-pic-right bn-pic-m");
  });
});
