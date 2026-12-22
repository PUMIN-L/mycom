/**
 * /showcase/[id] editor — ONE save.
 *
 * Moving a block, deleting one, replacing a picture, adding a picture and
 * uploading into a gallery used to send a PUT at once with the WHOLE page — the
 * title and every block's half-typed text included — so unfinished text went
 * live and "ยกเลิก" could not undo them. They now change only what is on the
 * screen; "บันทึก" is the one PUT. The picture itself is uploaded at once (that is
 * how its address is had); only the page waits.
 *
 * After a save that landed, the pictures the saved page had before and no longer
 * has are offered for deletion from Cloudinary — never before (a cancelled edit
 * must not have deleted a file the saved page still shows).
 */
import { screen, fireEvent, waitFor, cleanup, configure, act, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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
vi.mock("@/app/components/Navbar", () => ({ default: () => null }));
vi.mock("@/app/components/Footer", () => ({ default: () => null }));
vi.mock("@/app/components/RichTextEditor", async () => (await import("../helpers/showcaseEditorPage")).richTextEditorMock);

import {
  A,
  B,
  LOCAL,
  BLOCK_EDITOR,
  TITLE_EDITOR,
  barState,
  block,
  blockOrder,
  cancelButton,
  deleteBlock,
  dialogOpen,
  enterEditMode,
  moveBlock,
  offeredPictures,
  renderShowcaseEditor,
  saveButton,
  settle,
  thumbnailCrosses,
  toastEl,
  toastText,
  upload,
  cld,
  type Page,
} from "../helpers/showcaseEditorPage";

const reply = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  nav.router.push.mockReset();
  nav.router.refresh.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Waits for the page to take the n-th uploaded picture in. */
const uploaded = (page: Page, n: number) => waitFor(() => expect(page.calls.uploads).toHaveLength(n));

/**
 * Every kind of edit, in one session. The saved page is t1 (text), i1 (picture A),
 * g1 (gallery B, C, a local file), ti1 (text + picture D), i2 (picture B again).
 * After it: the title and t1's text are typed; i1 shows new1 (A replaced); the
 * gallery lost C and gained new2; a new picture block (new3) is at the end; i2 and
 * ti1 are deleted; g1 sits above i1.
 */
async function editEverything(page: Page) {
  fireEvent.change(await screen.findByTestId(TITLE_EDITOR), { target: { value: "หัวข้อใหม่" } });
  fireEvent.change(screen.getAllByTestId(BLOCK_EDITOR)[0], { target: { value: "ข้อความที่พิมพ์" } });

  fireEvent.click(screen.getAllByRole("button", { name: /เปลี่ยนรูป$/ })[0]); // i1's
  await upload(0);
  await uploaded(page, 1);

  fireEvent.click(screen.getByRole("button", { name: /เพิ่มรูปภาพ \(3\/10\)/ }));
  await upload(2);
  await uploaded(page, 2);

  await upload(1);
  await uploaded(page, 3);
  await waitFor(() => expect(blockOrder()).toHaveLength(6));

  await deleteBlock(4); // i2
  await waitFor(() => expect(blockOrder()).not.toContain("i2"));
  await deleteBlock(3); // ti1
  await waitFor(() => expect(blockOrder()).not.toContain("ti1"));

  fireEvent.click(thumbnailCrosses("g1")[1]); // C
  moveBlock("g1", "up");
  await waitFor(() => expect(blockOrder().slice(0, 3)).toEqual(["t1", "g1", "i1"]));
}

describe("nothing is sent until บันทึก", () => {
  it("moving a block changes the screen only", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    moveBlock("t1", "down");
    expect(blockOrder()).toEqual(["i1", "t1", "g1", "ti1", "i2"]);
    await settle();
    expect(page.calls.puts).toHaveLength(0);
    expect(barState()).toBe("มีการแก้ไขที่ยังไม่ได้บันทึก");
  });

  it("deleting a block (after its question) changes the screen only, and says it is not saved", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    await deleteBlock(1); // i1, which has a Cloudinary picture
    await waitFor(() => expect(blockOrder()).toEqual(["t1", "g1", "ti1", "i2"]));
    expect(toastText()).toContain("ลบบล็อกแล้ว — กดบันทึกเพื่อยืนยัน");
    await settle();
    expect(page.calls.puts).toHaveLength(0);
    // No "delete the file from Cloudinary?" yet: the page is not saved.
    expect(dialogOpen()).toBe(false);
  });

  it("a block's own question still comes first: ยกเลิก in it deletes nothing", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(screen.getAllByTitle("ลบบล็อกนี้")[0]);
    const question = await screen.findByText(/^ต้องการลบ/);
    fireEvent.click(within(question.parentElement!).getByRole("button", { name: "ยกเลิก" }));
    expect(blockOrder()).toHaveLength(5);
    expect(barState()).toBe("ยังไม่มีการแก้ไข");
  });

  it("replacing a picture uploads it at once and changes the screen only", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(screen.getAllByRole("button", { name: /เปลี่ยนรูป$/ })[0]);
    await upload(0);
    await uploaded(page, 1);
    await waitFor(() => expect(block("i1").innerHTML).toContain("mycom/new1.jpg"));
    expect(block("i1").innerHTML).not.toContain("mycom/a.jpg");
    expect(toastText()).toContain("เปลี่ยนรูปแล้ว (ยังไม่ได้บันทึก)");
    await settle();
    expect(page.calls.puts).toHaveLength(0);
  });

  it("adding a picture block uploads it at once and changes the screen only", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    await upload(1);
    await uploaded(page, 1);
    await waitFor(() => expect(blockOrder()).toHaveLength(6));
    expect(block(blockOrder()[5]).innerHTML).toContain("mycom/new1.jpg");
    expect(toastText()).toContain("เพิ่มรูปภาพแล้ว (ยังไม่ได้บันทึก)");
    await settle();
    expect(page.calls.puts).toHaveLength(0);
  });

  it("uploading into a gallery uploads at once and changes the screen only", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มรูปภาพ \(3\/10\)/ }));
    await upload(2);
    await uploaded(page, 1);
    await screen.findByRole("button", { name: /เพิ่มรูปภาพ \(4\/10\)/ });
    expect(toastText()).toContain("เพิ่มรูปลงแกลลอรี่แล้ว (ยังไม่ได้บันทึก)");
    await settle();
    expect(page.calls.puts).toHaveLength(0);
  });

  it("the gallery's ✕ takes the thumbnail off the screen, asks nothing and sends nothing", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    expect(thumbnailCrosses("g1")).toHaveLength(3);
    fireEvent.click(thumbnailCrosses("g1")[1]); // C
    expect(thumbnailCrosses("g1")).toHaveLength(2);
    await settle();
    expect(dialogOpen()).toBe(false);
    expect(page.calls.puts).toHaveLength(0);
    expect(page.calls.deletes).toHaveLength(0);
    expect(barState()).toBe("มีการแก้ไขที่ยังไม่ได้บันทึก");
  });
});

describe("บันทึก is the one PUT, with everything", () => {
  it("carries the typed title and text and every change of structure and pictures", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    await editEverything(page);
    expect(page.calls.puts).toHaveLength(0);

    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));

    const body = page.calls.puts[0];
    expect(body.title).toBe("หัวข้อใหม่");
    expect(body.productId).toBe("p1");
    expect(body.blocks.map((b) => b.id).slice(0, 3)).toEqual(["t1", "g1", "i1"]);
    expect(body.blocks).toHaveLength(4);
    expect(body.blocks[0].content).toBe("ข้อความที่พิมพ์");
    expect(body.blocks[1].imageUrls).toEqual([B, LOCAL, cld("new2")]);
    expect(body.blocks[2].imageUrl).toBe(cld("new1"));
    expect(body.blocks[3]).toMatchObject({ type: "image", imageUrl: cld("new3") });
    // ti1 and i2 are gone.
    expect(body.blocks.map((b) => b.id)).not.toContain("ti1");
    expect(body.blocks.map((b) => b.id)).not.toContain("i2");
  });

  it("leaves edit mode and shows the page the server sent back", async () => {
    const page = renderShowcaseEditor();
    page.putAnswer.current = (body) =>
      reply({ id: "c1", title: "<p>หัวข้อที่เซิร์ฟเวอร์เก็บ</p>", blocks: body.blocks, createdAt: "2026-09-01", productId: "p1" });
    await enterEditMode();
    moveBlock("t1", "down");
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("หัวข้อที่เซิร์ฟเวอร์เก็บ");
    expect(blockOrder()[0]).toBe("i1");
    expect(toastText()).toContain("บันทึกสำเร็จ");
  });

  it("an answer that is not a content row keeps the previous page, asks the server again, and does not crash", async () => {
    const page = renderShowcaseEditor();
    page.putAnswer.current = () => reply({ id: "c1" });
    await enterEditMode();
    moveBlock("t1", "down");
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("หัวข้อเดิม");
    expect(blockOrder()).toEqual(["t1", "i1", "g1", "ti1", "i2"]);
    expect(nav.router.refresh).toHaveBeenCalled();
  });

  it("keeps its checks: no product, no PUT", async () => {
    const page = renderShowcaseEditor({ productId: null });
    await enterEditMode();
    moveBlock("t1", "down");
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastText()).toContain("กรุณาเลือก Product ที่จะผูกกับ Content นี้"));
    expect(page.calls.puts).toHaveLength(0);
  });

  it("keeps its checks: an empty title, no PUT, said in Thai", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    fireEvent.change(await screen.findByTestId(TITLE_EDITOR), { target: { value: "  " } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastText()).toContain("กรุณากรอกหัวข้อคอนเทนต์"));
    expect(toastText()).not.toContain("Title cannot be empty");
    expect(page.calls.puts).toHaveLength(0);
  });

  it.each([
    ["an emptied editor", "<p><br></p>"],
    ["empty paragraphs", "<p></p><p><br></p>"],
    ["only a non-breaking space", "<p>&nbsp;</p>"],
  ])("the title is judged by its TEXT, not its HTML: %s sends no PUT", async (_name, html) => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    fireEvent.change(await screen.findByTestId(TITLE_EDITOR), { target: { value: html } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastText()).toContain("กรุณากรอกหัวข้อคอนเทนต์"));
    expect(page.calls.puts).toHaveLength(0);
  });

  it("two presses in the same tick make one PUT", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    moveBlock("t1", "down");
    const button = saveButton();
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    await settle();
    expect(page.calls.puts).toHaveLength(1);
  });
});

describe("after a save that landed: the pictures it took away", () => {
  it("offers exactly the Cloudinary pictures the page had and no longer has — each once, with its reason", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    await editEverything(page);

    fireEvent.click(saveButton());
    const offered = await offeredPictures();

    expect(offered).toEqual([
      { name: "a", reason: "เปลี่ยนรูปในบล็อก" }, // i1's old picture
      { name: "c", reason: "ลบรูปจากแกลเลอรี" }, // the gallery's removed thumbnail
      { name: "d", reason: "ลบบล็อกข้อความ + รูป" }, // ti1, deleted
    ]);
    // b: the deleted i2 showed it, but the gallery still does. The local file is not on Cloudinary.
    // Nothing is deleted until the admin says so.
    expect(page.calls.deletes).toHaveLength(0);
  });

  it("the dialog's ยืนยันลบ deletes that file from Cloudinary", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    await deleteBlock(1); // i1: A
    fireEvent.click(saveButton());
    await screen.findByText("ยืนยันการลบรูปภาพจาก Cloudinary", { exact: false });
    fireEvent.click(screen.getByRole("button", { name: /ยืนยันลบ/ }));
    await waitFor(() => expect(page.calls.deletes).toEqual([A]));
    await waitFor(() => expect(dialogOpen()).toBe(false));
  });

  it("stays on the page when the dialog is done (it used to send the admin to the hub)", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    await deleteBlock(1);
    fireEvent.click(saveButton());
    await offeredPictures();
    await act(async () => new Promise((r) => setTimeout(r, 700)));
    expect(nav.router.push).not.toHaveBeenCalled();
  });

  it("offers nothing when no picture was taken away (a reorder, text, a new picture)", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    moveBlock("t1", "down");
    fireEvent.change(screen.getAllByTestId(BLOCK_EDITOR)[0], { target: { value: "แก้ข้อความ" } });
    await upload(1);
    await uploaded(page, 1);
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    await settle();
    expect(dialogOpen()).toBe(false);
  });

  it("a picture a block lost and another block took over is not offered", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    await deleteBlock(4); // i2: B, still in the gallery
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    await settle();
    expect(dialogOpen()).toBe(false);
  });

  it("the gallery's ✕, then บันทึก: that picture is offered", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(thumbnailCrosses("g1")[0]); // B — but i2 still shows it
    fireEvent.click(thumbnailCrosses("g1")[0]); // C
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect((await offeredPictures()).map((p) => p.name)).toEqual(["c"]);
  });
});

describe("a save that failed", () => {
  it("keeps every edit on the screen and offers no deletion", async () => {
    const page = renderShowcaseEditor();
    page.putAnswer.current = () => reply({ error: "บันทึกเนื้อหาไม่สำเร็จ" }, 500);
    await enterEditMode();
    await editEverything(page);
    const orderBefore = blockOrder();

    fireEvent.click(saveButton());
    await waitFor(() => expect(toastText()).toContain("บันทึกเนื้อหาไม่สำเร็จ"));
    expect(toastEl()!.className).toContain("bg-red-500");
    await settle();

    // Still editing, nothing lost.
    expect(barState()).toBe("มีการแก้ไขที่ยังไม่ได้บันทึก");
    expect(saveButton().disabled).toBe(false);
    expect(blockOrder()).toEqual(orderBefore);
    expect((screen.getByTestId(TITLE_EDITOR) as HTMLInputElement).value).toBe("หัวข้อใหม่");
    expect((screen.getAllByTestId(BLOCK_EDITOR)[0] as HTMLInputElement).value).toBe("ข้อความที่พิมพ์");
    expect(dialogOpen()).toBe(false);
    expect(page.calls.deletes).toHaveLength(0);

    // And the next press, which lands, offers the pictures then.
    page.putAnswer.current = null;
    fireEvent.click(saveButton());
    expect((await offeredPictures()).map((p) => p.name)).toEqual(["a", "c", "d"]);
    expect(page.calls.puts).toHaveLength(2);
  });

  it("an expired session says so in Thai and keeps the edits", async () => {
    const page = renderShowcaseEditor();
    page.putAnswer.current = () => reply({ error: "Unauthorized" }, 401);
    await enterEditMode();
    moveBlock("t1", "down");
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastText()).toContain("เซสชันหมดอายุ"));
    expect(toastText()).not.toContain("Unauthorized");
    expect(blockOrder()[0]).toBe("i1");
    expect(barState()).toBe("มีการแก้ไขที่ยังไม่ได้บันทึก");
  });

  it("a network failure keeps the edits and offers no deletion", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    await deleteBlock(1);
    page.putAnswer.current = () => {
      throw new TypeError("Failed to fetch");
    };
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastText()).toContain("เกิดข้อผิดพลาด"));
    await settle();
    expect(blockOrder()).not.toContain("i1");
    expect(barState()).toBe("มีการแก้ไขที่ยังไม่ได้บันทึก");
    expect(dialogOpen()).toBe(false);
  });
});

describe("a picture uploaded in an edit that is then cancelled", () => {
  it("is not offered for deletion (the site's unused-picture scan finds it later)", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(screen.getAllByRole("button", { name: /เปลี่ยนรูป$/ })[0]);
    await upload(0);
    await uploaded(page, 1);
    await waitFor(() => expect(block("i1").innerHTML).toContain("mycom/new1.jpg"));

    fireEvent.click(cancelButton());
    fireEvent.click(await screen.findByRole("button", { name: "ทิ้งการแก้ไข" }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    await settle();

    expect(dialogOpen()).toBe(false);
    expect(page.calls.deletes).toHaveLength(0);
    expect(page.calls.puts).toHaveLength(0);
    // The saved picture is still the page's.
    expect(block("i1").innerHTML).toContain("mycom/a.jpg");
  });

  it("an upload that finishes after the edit was left does not leak into the next edit", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    page.holdUploads.current = true;
    fireEvent.click(screen.getAllByRole("button", { name: /เปลี่ยนรูป$/ })[0]);
    await upload(0);
    await waitFor(() => expect(barState()).toBe("กำลังอัปโหลดรูป…"));

    // Nothing was changed yet, so ยกเลิก leaves at once — with the upload still going.
    fireEvent.click(cancelButton());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    page.holdUploads.current = false;
    act(() => page.holdUploads.release());
    await uploaded(page, 1);
    await settle();

    // The page the admin sees is the saved one …
    expect(block("i1").innerHTML).toContain("mycom/a.jpg");
    // … and a new edit starts from it, clean.
    await enterEditMode();
    expect(barState()).toBe("ยังไม่มีการแก้ไข");
    expect(block("i1").innerHTML).toContain("mycom/a.jpg");
    expect(block("i1").innerHTML).not.toContain("new1");
  });
});
