/**
 * /showcase/[id] in edit mode — "👁 ดูตัวอย่าง" (editor step 3.5).
 *
 * The button on the save bar shows the page EXACTLY as a visitor will see it — the title as the heading,
 * the product badge, the blocks drawn by ContentBlockList with `editing` off — from the edit as it is now,
 * without saving or sending anything. "กลับไปแก้ไข" (banner and bar) comes back to the editors with
 * everything as it was.
 *
 * The editors stay MOUNTED while the preview is up and are only hidden (the `hidden` attribute): unmounting
 * Quill would lose its undo history and re-normalise its HTML, which could mark a clean page as changed.
 * The preview's own list uses the id prefix `preview-block-`, so the two lists never share an id.
 */
import { screen, fireEvent, waitFor, cleanup, configure, within, render } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() },
}));
const editors = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/showcase/c1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true }),
}));
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));
vi.mock("@/app/components/Navbar", () => ({ default: () => null }));
vi.mock("@/app/components/Footer", () => ({ default: () => null }));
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

import ContentProductBadge from "@/app/components/contentBlocks/ContentProductBadge";
import {
  BLOCK_EDITOR,
  PRODUCTS,
  SAVED_TITLE,
  TITLE_EDITOR,
  barState,
  block,
  blockOrder,
  cancelButton,
  enterEditMode,
  renderShowcaseEditor,
  saveButton,
  settle,
  toastText,
} from "../helpers/showcaseEditorPage";

const CLEAN = "ยังไม่มีการแก้ไข";
const DIRTY = "มีการแก้ไขที่ยังไม่ได้บันทึก";
const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
const NEW_TITLE = "<p>หัวข้อใหม่</p>";
const NEW_TEXT = "<p>ข้อความที่พิมพ์ใหม่</p>";

let scrollTo: ReturnType<typeof vi.fn>;
const realScrollTo = window.scrollTo;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  scrollTo = vi.fn();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  editors.mounts = 0;
  editors.unmounts = 0;
  nav.router.push.mockReset();
  nav.router.refresh.mockReset();
});
afterEach(() => {
  cleanup();
  window.scrollTo = realScrollTo;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ─── what is on the screen ───────────────────────────────────────────────────

const previewButton = () => screen.getByRole("button", { name: "ดูตัวอย่าง" }) as HTMLButtonElement;
/** The bar fixed to the bottom, and its button that goes back while a preview is up. */
const barRoot = () => screen.getByRole("status").closest("div.fixed") as HTMLElement;
const barBack = () => within(barRoot()).getByRole("button", { name: "กลับไปแก้ไข" });
const previewSection = () => screen.queryByTestId("editor-preview");
const banner = () => screen.queryByTestId("editor-preview-banner");
const bannerBack = () => within(screen.getByTestId("editor-preview-banner")).getByRole("button", { name: "กลับไปแก้ไข" });
/** A block of the PREVIEW's list (the editors' list keeps `block-<id>`). */
const pBlock = (id: string) => document.getElementById(`preview-block-${id}`) as HTMLElement;
const pIds = () => Array.from(document.querySelectorAll('[id^="preview-block-"]')).map((el) => el.id.slice("preview-block-".length));
const hiddenByAncestor = (el: Element) => el.closest("[hidden]") !== null;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

/** The big pictures of a gallery, as a visitor sees it: not the 96 px thumbnails, not the hidden ones. */
const bigPictures = (root: HTMLElement) =>
  Array.from(root.querySelectorAll("img")).filter((img) => img.getAttribute("sizes") !== "96px" && !img.className.includes("opacity-0"));
const thumbnails = (root: HTMLElement) => Array.from(root.querySelectorAll("img")).filter((img) => img.getAttribute("sizes") === "96px");
const fileNameOf = (img: Element) => /mycom\/([^./]+)/.exec(decodeURIComponent(img.getAttribute("src") ?? ""))?.[1] ?? "";

/** The page with the edits most tests start from: a new title, a new first text, a gallery with C first, a description. */
async function editedPage(opts: Parameters<typeof renderShowcaseEditor>[0] = {}) {
  const page = renderShowcaseEditor(opts);
  await enterEditMode();
  type(screen.getByTestId(TITLE_EDITOR), NEW_TITLE);
  type(screen.getAllByTestId(BLOCK_EDITOR)[0], NEW_TEXT);
  const tiles = within(block("g1")).getAllByTestId("gallery-tile");
  fireEvent.click(within(tiles[1]).getByRole("button", { name: "ตั้งเป็นรูปแรก" }));
  type(within(block("i1")).getByLabelText("คำอธิบายรูป"), "รูปที่พิมพ์คำอธิบาย");
  return page;
}

/** The edits of editedPage, on a page that is already in edit mode. */
function editedPageEdits() {
  type(screen.getByTestId(TITLE_EDITOR), NEW_TITLE);
  type(screen.getAllByTestId(BLOCK_EDITOR)[0], NEW_TEXT);
}

// ─── the button ──────────────────────────────────────────────────────────────

describe("the ดูตัวอย่าง button", () => {
  it("a visitor's page has no such button and no preview", async () => {
    renderShowcaseEditor();
    await screen.findByRole("button", { name: /แก้ไข$/ });
    expect(screen.queryByRole("button", { name: "ดูตัวอย่าง" })).toBeNull();
    expect(previewSection()).toBeNull();
    expect(banner()).toBeNull();
  });

  it("edit mode: on the save bar, left of ยกเลิก; no preview, nothing hidden, aria-pressed is false", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    expect(within(barRoot()).getByRole("button", { name: "ดูตัวอย่าง" })).toBe(previewButton());
    expect(previewButton().compareDocumentPosition(cancelButton()) & FOLLOWING).toBeTruthy();
    expect(previewButton().compareDocumentPosition(saveButton()) & FOLLOWING).toBeTruthy();
    expect(previewButton().getAttribute("aria-pressed")).toBe("false");
    expect(previewSection()).toBeNull();
    expect(banner()).toBeNull();
    expect(document.querySelector("[hidden]")).toBeNull();
    expect(screen.getByTestId(TITLE_EDITOR)).toBeVisible();
  });

  it("pressing it scrolls to the top of the page; so does coming back", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(previewButton());
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0 });
    fireEvent.click(barBack());
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0 });
  });

  it("while previewing the bar's button says กลับไปแก้ไข (aria-pressed true) and goes back", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(previewButton());
    expect(screen.queryByRole("button", { name: "ดูตัวอย่าง" })).toBeNull();
    expect(barBack().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(barBack());
    expect(previewButton().getAttribute("aria-pressed")).toBe("false");
  });
});

// ─── what the preview shows ──────────────────────────────────────────────────

describe("the preview shows the edit as a visitor will see it", () => {
  it("the banner, the heading with the typed title, the product's badge, and the blocks as typed", async () => {
    await editedPage();
    fireEvent.click(previewButton());
    const view = within(screen.getByTestId("editor-preview"));

    expect(view.getByTestId("editor-preview-banner").textContent).toContain("ตัวอย่าง — หน้าตาแบบที่ลูกค้าจะเห็น ยังไม่ได้บันทึก");
    const heading = view.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("หัวข้อใหม่");
    expect(heading.className).toBe("rich-text text-3xl sm:text-4xl font-bold text-gray-900 wrap-break-word");
    // the badge: the product's name, and the English name beside it
    expect(view.getByText("เครื่องชั่ง A").closest("span.rounded-xl")).not.toBeNull();
    expect(view.getByText("Scale A")).toBeInTheDocument();

    expect(pIds()).toEqual(["t1", "i1", "g1", "ti1", "i2"]);
    expect(pBlock("t1").textContent).toContain("ข้อความที่พิมพ์ใหม่");
    expect(pBlock("t1").textContent).not.toContain("ข้อความแรก");
  });

  it("the badge is the EDIT's product, not the saved one", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    // The picker: open it, choose the other scale.
    fireEvent.click(await screen.findByRole("button", { name: /Scale A/ }));
    fireEvent.click(await screen.findByText("Scale B"));
    fireEvent.click(previewButton());
    const view = within(screen.getByTestId("editor-preview"));
    expect(view.getByText("เครื่องชั่ง B")).toBeInTheDocument();
    expect(view.queryByText("เครื่องชั่ง A")).toBeNull();
  });

  it("no product: no badge (the heading is the last thing in the header)", async () => {
    renderShowcaseEditor({ productId: null });
    await enterEditMode();
    fireEvent.click(previewButton());
    const heading = within(screen.getByTestId("editor-preview")).getByRole("heading", { level: 1 });
    expect(heading.nextElementSibling).toBeNull();
    expect(within(screen.getByTestId("editor-preview")).queryByText("Scale A")).toBeNull();
  });

  it("the badge is the shared component's: the visitor's page and the preview draw the very same markup", async () => {
    renderShowcaseEditor();
    await screen.findByRole("button", { name: /แก้ไข$/ });
    const visitorBadge = document.querySelector("h1")!.nextElementSibling!.outerHTML;
    const standalone = render(<ContentProductBadge productId="p1" products={PRODUCTS} lang="th" />).container.innerHTML;
    expect(visitorBadge).toBe(standalone);
    expect(visitorBadge).toContain("เครื่องชั่ง A");
    expect(visitorBadge).toContain('<span class="text-sm text-gray-500">Scale A</span>');
  });

  it("the edit's gallery order and descriptions are in the preview: the new first picture is the big one, its alt is what was typed", async () => {
    await editedPage();
    fireEvent.click(previewButton());
    // gallery g1 was [B, C, LOCAL]; C is now first
    expect(thumbnails(pBlock("g1")).map(fileNameOf)).toEqual(["c", "b", ""]);
    expect(bigPictures(pBlock("g1")).map(fileNameOf)).toEqual(["c"]);
    expect(pBlock("i1").querySelector("img")!.getAttribute("alt")).toBe("รูปที่พิมพ์คำอธิบาย");
    // a picture nobody described keeps the page's own alt
    expect(pBlock("i2").querySelector("img")!.getAttribute("alt")).toBe(`${SAVED_TITLE} – เครื่องชั่ง A (Scale A)`);
  });

  it("has no edit control at all: no ▲ ▼ ⚙ ✕, no inserter, no tiles, no description field, no editor", async () => {
    await editedPage();
    fireEvent.click(previewButton());
    const view = within(screen.getByTestId("editor-preview"));
    for (const title of ["เลื่อนบล็อกขึ้น", "เลื่อนบล็อกลง", "ตั้งค่าบล็อกนี้", "ลบบล็อกนี้"]) expect(view.queryByTitle(title)).toBeNull();
    expect(view.queryByText("+ เพิ่มตรงนี้")).toBeNull();
    expect(view.queryByText("เพิ่มบล็อกท้ายหน้า")).toBeNull();
    expect(view.queryAllByTestId("gallery-tile")).toHaveLength(0);
    expect(view.queryByLabelText("คำอธิบายรูป")).toBeNull();
    expect(view.queryByText("🔄 เปลี่ยนรูป")).toBeNull();
    expect(view.queryAllByRole("textbox")).toHaveLength(0);
    // …but what a visitor can press is there: the picture's enlarge buttons
    expect(view.getAllByTestId("enlarge-picture").length).toBeGreaterThan(0);
  });

  it("a clean preview draws the same heading, badge and blocks as the visitor's page (only the ids differ)", async () => {
    renderShowcaseEditor();
    await screen.findByRole("button", { name: /แก้ไข$/ });
    const visitorHeading = document.querySelector("h1")!;
    const visitorH1 = visitorHeading.outerHTML;
    const visitorBadge = visitorHeading.nextElementSibling!.outerHTML;
    const visitorBlocks = block("t1").parentElement!.innerHTML;

    await enterEditMode();
    fireEvent.click(previewButton());
    const heading = within(screen.getByTestId("editor-preview")).getByRole("heading", { level: 1 });
    expect(heading.outerHTML).toBe(visitorH1);
    expect(heading.nextElementSibling!.outerHTML).toBe(visitorBadge);
    expect(pBlock("t1").parentElement!.innerHTML).toBe(visitorBlocks.split('id="block-').join('id="preview-block-'));
  });

  it("an empty page previews as a visitor's empty page (ไม่มีบล็อกใดแล้ว); the start panel is not in the preview", async () => {
    renderShowcaseEditor({ blocks: [] });
    fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
    await screen.findByRole("status");
    fireEvent.click(previewButton());
    const view = within(screen.getByTestId("editor-preview"));
    expect(view.getByText("ไม่มีบล็อกใดแล้ว")).toBeInTheDocument();
    expect(view.queryByRole("heading", { name: "เริ่มจากเลือกบล็อกแรก" })).toBeNull();
    expect(pIds()).toEqual([]);
  });

  it("the related products and the footer links are not part of the edit: not in the preview either", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(previewButton());
    expect(screen.queryByText("+ Create New Content")).toBeNull();
    expect(screen.queryByRole("region", { name: "สินค้าที่เกี่ยวข้อง" })).toBeNull();
    // the header's action buttons stay away while editing, preview included
    expect(screen.queryByRole("button", { name: /ลบ Content/ })).toBeNull();
    // (the bar's and the banner's กลับไปแก้ไข also end in แก้ไข: it is the header's own แก้ไข that must be gone)
    const own = screen.queryAllByRole("button", { name: /แก้ไข$/ }).filter((b) => !(b.textContent ?? "").includes("กลับไปแก้ไข") && b.getAttribute("aria-label") !== "กลับไปแก้ไข");
    expect(own).toHaveLength(0);
  });
});

// ─── the editors stay where they are ─────────────────────────────────────────

describe("the editors are hidden, never unmounted", () => {
  it("the title editor and every block's editor are the SAME elements before, during and after — mounted once, never unmounted", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    const title = screen.getByTestId(TITLE_EDITOR);
    const blockEditors = screen.getAllByTestId(BLOCK_EDITOR);
    expect(blockEditors).toHaveLength(2);
    const mounted = editors.mounts;
    expect(mounted).toBe(3);
    expect(editors.unmounts).toBe(0);

    fireEvent.click(previewButton());
    expect(editors.mounts).toBe(mounted);
    expect(editors.unmounts).toBe(0);
    expect(screen.getByTestId(TITLE_EDITOR)).toBe(title);
    expect(screen.getAllByTestId(BLOCK_EDITOR)).toEqual(blockEditors);
    for (const editor of [title, ...blockEditors]) {
      expect(editor).toBeInTheDocument();
      expect(hiddenByAncestor(editor)).toBe(true);
      expect(editor).not.toBeVisible();
    }

    fireEvent.click(barBack());
    expect(editors.mounts).toBe(mounted);
    expect(editors.unmounts).toBe(0);
    expect(screen.getByTestId(TITLE_EDITOR)).toBe(title);
    for (const editor of [title, ...blockEditors]) {
      expect(hiddenByAncestor(editor)).toBe(false);
      expect(editor).toBeVisible();
    }
  });

  it("everything meant for editing is hidden while previewing: the title, the picker, the orange note, the blocks' frames, the bar at the end", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    const edit = [
      screen.getByTestId(TITLE_EDITOR),
      screen.getByText("ผูกกับ Product (จำเป็น)"),
      screen.getByText(/โหมดแก้ไข — แก้ไขข้อความในแต่ละบล็อกได้โดยตรง/),
      screen.getByText("เพิ่มบล็อกท้ายหน้า"),
      block("t1"),
      block("g1"),
      block("i2"),
    ];
    for (const el of edit) expect(hiddenByAncestor(el)).toBe(false);
    fireEvent.click(previewButton());
    for (const el of edit) expect(hiddenByAncestor(el)).toBe(true);
    // read the way a screen reader reads the page, none of the edit controls is there
    expect(screen.queryAllByRole("button", { name: "ตั้งค่าบล็อกนี้" })).toHaveLength(0);
    expect(screen.queryAllByRole("button", { name: "+ เพิ่มตรงนี้" })).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /เพิ่มบล็อกข้อความ/ })).toBeNull();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    // and back
    fireEvent.click(barBack());
    for (const el of edit) expect(hiddenByAncestor(el)).toBe(false);
    expect(document.querySelector("[hidden]")).toBeNull();
  });

  it("the ids: the preview's blocks are preview-block-<id>, the hidden editor's are still block-<id>", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(previewButton());
    expect(pIds()).toEqual(["t1", "i1", "g1", "ti1", "i2"]);
    expect(blockOrder()).toEqual(["t1", "i1", "g1", "ti1", "i2"]);
    const all = Array.from(document.querySelectorAll("[id]")).map((el) => el.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it("coming back: the editors show what was typed, the preview and its banner are gone", async () => {
    await editedPage();
    for (const back of [bannerBack, barBack]) {
      fireEvent.click(previewButton());
      expect(banner()).not.toBeNull();
      fireEvent.click(back());
      expect(previewSection()).toBeNull();
      expect(banner()).toBeNull();
      expect((screen.getByTestId(TITLE_EDITOR) as HTMLInputElement).value).toBe(NEW_TITLE);
      expect((screen.getAllByTestId(BLOCK_EDITOR)[0] as HTMLInputElement).value).toBe(NEW_TEXT);
      expect(screen.getByTestId(TITLE_EDITOR)).toBeVisible();
      expect(previewButton().getAttribute("aria-pressed")).toBe("false");
    }
    // the edits are still the edits
    expect(blockOrder()).toEqual(["t1", "i1", "g1", "ti1", "i2"]);
    expect(within(block("g1")).getAllByTestId("gallery-tile")).toHaveLength(3);
  });
});

// ─── nothing changes by looking ──────────────────────────────────────────────

describe("previewing changes nothing", () => {
  it("a clean page stays clean through the preview, and back", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    expect(barState()).toBe(CLEAN);
    fireEvent.click(previewButton());
    expect(barState()).toBe(CLEAN);
    fireEvent.click(barBack());
    expect(barState()).toBe(CLEAN);
  });

  it("an unsaved page stays unsaved; undoing the edit afterwards still makes it clean", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    type(screen.getByTestId(TITLE_EDITOR), NEW_TITLE);
    expect(barState()).toBe(DIRTY);
    fireEvent.click(previewButton());
    expect(barState()).toBe(DIRTY);
    fireEvent.click(bannerBack());
    expect(barState()).toBe(DIRTY);
    type(screen.getByTestId(TITLE_EDITOR), SAVED_TITLE);
    expect(barState()).toBe(CLEAN);
  });

  it("nothing is sent: no request while previewing, going and coming", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    editedPageEdits();
    const before = page.fetchMock.mock.calls.length;
    fireEvent.click(previewButton());
    await settle();
    fireEvent.click(barBack());
    await settle();
    expect(page.fetchMock.mock.calls.length).toBe(before);
    expect(page.calls.puts).toHaveLength(0);
    expect(page.calls.deletes).toHaveLength(0);
  });
});

// ─── the primary button from the preview ─────────────────────────────────────

describe("บันทึก from the preview", () => {
  it("sends exactly what it sends from the editor, then ends the edit and the preview", async () => {
    const fromEditor = await editedPage();
    fireEvent.click(saveButton());
    await waitFor(() => expect(fromEditor.calls.puts).toHaveLength(1));
    const sentFromEditor = fromEditor.calls.puts[0];
    await settle();
    cleanup();

    const fromPreview = await editedPage();
    fireEvent.click(previewButton());
    expect(previewSection()).not.toBeNull();
    fireEvent.click(saveButton());
    await waitFor(() => expect(fromPreview.calls.puts).toHaveLength(1));
    expect(fromPreview.calls.puts[0]).toEqual(sentFromEditor);
    expect(sentFromEditor.title).toBe(NEW_TITLE);

    // saved: out of edit mode, no preview, no bar — and the next edit starts in the editors
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(previewSection()).toBeNull();
    expect(banner()).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
    await screen.findByRole("status");
    expect(previewSection()).toBeNull();
    expect(document.querySelector("[hidden]")).toBeNull();
    expect(previewButton().getAttribute("aria-pressed")).toBe("false");
  });

  it.each([
    ["no product", { productId: null as string | null }, "กรุณาเลือก Product ที่จะผูกกับ Content นี้"],
    ["an empty title", { title: "<p><br></p>" }, "กรุณากรอกหัวข้อคอนเทนต์"],
    ["a title over 255 characters", { title: `<p>${"ก".repeat(256)}</p>` }, "หัวข้อคอนเทนต์ต้องมีความยาวไม่เกิน 255 ตัวอักษร"],
  ])("a check that refuses (%s) first LEAVES the preview, then says why", async (_name, opts, message) => {
    const page = renderShowcaseEditor(opts);
    await enterEditMode();
    fireEvent.click(previewButton());
    expect(previewSection()).not.toBeNull();
    scrollTo.mockClear();

    fireEvent.click(saveButton());
    await waitFor(() => expect(toastText()).toContain(message));
    expect(previewSection()).toBeNull();
    expect(banner()).toBeNull();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    // the editors are in front again, ready to fix it
    expect(screen.getByTestId(TITLE_EDITOR)).toBeVisible();
    expect(previewButton().getAttribute("aria-pressed")).toBe("false");
    expect(page.calls.puts).toHaveLength(0);
  });

  it("a server that refuses leaves the preview as it is (the toast says why)", async () => {
    const page = renderShowcaseEditor();
    page.putAnswer.current = () => ({ ok: false, status: 500, json: async () => ({ error: "เซิร์ฟเวอร์ไม่ว่าง" }) }) as unknown as Response;
    await enterEditMode();
    type(screen.getByTestId(TITLE_EDITOR), NEW_TITLE);
    fireEvent.click(previewButton());
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastText()).toContain("เซิร์ฟเวอร์ไม่ว่าง"));
    expect(previewSection()).not.toBeNull();
    expect(barState()).toBe(DIRTY);
  });
});

// ─── ยกเลิก from the preview ─────────────────────────────────────────────────

describe("ยกเลิก from the preview", () => {
  it("asks as usual when there are edits: แก้ต่อ keeps the preview, ทิ้งการแก้ไข ends the edit and the preview", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    type(screen.getByTestId(TITLE_EDITOR), NEW_TITLE);
    fireEvent.click(previewButton());

    fireEvent.click(cancelButton());
    expect(await screen.findByText("ทิ้งการแก้ไขที่ยังไม่ได้บันทึก?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "แก้ต่อ" }));
    expect(screen.queryByText("ทิ้งการแก้ไขที่ยังไม่ได้บันทึก?")).toBeNull();
    expect(previewSection()).not.toBeNull();

    fireEvent.click(cancelButton());
    fireEvent.click(await screen.findByRole("button", { name: "ทิ้งการแก้ไข" }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(previewSection()).toBeNull();
    expect(banner()).toBeNull();
    // the saved page, as a visitor sees it
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(SAVED_TITLE);
    expect(screen.queryByRole("button", { name: "ดูตัวอย่าง" })).toBeNull();
  });

  it("a clean page: ยกเลิก leaves the edit at once, preview and all", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(previewButton());
    fireEvent.click(cancelButton());
    expect(screen.queryByText("ทิ้งการแก้ไขที่ยังไม่ได้บันทึก?")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(previewSection()).toBeNull();
    // the next edit starts in the editors, not in a preview
    fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
    await screen.findByRole("status");
    expect(previewSection()).toBeNull();
    expect(screen.getByTestId(TITLE_EDITOR)).toBeVisible();
  });
});

// ─── the full-screen picture ─────────────────────────────────────────────────

describe("a picture in the preview", () => {
  it("opens full screen from its enlarge button (it opens in edit mode only through the preview), and closing it leaves the preview up", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    // in the editors there is no enlarge button
    expect(within(block("i1")).queryByTestId("enlarge-picture")).toBeNull();
    fireEvent.click(previewButton());
    fireEvent.click(within(pBlock("i1")).getByTestId("enlarge-picture"));
    const viewed = (await screen.findByTestId("picture-viewer-image")) as HTMLImageElement;
    expect(decodeURIComponent(viewed.getAttribute("src") ?? "")).toContain("mycom/a.jpg");

    fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
    await waitFor(() => expect(screen.queryByTestId("picture-viewer-image")).toBeNull());
    expect(previewSection()).not.toBeNull();
  });

  it("going back to the editors closes a viewer that was left open (it does not come back with the next preview)", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(previewButton());
    // (the viewer has a role="status" of its own, so the bar's button is taken first)
    const back = barBack();
    fireEvent.click(within(pBlock("i1")).getByTestId("enlarge-picture"));
    await screen.findByTestId("picture-viewer-image");
    fireEvent.click(back);
    await waitFor(() => expect(screen.queryByTestId("picture-viewer-image")).toBeNull());
    fireEvent.click(previewButton());
    await settle();
    expect(screen.queryByTestId("picture-viewer-image")).toBeNull();
  });
});
