/**
 * /create-product and /edit-product/[id] — the unsaved-changes warning, and the
 * new category that a failed product save used to leave half-made.
 *
 * "Unsaved" is seen the way the browser sees it: a `beforeunload` event on
 * window, and whether the page called preventDefault on it.
 *
 * Before: /edit-product took its "clean" baseline from the FIRST render's empty
 * form, so it was "unsaved" from the moment it opened; /create-product counted
 * the category the page picked by itself as an edit; a rewrite of stored HTML by
 * the rich-text editor counted as typing; the badge tick-box and the new
 * category's names were not watched at all; and a new category created while the
 * product save then failed was created AGAIN on the next press.
 */
import { Suspense } from "react";
import { render, fireEvent, waitFor, cleanup, configure, act, screen, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

// ONE router object, as in Next: edit-product refetches its product whenever
// `router` changes identity.
const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/create-product",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
// The rich-text editor (Quill) is not what is being tested here: this stand-in
// is an input that reports what is typed as the admin's ("user"), and a button
// that reports the editor rewriting the stored text as ("api").
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (html: string, source?: "user" | "api" | "silent") => void;
    placeholder?: string;
  }) => (
    <div>
      <input
        data-testid={`rich:${placeholder}`}
        value={value}
        onChange={(e) => onChange(e.target.value, "user")}
      />
      <button data-testid={`rewrite:${placeholder}`} onClick={() => onChange(`<p>${value}</p>`, "api")}>
        rewrite
      </button>
    </div>
  ),
}));

import CreateProduct from "@/app/create-product/page";
import EditProduct from "@/app/edit-product/[id]/page";

const TITLE_TH = "ชื่อสินค้าภาษาไทย...";
const NEW_CAT_TH = "ชื่อหมวดหมู่ภาษาไทย...";
const NEW_CAT_EN = "Category name in English...";
const PICTURE_URL = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/pic.jpg";

type Cat = { id: number; name_th: string; name_en: string; name_zh: string; sortOrder: number };
const CAT_1: Cat = { id: 1, name_th: "เครื่องชั่ง", name_en: "Scales", name_zh: "秤", sortOrder: 1 };
const CAT_7: Cat = { id: 7, name_th: "ใหม่", name_en: "Fresh", name_zh: "Fresh", sortOrder: 7 };

type Answer = { status: number; body?: unknown };
type Call = { url: string; method: string; body: Record<string, unknown> | null };

let calls: Call[];
let categories: Cat[];
/** What POST /api/products/categories answers. */
let categoryAnswer: Answer;
/** The answers to successive product saves (PUT or POST); the last one repeats. */
let saveAnswers: Answer[];
/** When set, GET /api/products/categories waits for it. */
let holdCategories: Promise<void> | null;
/** What GET /api/products/p1 answers with: 200, or a refusal (a product that is gone). */
let productStatus: number;

const callsTo = (url: string, method: string) => calls.filter((c) => c.url === url && c.method === method);

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ url, method, body });
      const reply = (a: Answer) =>
        ({ ok: a.status < 400, status: a.status, json: async () => a.body }) as unknown as Response;

      if (url === "/api/upload") return reply({ status: 200, body: { url: PICTURE_URL } });
      if (url === "/api/products/categories") {
        if (method === "POST") return reply(categoryAnswer);
        if (holdCategories) await holdCategories;
        return reply({ status: 200, body: categories });
      }
      if (url === "/api/products/p1" && method === "GET") {
        if (productStatus >= 400) return reply({ status: productStatus, body: {} });
        return reply({
          status: 200,
          body: {
            title_th: "เครื่องชั่ง",
            title_en: "Scale",
            title_zh: "",
            desc_th: "",
            desc_en: "",
            desc_zh: "",
            categoryId: 1,
            image: PICTURE_URL,
            supplierIds: [],
            bestSellerRank: null,
            showBestSellerBadge: true,
          },
        });
      }
      if ((url === "/api/products/p1" && method === "PUT") || (url === "/api/products" && method === "POST")) {
        const a = saveAnswers.length > 1 ? saveAnswers.shift()! : saveAnswers[0];
        return reply(a);
      }
      return reply({ status: 200, body: [] });
    })
  );
}

/** What the browser would do when the tab is closed: does the page object? */
function pageWarns(): boolean {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}

/** The same, after React has finished what the last answer set: the warning is put on and taken off in an effect, so it can lag the DOM by a moment. */
async function pageWarnsSettled(): Promise<boolean> {
  await act(async () => {});
  return pageWarns();
}

const field = (placeholder: string) => screen.getByTestId(`rich:${placeholder}`) as HTMLInputElement;
const type = (placeholder: string, text: string) => fireEvent.change(field(placeholder), { target: { value: text } });
const rewrite = (placeholder: string) => fireEvent.click(screen.getByTestId(`rewrite:${placeholder}`));
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;

/** The category dropdown is the first one on the page: its trigger shows the chosen category. */
function categoryTrigger() {
  return document.querySelector<HTMLElement>("button[aria-expanded]")!;
}
function chooseCategory(label: string) {
  fireEvent.click(categoryTrigger());
  const panel = document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
  fireEvent.click(within(panel).getByText(label));
}
async function chooseNewCategory() {
  chooseCategory("+ เพิ่มหมวดหมู่ใหม่...");
  await waitFor(() => expect(screen.getByTestId(`rich:${NEW_CAT_TH}`)).toBeInTheDocument());
}

async function openCreate() {
  const utils = render(<CreateProduct />);
  await waitFor(() => expect(screen.getByText("📦 เผยแพร่สินค้า")).toBeInTheDocument());
  return utils;
}
async function openEdit() {
  // The page reads its params with React's use(): the render is awaited inside act.
  const params = Promise.resolve({ id: "p1" });
  let utils!: ReturnType<typeof render>;
  await act(async () => {
    utils = render(
      <Suspense fallback={null}>
        <EditProduct params={params} />
      </Suspense>
    );
    await params;
  });
  await waitFor(() => expect(screen.getByText("💾 บันทึกการแก้ไข")).toBeInTheDocument());
  // The page's own load has finished once the stored title is in its field.
  await waitFor(() => expect(field(TITLE_TH).value).toBe("เครื่องชั่ง"));
  return utils;
}

/** A picture, so that a new product can be saved at all. */
async function pickPicture() {
  fireEvent.change(fileInput(), { target: { files: [new File(["x"], "pic.jpg", { type: "image/jpeg" })] } });
  await waitFor(() => expect(document.querySelector(`img[src="${PICTURE_URL}"]`)).not.toBeNull());
}

const SAVE_EDIT = "💾 บันทึกการแก้ไข";
const SAVE_CREATE = "📦 เผยแพร่สินค้า";
const press = (label: string) => fireEvent.click(screen.getByText(label).closest("button")!);
const dialogText = () => document.body.textContent ?? "";

beforeEach(() => {
  calls = [];
  categories = [CAT_1];
  categoryAnswer = { status: 201, body: CAT_7 };
  saveAnswers = [{ status: 200, body: {} }];
  holdCategories = null;
  productStatus = 200;
  nav.router.push.mockReset();
  stubFetch();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("/edit-product — the unsaved-changes warning", () => {
  it("a product just opened and left alone does not warn", async () => {
    await openEdit();
    expect(pageWarns()).toBe(false);
  });

  it("the editor rewriting the stored text is not the admin's change", async () => {
    await openEdit();
    rewrite(TITLE_TH);
    expect(field(TITLE_TH).value).toBe("<p>เครื่องชั่ง</p>"); // the page did take the new text
    expect(pageWarns()).toBe(false);
  });

  it("typing in a title warns", async () => {
    await openEdit();
    type(TITLE_TH, "เครื่องชั่งใหม่");
    expect(pageWarns()).toBe(true);
  });

  it("typing after a rewrite still warns", async () => {
    await openEdit();
    rewrite(TITLE_TH);
    type(TITLE_TH, "เครื่องชั่งใหม่");
    expect(pageWarns()).toBe(true);
  });

  it("changing only the Best Seller badge warns", async () => {
    await openEdit();
    expect(pageWarns()).toBe(false);
    fireEvent.click(document.getElementById("showBadge")!);
    expect(pageWarns()).toBe(true);
  });

  it("a name typed for a new category warns, even after the category is changed back", async () => {
    await openEdit();
    await chooseNewCategory();
    type(NEW_CAT_TH, "ใหม่");
    chooseCategory("เครื่องชั่ง / Scales"); // back to the stored category: the fields are hidden, not empty
    expect(screen.queryByTestId(`rich:${NEW_CAT_TH}`)).toBeNull();
    expect(pageWarns()).toBe(true);
  });

  it("the new-category editors rewriting their text is not a change", async () => {
    await openEdit();
    await chooseNewCategory();
    rewrite(NEW_CAT_TH);
    chooseCategory("เครื่องชั่ง / Scales"); // back to the stored category
    expect(pageWarns()).toBe(false);
  });

  it("a saved product does not warn, while it waits to leave", async () => {
    await openEdit();
    type(TITLE_TH, "เครื่องชั่งใหม่");
    expect(pageWarns()).toBe(true);
    press(SAVE_EDIT);
    await waitFor(() => expect(dialogText()).toContain("บันทึกการแก้ไขสำเร็จ"));
    expect(callsTo("/api/products/p1", "PUT")).toHaveLength(1);
    // Still on the page: it leaves for the product list a second later.
    expect(nav.router.push).not.toHaveBeenCalled();
    expect(await pageWarnsSettled()).toBe(false);
  });

  it("a saved product does not warn while the old-picture question is open", async () => {
    saveAnswers = [{ status: 200, body: { orphanedImages: ["https://res.cloudinary.com/old.jpg"] } }];
    await openEdit();
    type(TITLE_TH, "เครื่องชั่งใหม่");
    press(SAVE_EDIT);
    await waitFor(() => expect(screen.getByText("เก็บไว้ไม่ลบ")).toBeInTheDocument());
    // The question stays open as long as the admin likes.
    expect(await pageWarnsSettled()).toBe(false);
  });

  it("a refused save keeps the warning", async () => {
    saveAnswers = [{ status: 500, body: { error: "เซิร์ฟเวอร์ขัดข้อง" } }];
    await openEdit();
    type(TITLE_TH, "เครื่องชั่งใหม่");
    press(SAVE_EDIT);
    await waitFor(() => expect(dialogText()).toContain("เซิร์ฟเวอร์ขัดข้อง"));
    expect(pageWarns()).toBe(true);
  });
});

describe("/edit-product — a new category", () => {
  it("is made once even when the product save fails and the save is pressed again", async () => {
    saveAnswers = [
      { status: 500, body: { error: "เซิร์ฟเวอร์ขัดข้อง" } },
      { status: 200, body: {} },
    ];
    await openEdit();
    await chooseNewCategory();
    type(NEW_CAT_TH, "ใหม่");
    type(NEW_CAT_EN, "Fresh");

    press(SAVE_EDIT);
    await waitFor(() => expect(dialogText()).toContain("เซิร์ฟเวอร์ขัดข้อง"));
    fireEvent.click(screen.getByText("ตกลง"));

    // The category exists now: the dropdown shows it as the chosen one, and the
    // three name fields (and the box around them) are gone.
    await waitFor(() => expect(categoryTrigger().textContent).toContain("ใหม่ / Fresh"));
    expect(screen.queryByTestId(`rich:${NEW_CAT_TH}`)).toBeNull();

    press(SAVE_EDIT);
    await waitFor(() => expect(callsTo("/api/products/p1", "PUT")).toHaveLength(2));
    await waitFor(() => expect(dialogText()).toContain("บันทึกการแก้ไขสำเร็จ"));

    expect(callsTo("/api/products/categories", "POST")).toHaveLength(1);
    const puts = callsTo("/api/products/p1", "PUT");
    expect(puts.map((c) => c.body?.categoryId)).toEqual([7, 7]);
    expect(await pageWarnsSettled()).toBe(false);
  });

  it("the unsaved warning stays on while the product save has failed", async () => {
    saveAnswers = [{ status: 500, body: { error: "เซิร์ฟเวอร์ขัดข้อง" } }];
    await openEdit();
    await chooseNewCategory();
    type(NEW_CAT_TH, "ใหม่");
    type(NEW_CAT_EN, "Fresh");
    press(SAVE_EDIT);
    await waitFor(() => expect(dialogText()).toContain("เซิร์ฟเวอร์ขัดข้อง"));
    expect(pageWarns()).toBe(true);
  });

  it("a refusal shows the server's reason, not English", async () => {
    categoryAnswer = { status: 400, body: { error: "ชื่อหมวดหมู่ยาวเกิน 255 ตัวอักษร" } };
    await openEdit();
    await chooseNewCategory();
    type(NEW_CAT_TH, "ใหม่");
    type(NEW_CAT_EN, "Fresh");
    press(SAVE_EDIT);
    await waitFor(() => expect(dialogText()).toContain("ชื่อหมวดหมู่ยาวเกิน 255 ตัวอักษร"));
    expect(dialogText()).not.toContain("Failed to create new category");
    expect(callsTo("/api/products/p1", "PUT")).toHaveLength(0);
  });

  it("a refusal with no reason says it in Thai", async () => {
    categoryAnswer = { status: 500, body: {} };
    await openEdit();
    await chooseNewCategory();
    type(NEW_CAT_TH, "ใหม่");
    type(NEW_CAT_EN, "Fresh");
    press(SAVE_EDIT);
    await waitFor(() => expect(dialogText()).toContain("สร้างหมวดหมู่ใหม่ไม่สำเร็จ"));
  });
});

describe("/create-product — the unsaved-changes warning", () => {
  it("opened, with the first category picked by the page, does not warn", async () => {
    await openCreate();
    await waitFor(() => expect(categoryTrigger().textContent).toContain("เครื่องชั่ง / Scales"));
    expect(pageWarns()).toBe(false);
  });

  it("a title typed before the categories arrive still warns after they do", async () => {
    let release!: () => void;
    holdCategories = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openCreate();
    type(TITLE_TH, "เครื่องชั่ง");
    expect(pageWarns()).toBe(true);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(categoryTrigger().textContent).toContain("เครื่องชั่ง / Scales"));
    expect(pageWarns()).toBe(true);
  });

  it("changing only the Best Seller badge warns", async () => {
    await openCreate();
    await waitFor(() => expect(categoryTrigger().textContent).toContain("Scales"));
    fireEvent.click(document.getElementById("showBadge")!);
    expect(pageWarns()).toBe(true);
  });

  it("a rewrite by the editor is not the admin's change, typing is", async () => {
    await openCreate();
    await waitFor(() => expect(categoryTrigger().textContent).toContain("Scales"));
    rewrite(TITLE_TH);
    expect(pageWarns()).toBe(false);
    type(TITLE_TH, "x");
    expect(pageWarns()).toBe(true);
  });

  it("a saved product does not warn", async () => {
    await openCreate();
    await waitFor(() => expect(categoryTrigger().textContent).toContain("Scales"));
    await pickPicture();
    type(TITLE_TH, "เครื่องชั่งใหม่");
    expect(pageWarns()).toBe(true);
    press(SAVE_CREATE);
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/products"));
    expect(nav.router.push).not.toHaveBeenCalledWith("/#products");
    expect(await pageWarnsSettled()).toBe(false);
  });

  it("a refused save keeps the warning and says why in Thai", async () => {
    saveAnswers = [{ status: 500, body: {} }];
    await openCreate();
    await waitFor(() => expect(categoryTrigger().textContent).toContain("Scales"));
    await pickPicture();
    type(TITLE_TH, "เครื่องชั่งใหม่");
    press(SAVE_CREATE);
    await waitFor(() => expect(dialogText()).toContain("บันทึกสินค้าไม่สำเร็จ"));
    expect(dialogText()).not.toContain("Failed to save product");
    expect(pageWarns()).toBe(true);
  });
});

describe("/create-product — a new category", () => {
  it("is made once even when the product save fails and the save is pressed again", async () => {
    saveAnswers = [
      { status: 500, body: { error: "เซิร์ฟเวอร์ขัดข้อง" } },
      { status: 200, body: {} },
    ];
    await openCreate();
    await waitFor(() => expect(categoryTrigger().textContent).toContain("Scales"));
    await pickPicture();
    type(TITLE_TH, "เครื่องชั่งใหม่");
    await chooseNewCategory();
    type(NEW_CAT_TH, "ใหม่");
    type(NEW_CAT_EN, "Fresh");

    press(SAVE_CREATE);
    await waitFor(() => expect(dialogText()).toContain("เซิร์ฟเวอร์ขัดข้อง"));
    fireEvent.click(screen.getByText("ตกลง"));

    await waitFor(() => expect(categoryTrigger().textContent).toContain("ใหม่ / Fresh"));
    expect(screen.queryByTestId(`rich:${NEW_CAT_TH}`)).toBeNull();

    press(SAVE_CREATE);
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/products"));

    expect(callsTo("/api/products/categories", "POST")).toHaveLength(1);
    const posts = callsTo("/api/products", "POST");
    expect(posts).toHaveLength(2);
    expect(posts.map((c) => c.body?.categoryId)).toEqual([7, 7]);
    expect(await pageWarnsSettled()).toBe(false);
  });

  it("a refusal shows the server's reason", async () => {
    categoryAnswer = { status: 400, body: { error: "ชื่อหมวดหมู่ยาวเกิน 255 ตัวอักษร" } };
    await openCreate();
    await waitFor(() => expect(categoryTrigger().textContent).toContain("Scales"));
    await pickPicture();
    type(TITLE_TH, "เครื่องชั่งใหม่");
    await chooseNewCategory();
    type(NEW_CAT_TH, "ใหม่");
    type(NEW_CAT_EN, "Fresh");
    press(SAVE_CREATE);
    await waitFor(() => expect(dialogText()).toContain("ชื่อหมวดหมู่ยาวเกิน 255 ตัวอักษร"));
    expect(callsTo("/api/products", "POST")).toHaveLength(0);
  });
});

describe("where the two forms lead back to — the product list on /products", () => {
  const BACK = "← กลับหน้าจัดการสินค้า";

  it("/create-product: the back link goes to /products, in the new words, and the guard still asks when there is unsaved work", async () => {
    await openCreate();
    await waitFor(() => expect(categoryTrigger().textContent).toContain("Scales"));
    const back = screen.getByRole("link", { name: BACK });
    expect(back).toHaveAttribute("href", "/products");
    expect(screen.queryByText("← กลับหน้าแรก")).toBeNull();

    // A plain link: leaving by it is a page load, which the browser's own
    // question (beforeunload) covers — armed as soon as there is unsaved work.
    expect(back.tagName).toBe("A");
    expect(pageWarns()).toBe(false);
    type(TITLE_TH, "เครื่องชั่งใหม่");
    expect(pageWarns()).toBe(true);
  });

  it("/edit-product: the back link goes to /products, in the new words, and the guard still asks when there is unsaved work", async () => {
    await openEdit();
    const back = screen.getByRole("link", { name: BACK });
    expect(back).toHaveAttribute("href", "/products");
    expect(screen.queryByText("← กลับหน้าแรก")).toBeNull();

    expect(back.tagName).toBe("A");
    expect(pageWarns()).toBe(false);
    type(TITLE_TH, "เครื่องชั่งใหม่");
    expect(pageWarns()).toBe(true);
  });

  it("/edit-product: a saved product leaves for /products after its moment on the page", async () => {
    await openEdit();
    type(TITLE_TH, "เครื่องชั่งใหม่");
    press(SAVE_EDIT);
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/products"));
    expect(nav.router.push).not.toHaveBeenCalledWith("/#products");
    expect(await pageWarnsSettled()).toBe(false);
  });

  it("/edit-product: after the old-picture question it leaves for /products too", async () => {
    saveAnswers = [{ status: 200, body: { orphanedImages: ["https://res.cloudinary.com/old.jpg"] } }];
    await openEdit();
    type(TITLE_TH, "เครื่องชั่งใหม่");
    press(SAVE_EDIT);
    await waitFor(() => expect(screen.getByText("เก็บไว้ไม่ลบ")).toBeInTheDocument());
    expect(nav.router.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("เก็บไว้ไม่ลบ"));
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/products"));
    expect(nav.router.push).not.toHaveBeenCalledWith("/#products");
  });

  it("/edit-product: a product that cannot be found sends the admin to /products", async () => {
    productStatus = 404;
    const params = Promise.resolve({ id: "p1" });
    await act(async () => {
      render(
        <Suspense fallback={null}>
          <EditProduct params={params} />
        </Suspense>
      );
      await params;
    });
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/products"));
    expect(nav.router.push).not.toHaveBeenCalledWith("/#products");
  });
});
