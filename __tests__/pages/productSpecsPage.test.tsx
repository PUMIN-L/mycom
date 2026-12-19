/**
 * /product-specs (a master–detail page, 2026-12-16): the products on the left
 * with a search and three tabs, the selected product's specs on the right, the
 * stat tiles above them; the editor (new / edit / copy) with its checks and
 * keys, delete, load failures and the toast.
 */
import { render, screen, fireEvent, within, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import ProductSpecsPage from "@/app/product-specs/page";
import { BILLING_PAPER_CSS, PAPER_FONT_FACE_CSS } from "@/app/accounting/billing-notes/billingPaperStyle";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/product-specs",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));

const UTM_NAME = "เครื่องทดสอบแรงดึง Universal Testing Machine รุ่น UTM-5000";
const PX_NAME = "เครื่องชั่ง PX-3000";
const OVEN_NAME = "ตู้อบ";
const UNKNOWN_NAME = "ไม่พบสินค้า";

const PRODUCTS = [
  { id: "utm", title_th: `<p>${UTM_NAME}</p>`, title_en: "UTM" },
  { id: "px", title_th: `<p>${PX_NAME}</p>`, title_en: "PX" },
  { id: "oven", title_th: "<p>ตู้อบ 🐧</p>", title_en: "Oven" },
];
// Ten lines: longer than the eight a spec card shows before "ดูเพิ่ม".
const LONG = [
  "Capacity: 5 kN",
  "Accuracy: ±0.5%",
  "Speed: 0.001 – 500 mm/min",
  "Power: 220V",
  "Weight: 120 kg",
  "Stroke: 1000 mm",
  "Width: 400 mm",
  "Display: 7 inch",
  "Interface: USB",
  "Warranty: 1 year",
].join("\n");

function specsFixture() {
  return [
    { id: "s50", productId: "utm", name: "สเปค 50kN", detail: "Capacity: 50 kN", createdAt: "2025-01-01" },
    { id: "spx", productId: "px", name: "ชั่งได้ 3 กก.", detail: "Capacity 3000 g", createdAt: "2025-01-02" },
    { id: "s5", productId: "utm", name: "สเปค 5kN", detail: LONG, createdAt: "2025-01-03" },
    { id: "sgone", productId: "gone", name: "สเปคเก่า", detail: "เลิกขาย", createdAt: "2025-01-04" },
  ];
}

type Handler = (url: string, init?: RequestInit) => unknown;
let specs = specsFixture();
let products: unknown = PRODUCTS;
let override: Handler | null = null;
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

function installFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const custom = override?.(url, init);
    if (custom !== undefined) return custom;
    if (url === "/api/product-specs" && (!init?.method || init.method === "GET")) return json({ data: specs });
    if (url === "/api/products") return json(products);
    return json({ success: true });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

// The left list: one button per product.
const entryEls = () => screen.getAllByTestId("product-entry");
const entryNameOf = (el: HTMLElement) => within(el).getByTestId("product-entry-name").textContent;
const productList = () => entryEls().map(entryNameOf);
const entry = (name: string) => {
  const el = entryEls().find((e) => entryNameOf(e) === name);
  if (!el) throw new Error(`no entry named ${name} in ${JSON.stringify(productList())}`);
  return el;
};
const badgeOf = (name: string) => within(entry(name)).getByTestId("product-entry-count").textContent;
// The right card: the selected product's specs.
const specsCard = () => screen.getByTestId("specs-card");
const specCards = () => screen.queryAllByTestId("spec-card");
const specTitles = () => specCards().map((c) => within(c).getByRole("heading", { level: 3 }).textContent);
const specCard = (name: string) => screen.getByRole("article", { name: `แก้ไขสเปค ${name}` });
const selectedTitle = () => within(specsCard()).getByRole("heading", { level: 2 }).textContent;
const searchBox = () => screen.getByRole("textbox", { name: "ค้นหาสเปค" }) as HTMLInputElement;
const search = (value: string) => fireEvent.change(searchBox(), { target: { value } });
const statValue = (id: string) => within(screen.getByTestId(id)).getByTestId("stat-value").textContent;
const tokens = (el: Element) => el.className.split(/\s+/);
const dialog = () => screen.getByRole("dialog");
const nameBox = () => screen.getByLabelText(/หัวข้อสเปค/) as HTMLInputElement;
const detailBox = () => screen.getByLabelText(/รายละเอียด/) as HTMLTextAreaElement;

/** The page is up: the list of products is on screen (px is selected). */
async function loaded() {
  await screen.findAllByTestId("product-entry");
}
/** Up, and the utm product — the one with two specs — selected. */
async function showUtm() {
  await loaded();
  fireEvent.click(entry(UTM_NAME));
  await screen.findByText("สเปค 5kN");
}

beforeEach(() => {
  specs = specsFixture();
  products = PRODUCTS;
  override = null;
  installFetch();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("/product-specs — the stat tiles", () => {
  it("count the specs, the products with a spec and the products without", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    // sgone's product is not in the product list: its spec counts only in the first tile.
    expect(statValue("stat-specs")).toBe("4");
    expect(screen.getByTestId("stat-specs")).toHaveTextContent("สเปคทั้งหมด");
    expect(statValue("stat-with")).toBe("2 / 3");
    expect(screen.getByTestId("stat-with")).toHaveTextContent("สินค้าที่มีสเปค");
    expect(statValue("stat-without")).toBe("1");
    expect(screen.getByTestId("stat-without")).toHaveTextContent("สินค้าที่ยังไม่มีสเปค");
  });

  it("do not follow the search", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    search("px-3000");
    expect(productList()).toEqual([PX_NAME]);
    expect(statValue("stat-specs")).toBe("4");
    expect(statValue("stat-without")).toBe("1");
  });

  it("the last tile is a button: it opens the 'ยังไม่มีสเปค' tab and selects the first product there", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    const tile = screen.getByRole("button", { name: /สินค้าที่ยังไม่มีสเปค/ });
    expect(tile).toBe(screen.getByTestId("stat-without"));
    fireEvent.click(tile);
    expect(screen.getByRole("tab", { name: /ยังไม่มีสเปค/ })).toHaveAttribute("aria-selected", "true");
    expect(productList()).toEqual([OVEN_NAME]);
    expect(entry(OVEN_NAME)).toHaveAttribute("aria-current", "true");
    expect(selectedTitle()).toBe(OVEN_NAME);
  });

  it("the last tile also clears the search, which its number does not follow", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    search("px-3000");
    fireEvent.click(screen.getByTestId("stat-without"));
    expect(searchBox().value).toBe("");
    expect(productList()).toEqual([OVEN_NAME]);
  });

  it("sit in one row of three at every width, and are compact below sm", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    const grid = tokens(screen.getByTestId("stat-tiles"));
    expect(grid).toEqual(expect.arrayContaining(["grid", "grid-cols-3", "gap-3", "sm:gap-4"]));
    expect(grid).not.toContain("grid-cols-1");
    for (const id of ["stat-specs", "stat-with", "stat-without"]) {
      const tile = screen.getByTestId(id);
      expect(tokens(tile)).toEqual(expect.arrayContaining(["p-3", "sm:p-4", "rounded-2xl"]));
      // The icon square is for sm and up; the number and the label are smaller on a phone.
      expect(tokens(within(tile).getByTestId("stat-icon"))).toEqual(expect.arrayContaining(["hidden", "sm:inline-flex", "bg-orange-100"]));
      expect(tokens(within(tile).getByTestId("stat-value"))).toEqual(expect.arrayContaining(["text-2xl", "sm:text-3xl", "font-bold", "tabular-nums"]));
      const label = within(tile).getByTestId("stat-label");
      expect(tokens(label)).toEqual(expect.arrayContaining(["text-xs", "sm:text-sm"]));
      // A label may wrap onto two lines.
      expect(tokens(label)).not.toContain("truncate");
      expect(tokens(label)).not.toContain("whitespace-nowrap");
    }
  });

  it("the one tile left when the product names failed is not squeezed into a third of the row", async () => {
    override = (url) => (url === "/api/products" ? json({ error: "x" }, 500) : undefined);
    render(<ProductSpecsPage />);
    await loaded();
    expect(screen.queryByTestId("stat-with")).not.toBeInTheDocument();
    const grid = tokens(screen.getByTestId("stat-tiles"));
    expect(grid).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "sm:grid-cols-3"]));
    expect(grid).not.toContain("grid-cols-3");
  });

  it("the first two tiles are not buttons", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    expect(screen.getByTestId("stat-specs").tagName).not.toBe("BUTTON");
    expect(screen.getByTestId("stat-with").tagName).not.toBe("BUTTON");
  });
});

describe("/product-specs — the product list", () => {
  it("lists products A→Z, a product that is gone last, each with its number of specs", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    // The list opens on มีสเปค: oven, with no spec, is not in it yet.
    expect(productList()).toEqual([PX_NAME, UTM_NAME, UNKNOWN_NAME]);
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    expect(productList()).toEqual([PX_NAME, UTM_NAME, OVEN_NAME, UNKNOWN_NAME]);
    expect(badgeOf(PX_NAME)).toBe("1");
    expect(badgeOf(UTM_NAME)).toBe("2");
    expect(badgeOf(OVEN_NAME)).toBe("ยังไม่มี");
    expect(badgeOf(UNKNOWN_NAME)).toBe("1");
    expect(screen.getByRole("list", { name: "รายชื่อสินค้า" })).toBeInTheDocument();
    // The full product name — it used to be cut at 200px.
    expect(screen.queryByText(/Univ\.\.\./)).not.toBeInTheDocument();
  });

  it("tabs count the list: ทั้งหมด 4, มีสเปค 3, ยังไม่มีสเปค 1", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    expect(screen.getByRole("tablist")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "ทั้งหมด 4" })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tab", { name: "มีสเปค 3" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "ยังไม่มีสเปค 1" })).toHaveAttribute("aria-selected", "false");
  });

  it("selects the first product that has specs, and shows only its specs", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    expect(entry(PX_NAME)).toHaveAttribute("aria-current", "true");
    expect(selectedTitle()).toBe(PX_NAME);
    expect(specTitles()).toEqual(["ชั่งได้ 3 กก."]);
    expect(within(specsCard()).getByText("1 สเปค")).toBeInTheDocument();

    fireEvent.click(entry(UTM_NAME));
    expect(entry(UTM_NAME)).toHaveAttribute("aria-current", "true");
    expect(entry(PX_NAME)).not.toHaveAttribute("aria-current");
    expect(selectedTitle()).toBe(UTM_NAME);
    expect(specTitles()).toEqual(["สเปค 5kN", "สเปค 50kN"]);
    expect(within(specsCard()).getByText("2 สเปค")).toBeInTheDocument();
  });

  it("with no product with a spec, selects the first product", async () => {
    specs = [];
    render(<ProductSpecsPage />);
    await loaded();
    expect(selectedTitle()).toBe(PX_NAME);
    expect(within(specsCard()).getByText("สินค้านี้ยังไม่มีสเปค")).toBeInTheDocument();
  });

  it("a product that is gone shows its specs, with a note, and has no add button", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(entry(UNKNOWN_NAME));
    expect(selectedTitle()).toBe(UNKNOWN_NAME);
    expect(within(specsCard()).getByText("สินค้านี้ถูกลบหรือโหลดชื่อไม่สำเร็จ")).toBeInTheDocument();
    expect(specTitles()).toEqual(["สเปคเก่า"]);
    expect(within(specsCard()).queryByRole("button", { name: /เพิ่มสเปค/ })).not.toBeInTheDocument();
    // …and its specs can still be edited.
    fireEvent.click(within(specCard("สเปคเก่า")).getByRole("button", { name: "แก้ไข สเปคเก่า" }));
    expect(nameBox().value).toBe("สเปคเก่า");
  });

  it("two products that are gone are two entries, each with its own specs", async () => {
    specs = [
      ...specsFixture(),
      { id: "sgone2", productId: "gone2", name: "อีกอัน", detail: "x", createdAt: "2025-01-05" },
    ];
    render(<ProductSpecsPage />);
    await loaded();
    expect(productList()).toEqual([PX_NAME, UTM_NAME, UNKNOWN_NAME, UNKNOWN_NAME]);
    fireEvent.click(entryEls()[3]);
    expect(specTitles()).toEqual(["อีกอัน"]);
    fireEvent.click(entryEls()[2]);
    expect(specTitles()).toEqual(["สเปคเก่า"]);
  });

  it("the card of a product that is gone, once its last spec is deleted, hands the selection to the first product", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(entry(UNKNOWN_NAME));
    specs = specs.filter((s) => s.id !== "sgone");
    fireEvent.click(screen.getByRole("button", { name: "ลบ สเปคเก่า" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(productList()).not.toContain(UNKNOWN_NAME));
    expect(selectedTitle()).toBe(PX_NAME);
    expect(entry(PX_NAME)).toHaveAttribute("aria-current", "true");
  });

  it("the list scrolls inside its card, which stays in view beside the specs on a wide screen", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    expect(screen.getByTestId("products-card").className).toContain("lg:sticky");
    expect(screen.getByRole("list", { name: "รายชื่อสินค้า" }).className).toContain("overflow-y-auto");
  });
});

describe("/product-specs — the specs of a product", () => {
  it("shows a product's specs in order: 5kN before 50kN", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    expect(specTitles()).toEqual(["สเปค 5kN", "สเปค 50kN"]);
  });

  it("cuts a long detail at eight lines with ดูเพิ่ม / ย่อ, without opening the spec", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    const longCard = specCard("สเปค 5kN");
    const detail = within(longCard).getByTestId("spec-detail");
    expect(detail.className).toContain("line-clamp-8");
    const more = within(longCard).getByRole("button", { name: "ดูเพิ่ม" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(detail.className).not.toContain("line-clamp-8");
    expect(within(longCard).getByRole("button", { name: "ย่อ" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(within(longCard).getByRole("button", { name: "ย่อ" }));
    expect(detail.className).toContain("line-clamp-8");

    // A short one is shown whole, with no button.
    const shortCard = specCard("สเปค 50kN");
    expect(within(shortCard).getByTestId("spec-detail").className).not.toContain("line-clamp");
    expect(within(shortCard).queryByRole("button", { name: "ดูเพิ่ม" })).not.toBeInTheDocument();
  });

  it("shows eight lines whole — only a ninth is cut", async () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n");
    specs = [
      { id: "e8", productId: "px", name: "แปดบรรทัด", detail: lines(8), createdAt: "2025-02-01" },
      { id: "e9", productId: "px", name: "เก้าบรรทัด", detail: lines(9), createdAt: "2025-02-02" },
    ];
    render(<ProductSpecsPage />);
    await loaded();
    expect(within(specCard("แปดบรรทัด")).getByTestId("spec-detail").className).not.toContain("line-clamp");
    expect(within(specCard("เก้าบรรทัด")).getByTestId("spec-detail").className).toContain("line-clamp-8");
  });

  it("keeps the line breaks of a detail", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    const detail = within(specCard("สเปค 5kN")).getByTestId("spec-detail");
    expect(detail.className).toContain("whitespace-pre-line");
    expect(detail.textContent).toBe(LONG);
  });

  it("a product with no spec has an empty state whose add button opens the editor for that product", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    fireEvent.click(entry(OVEN_NAME));
    expect(selectedTitle()).toBe(OVEN_NAME);
    expect(specCards()).toHaveLength(0);
    expect(within(specsCard()).getByText("สินค้านี้ยังไม่มีสเปค")).toBeInTheDocument();
    expect(within(specsCard()).getByText("สเปคที่เพิ่มจะเลือกเติมได้ในใบเสนอราคาของสินค้านี้")).toBeInTheDocument();
    fireEvent.click(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปคแรกให้สินค้านี้" }));
    expect(within(dialog()).getByRole("heading", { name: "เพิ่มสเปคใหม่" })).toBeInTheDocument();
    // The product is in the picker (it is also on the preview's paper, so not a bare getByText).
    expect(within(dialog()).getByRole("button", { name: new RegExp(OVEN_NAME) })).toBeInTheDocument();
  });

  it("the right card's + เพิ่มสเปค starts a new spec for the product that is selected", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปค" }));
    expect(within(dialog()).getByRole("heading", { name: "เพิ่มสเปคใหม่" })).toBeInTheDocument();
    expect(within(dialog()).getByRole("button", { name: new RegExp(UTM_NAME) })).toBeInTheDocument();
    expect(nameBox().value).toBe("");
  });

  it("the tiles have no add button — only the right card does", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    expect(screen.getAllByRole("button", { name: "+ เพิ่มสเปค" })).toHaveLength(1);
    expect(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปค" })).toBeInTheDocument();
  });

  it("says there is nothing yet, with an add button, when there are no specs and no products", async () => {
    specs = [];
    products = [];
    render(<ProductSpecsPage />);
    expect(await within(await screen.findByTestId("specs-card")).findByText("ยังไม่มีสเปค")).toBeInTheDocument();
    expect(screen.queryAllByTestId("product-entry")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มสเปคแรก" }));
    expect(within(dialog()).getByRole("heading", { name: "เพิ่มสเปคใหม่" })).toBeInTheDocument();
  });
});

describe("/product-specs — search and tabs", () => {
  it("a product's name finds the product, with every one of its specs", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    search("  px-3000 ");
    expect(productList()).toEqual([PX_NAME]);
    expect(selectedTitle()).toBe(PX_NAME);
    expect(specTitles()).toEqual(["ชั่งได้ 3 กก."]);
    expect(within(specsCard()).queryByText(/แสดง .* จาก/)).not.toBeInTheDocument();

    search("แรงดึง");
    expect(productList()).toEqual([UTM_NAME]);
    expect(specTitles()).toEqual(["สเปค 5kN", "สเปค 50kN"]);
    expect(within(specsCard()).queryByText(/แสดง .* จาก/)).not.toBeInTheDocument();
    expect(badgeOf(UTM_NAME)).toBe("2");
  });

  it("a heading or a detail finds the product, and only the specs that match are shown", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    search("±0.5");
    expect(productList()).toEqual([UTM_NAME]);
    expect(selectedTitle()).toBe(UTM_NAME);
    expect(specTitles()).toEqual(["สเปค 5kN"]);
    expect(within(specsCard()).getByText("แสดง 1 จาก 2 สเปคที่ตรงกับคำค้น")).toBeInTheDocument();
    // The product's own number is what it holds, and the badge what the search found in it.
    expect(within(specsCard()).getByText("2 สเปค")).toBeInTheDocument();
    expect(badgeOf(UTM_NAME)).toBe("1");

    // "ล้างคำค้น" in the line empties the box and shows both specs again.
    fireEvent.click(within(specsCard()).getByRole("button", { name: "ล้างคำค้น" }));
    expect(searchBox().value).toBe("");
    expect(specTitles()).toEqual(["สเปค 5kN", "สเปค 50kN"]);
    expect(within(specsCard()).queryByText(/แสดง .* จาก/)).not.toBeInTheDocument();
  });

  it("highlights what matched, in the heading and in the detail — as text, never as markup", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    search("5kn");
    const card = specCard("สเปค 5kN");
    expect(Array.from(card.querySelectorAll("mark")).map((m) => m.textContent)).toEqual(["5kN"]);
    expect(card.querySelector("mark")!.className).toContain("bg-yellow-100");
    expect(specTitles()).toEqual(["สเปค 5kN"]);

    search("220V");
    expect(Array.from(specCard("สเปค 5kN").querySelectorAll("mark")).map((m) => m.textContent)).toEqual(["220V"]);
    // The detail, whole, is still all there around the mark.
    expect(within(specCard("สเปค 5kN")).getByTestId("spec-detail").textContent).toBe(LONG);
  });

  it("a detail that looks like HTML is shown as the text it is", async () => {
    specs = [{ id: "sh", productId: "px", name: "ตัวอย่าง", detail: "<b>bold</b> text", createdAt: "2025-02-01" }];
    render(<ProductSpecsPage />);
    await loaded();
    search("<b>");
    const detail = within(specCard("ตัวอย่าง")).getByTestId("spec-detail");
    expect(detail.textContent).toBe("<b>bold</b> text");
    expect(detail.querySelector("b")).toBeNull();
    expect(Array.from(detail.querySelectorAll("mark")).map((m) => m.textContent)).toEqual(["<b>"]);
  });

  it("when only the name matches, every spec is shown and none is marked", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    search("utm");
    expect(specTitles()).toEqual(["สเปค 5kN", "สเปค 50kN"]);
    expect(specsCard().querySelectorAll("mark")).toHaveLength(0);
  });

  it("a search that finds nothing says so, and ล้างคำค้น brings everything back", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    search("ไม่มีคำนี้");
    expect(screen.queryAllByTestId("product-entry")).toHaveLength(0);
    expect(within(specsCard()).getByText("ไม่พบสินค้าที่ตรงกับคำค้น")).toBeInTheDocument();
    expect(within(specsCard()).queryByText("ยังไม่มีสเปค")).not.toBeInTheDocument();
    fireEvent.click(within(specsCard()).getByRole("button", { name: "ล้างคำค้น" }));
    expect(productList()).toEqual([PX_NAME, UTM_NAME, OVEN_NAME, UNKNOWN_NAME]);
    expect(searchBox().value).toBe("");
    expect(selectedTitle()).toBe(PX_NAME);
  });

  it("the tab counts follow the search", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    search("ตู้อบ");
    expect(screen.getByRole("tab", { name: "ทั้งหมด 1" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "มีสเปค 0" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "ยังไม่มีสเปค 1" })).toBeInTheDocument();
    search("px");
    expect(screen.getByRole("tab", { name: "ทั้งหมด 1" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "มีสเปค 1" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "ยังไม่มีสเปค 0" })).toBeInTheDocument();
  });

  it("the มีสเปค and ยังไม่มีสเปค tabs filter the list", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(screen.getByRole("tab", { name: "มีสเปค 3" }));
    expect(screen.getByRole("tab", { name: "มีสเปค 3" })).toHaveAttribute("aria-selected", "true");
    expect(productList()).toEqual([PX_NAME, UTM_NAME, UNKNOWN_NAME]);
    fireEvent.click(screen.getByRole("tab", { name: "ยังไม่มีสเปค 1" }));
    expect(productList()).toEqual([OVEN_NAME]);
    expect(selectedTitle()).toBe(OVEN_NAME);
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    expect(productList()).toEqual([PX_NAME, UTM_NAME, OVEN_NAME, UNKNOWN_NAME]);
  });

  it("an empty tab says so, and ดูทุกสินค้า goes back to all of them", async () => {
    specs = specsFixture();
    products = PRODUCTS.filter((p) => p.id !== "oven");
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(screen.getByRole("tab", { name: "ยังไม่มีสเปค 0" }));
    expect(screen.queryAllByTestId("product-entry")).toHaveLength(0);
    expect(within(specsCard()).getByText("ไม่มีสินค้าในหมวดนี้")).toBeInTheDocument();
    fireEvent.click(within(specsCard()).getByRole("button", { name: "ดูทุกสินค้า" }));
    expect(screen.getByRole("tab", { name: /ทั้งหมด/ })).toHaveAttribute("aria-selected", "true");
    expect(productList()).toEqual([PX_NAME, UTM_NAME, UNKNOWN_NAME]);
  });

  it("when a search hides the selected product, the first one left is selected", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    expect(selectedTitle()).toBe(PX_NAME);
    search("5kn");
    expect(selectedTitle()).toBe(UTM_NAME);
    expect(entry(UTM_NAME)).toHaveAttribute("aria-current", "true");
    // Clearing does not jump back: the selection is a product that is still in the list.
    search("");
    expect(selectedTitle()).toBe(UTM_NAME);
  });

  it("a search keeps the selected product while it still matches", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(entry(UTM_NAME));
    search("สเปค");
    expect(productList()).toEqual([UTM_NAME, UNKNOWN_NAME]);
    expect(selectedTitle()).toBe(UTM_NAME);
  });

  it("a product found by its name with no spec shows the empty state, not a filtered line", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    // oven has no spec: it is in the list only under ทั้งหมด or ยังไม่มีสเปค.
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    search("ตู้อบ");
    expect(productList()).toEqual([OVEN_NAME]);
    expect(within(specsCard()).getByText("สินค้านี้ยังไม่มีสเปค")).toBeInTheDocument();
    expect(within(specsCard()).queryByText(/แสดง .* จาก/)).not.toBeInTheDocument();
  });
});

describe("/product-specs — choosing a product on a narrow screen", () => {
  const scrolled: Element[] = [];
  const setViewport = (wide: boolean) => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: wide && query === "(min-width: 1024px)",
      media: query,
    })) as unknown as typeof window.matchMedia;
  };
  beforeEach(() => {
    scrolled.length = 0;
    // jsdom has no scrollIntoView and no matchMedia: record which element asked.
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
  });
  afterEach(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  });

  it("brings the specs card into view", async () => {
    setViewport(false);
    render(<ProductSpecsPage />);
    await loaded();
    expect(scrolled).toHaveLength(0); // the first selection, made by the page, moves nothing
    fireEvent.click(entry(UTM_NAME));
    expect(scrolled).toEqual([specsCard()]);
    // The product that is already selected too: a second tap still brings the specs up.
    fireEvent.click(entry(UTM_NAME));
    expect(scrolled).toHaveLength(2);
  });

  it("does not move on a wide screen, where both cards are in view", async () => {
    setViewport(true);
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(entry(UTM_NAME));
    expect(selectedTitle()).toBe(UTM_NAME);
    expect(scrolled).toHaveLength(0);
  });

  it("does not move when a search or a tab changes the selection", async () => {
    setViewport(false);
    render(<ProductSpecsPage />);
    await loaded();
    search("5kn");
    fireEvent.click(screen.getByRole("tab", { name: /ยังไม่มีสเปค/ }));
    expect(scrolled).toHaveLength(0);
  });

  it("still works where the browser has no scrollIntoView", async () => {
    setViewport(false);
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(entry(UTM_NAME));
    expect(selectedTitle()).toBe(UTM_NAME);
  });
});

describe("/product-specs — what is shown after a save", () => {
  /** The API's answer to a POST / PUT: the stored spec, as the real one sends it. */
  const stores = (id: string) => (url: string, init?: RequestInit) => {
    if (init?.method !== "POST" && init?.method !== "PUT") return undefined;
    const body = JSON.parse(String(init.body));
    const stored = { id, createdAt: "2026-01-01", ...body };
    specs = init.method === "POST" ? [...specs, stored] : specs.map((s) => (s.id === url.split("/").pop() ? { ...s, ...body } : s));
    return json({ data: stored }, init.method === "POST" ? 201 : 200);
  };
  const tabSelected = (name: string | RegExp) => screen.getByRole("tab", { name }).getAttribute("aria-selected");

  it("a first spec for a product, added from the ยังไม่มีสเปค tab, keeps that product selected — the tab goes to ทั้งหมด", async () => {
    const fetchMock = installFetch();
    override = stores("snew");
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(screen.getByRole("tab", { name: "ยังไม่มีสเปค 1" }));
    expect(selectedTitle()).toBe(OVEN_NAME);
    fireEvent.click(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปคแรกให้สินค้านี้" }));
    fireEvent.change(nameBox(), { target: { value: "100 ลิตร" } });
    fireEvent.change(detailBox(), { target: { value: "Temperature 250 °C" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(tabSelected(/^ทั้งหมด/)).toBe("true");
    expect(entry(OVEN_NAME)).toHaveAttribute("aria-current", "true");
    expect(selectedTitle()).toBe(OVEN_NAME);
    expect(specTitles()).toEqual(["100 ลิตร"]);

    // The reload that follows keeps it so.
    await waitFor(() => expect(fetchMock.mock.calls.filter(([u, i]) => u === "/api/product-specs" && !i?.method)).toHaveLength(2));
    expect(selectedTitle()).toBe(OVEN_NAME);
    expect(specTitles()).toEqual(["100 ลิตร"]);
    expect(tabSelected(/^ทั้งหมด/)).toBe("true");
  });

  it("an edit that moves a spec to another product selects that product", async () => {
    override = stores("s50");
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: new RegExp(UTM_NAME) }));
    fireEvent.click(await screen.findByRole("button", { name: PX_NAME }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(selectedTitle()).toBe(PX_NAME);
    expect(entry(PX_NAME)).toHaveAttribute("aria-current", "true");
    expect(specTitles()).toEqual(["ชั่งได้ 3 กก.", "สเปค 50kN"]);
    expect(tabSelected(/^มีสเปค/)).toBe("true");
  });

  it("…also when the answer carries no data: the product of the form is the one selected", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    // The server moved it; the PUT's answer says only that it worked.
    specs = specs.map((s) => (s.id === "s50" ? { ...s, productId: "px" } : s));
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: new RegExp(UTM_NAME) }));
    fireEvent.click(await screen.findByRole("button", { name: PX_NAME }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(selectedTitle()).toBe(PX_NAME);
    await waitFor(() => expect(specTitles()).toEqual(["ชั่งได้ 3 กก.", "สเปค 50kN"]));
  });

  it("a new spec added for another product from the form's picker selects that product", async () => {
    override = stores("snew");
    render(<ProductSpecsPage />);
    await loaded(); // px is selected, under มีสเปค
    fireEvent.click(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปค" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: new RegExp(PX_NAME) }));
    fireEvent.click(await screen.findByRole("button", { name: OVEN_NAME }));
    fireEvent.change(nameBox(), { target: { value: "100 ลิตร" } });
    fireEvent.change(detailBox(), { target: { value: "Temperature 250 °C" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(selectedTitle()).toBe(OVEN_NAME);
    expect(specTitles()).toEqual(["100 ลิตร"]);
    // oven now has a spec, so it is in the list this tab shows: the tab stays.
    expect(tabSelected("มีสเปค 4")).toBe("true");
  });

  it("a save inside the product that is selected changes neither the selection nor the tab", async () => {
    override = stores("s50");
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.change(nameBox(), { target: { value: "สเปค 50kN ใหม่" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(selectedTitle()).toBe(UTM_NAME);
    expect(tabSelected(/^ทั้งหมด/)).toBe("true");
  });
});

describe("/product-specs — the selected product stays in sight in the list", () => {
  // jsdom lays nothing out, so the list's measures are stubbed: each entry is
  // 40 high, at its place in the list, and the list shows 80 (two entries).
  const ROW = 40;
  const VIEW = 80;
  const proto = { offsetTop: HTMLElement.prototype, offsetHeight: HTMLElement.prototype, clientHeight: Element.prototype, scrollTop: Element.prototype };
  const saved: Partial<Record<keyof typeof proto, PropertyDescriptor | undefined>> = {};
  const scrollTops = new WeakMap<Element, number>();
  const isEntry = (el: Element) => el.getAttribute("data-testid") === "product-entry";
  let scrollIntoView: ReturnType<typeof vi.fn>;
  let scrollTo: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    for (const key of Object.keys(proto) as (keyof typeof proto)[]) saved[key] = Object.getOwnPropertyDescriptor(proto[key], key);
    Object.defineProperty(HTMLElement.prototype, "offsetTop", {
      configurable: true,
      get(this: HTMLElement) {
        const li = this.closest("li");
        return isEntry(this) && li?.parentElement ? Array.prototype.indexOf.call(li.parentElement.children, li) * ROW : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get(this: HTMLElement) { return isEntry(this) ? ROW : 0; },
    });
    Object.defineProperty(Element.prototype, "clientHeight", {
      configurable: true,
      get(this: Element) { return this.getAttribute("aria-label") === "รายชื่อสินค้า" ? VIEW : 0; },
    });
    Object.defineProperty(Element.prototype, "scrollTop", {
      configurable: true,
      get(this: Element) { return scrollTops.get(this) ?? 0; },
      set(this: Element, value: number) { scrollTops.set(this, value); },
    });
    // Neither the page nor an element may be scrolled for this: only the list's own scrollTop.
    scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView as unknown as typeof Element.prototype.scrollIntoView;
    scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {}) as unknown as ReturnType<typeof vi.fn>;
  });
  afterEach(() => {
    for (const key of Object.keys(proto) as (keyof typeof proto)[]) {
      if (saved[key]) Object.defineProperty(proto[key], key, saved[key]!);
      else delete (proto[key] as unknown as Record<string, unknown>)[key];
    }
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    scrollTo.mockRestore();
  });

  const list = () => screen.getByRole("list", { name: "รายชื่อสินค้า" });

  it("scrolls the list, and only the list, just enough to show the product that was chosen", async () => {
    render(<ProductSpecsPage />);
    await loaded(); // px, utm, gone — each 40 high, two in view
    expect(list().scrollTop).toBe(0);
    fireEvent.click(entry(UNKNOWN_NAME)); // third: 80–120 is below the 0–80 in view
    expect(list().scrollTop).toBe(40);
    fireEvent.click(entry(UTM_NAME)); // 40–80 is inside 40–120: no move
    expect(list().scrollTop).toBe(40);
    fireEvent.click(entry(PX_NAME)); // 0–40 is above 40–120
    expect(list().scrollTop).toBe(0);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("follows the selection when a tab moves it down the list", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(entry(UNKNOWN_NAME));
    expect(list().scrollTop).toBe(40);
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" })); // oven comes in above it: 120–160
    expect(selectedTitle()).toBe(UNKNOWN_NAME);
    expect(list().scrollTop).toBe(80);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("follows the selection when a search moves it up the list", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(entry(UNKNOWN_NAME));
    expect(list().scrollTop).toBe(40);
    search("เก่า"); // only that one is left, at the top
    expect(productList()).toEqual([UNKNOWN_NAME]);
    expect(list().scrollTop).toBe(0);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("shows the product the page itself selects after a save", async () => {
    specs = specsFixture();
    override = (url, init) => {
      if (init?.method !== "POST") return undefined;
      const stored = { id: "snew", createdAt: "2026-01-01", ...JSON.parse(String(init.body)) };
      specs = [...specs, stored];
      return json({ data: stored }, 201);
    };
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(screen.getByRole("tab", { name: "ยังไม่มีสเปค 1" }));
    fireEvent.click(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปคแรกให้สินค้านี้" }));
    fireEvent.change(nameBox(), { target: { value: "100 ลิตร" } });
    fireEvent.change(detailBox(), { target: { value: "Temperature 250 °C" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // Under ทั้งหมด oven is the third entry: 80–120, below what is in view.
    expect(selectedTitle()).toBe(OVEN_NAME);
    // The page scrolls the list in an effect, just after the commit that closes the dialog.
    await waitFor(() => expect(list().scrollTop).toBe(40));
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("does nothing where nothing is laid out (every measure 0)", async () => {
    // As in jsdom itself: no offsets, no height.
    Object.defineProperty(HTMLElement.prototype, "offsetTop", { configurable: true, get: () => 0 });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 0 });
    Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => 0 });
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(entry(UNKNOWN_NAME));
    expect(list().scrollTop).toBe(0);
  });
});

describe("/product-specs — the tab the list opens on", () => {
  it("opens on มีสเปค when a product has a spec: the others wait under the other tabs", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    expect(screen.getByRole("tab", { name: "มีสเปค 3" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "ทั้งหมด 4" })).toHaveAttribute("aria-selected", "false");
    expect(productList()).not.toContain(OVEN_NAME);
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    expect(productList()).toContain(OVEN_NAME);
    fireEvent.click(screen.getByRole("tab", { name: "ยังไม่มีสเปค 1" }));
    expect(productList()).toEqual([OVEN_NAME]);
  });

  it("a spec of a product that is gone is enough: it still opens on มีสเปค", async () => {
    specs = specsFixture().filter((s) => s.id === "sgone");
    render(<ProductSpecsPage />);
    await loaded();
    expect(screen.getByRole("tab", { name: "มีสเปค 1" })).toHaveAttribute("aria-selected", "true");
    expect(productList()).toEqual([UNKNOWN_NAME]);
  });

  it("opens on ทั้งหมด when there is no spec at all, so there are products to start from", async () => {
    specs = [];
    render(<ProductSpecsPage />);
    await loaded();
    expect(screen.getByRole("tab", { name: "ทั้งหมด 3" })).toHaveAttribute("aria-selected", "true");
    expect(productList()).toEqual([PX_NAME, UTM_NAME, OVEN_NAME]);
  });

  it("with no spec and no product, it is ทั้งหมด and the empty state is 'ยังไม่มีสเปค' with 'add the first'", async () => {
    specs = [];
    products = [];
    render(<ProductSpecsPage />);
    expect(await within(await screen.findByTestId("specs-card")).findByText("ยังไม่มีสเปค")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "ทั้งหมด 0" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("ไม่มีสินค้าในหมวดนี้")).not.toBeInTheDocument();
    expect(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปคแรก" })).toBeInTheDocument();
  });

  it("follows the data until the owner chooses: the last spec deleted, it becomes ทั้งหมด", async () => {
    specs = specsFixture().filter((s) => s.id === "spx");
    render(<ProductSpecsPage />);
    await loaded();
    expect(productList()).toEqual([PX_NAME]);
    specs = [];
    fireEvent.click(screen.getByRole("button", { name: "ลบ ชั่งได้ 3 กก." }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(specCards()).toHaveLength(0));
    expect(screen.getByRole("tab", { name: "ทั้งหมด 3" })).toHaveAttribute("aria-selected", "true");
    expect(productList()).toEqual([PX_NAME, UTM_NAME, OVEN_NAME]);
  });

  it("what the owner chose stays chosen, through a search and clearing it", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    search("px");
    search("");
    expect(screen.getByRole("tab", { name: "ทั้งหมด 4" })).toHaveAttribute("aria-selected", "true");
    expect(productList()).toEqual([PX_NAME, UTM_NAME, OVEN_NAME, UNKNOWN_NAME]);
  });

  it("the tile and the clear buttons set a tab explicitly: ยังไม่มีสเปค and ทั้งหมด", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(screen.getByTestId("stat-without"));
    expect(screen.getByRole("tab", { name: "ยังไม่มีสเปค 1" })).toHaveAttribute("aria-selected", "true");
    search("ไม่มีคำนี้");
    fireEvent.click(within(specsCard()).getByRole("button", { name: "ล้างคำค้น" }));
    expect(screen.getByRole("tab", { name: "ทั้งหมด 4" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("/product-specs — loading", () => {
  it("shows grey placeholders in both cards while it loads", async () => {
    override = () => new Promise(() => {});
    render(<ProductSpecsPage />);
    expect(await screen.findByTestId("list-skeleton")).toBeInTheDocument();
    expect(screen.getByTestId("specs-skeleton")).toBeInTheDocument();
    expect(screen.queryAllByTestId("product-entry")).toHaveLength(0);
    expect(within(screen.getByTestId("specs-card")).queryByText("ยังไม่มีสเปค")).not.toBeInTheDocument();
  });

  it("says the load failed — not 'no specs' — and retries", async () => {
    let fail = true;
    override = (url) => (url === "/api/product-specs" && fail ? json({ error: "x" }, 500) : undefined);
    render(<ProductSpecsPage />);
    expect(await screen.findByText("โหลดสเปคไม่สำเร็จ")).toBeInTheDocument();
    expect(screen.queryByText("ยังไม่มีสเปค")).not.toBeInTheDocument();
    // The error block takes the place of the two cards — and of the tiles.
    expect(screen.queryByTestId("specs-card")).not.toBeInTheDocument();
    expect(screen.queryByTestId("stat-specs")).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    await loaded();
    expect(screen.queryByText("โหลดสเปคไม่สำเร็จ")).not.toBeInTheDocument();
  });

  it("still loads the products when the specs fail, so a new spec can be added", async () => {
    override = (url) => (url === "/api/product-specs" ? json({ error: "x" }, 500) : undefined);
    render(<ProductSpecsPage />);
    await screen.findByText("โหลดสเปคไม่สำเร็จ");
    fireEvent.click(screen.getByRole("button", { name: "+ เพิ่มสเปค" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: /เลือกสินค้า/ }));
    expect(await screen.findByRole("button", { name: PX_NAME })).toBeInTheDocument();
  });

  it("applies only the latest load — an older one answering late cannot undo a delete", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    let releaseOld: () => void = () => {};
    let gets = 0;
    override = (url, init) => {
      if (url !== "/api/product-specs" || init?.method) return undefined;
      gets++;
      // The save's reload answers last, with the list from before the delete.
      if (gets === 1) {
        const before = specsFixture();
        return new Promise((r) => { releaseOld = () => r(json({ data: before })); });
      }
      return undefined;
    };
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 5kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(gets).toBe(1));

    specs = specs.filter((x) => x.id !== "s50");
    fireEvent.click(screen.getByRole("button", { name: "ลบ สเปค 50kN" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(screen.queryByText("สเปค 50kN")).not.toBeInTheDocument());

    await act(async () => { releaseOld(); });
    expect(screen.queryByText("สเปค 50kN")).not.toBeInTheDocument();
  });

  it("a network error is a failed load too", async () => {
    override = (url) => (url === "/api/product-specs" ? Promise.reject(new TypeError("offline")) : undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<ProductSpecsPage />);
    expect(await screen.findByText("โหลดสเปคไม่สำเร็จ")).toBeInTheDocument();
  });

  it("says when the product names failed, and still shows the specs under products that are 'not found'", async () => {
    override = (url) => (url === "/api/products" ? json({ error: "x" }, 500) : undefined);
    render(<ProductSpecsPage />);
    await loaded();
    expect(screen.getByRole("alert").textContent).toContain("โหลดรายชื่อสินค้าไม่สำเร็จ");
    expect(productList()).toEqual([UNKNOWN_NAME, UNKNOWN_NAME, UNKNOWN_NAME]);
    // The first of them is selected, with its spec, and nothing to add to.
    expect(selectedTitle()).toBe(UNKNOWN_NAME);
    expect(specTitles()).toEqual(["สเปคเก่า"]);
    expect(within(specsCard()).queryByRole("button", { name: /เพิ่มสเปค/ })).not.toBeInTheDocument();
    // No "products without a spec" when the products are unknown.
    expect(screen.queryByRole("button", { name: /สินค้าที่ยังไม่มีสเปค/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId("stat-with")).not.toBeInTheDocument();
    expect(statValue("stat-specs")).toBe("4");
  });

  it("an expired session goes to the login page", async () => {
    override = (url) => (url === "/api/product-specs" ? json({ error: "x" }, 401) : undefined);
    render(<ProductSpecsPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });
});

describe("/product-specs — the editor", () => {
  it("opens a spec from its card by click, Enter or Space", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    const card = specCard("สเปค 50kN");
    expect(card).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(card, { key: "Enter" });
    expect(within(dialog()).getByRole("heading", { name: "แก้ไขสเปค" })).toBeInTheDocument();
    expect(nameBox().value).toBe("สเปค 50kN");
    expect(detailBox().value).toBe("Capacity: 50 kN");
    fireEvent.keyDown(dialog(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.keyDown(specCard("สเปค 5kN"), { key: " " });
    expect(nameBox().value).toBe("สเปค 5kN");
    fireEvent.keyDown(dialog(), { key: "Escape" });

    fireEvent.click(specCard("สเปค 50kN"));
    expect(nameBox().value).toBe("สเปค 50kN");
  });

  it("a click on a button inside the card is that button's, not the card's", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(within(specCard("สเปค 5kN")).getByRole("button", { name: "ดูเพิ่ม" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนา สเปค 50kN" }));
    expect(within(dialog()).getByRole("heading", { name: "ทำสำเนาสเปค" })).toBeInTheDocument();
    fireEvent.keyDown(dialog(), { key: "Escape" });
    // Enter on a button inside the card does not open the card too.
    fireEvent.keyDown(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }), { key: "Enter" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names each missing field instead of a vague error, and sends nothing", async () => {
    specs = [];
    products = [];
    const fetchMock = installFetch();
    render(<ProductSpecsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "+ เพิ่มสเปคแรก" }));
    fireEvent.change(nameBox(), { target: { value: "   " } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    expect(within(dialog()).getByText("กรุณาเลือกสินค้า")).toBeInTheDocument();
    expect(within(dialog()).getByText("กรุณากรอกหัวข้อสเปค")).toBeInTheDocument();
    expect(within(dialog()).getByText("กรุณากรอกรายละเอียด")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("saves an edit with a trimmed heading, closes, says so, and reloads", async () => {
    const fetchMock = installFetch();
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.change(nameBox(), { target: { value: "  สเปค 50kN ใหม่  " } });
    specs = specs.map((s) => (s.id === "s50" ? { ...s, name: "สเปค 50kN ใหม่" } : s));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));

    expect(await screen.findByText(/บันทึกสเปคแล้ว/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT")!;
    expect(put[0]).toBe("/api/product-specs/s50");
    expect(JSON.parse(String(put[1]!.body))).toEqual({ productId: "utm", name: "สเปค 50kN ใหม่", detail: "Capacity: 50 kN" });
    expect(await screen.findByText("สเปค 50kN ใหม่")).toBeInTheDocument();
    // The product stays selected through the save and the reload.
    expect(selectedTitle()).toBe(UTM_NAME);
  });

  it("saves with Ctrl+Enter, once, however often it is pressed", async () => {
    let release: () => void = () => {};
    const posts: unknown[] = [];
    override = (url, init) => {
      if (init?.method === "POST") {
        posts.push(init.body);
        return new Promise((r) => { release = () => r(json({ data: {} }, 201)); });
      }
      return undefined;
    };
    render(<ProductSpecsPage />);
    await loaded();
    // px is the selected product: the new spec is its.
    fireEvent.click(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปค" }));
    fireEvent.change(nameBox(), { target: { value: "ชั่งได้ 6 กก." } });
    fireEvent.change(detailBox(), { target: { value: "Capacity 6000 g" } });
    fireEvent.keyDown(detailBox(), { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(detailBox(), { key: "Enter", ctrlKey: true });
    fireEvent.click(within(dialog()).getByRole("button", { name: "กำลังบันทึก..." }));
    expect(within(dialog()).getByRole("button", { name: "กำลังบันทึก..." })).toBeDisabled();
    await act(async () => { release(); });
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0]))).toEqual({ productId: "px", name: "ชั่งได้ 6 กก.", detail: "Capacity 6000 g" });
  });

  it("a spec opened while the list reloads after a save can be saved at once", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    // From here the list reload never answers.
    override = (url, init) => (url === "/api/product-specs" && !init?.method ? new Promise(() => {}) : undefined);
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.click(entry(PX_NAME));
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข ชั่งได้ 3 กก." }));
    expect(within(dialog()).getByRole("button", { name: "บันทึก" })).toBeEnabled();
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("a spec can be deleted while the list reloads after another delete", async () => {
    let deletes = 0;
    render(<ProductSpecsPage />);
    await showUtm();
    override = (url, init) => {
      if (init?.method === "DELETE") { deletes++; return json({ success: true }); }
      return url === "/api/product-specs" && !init?.method ? new Promise(() => {}) : undefined;
    };
    fireEvent.click(screen.getByRole("button", { name: "ลบ สเปค 50kN" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(screen.queryByText("ยืนยันการลบสเปค")).not.toBeInTheDocument());
    fireEvent.click(entry(PX_NAME));
    fireEvent.click(screen.getByRole("button", { name: "ลบ ชั่งได้ 3 กก." }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(deletes).toBe(2));
  });

  it("shows a saved edit at once, as the API stored it, before the reload answers", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    override = (url, init) => {
      if (init?.method === "PUT") return json({ data: { id: "s50", productId: "utm", name: "สเปค 50kN (จัดเก็บแล้ว)", detail: "Capacity: 50 kN" } });
      return url === "/api/product-specs" && !init?.method ? new Promise(() => {}) : undefined;
    };
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.change(nameBox(), { target: { value: "สเปค 50kN ใหม่" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    expect(await screen.findByText("สเปค 50kN (จัดเก็บแล้ว)")).toBeInTheDocument();
    expect(screen.queryByText("สเปค 50kN")).not.toBeInTheDocument();
  });

  it("a copy saved on a slow line counts for the next copy's heading", async () => {
    let n = 0;
    render(<ProductSpecsPage />);
    await showUtm();
    override = (url, init) => {
      if (init?.method === "POST") {
        n++;
        const body = JSON.parse(String(init.body));
        return json({ data: { id: `new${n}`, ...body, createdAt: "2026-01-01" } }, 201);
      }
      return url === "/api/product-specs" && !init?.method ? new Promise(() => {}) : undefined;
    };
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนา สเปค 5kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    expect(await screen.findByText("สเปค 5kN (สำเนา)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนา สเปค 5kN" }));
    expect(nameBox().value).toBe("สเปค 5kN (สำเนา 2)");
  });

  it("a saved spec with no data in the answer waits for the reload", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    override = (url, init) => (init?.method === "PUT" ? json({ ok: true }) : undefined);
    specs = specs.map((s) => (s.id === "s50" ? { ...s, name: "จากการโหลดใหม่" } : s));
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    expect(await screen.findByText("จากการโหลดใหม่")).toBeInTheDocument();
  });

  it("Cmd+Enter saves too; plain Enter in the detail is a new line", async () => {
    const fetchMock = installFetch();
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.keyDown(detailBox(), { key: "Enter" });
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
    fireEvent.keyDown(detailBox(), { key: "Enter", metaKey: true });
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
  });

  describe("on a short screen the first problem is scrolled into view", () => {
    const scrolled: Element[] = [];
    beforeEach(() => {
      scrolled.length = 0;
      // jsdom has no scrollIntoView; record which element asked for it.
      Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
    });
    afterEach(() => {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });

    it("a missing product comes before the heading and the detail", async () => {
      specs = [];
      products = [];
      render(<ProductSpecsPage />);
      fireEvent.click(await screen.findByRole("button", { name: "+ เพิ่มสเปคแรก" }));
      fireEvent.change(nameBox(), { target: { value: "ชื่อ" } });
      fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
      await waitFor(() => expect(scrolled).toHaveLength(1));
      expect(scrolled[0].textContent).toBe("กรุณาเลือกสินค้า");
    });

    it("with the product known, the missing detail is the one shown", async () => {
      render(<ProductSpecsPage />);
      await loaded();
      fireEvent.click(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปค" }));
      fireEvent.change(nameBox(), { target: { value: "ชื่อ" } });
      fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
      await waitFor(() => expect(scrolled).toHaveLength(1));
      expect(scrolled[0].textContent).toBe("กรุณากรอกรายละเอียด");
    });

    it("the API's refusal at the top", async () => {
      override = (url, init) => (init?.method === "PUT" ? json({ error: "กรุณากรอกชื่อสเปก" }, 400) : undefined);
      render(<ProductSpecsPage />);
      await showUtm();
      fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
      fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
      await waitFor(() => expect(scrolled).toHaveLength(1));
      expect(scrolled[0]).toBe(within(dialog()).getByRole("alert"));
    });

    it("nothing moves when the save goes through", async () => {
      render(<ProductSpecsPage />);
      await showUtm();
      fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
      fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(scrolled).toHaveLength(0);
    });
  });

  it("shows the API's reason when it refuses, and keeps the form open", async () => {
    override = (url, init) => (init?.method === "PUT" ? json({ error: "กรุณากรอกชื่อสเปก" }, 400) : undefined);
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("กรุณากรอกชื่อสเปก");
    expect(nameBox().value).toBe("สเปค 50kN");
  });

  it("a refusal without a reason still says the save failed", async () => {
    override = (url, init) => (init?.method === "PUT" ? { ok: false, status: 500, json: async () => { throw new Error("not json"); } } : undefined);
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("บันทึกสเปคไม่สำเร็จ");
  });

  it("gives focus back to the card it was opened from", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    const card = specCard("สเปค 50kN");
    card.focus();
    fireEvent.keyDown(card, { key: "Enter" });
    expect(document.activeElement).toBe(nameBox());
    fireEvent.keyDown(nameBox(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(card);
  });

  it("closes at once when nothing changed — Esc, backdrop, ✕ or ยกเลิก", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    const open = () => fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    open();
    fireEvent.click(screen.getByTestId("spec-editor-backdrop"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    open();
    fireEvent.click(within(dialog()).getByRole("button", { name: "ปิด" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    open();
    fireEvent.click(within(dialog()).getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks before throwing away typing, and can go back to it", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.change(detailBox(), { target: { value: "Capacity: 50 kN\nเพิ่มบรรทัด" } });
    fireEvent.keyDown(detailBox(), { key: "Escape" });
    expect(screen.getByText("ยังไม่ได้บันทึก")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "กลับไปแก้ต่อ" }));
    expect(screen.queryByText("ยังไม่ได้บันทึก")).not.toBeInTheDocument();
    expect(detailBox().value).toBe("Capacity: 50 kN\nเพิ่มบรรทัด");

    fireEvent.click(screen.getByTestId("spec-editor-backdrop"));
    fireEvent.click(screen.getByRole("button", { name: "ปิดโดยไม่บันทึก" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("ยังไม่ได้บันทึก")).not.toBeInTheDocument();
  });

  it("warns before a refresh or a closed tab throws typing away — and only then", async () => {
    const leave = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    render(<ProductSpecsPage />);
    await showUtm();
    expect(leave()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    expect(leave()).toBe(false); // opened, nothing typed
    fireEvent.change(nameBox(), { target: { value: "สเปค 50kN แก้" } });
    expect(leave()).toBe(true);
    fireEvent.change(nameBox(), { target: { value: "สเปค 50kN" } });
    expect(leave()).toBe(false); // typed back to what it was
    fireEvent.change(detailBox(), { target: { value: "ใหม่" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // The page drops its warning in an effect, just after the commit that closes the dialog.
    await waitFor(() => expect(leave()).toBe(false)); // saved
  });

  it("a key in the product picker's panel is the picker's, not the form's", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปค" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: new RegExp(PX_NAME) }));
    const pickerSearch = await screen.findByPlaceholderText("ค้นหา...");
    expect(dialog().contains(pickerSearch)).toBe(false);
    fireEvent.keyDown(pickerSearch, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("copies a spec as a new one of the same product, under a free heading", async () => {
    specs = [...specsFixture(), { id: "s5c", productId: "utm", name: "สเปค 5kN (สำเนา)", detail: "y", createdAt: "2025-03-01" }];
    const fetchMock = installFetch();
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(entry(UTM_NAME));
    await screen.findByText("สเปค 5kN (สำเนา)");
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนา สเปค 5kN" }));
    expect(within(dialog()).getByRole("heading", { name: "ทำสำเนาสเปค" })).toBeInTheDocument();
    expect(nameBox().value).toBe("สเปค 5kN (สำเนา 2)");
    expect(detailBox().value).toBe(LONG);
    // Nothing typed yet: Esc closes without asking.
    fireEvent.keyDown(dialog(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนา สเปค 5kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(post[0]).toBe("/api/product-specs");
    expect(JSON.parse(String(post[1]!.body))).toEqual({ productId: "utm", name: "สเปค 5kN (สำเนา 2)", detail: LONG });
  });

  it("counts the detail's characters against the limit, and grows with it", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    expect(screen.getByTestId("spec-detail-count").textContent).toBe("15 / 5,000");
    expect(detailBox()).toHaveAttribute("maxLength", "5000");
    expect(nameBox()).toHaveAttribute("maxLength", "255");
    expect(detailBox()).toHaveAttribute("rows", "8");
    fireEvent.change(detailBox(), { target: { value: Array.from({ length: 12 }, (_, i) => `line ${i}`).join("\n") } });
    expect(detailBox()).toHaveAttribute("rows", "13");
    fireEvent.change(detailBox(), { target: { value: Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n") } });
    expect(detailBox()).toHaveAttribute("rows", "18");
  });
});

describe("/product-specs — the preview on the quotation paper", () => {
  const NOTE = "หัวข้อสเปคใช้สำหรับเลือกในใบเสนอราคา ไม่พิมพ์ลงกระดาษ";
  const CAPTION = "ตัวอย่างบนใบเสนอราคา";
  const NAME_PLACEHOLDER = "ชื่อสินค้า";
  const DETAIL_PLACEHOLDER = "รายละเอียดสเปคจะแสดงที่นี่";
  const preview = () => within(dialog()).getByTestId("spec-preview");
  const paper = () => within(preview()).getByTestId("spec-preview-paper");
  const previewName = () => within(paper()).getByTestId("spec-preview-name");
  const previewDetail = () => within(paper()).getByTestId("spec-preview-detail");
  /** The editor opened for a NEW spec of the oven (the product with no spec yet). */
  async function openNewForOven() {
    await loaded();
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    fireEvent.click(entry(OVEN_NAME));
    fireEvent.click(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปคแรกให้สินค้านี้" }));
  }
  /** A new spec with NO product chosen (no products at all): the picker is empty. */
  async function openNewWithNothing() {
    specs = [];
    products = [];
    render(<ProductSpecsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "+ เพิ่มสเปคแรก" }));
  }
  const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });

  it("the editor has a preview with a caption and a hint, in new, edit and copy alike", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    const check = () => {
      expect(preview()).toHaveAttribute("aria-label", CAPTION);
      expect(within(preview()).getByText(CAPTION)).toBeInTheDocument();
      expect(within(preview()).getByText("หน้าตาจริงเมื่อเลือกสเปคนี้ในใบเสนอราคา")).toBeInTheDocument();
      fireEvent.keyDown(dialog(), { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    };
    fireEvent.click(within(specsCard()).getByRole("button", { name: "+ เพิ่มสเปค" }));
    check();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    check();
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนา สเปค 50kN" }));
    check();
  });

  it("there is no preview while no editor is open", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    expect(screen.queryByTestId("spec-preview")).not.toBeInTheDocument();
  });

  it("shows the chosen product's name — HTML and 🐧 stripped — and the detail as typed, live", async () => {
    render(<ProductSpecsPage />);
    await openNewForOven();
    expect(previewName().textContent).toBe(OVEN_NAME);
    expect(within(paper()).getByText("1")).toBeInTheDocument();

    type(detailBox(), "Temperature 250 °C");
    expect(previewDetail().textContent).toBe("Temperature 250 °C");
    type(detailBox(), "Temperature 250 °C\nVolume 100 L");
    expect(previewDetail().textContent).toBe("Temperature 250 °C\nVolume 100 L");

    // A new product in the picker is a new name on the paper.
    fireEvent.click(within(dialog()).getByRole("button", { name: new RegExp(OVEN_NAME) }));
    fireEvent.click(await screen.findByRole("button", { name: PX_NAME }));
    expect(previewName().textContent).toBe(PX_NAME);
    expect(previewDetail().textContent).toBe("Temperature 250 °C\nVolume 100 L");
  });

  it("with no product chosen and nothing typed, two grey placeholders stand in", async () => {
    await openNewWithNothing();
    expect(previewName().textContent).toBe(NAME_PLACEHOLDER);
    expect(previewName().className).toContain("text-gray-400");
    expect(previewDetail().textContent).toBe(DETAIL_PLACEHOLDER);
    expect(previewDetail().className).toContain("text-gray-400");
    // A detail of blanks and line breaks is still nothing to print.
    type(detailBox(), "  \n \n");
    expect(previewDetail().textContent).toBe(DETAIL_PLACEHOLDER);
    // Real text takes the place of the placeholder, in the paper's black.
    type(detailBox(), "Capacity: 5 kN");
    expect(previewDetail().textContent).toBe("Capacity: 5 kN");
    expect(previewDetail().className).not.toContain("text-gray-400");
  });

  it("the heading is not on the paper — a grey note under the box says why", async () => {
    await openNewWithNothing();
    type(nameBox(), "หัวข้อลับสุดยอด");
    type(detailBox(), "รายละเอียดจริง");
    expect(paper().textContent).not.toContain("หัวข้อลับสุดยอด");
    expect(preview().textContent).not.toContain("หัวข้อลับสุดยอด");
    expect(paper().textContent).toContain("รายละเอียดจริง");
    const note = within(preview()).getByText(NOTE);
    expect(note.className).toContain("text-gray-400");
    // …under the paper box, not on it.
    expect(paper().contains(note)).toBe(false);
  });

  it("the paper's head is # | รายละเอียด, between two light rules", async () => {
    render(<ProductSpecsPage />);
    await openNewForOven();
    const heads = within(paper()).getAllByRole("columnheader").map((th) => th.textContent);
    expect(heads).toEqual(["#", "รายละเอียด"]);
    // The paper's own rule colour (BILLING_LINE, #d5d5d5), above and below the head.
    const headRow = within(paper()).getAllByRole("columnheader")[0].closest("tr")!;
    expect(headRow.getAttribute("style")).toMatch(/border-top:\s*1px solid rgb\(213, 213, 213\)/);
    expect(headRow.getAttribute("style")).toMatch(/border-bottom:\s*1px solid rgb\(213, 213, 213\)/);
  });

  it("a detail that looks like HTML is text, never markup", async () => {
    render(<ProductSpecsPage />);
    await openNewForOven();
    type(detailBox(), "<b>x</b> <img src=x onerror=alert(1)>");
    expect(previewDetail().textContent).toBe("<b>x</b> <img src=x onerror=alert(1)>");
    expect(paper().querySelector("b")).toBeNull();
    expect(paper().querySelector("img")).toBeNull();
  });

  it("keeps the line breaks as typed, and wraps a long word instead of running out of the box", async () => {
    render(<ProductSpecsPage />);
    await openNewForOven();
    const text = "บรรทัดหนึ่ง\n\nบรรทัดสาม  มีช่องว่าง\nVeryLongWordWithNoSpacesAtAll_0123456789";
    type(detailBox(), text);
    expect(previewDetail().textContent).toBe(text);
    expect(previewDetail().className).toContain("whitespace-pre-line");
    // overflow-wrap: anywhere, on the cell that holds the name and the detail.
    expect(previewDetail().closest("td")!.className).toContain("wrap-anywhere");
  });

  it("the paper box is drawn in CS ChatThai at the paper's size, with its own scroll when the detail is long", async () => {
    render(<ProductSpecsPage />);
    await openNewForOven();
    const box = paper();
    expect(box.style.fontFamily).toContain("CS ChatThai");
    expect(box.style.fontSize).toBe("15px");
    expect(box.style.lineHeight).toBe("1.165");
    expect(box.style.color).toBe("rgb(0, 0, 0)");
    for (const token of ["bg-white", "border", "border-gray-200", "rounded-lg", "shadow-sm", "max-h-[60vh]", "overflow-y-auto"]) {
      expect(tokens(box), token).toContain(token);
    }
  });

  it("loads the paper's font once, while the editor is open", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    const faces = () => Array.from(document.querySelectorAll("style")).filter((s) => (s.textContent || "").includes("@font-face"));
    expect(faces()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    expect(faces()).toHaveLength(1);
    expect(faces()[0].textContent).toContain('font-family: "CS ChatThai"');
    expect(faces()[0].textContent).toContain("/fonts/cs-chatthai/CSChatThai.ttf");
    expect(faces()[0].textContent).toBe(PAPER_FONT_FACE_CSS);
    // Typing re-renders it, and still it is one.
    type(detailBox(), "x");
    expect(faces()).toHaveLength(1);
  });

  it("in edit mode it starts with the spec's own product and detail", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 5kN" }));
    expect(previewName().textContent).toBe(UTM_NAME);
    expect(previewDetail().textContent).toBe(LONG);
    // The heading is the card's, not the paper's.
    expect(paper().textContent).not.toContain("สเปค 5kN");
    type(detailBox(), "Capacity: 10 kN");
    expect(previewDetail().textContent).toBe("Capacity: 10 kN");
  });

  it("in copy mode it starts with the copied detail, and follows the edits to the copy", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "ทำสำเนา สเปค 50kN" }));
    expect(previewName().textContent).toBe(UTM_NAME);
    expect(previewDetail().textContent).toBe("Capacity: 50 kN");
    type(detailBox(), "Capacity: 60 kN");
    expect(previewDetail().textContent).toBe("Capacity: 60 kN");
  });

  it("a product that is gone (unknown to the picker) shows the name placeholder, not its id", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(entry(UNKNOWN_NAME));
    fireEvent.click(within(specCard("สเปคเก่า")).getByRole("button", { name: "แก้ไข สเปคเก่า" }));
    expect(previewName().textContent).toBe(NAME_PLACEHOLDER);
    expect(paper().textContent).not.toContain("gone");
    expect(previewDetail().textContent).toBe("เลิกขาย");
  });

  it("the modal grows to two columns on a wide screen: fields on the left, the preview on the right; one column below", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    expect(tokens(dialog())).toEqual(expect.arrayContaining(["max-w-2xl", "lg:max-w-5xl"]));
    const body = preview().parentElement!;
    expect(tokens(body)).toEqual(expect.arrayContaining(["overflow-y-auto", "lg:grid", "lg:grid-cols-[minmax(0,1fr)_22rem]", "lg:gap-8"]));
    // The fields are the first column, the preview the second (below the fields on a phone).
    const [left, right] = Array.from(body.children);
    expect(right).toBe(preview());
    expect(left.contains(nameBox())).toBe(true);
    expect(left.contains(detailBox())).toBe(true);
    expect(left.contains(preview())).toBe(false);
    expect(tokens(preview())).toEqual(expect.arrayContaining(["lg:sticky", "lg:top-0"]));
  });

  it("the API's refusal still shows at the top of the fields, with the preview beside them", async () => {
    override = (url, init) => (init?.method === "PUT" ? json({ error: "กรุณากรอกชื่อสเปก" }, 400) : undefined);
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    const alert = await within(dialog()).findByRole("alert");
    expect(alert).toHaveTextContent("กรุณากรอกชื่อสเปก");
    expect(preview().contains(alert)).toBe(false);
    expect(previewName().textContent).toBe(UTM_NAME);
  });
});

describe("billingPaperStyle — the paper's font face", () => {
  it("PAPER_FONT_FACE_CSS holds the two font files, and the paper's stylesheet starts with it", () => {
    expect(PAPER_FONT_FACE_CSS).toContain("/fonts/cs-chatthai/CSChatThai.ttf");
    expect(PAPER_FONT_FACE_CSS).toContain("/fonts/cs-chatthai/CSChatThai-Bold.ttf");
    expect(PAPER_FONT_FACE_CSS.match(/@font-face/g)).toHaveLength(2);
    expect(PAPER_FONT_FACE_CSS).not.toMatch(/^\s|\s$/);
    expect(BILLING_PAPER_CSS.startsWith(`\n${PAPER_FONT_FACE_CSS}\n.billing-paper {`)).toBe(true);
  });
});

describe("/product-specs — delete and the toast", () => {
  it("asks first, deletes, says so, and the toast goes away by itself", async () => {
    const fetchMock = installFetch();
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "ลบ สเปค 50kN" }));
    expect(screen.getByText(/ลบ "สเปค 50kN" ของ เครื่องทดสอบแรงดึง/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    specs = specs.filter((s) => s.id !== "s50");

    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    expect(await screen.findByText(/ลบสเปคแล้ว/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.find(([, init]) => init?.method === "DELETE")![0]).toBe("/api/product-specs/s50");
    await waitFor(() => expect(screen.queryByText("สเปค 50kN")).not.toBeInTheDocument());

    await act(async () => { vi.advanceTimersByTime(3100); });
    expect(screen.queryByText(/ลบสเปคแล้ว/)).not.toBeInTheDocument();
  });

  it("a deleted spec leaves the list at once, before the reload answers", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    override = (url, init) => {
      if (init?.method === "DELETE") return json({ success: true });
      return url === "/api/product-specs" && !init?.method ? new Promise(() => {}) : undefined;
    };
    fireEvent.click(screen.getByRole("button", { name: "ลบ สเปค 50kN" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(screen.queryByText("สเปค 50kN")).not.toBeInTheDocument());
    expect(screen.getByText("สเปค 5kN")).toBeInTheDocument();
    // The count of the product, in the list and on the card, follows.
    expect(badgeOf(UTM_NAME)).toBe("1");
    expect(within(specsCard()).getByText("1 สเปค")).toBeInTheDocument();
  });

  it("deleting the last spec of a product, under ทั้งหมด, leaves the product with its empty state", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    specs = specs.filter((s) => s.id !== "spx");
    fireEvent.click(screen.getByRole("button", { name: "ลบ ชั่งได้ 3 กก." }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(specCards()).toHaveLength(0));
    expect(productList()).toContain(PX_NAME);
    expect(selectedTitle()).toBe(PX_NAME);
    expect(badgeOf(PX_NAME)).toBe("ยังไม่มี");
    expect(within(specsCard()).getByText("สินค้านี้ยังไม่มีสเปค")).toBeInTheDocument();
  });

  it("deleting the last spec of a product, under มีสเปค, takes the product out of the list and selects the next", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    specs = specs.filter((s) => s.id !== "spx");
    fireEvent.click(screen.getByRole("button", { name: "ลบ ชั่งได้ 3 กก." }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(productList()).not.toContain(PX_NAME));
    expect(selectedTitle()).toBe(UTM_NAME);
    expect(screen.getByRole("tab", { name: "ยังไม่มีสเปค 2" })).toBeInTheDocument();
  });

  it("a failed delete shows the API's reason and keeps the spec", async () => {
    override = (url, init) => (init?.method === "DELETE" ? json({ error: "ไม่พบสเปกนี้" }, 404) : undefined);
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "ลบ สเปค 50kN" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    expect(await screen.findByText(/ไม่พบสเปกนี้/)).toBeInTheDocument();
    expect(screen.getByText("สเปค 50kN")).toBeInTheDocument();
  });

  it("deletes once however often ลบ is pressed, and cancel waits for it", async () => {
    let release: () => void = () => {};
    let deletes = 0;
    override = (url, init) => {
      if (init?.method === "DELETE") {
        deletes++;
        return new Promise((r) => { release = () => r(json({ success: true })); });
      }
      return undefined;
    };
    render(<ProductSpecsPage />);
    await showUtm();
    fireEvent.click(screen.getByRole("button", { name: "ลบ สเปค 50kN" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    fireEvent.click(screen.getByRole("button", { name: "กำลังลบ..." }));
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(screen.getByText("ยืนยันการลบสเปค")).toBeInTheDocument();
    await act(async () => { release(); });
    expect(deletes).toBe(1);
  });

  it("a reload that fails after a save keeps the list and says so", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    override = (url, init) => (url === "/api/product-specs" && !init?.method ? json({ error: "x" }, 500) : undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข สเปค 50kN" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "บันทึก" }));
    expect(await screen.findByText(/โหลดข้อมูลล่าสุดไม่สำเร็จ/)).toBeInTheDocument();
    expect(screen.getByText("สเปค 50kN")).toBeInTheDocument();
    expect(screen.queryByText("โหลดสเปคไม่สำเร็จ")).not.toBeInTheDocument();
  });
});

describe("/product-specs — looks", () => {
  it("one orange primary button, a header like the other pages, no blue", async () => {
    const { container } = render(<ProductSpecsPage />);
    await loaded();
    expect(screen.getByRole("heading", { level: 1, name: "สเปคสินค้า" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /กลับหน้าระบบจัดการ/ })).toHaveAttribute("href", "/adminpanel");
    expect(screen.getByRole("button", { name: "+ เพิ่มสเปค" }).className).toContain("bg-orange-500");
    expect(container.innerHTML).not.toMatch(/\b(?:bg|text|ring|border)-blue-/);
    expect(container.textContent).not.toContain("Product Specs");
    expect(container.textContent).not.toContain("Unknown Product");
  });

  it("two white rounded cards side by side, the specs card taking the room that is left", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    for (const card of [screen.getByTestId("products-card"), specsCard()]) {
      expect(card.className).toContain("rounded-3xl");
      expect(card.className).toContain("bg-white");
      expect(card.className).toContain("border-gray-100");
    }
    expect(screen.getByTestId("products-card").className).toContain("lg:w-80");
    expect(specsCard().className).toContain("flex-1");
    expect(specsCard().className).toContain("min-w-0");
  });

  it("the selected product is orange, the others grey; the open tab is the white one", async () => {
    render(<ProductSpecsPage />);
    await loaded();
    expect(entry(PX_NAME).className).toContain("bg-orange-50");
    expect(entry(UTM_NAME).className).not.toContain("bg-orange-50");
    expect(entry(UTM_NAME).className).toContain("hover:bg-gray-50");
    // A product with specs has an orange pill; one without it, grey words.
    expect(within(entry(UTM_NAME)).getByTestId("product-entry-count").className).toContain("bg-orange-100");
    expect(screen.getByRole("tab", { name: "มีสเปค 3" }).className).toContain("bg-white");
    expect(screen.getByRole("tab", { name: "ทั้งหมด 4" }).className).not.toContain("bg-white");
    fireEvent.click(screen.getByRole("tab", { name: "ทั้งหมด 4" }));
    expect(screen.getByRole("tab", { name: "ทั้งหมด 4" }).className).toContain("bg-white");
    expect(within(entry(OVEN_NAME)).getByTestId("product-entry-count").className).not.toContain("bg-orange-100");
    expect(screen.getByRole("tablist").className).toContain("bg-gray-100");
  });

  it("a card of a spec has a focus ring, and its actions sit in it", async () => {
    render(<ProductSpecsPage />);
    await showUtm();
    const card = specCard("สเปค 5kN");
    expect(card.className).toContain("focus-visible:ring-2");
    expect(within(card).getByRole("button", { name: "แก้ไข สเปค 5kN" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "ทำสำเนา สเปค 5kN" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "ลบ สเปค 5kN" })).toBeInTheDocument();
  });

  it("uses a search box and not a native select anywhere", async () => {
    const { container } = render(<ProductSpecsPage />);
    await loaded();
    expect(container.querySelector("select")).toBeNull();
    expect(searchBox().placeholder).toBe("ค้นหาสินค้า หัวข้อ หรือรายละเอียด...");
  });
});
