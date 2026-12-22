/* eslint-disable @next/next/no-html-link-for-pages -- plain <a> on purpose: the hook must hold back any link of the site, not only next/link ones. */
/**
 * /showcase/[id] editor — the save bar, "ยกเลิก" that asks, and leaving that warns.
 *
 *  · The bar below the page (EditorSaveBar) shows in edit mode only, says whether
 *    there is anything to save, and has the page's two buttons; the header's own
 *    ยกเลิก / 💾 บันทึก are gone.
 *  · "Dirty" is the title, the blocks or the product differing from the saved
 *    page. ยกเลิก on a dirty page asks first; on a clean one it leaves at once.
 *  · While editing and dirty the tab warns on close / reload (beforeunload), and a
 *    click on a link of the site — the navbar's too — opens the leave dialog
 *    instead of navigating.
 */
import { screen, fireEvent, waitFor, cleanup, configure, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EDITOR_SAVE_BAR_ATTRIBUTE } from "@/app/components/EditorSaveBar";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() },
}));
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
// The site's own navbar: plain links, which know nothing about this page's edits.
vi.mock("@/app/components/Navbar", () => ({
  default: () => (
    <nav>
      <a href="/products">สินค้า</a>
      <a href="/products" target="_blank" rel="noreferrer">สินค้า (แท็บใหม่)</a>
      <a href="/showcase/c1#related">ไปที่สินค้าที่เกี่ยวข้อง</a>
    </nav>
  ),
}));
vi.mock("@/app/components/Footer", () => ({ default: () => null }));
vi.mock("@/app/components/RichTextEditor", async () => (await import("../helpers/showcaseEditorPage")).richTextEditorMock);

import {
  BLOCK_EDITOR,
  SAVED_TITLE,
  TITLE_EDITOR,
  barState,
  block,
  blockOrder,
  cancelButton,
  clickLink,
  deleteBlock,
  enterEditMode,
  moveBlock,
  renderShowcaseEditor,
  saveButton,
  settle,
  tabClosing,
  thumbnailCrosses,
  toastEl,
  toastText,
  upload,
} from "../helpers/showcaseEditorPage";

const reply = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

const CLEAN = "ยังไม่มีการแก้ไข";
const DIRTY = "มีการแก้ไขที่ยังไม่ได้บันทึก";
const LEAVE_TITLE = "มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก";
const ASK_TITLE = "ทิ้งการแก้ไขที่ยังไม่ได้บันทึก?";

const titleInput = () => screen.getByTestId(TITLE_EDITOR) as HTMLInputElement;
const typeTitle = (value: string) => fireEvent.change(titleInput(), { target: { value } });
const typeFirstBlock = (value: string) => fireEvent.change(screen.getAllByTestId(BLOCK_EDITOR)[0], { target: { value } });
const productsLink = () => screen.getByRole("link", { name: "สินค้า" });
const leaveDialogOpen = () => screen.queryByText(LEAVE_TITLE) !== null;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.history.replaceState(null, "", "/showcase/c1");
  nav.router.push.mockReset();
  nav.router.refresh.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("the save bar", () => {
  it("is not on the page while the page is only being read", async () => {
    renderShowcaseEditor();
    await screen.findByRole("button", { name: /แก้ไข$/ });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: "บันทึก" })).toBeNull();
    expect(screen.queryByRole("button", { name: "ยกเลิก" })).toBeNull();
  });

  it("appears in edit mode with the two buttons — and the header's own are gone", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    expect(barState()).toBe(CLEAN);
    // One of each: the bar's. The header used to carry "ยกเลิก" and "💾 บันทึก".
    expect(screen.getAllByRole("button", { name: "ยกเลิก" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /บันทึก/ })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "💾 บันทึก" })).toBeNull();
    expect(saveButton().className).toContain("bg-orange-500");
  });

  it("goes when the edit ends", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(cancelButton());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.getByRole("button", { name: /แก้ไข$/ })).toBeInTheDocument();
  });

  it("says there is something to save once anything is changed, and not when it is changed back", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้ออื่น");
    expect(barState()).toBe(DIRTY);
    typeTitle(SAVED_TITLE);
    expect(barState()).toBe(CLEAN);
  });

  it("says a picture is uploading, and the save button is off until it is in", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    page.holdUploads.current = true;
    typeTitle("หัวข้ออื่น");
    await upload(1);
    await waitFor(() => expect(barState()).toBe("กำลังอัปโหลดรูป…"));
    expect(saveButton().disabled).toBe(true);
    expect(cancelButton().disabled).toBe(false);

    page.holdUploads.current = false;
    act(() => page.holdUploads.release());
    await waitFor(() => expect(barState()).toBe(DIRTY));
    expect(saveButton().disabled).toBe(false);
  });

  it("says it is saving, and both buttons are off until the answer", async () => {
    const page = renderShowcaseEditor();
    let answer: () => void = () => undefined;
    page.putAnswer.current = (body) =>
      new Promise((resolve) => {
        answer = () => resolve(reply({ id: "c1", title: body.title, blocks: body.blocks, createdAt: "x", productId: "p1" }));
      });
    await enterEditMode();
    typeTitle("หัวข้ออื่น");
    fireEvent.click(saveButton());
    await waitFor(() => expect(saveButton().textContent).toBe("กำลังบันทึก..."));
    expect(saveButton().disabled).toBe(true);
    expect(cancelButton().disabled).toBe(true);
    await act(async () => answer());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("the document leaves room for the bar (through <html>, see EditorSaveBar), in edit mode only", async () => {
    renderShowcaseEditor();
    const marked = () => document.documentElement.hasAttribute(EDITOR_SAVE_BAR_ATTRIBUTE);
    await screen.findByRole("button", { name: /แก้ไข$/ });
    expect(marked()).toBe(false);
    await enterEditMode();
    expect(marked()).toBe(true);
    // Not twice: the page itself adds no bottom padding on top of the document\u0027s.
    const column = block("t1").parentElement!.parentElement!;
    expect(column.className).not.toMatch(/\bpb-/);
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    await waitFor(() => expect(marked()).toBe(false));
  });

  it("keeps a toast clear of it: at the top while the bar is there, at the bottom after", async () => {
    const page = renderShowcaseEditor();
    page.putAnswer.current = () => reply({ error: "บันทึกเนื้อหาไม่สำเร็จ" }, 500);
    await enterEditMode();
    typeTitle("หัวข้ออื่น");
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastText()).toContain("บันทึกเนื้อหาไม่สำเร็จ"));
    expect(toastEl()!.className).toContain("top-6");
    expect(toastEl()!.className).not.toContain("bottom-6");

    page.putAnswer.current = null;
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    await waitFor(() => expect(toastText()).toContain("บันทึกสำเร็จ"));
    expect(toastEl()!.className).toContain("bottom-6");
  });
});

describe("what makes the page dirty", () => {
  it("a new title", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    expect(barState()).toBe(DIRTY);
  });

  it("a block's text", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    typeFirstBlock("ข้อความใหม่");
    expect(barState()).toBe(DIRTY);
  });

  it("a block moved — and moved back", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    moveBlock("t1", "down");
    expect(barState()).toBe(DIRTY);
    moveBlock("t1", "up");
    expect(barState()).toBe(CLEAN);
  });

  it("a block deleted", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    await deleteBlock(0);
    await waitFor(() => expect(barState()).toBe(DIRTY));
  });

  it("a thumbnail taken off a gallery", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(thumbnailCrosses("g1")[0]);
    expect(barState()).toBe(DIRTY);
  });

  it("a picture uploaded", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    await upload(1);
    await waitFor(() => expect(page.calls.uploads).toHaveLength(1));
    await waitFor(() => expect(barState()).toBe(DIRTY));
  });

  it("another product", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(await screen.findByRole("button", { name: /Scale A/ }));
    fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText("Scale B"));
    expect(barState()).toBe(DIRTY);
  });

  it("not the editor rewriting the stored text as it opens it (nobody typed that)", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(screen.getByTestId("rewrite:หัวข้อ..."));
    fireEvent.click(screen.getAllByTestId("rewrite:พิมพ์ข้อความของคุณที่นี่...")[0]);
    expect(titleInput().value).toBe(`<p>${SAVED_TITLE}</p>`);
    expect(barState()).toBe(CLEAN);
    // The rewritten text is the page's starting point: a real change still counts …
    typeFirstBlock("<p>พิมพ์ต่อ</p>");
    expect(barState()).toBe(DIRTY);
    // … and putting it back to what the editor gave clears it.
    typeFirstBlock("<p>ข้อความแรก</p>");
    expect(barState()).toBe(CLEAN);
  });
});

describe("ยกเลิก", () => {
  it("clean: leaves edit mode at once, asking nothing", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(cancelButton());
    expect(screen.queryByText(ASK_TITLE)).toBeNull();
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("dirty: asks first, in the words of the owner's rule", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    fireEvent.click(cancelButton());
    expect(await screen.findByText(ASK_TITLE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ทิ้งการแก้ไข" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "แก้ต่อ" })).toBeInTheDocument();
    // Still editing behind the question.
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("แก้ต่อ keeps everything: the dialog goes, the edits stay", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    moveBlock("t1", "down");
    fireEvent.click(cancelButton());
    fireEvent.click(await screen.findByRole("button", { name: "แก้ต่อ" }));
    await waitFor(() => expect(screen.queryByText(ASK_TITLE)).toBeNull());
    expect(titleInput().value).toBe("หัวข้อใหม่");
    expect(blockOrder()[0]).toBe("i1");
    expect(barState()).toBe(DIRTY);
  });

  it("ทิ้งการแก้ไข restores the saved title and blocks, and the next edit starts clean", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    typeFirstBlock("ข้อความใหม่");
    moveBlock("t1", "down");
    await deleteBlock(1);
    fireEvent.click(cancelButton());
    fireEvent.click(await screen.findByRole("button", { name: "ทิ้งการแก้ไข" }));

    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(SAVED_TITLE);
    expect(blockOrder()).toEqual(["t1", "i1", "g1", "ti1", "i2"]);
    expect(document.body.textContent).toContain("ข้อความแรก");
    expect(page.calls.puts).toHaveLength(0);

    await enterEditMode();
    expect(barState()).toBe(CLEAN);
    expect(titleInput().value).toBe(SAVED_TITLE);
    expect((screen.getAllByTestId(BLOCK_EDITOR)[0] as HTMLInputElement).value).toBe("ข้อความแรก");
  });
});

describe("closing or reloading the tab", () => {
  it("is warned about only while editing with something unsaved", async () => {
    const page = renderShowcaseEditor();
    await screen.findByRole("button", { name: /แก้ไข$/ });
    expect(tabClosing()).toBe(false); // reading

    await enterEditMode();
    expect(tabClosing()).toBe(false); // editing, nothing changed

    typeTitle("หัวข้อใหม่");
    expect(tabClosing()).toBe(true); // unsaved

    typeTitle(SAVED_TITLE);
    expect(tabClosing()).toBe(false); // changed back

    typeTitle("หัวข้อใหม่");
    page.putAnswer.current = () => reply({ error: "ไม่สำเร็จ" }, 500);
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastText()).toContain("ไม่สำเร็จ"));
    expect(tabClosing()).toBe(true); // a failed save lost nothing, and nothing is saved

    page.putAnswer.current = null;
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    // Waited for as well: the listener is taken off in a passive effect, which may run
    // after the bar has left the screen (a loaded machine did exactly that once).
    await waitFor(() => expect(tabClosing()).toBe(false)); // saved
  });

  it("is not warned after the edits were thrown away", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    fireEvent.click(cancelButton());
    fireEvent.click(await screen.findByRole("button", { name: "ทิ้งการแก้ไข" }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    // The listener is taken off in a passive effect, which may run after the bar is gone.
    await waitFor(() => expect(tabClosing()).toBe(false));
  });
});

describe("a click on a link of the site", () => {
  it("while dirty: opens the leave dialog and does not navigate", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");

    expect(clickLink(productsLink())).toBe(true);
    expect(await screen.findByText(LEAVE_TITLE)).toBeInTheDocument();
    expect(nav.router.push).not.toHaveBeenCalled();
  });

  it("อยู่ต่อ: the dialog goes, the page and its edits stay", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    clickLink(productsLink());
    fireEvent.click(await screen.findByRole("button", { name: /อยู่ต่อในหน้านี้/ }));
    expect(leaveDialogOpen()).toBe(false);
    expect(titleInput().value).toBe("หัวข้อใหม่");
    expect(barState()).toBe(DIRTY);
    expect(nav.router.push).not.toHaveBeenCalled();
    expect(page.calls.puts).toHaveLength(0);
  });

  it("ออกโดยไม่บันทึก: goes where the link went, saving nothing", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    clickLink(productsLink());
    fireEvent.click(await screen.findByRole("button", { name: /ออกโดยไม่บันทึก/ }));
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/products"));
    expect(page.calls.puts).toHaveLength(0);
  });

  it("บันทึกแล้วออก: saves once, then goes", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    clickLink(productsLink());
    fireEvent.click(await screen.findByRole("button", { name: /บันทึกแล้วออก/ }));
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/products"));
    expect(page.calls.puts).toHaveLength(1);
    expect(page.calls.puts[0].title).toBe("หัวข้อใหม่");
    expect(leaveDialogOpen()).toBe(false);
  });

  it("บันทึกแล้วออก with a save that fails: stays, says why, keeps the edits", async () => {
    const page = renderShowcaseEditor();
    page.putAnswer.current = () => reply({ error: "บันทึกเนื้อหาไม่สำเร็จ" }, 500);
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    clickLink(productsLink());
    fireEvent.click(await screen.findByRole("button", { name: /บันทึกแล้วออก/ }));
    await waitFor(() => expect(toastText()).toContain("บันทึกเนื้อหาไม่สำเร็จ"));
    await settle();
    expect(nav.router.push).not.toHaveBeenCalled();
    expect(leaveDialogOpen()).toBe(false);
    expect(titleInput().value).toBe("หัวข้อใหม่");
    expect(barState()).toBe(DIRTY);
  });

  it("the dialog's save is off while a picture is still uploading", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    page.holdUploads.current = true;
    await upload(1);
    await waitFor(() => expect(barState()).toBe("กำลังอัปโหลดรูป…"));
    clickLink(productsLink());
    const save = await screen.findByRole("button", { name: /บันทึกแล้วออก/ });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    page.holdUploads.current = false;
    act(() => page.holdUploads.release());
  });

  it("while editing but clean: links work as ever", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    expect(clickLink(productsLink())).toBe(false);
    expect(leaveDialogOpen()).toBe(false);
  });

  it("while only reading: links work as ever", async () => {
    renderShowcaseEditor();
    await screen.findByRole("button", { name: /แก้ไข$/ });
    expect(clickLink(productsLink())).toBe(false);
    expect(leaveDialogOpen()).toBe(false);
  });

  it("a link that opens a new tab, a ctrl-click and a jump within this page are left alone, dirty or not", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    expect(clickLink(screen.getByRole("link", { name: "สินค้า (แท็บใหม่)" }))).toBe(false);
    expect(clickLink(productsLink(), { ctrlKey: true })).toBe(false);
    expect(clickLink(screen.getByRole("link", { name: "ไปที่สินค้าที่เกี่ยวข้อง" }))).toBe(false);
    expect(leaveDialogOpen()).toBe(false);
  });

  it("after a save that landed, links are free again", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    typeTitle("หัวข้อใหม่");
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    // The bar leaving the DOM comes before React runs the effect that takes the link
    // listener off (it is a passive effect, flushed a moment later): let it run.
    await act(async () => {});
    expect(clickLink(productsLink())).toBe(false);
  });
});
