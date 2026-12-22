/**
 * /create-content — "👁 ดูตัวอย่าง" (editor step 3.5).
 *
 * The button on the save bar shows the page as a visitor will see it — the title as the heading, the
 * product's badge, the blocks drawn by ContentBlockList with `editing` off — from what is typed now,
 * without publishing or sending anything. "กลับไปแก้ไข" (banner and bar) comes back to the form with
 * everything as it was.
 *
 * The form stays MOUNTED while the preview is up and is only hidden (the `hidden` attribute): Quill would
 * lose its undo history if it were rebuilt, and the three file inputs must outlive an upload in flight.
 */
import { render, screen, fireEvent, waitFor, cleanup, configure, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() },
  search: { current: "productId=p1" },
}));
const editors = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/create-content",
  useSearchParams: () => new URLSearchParams(nav.search.current),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
// The editor (Quill) is not what is tested: an input that counts how often an editor is mounted / unmounted.
vi.mock("@/app/components/RichTextEditor", async () => {
  const { useEffect } = await import("react");
  function EditorMock({ value, onChange, placeholder }: { value: string; onChange: (html: string) => void; placeholder?: string }) {
    useEffect(() => {
      editors.mounts += 1;
      return () => {
        editors.unmounts += 1;
      };
    }, []);
    return <input data-testid={`rich:${placeholder}`} value={value} onChange={(e) => onChange(e.target.value)} />;
  }
  return { default: EditorMock };
});
// The embed watches the screen with an IntersectionObserver, which jsdom does not have.
vi.mock("@/app/components/YoutubeEmbed", () => ({
  default: ({ url }: { url: string }) => <div data-testid="youtube" data-url={url} />,
}));

import CreateContent from "@/app/create-content/page";

const TITLE = "rich:พิมพ์หัวข้อ...";
const BLOCK = "rich:พิมพ์ข้อความของคุณที่นี่...";
const PICTURE = "https://res.cloudinary.com/demo/image/upload/v1/mycom/new.jpg";
const CLEAN = "ยังไม่มีการแก้ไข";
const DIRTY = "มีการแก้ไขที่ยังไม่ได้บันทึก";
const COLUMN = "max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl mx-auto px-6 sm:px-10 lg:px-16";
const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;

let postBodies: Array<{ title: string; blocks: Array<Record<string, unknown>>; productId: string | null }>;
let fetchMock: ReturnType<typeof vi.fn>;
let scrollTo: ReturnType<typeof vi.fn>;
/** Every element scrollIntoView was called on, and whether it was inside a hidden element at that moment. */
let scrolled: Array<{ el: Element; hidden: boolean }>;
const realScrollTo = window.scrollTo;

function stubFetch() {
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
    if (url === "/api/contents" && init?.method === "POST") {
      postBodies.push(JSON.parse(String(init.body)));
      return reply({});
    }
    if (url === "/api/upload") return reply({ url: PICTURE });
    if (url === "/api/products") return reply([{ id: "p1", categoryId: 1, title_th: "ก", title_en: "Scale A", title_zh: "" }]);
    if (url === "/api/products/categories") return reply([{ id: 1, name_th: "ก", name_en: "Scales", name_zh: "" }]);
    return reply([]);
  });
  vi.stubGlobal("fetch", fetchMock);
}

beforeEach(() => {
  scrolled = [];
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
    scrolled.push({ el: this, hidden: this.closest("[hidden]") !== null });
  });
  scrollTo = vi.fn();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  postBodies = [];
  nav.search.current = "productId=p1";
  nav.router.push.mockReset();
  editors.mounts = 0;
  editors.unmounts = 0;
  window.history.replaceState(null, "", "/create-content");
  vi.stubGlobal("createImageBitmap", undefined);
  stubFetch();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  window.scrollTo = realScrollTo;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

// ─── what is on the screen ───────────────────────────────────────────────────

const blockIds = () => Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id.slice("block-".length));
const pIds = () => Array.from(document.querySelectorAll('[id^="preview-block-"]')).map((el) => el.id.slice("preview-block-".length));
const pBlock = (id: string) => document.getElementById(`preview-block-${id}`) as HTMLElement;
const fileInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
const toastText = () => (document.querySelector(".animate-slideUp, .animate-fade-in") as HTMLElement | null)?.textContent ?? "";
const previewButton = () => screen.getByRole("button", { name: "ดูตัวอย่าง" }) as HTMLButtonElement;
const barRoot = () => screen.getByRole("status").closest("div.fixed") as HTMLElement;
const barBack = () => within(barRoot()).getByRole("button", { name: "กลับไปแก้ไข" });
const barState = () => screen.getByRole("status").textContent;
const previewSection = () => screen.queryByTestId("editor-preview");
const banner = () => screen.queryByTestId("editor-preview-banner");
const bannerBack = () => within(screen.getByTestId("editor-preview-banner")).getByRole("button", { name: "กลับไปแก้ไข" });
const publishButton = () => screen.getByRole("button", { name: "เผยแพร่เนื้อหา" });
const hiddenByAncestor = (el: Element) => el.closest("[hidden]") !== null;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });

async function addText(text?: string) {
  fireEvent.click(screen.getByRole("button", { name: /เพิ่มบล็อกข้อความ/ }));
  const editors = await screen.findAllByTestId(BLOCK);
  const editor = editors[editors.length - 1];
  if (text !== undefined) type(editor, text);
  return editor as HTMLInputElement;
}

async function uploadPicture() {
  const before = blockIds().length;
  fireEvent.change(fileInputs()[0], { target: { files: [file("pic.jpg")] } });
  await waitFor(() => expect(blockIds()).toHaveLength(before + 1));
}

/** A page with a title and two text blocks, the product p1 (the badge's names load a moment after the page does). */
async function filledPage() {
  render(<CreateContent />);
  type(screen.getByTestId(TITLE), "<p>หัวข้อที่พิมพ์</p>");
  await addText("<p>ข้อความหนึ่ง</p>");
  await addText("<p>ข้อความสอง</p>");
  await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u) === "/api/products")).toBe(true));
}

// ─── the button ──────────────────────────────────────────────────────────────

describe("create-content — the ดูตัวอย่าง button", () => {
  it("on the save bar, left of เผยแพร่เนื้อหา (this page has no ยกเลิก); no preview, nothing hidden, aria-pressed false", () => {
    render(<CreateContent />);
    expect(within(barRoot()).getByRole("button", { name: "ดูตัวอย่าง" })).toBe(previewButton());
    expect(within(barRoot()).getAllByRole("button")).toHaveLength(2);
    expect(previewButton().compareDocumentPosition(publishButton()) & FOLLOWING).toBeTruthy();
    expect(previewButton().getAttribute("aria-pressed")).toBe("false");
    expect(previewSection()).toBeNull();
    expect(banner()).toBeNull();
    expect(document.querySelector("[hidden]")).toBeNull();
  });

  it("pressing it scrolls to the top of the page; so does coming back", () => {
    render(<CreateContent />);
    fireEvent.click(previewButton());
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0 });
    fireEvent.click(barBack());
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0 });
  });

  it("while previewing the bar's button says กลับไปแก้ไข (aria-pressed true)", () => {
    render(<CreateContent />);
    fireEvent.click(previewButton());
    expect(screen.queryByRole("button", { name: "ดูตัวอย่าง" })).toBeNull();
    expect(barBack().getAttribute("aria-pressed")).toBe("true");
  });
});

// ─── what the preview shows ──────────────────────────────────────────────────

describe("create-content — the preview shows what is typed, as a visitor will see it", () => {
  it("the banner (…ยังไม่ได้เผยแพร่), the heading with the typed title, the product's badge, and the blocks", async () => {
    await filledPage();
    fireEvent.click(previewButton());
    const view = within(screen.getByTestId("editor-preview"));

    expect(view.getByTestId("editor-preview-banner").textContent).toContain("ตัวอย่าง — หน้าตาแบบที่ลูกค้าจะเห็น ยังไม่ได้เผยแพร่");
    const heading = view.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("หัวข้อที่พิมพ์");
    expect(heading.className).toBe("rich-text text-3xl sm:text-4xl font-bold text-gray-900 wrap-break-word");
    // the badge — the product the page was opened for, found once the product list has loaded
    await waitFor(() => expect(view.getByText("ก").closest("span.rounded-xl")).not.toBeNull());
    expect(view.getByText("Scale A")).toBeInTheDocument();

    expect(pIds()).toHaveLength(2);
    expect(pBlock(pIds()[0]).textContent).toContain("ข้อความหนึ่ง");
    expect(pBlock(pIds()[1]).textContent).toContain("ข้อความสอง");
  });

  it("no product picked: no badge", async () => {
    nav.search.current = "";
    render(<CreateContent />);
    type(screen.getByTestId(TITLE), "<p>หัวข้อ</p>");
    fireEvent.click(previewButton());
    const heading = within(screen.getByTestId("editor-preview")).getByRole("heading", { level: 1 });
    expect(heading.nextElementSibling).toBeNull();
  });

  it("has no edit control at all: no ▲ ▼ ⚙ ✕, no inserter, no editor, no add bar", async () => {
    await filledPage();
    fireEvent.click(previewButton());
    const view = within(screen.getByTestId("editor-preview"));
    for (const title of ["เลื่อนบล็อกขึ้น", "เลื่อนบล็อกลง", "ตั้งค่าบล็อกนี้", "ลบบล็อกนี้"]) expect(view.queryByTitle(title)).toBeNull();
    expect(view.queryByText("+ เพิ่มตรงนี้")).toBeNull();
    expect(view.queryByText("เพิ่มบล็อกท้ายหน้า")).toBeNull();
    expect(view.queryAllByRole("textbox")).toHaveLength(0);
    expect(view.queryAllByRole("button").filter((b) => b.getAttribute("data-testid") !== "enlarge-picture")).toHaveLength(1); // the banner's กลับไปแก้ไข
  });

  it("an empty page previews as a visitor's empty page (ไม่มีบล็อกใดแล้ว); the start panel is not in the preview", () => {
    render(<CreateContent />);
    fireEvent.click(previewButton());
    const view = within(screen.getByTestId("editor-preview"));
    expect(view.getByText("ไม่มีบล็อกใดแล้ว")).toBeInTheDocument();
    expect(view.queryByRole("heading", { name: "เริ่มจากเลือกบล็อกแรก" })).toBeNull();
    expect(pIds()).toEqual([]);
  });

  it("is laid out in the real page's column: the same width and padding for the heading and for the blocks", async () => {
    await filledPage();
    fireEvent.click(previewButton());
    const heading = screen.getByTestId("editor-preview").querySelector("h1") as HTMLElement;
    const headerColumn = heading.closest("div.max-w-4xl") as HTMLElement;
    expect(headerColumn.className).toContain(COLUMN);
    expect(headerColumn.className).toContain("pt-8 sm:pt-12 pb-3 sm:pb-4");
    const blocksColumn = pBlock(pIds()[0]).closest("div.max-w-4xl") as HTMLElement;
    expect(blocksColumn.className).toContain(COLUMN);
    expect(blocksColumn.className).toContain("pt-3 sm:pt-4 pb-6 sm:pb-10");
    // on a white page, as the real one
    expect(headerColumn.parentElement!.className).toContain("bg-white");
  });

  it("a picture's enlarge button opens it full screen (the viewer), and closing it leaves the preview up", async () => {
    render(<CreateContent />);
    await uploadPicture();
    fireEvent.click(previewButton());
    fireEvent.click(within(pBlock(pIds()[0])).getByTestId("enlarge-picture"));
    const viewed = (await screen.findByTestId("picture-viewer-image")) as HTMLImageElement;
    expect(decodeURIComponent(viewed.getAttribute("src") ?? "")).toContain("mycom/new.jpg");
    fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
    await waitFor(() => expect(screen.queryByTestId("picture-viewer-image")).toBeNull());
    expect(previewSection()).not.toBeNull();
  });

  it("going back closes a viewer left open", async () => {
    render(<CreateContent />);
    await uploadPicture();
    fireEvent.click(previewButton());
    // (the viewer has a role="status" of its own, so the bar's button is taken first)
    const back = barBack();
    fireEvent.click(within(pBlock(pIds()[0])).getByTestId("enlarge-picture"));
    await screen.findByTestId("picture-viewer-image");
    fireEvent.click(back);
    await waitFor(() => expect(screen.queryByTestId("picture-viewer-image")).toBeNull());
    fireEvent.click(previewButton());
    await new Promise((r) => setTimeout(r, 60));
    expect(screen.queryByTestId("picture-viewer-image")).toBeNull();
  });
});

// ─── the form stays where it is ──────────────────────────────────────────────

describe("create-content — the form is hidden, never unmounted", () => {
  it("the editors are the SAME elements before, during and after — mounted once, never unmounted; the three file inputs too", async () => {
    await filledPage();
    const title = screen.getByTestId(TITLE);
    const blockEditors = screen.getAllByTestId(BLOCK);
    const inputs = fileInputs();
    expect(inputs).toHaveLength(3);
    const mounted = editors.mounts;
    expect(editors.unmounts).toBe(0);

    fireEvent.click(previewButton());
    expect(editors.mounts).toBe(mounted);
    expect(editors.unmounts).toBe(0);
    expect(screen.getByTestId(TITLE)).toBe(title);
    expect(screen.getAllByTestId(BLOCK)).toEqual(blockEditors);
    expect(fileInputs()).toEqual(inputs);
    for (const el of [title, ...blockEditors]) {
      expect(hiddenByAncestor(el)).toBe(true);
      expect(el).not.toBeVisible();
    }

    fireEvent.click(barBack());
    expect(editors.mounts).toBe(mounted);
    expect(editors.unmounts).toBe(0);
    expect(screen.getByTestId(TITLE)).toBe(title);
    for (const el of [title, ...blockEditors]) {
      expect(hiddenByAncestor(el)).toBe(false);
      expect(el).toBeVisible();
    }
    expect(document.querySelector("[hidden]")).toBeNull();
  });

  it("the whole form is hidden while previewing: the heading, the title and product cards, the blocks' frames, the bar at the end, the way home", async () => {
    await filledPage();
    const form = [
      screen.getByRole("heading", { level: 1, name: "สร้างเนื้อหาใหม่" }),
      screen.getByText("ผูกกับ Product (จำเป็น)"),
      screen.getByText("เพิ่มบล็อกท้ายหน้า"),
      screen.getByRole("link", { name: "← กลับหน้าแรก" }),
      document.getElementById(`block-${blockIds()[0]}`) as HTMLElement,
    ];
    for (const el of form) expect(hiddenByAncestor(el)).toBe(false);
    fireEvent.click(previewButton());
    for (const el of form) expect(hiddenByAncestor(el)).toBe(true);
    // read the way a screen reader reads the page, none of the form's controls is there
    expect(screen.queryAllByRole("button", { name: "ตั้งค่าบล็อกนี้" })).toHaveLength(0);
    expect(screen.queryAllByRole("button", { name: "+ เพิ่มตรงนี้" })).toHaveLength(0);
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    fireEvent.click(bannerBack());
    for (const el of form) expect(hiddenByAncestor(el)).toBe(false);
  });

  it("the ids: the preview's blocks are preview-block-<id>, the hidden form's are still block-<id>, and no id is on the page twice", async () => {
    await filledPage();
    const editing = blockIds();
    fireEvent.click(previewButton());
    expect(blockIds()).toEqual(editing);
    expect(pIds()).toEqual(editing);
    const all = Array.from(document.querySelectorAll("[id]")).map((el) => el.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it("coming back (banner or bar): the form shows what was typed, the preview and its banner are gone", async () => {
    await filledPage();
    for (const back of [bannerBack, barBack]) {
      fireEvent.click(previewButton());
      expect(banner()).not.toBeNull();
      fireEvent.click(back());
      expect(previewSection()).toBeNull();
      expect(banner()).toBeNull();
      expect((screen.getByTestId(TITLE) as HTMLInputElement).value).toBe("<p>หัวข้อที่พิมพ์</p>");
      expect(screen.getAllByTestId(BLOCK).map((e) => (e as HTMLInputElement).value)).toEqual(["<p>ข้อความหนึ่ง</p>", "<p>ข้อความสอง</p>"]);
      expect(screen.getByTestId(TITLE)).toBeVisible();
      expect(previewButton().getAttribute("aria-pressed")).toBe("false");
    }
  });
});

// ─── nothing changes by looking ──────────────────────────────────────────────

describe("create-content — previewing changes nothing", () => {
  it("a clean page stays clean, an unsaved page stays unsaved", async () => {
    render(<CreateContent />);
    expect(barState()).toBe(CLEAN);
    fireEvent.click(previewButton());
    expect(barState()).toBe(CLEAN);
    fireEvent.click(barBack());
    expect(barState()).toBe(CLEAN);

    type(screen.getByTestId(TITLE), "<p>หัวข้อ</p>");
    expect(barState()).toBe(DIRTY);
    fireEvent.click(previewButton());
    expect(barState()).toBe(DIRTY);
    fireEvent.click(bannerBack());
    expect(barState()).toBe(DIRTY);
  });

  it("nothing is sent: no request while previewing, going and coming", async () => {
    await filledPage();
    const before = fetchMock.mock.calls.length;
    fireEvent.click(previewButton());
    await new Promise((r) => setTimeout(r, 60));
    fireEvent.click(barBack());
    await new Promise((r) => setTimeout(r, 60));
    expect(fetchMock.mock.calls.length).toBe(before);
    expect(postBodies).toHaveLength(0);
  });
});

// ─── the primary button from the preview ─────────────────────────────────────

describe("create-content — เผยแพร่เนื้อหา from the preview", () => {
  it("posts exactly what it posts from the form", async () => {
    // from the form
    await filledPage();
    fireEvent.click(publishButton());
    await waitFor(() => expect(postBodies).toHaveLength(1));
    const strip = (body: (typeof postBodies)[number]) => ({
      title: body.title,
      productId: body.productId,
      blocks: body.blocks.map((b) => Object.fromEntries(Object.entries(b).filter(([key]) => key !== "id"))),
    });
    const fromForm = strip(postBodies[0]);
    cleanup();
    postBodies = [];

    // from the preview
    await filledPage();
    fireEvent.click(previewButton());
    fireEvent.click(publishButton());
    await waitFor(() => expect(postBodies).toHaveLength(1));
    expect(strip(postBodies[0])).toEqual(fromForm);
    expect(fromForm.title).toBe("<p>หัวข้อที่พิมพ์</p>");
    expect(fromForm.productId).toBe("p1");
    expect(nav.router.push).toHaveBeenCalledWith(expect.stringMatching(/^\/showcase\//));
  });

  it("no product: the preview is left FIRST, then the toast, then the picker's card is scrolled to — with the card on the screen", async () => {
    nav.search.current = "";
    render(<CreateContent />);
    type(screen.getByTestId(TITLE), "<p>หัวข้อ</p>");
    await addText("<p>ข้อความ</p>");
    fireEvent.click(previewButton());
    expect(previewSection()).not.toBeNull();
    scrolled = [];

    fireEvent.click(publishButton());
    expect(toastText()).toContain("กรุณาเลือกสินค้าที่จะผูกกับเนื้อหานี้");
    expect(previewSection()).toBeNull();
    const card = screen.getByText("ผูกกับ Product (จำเป็น)").parentElement as HTMLElement;
    const toCard = scrolled.filter((s) => s.el === card);
    expect(toCard).toHaveLength(1);
    // it was scrolled to when it was no longer inside a hidden element
    expect(toCard[0].hidden).toBe(false);
    expect(postBodies).toHaveLength(0);
    expect(screen.getByTestId(TITLE)).toBeVisible();
  });

  it.each([
    ["an empty title", "", "<p>ข้อความ</p>", "กรุณากรอกหัวข้อคอนเทนต์"],
    ["no block", "<p>หัวข้อ</p>", null, "กรุณาเพิ่มเนื้อหาอย่างน้อย 1 บล็อก"],
  ])("%s: the preview is left first, then the toast says why", async (_name, title, text, message) => {
    render(<CreateContent />);
    if (title) type(screen.getByTestId(TITLE), title);
    if (text) await addText(text);
    fireEvent.click(previewButton());
    expect(previewSection()).not.toBeNull();
    scrollTo.mockClear();

    fireEvent.click(publishButton());
    expect(toastText()).toContain(message);
    expect(previewSection()).toBeNull();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    expect(screen.getByTestId(TITLE)).toBeVisible();
    expect(postBodies).toHaveLength(0);
  });

  it("a title over 255 characters: the preview is left first, then the error box says why", async () => {
    render(<CreateContent />);
    type(screen.getByTestId(TITLE), `<p>${"ก".repeat(256)}</p>`);
    await addText("<p>ข้อความ</p>");
    fireEvent.click(previewButton());
    fireEvent.click(publishButton());
    expect(await screen.findByText("หัวข้อคอนเทนต์ต้องมีความยาวไม่เกิน 255 ตัวอักษร")).toBeInTheDocument();
    expect(previewSection()).toBeNull();
    expect(postBodies).toHaveLength(0);
  });
});
