/**
 * /showcase/[id] editor — the gallery's order and a description for every picture (editor step 3.4),
 * through the whole page.
 *
 * What is typed under a picture (imageAlt on an image / text-image block, imageAlts on a gallery, one
 * per picture) and the gallery's new order (imageUrls, selectedImageIndex) are edits like any other:
 * the bar says so, nothing is sent until บันทึก, and บันทึก sends them in the one PUT. The page then
 * shows the row the server sent back, where each picture's alt text is its description.
 */
import { screen, fireEvent, waitFor, cleanup, configure, within } from "@testing-library/react";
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
  B,
  C,
  LOCAL,
  SAVED_TITLE,
  barState,
  block,
  enterEditMode,
  renderShowcaseEditor,
  saveButton,
  settle,
} from "../helpers/showcaseEditorPage";

const CLEAN = "ยังไม่มีการแก้ไข";
const DIRTY = "มีการแก้ไขที่ยังไม่ได้บันทึก";
/** The alt text a picture had before it could be described: the page's title and its product's names. */
const PAGE_ALT = `${SAVED_TITLE} – เครื่องชั่ง A (Scale A)`;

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

/** The description field of a picture or text-and-picture block. */
const noteField = (id: string) => within(block(id)).getByLabelText("คำอธิบายรูป") as HTMLInputElement;
/** The gallery's one field (it names the picture it is for). */
const galleryField = (n: number) => within(block("g1")).getByLabelText(`คำอธิบายรูปที่ ${n}`) as HTMLInputElement;
const type = (field: HTMLInputElement, value: string) => fireEvent.change(field, { target: { value } });
/** Preview the n-th thumbnail of the gallery. */
const previewPicture = (n: number) => {
  const thumbs = Array.from(block("g1").querySelectorAll("img")).filter((i) => i.getAttribute("sizes") === "96px");
  fireEvent.click(thumbs[n - 1].closest("div[class*='cursor-pointer']")!);
};
const galleryButton = (name: string | RegExp) => within(block("g1")).getByRole("button", { name });
/** A button of the n-th tile of the gallery (counting from 1, in the row as it is now). */
const tileButton = (n: number, name: string) =>
  within(within(block("g1")).getAllByTestId("gallery-tile")[n - 1]).getByRole("button", { name });
const savedBlock = (page: ReturnType<typeof renderShowcaseEditor>, id: string) => page.calls.puts[0].blocks.find((b) => b.id === id)!;

describe("a description under a picture", () => {
  it("is an edit: the bar says so, and nothing is sent until บันทึก", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    expect(barState()).toBe(CLEAN);
    type(noteField("i1"), "เครื่องชั่ง มองจากด้านหน้า");
    expect(barState()).toBe(DIRTY);
    await settle();
    expect(page.calls.puts).toHaveLength(0);
  });

  it("typed and then deleted again, the page is clean again (an image block, a text-and-picture block)", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    for (const id of ["i1", "ti1"]) {
      type(noteField(id), "ก");
      expect(barState()).toBe(DIRTY);
      type(noteField(id), "");
      expect(barState()).toBe(CLEAN);
    }
  });

  it("typed and then deleted again, a gallery picture's description leaves the page clean too — only once none is left", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    type(galleryField(1), "หนึ่ง");
    previewPicture(3);
    type(galleryField(3), "สาม");
    expect(barState()).toBe(DIRTY);
    type(galleryField(3), "");
    expect(barState()).toBe(DIRTY); // the first picture is still described
    previewPicture(1);
    type(galleryField(1), "");
    expect(barState()).toBe(CLEAN);
  });

  it("deleting a description that was SAVED is a real change: the bar says so, and บันทึก sends the block without it", async () => {
    const page = renderShowcaseEditor({
      blocks: [{ id: "i1", type: "image", imageUrl: B, imageAlt: "เดิม" }],
    });
    await enterEditMode();
    expect(noteField("i1").value).toBe("เดิม");
    type(noteField("i1"), "");
    expect(barState()).toBe(DIRTY);
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(savedBlock(page, "i1").imageAlt).toBeUndefined();
  });

  it("บันทึก sends an image block's imageAlt", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    type(noteField("i1"), "เครื่องชั่ง มองจากด้านหน้า");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(savedBlock(page, "i1").imageAlt).toBe("เครื่องชั่ง มองจากด้านหน้า");
    // The other picture blocks were not described.
    expect(savedBlock(page, "i2").imageAlt).toBeUndefined();
    expect(savedBlock(page, "ti1").imageAlt).toBeUndefined();
  });

  it("บันทึก sends a text-and-picture block's imageAlt", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    type(noteField("ti1"), "ปุ่มกดของเครื่อง");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(savedBlock(page, "ti1").imageAlt).toBe("ปุ่มกดของเครื่อง");
    expect(savedBlock(page, "i1").imageAlt).toBeUndefined();
  });

  it("the gallery's field writes imageAlts, one description per picture, and บันทึก sends them", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    type(galleryField(1), "รูปแรก ด้านหน้า");
    previewPicture(3);
    type(galleryField(3), "รูปที่สาม ด้านข้าง");
    // Back on the first: its own text is in the field.
    previewPicture(1);
    expect(galleryField(1).value).toBe("รูปแรก ด้านหน้า");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(savedBlock(page, "g1").imageAlts).toEqual(["รูปแรก ด้านหน้า", "", "รูปที่สาม ด้านข้าง"]);
    expect(savedBlock(page, "g1").imageUrls).toEqual([B, C, LOCAL]);
  });

  it("after บันทึก the page shows it as the picture's alt text, and has no field any more", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    type(noteField("i1"), "เครื่องชั่ง มองจากด้านหน้า");
    type(noteField("ti1"), "ปุ่มกดของเครื่อง");
    type(galleryField(1), "รูปแรก ด้านหน้า");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull()); // out of edit mode

    expect(block("i1").querySelector("img")!.getAttribute("alt")).toBe("เครื่องชั่ง มองจากด้านหน้า");
    expect(block("ti1").querySelector("img")!.getAttribute("alt")).toBe("ปุ่มกดของเครื่อง");
    // The picture with no description keeps what it always had: what the page is about.
    expect(block("i2").querySelector("img")!.getAttribute("alt")).toBe(PAGE_ALT);
    const big = Array.from(block("g1").querySelectorAll("img")).filter(
      (i) => i.getAttribute("sizes") !== "96px" && !i.className.includes("opacity-0")
    );
    expect(big[0].getAttribute("alt")).toBe("รูปแรก ด้านหน้า");
    expect(screen.queryByLabelText(/คำอธิบายรูป/)).toBeNull();
  });
});

describe("the gallery's order", () => {
  it("a picture moved, or made first, is an edit that is saved only by บันทึก", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(galleryButton("เลื่อนรูปที่ 2 ไปทางซ้าย"));
    expect(barState()).toBe(DIRTY);
    await settle();
    expect(page.calls.puts).toHaveLength(0);
    expect(page.calls.deletes).toHaveLength(0);
  });

  it("บันทึก sends the new order, the picture that is first, and the descriptions that moved with the pictures", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    type(galleryField(1), "บี"); // B: [B, C, LOCAL], descriptions [บี, "", ""]
    fireEvent.click(galleryButton("เลื่อนรูปที่ 2 ไปทางซ้าย")); // C goes before B: [C, B, LOCAL] — B is still the first-shown one
    fireEvent.click(tileButton(3, "ตั้งเป็นรูปแรก")); // LOCAL goes to the front: [LOCAL, C, B]

    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    const g1 = savedBlock(page, "g1");
    expect(g1.imageUrls).toEqual([LOCAL, C, B]);
    expect(g1.selectedImageIndex).toBe(0);
    expect(g1.imageAlts).toEqual(["", "", "บี"]);
  });

  it("the picture that was first stays the first picture while others are moved around it", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(galleryButton("เลื่อนรูปที่ 3 ไปทางซ้าย")); // [B, LOCAL, C]
    fireEvent.click(galleryButton("เลื่อนรูปที่ 2 ไปทางซ้าย")); // [LOCAL, B, C]: B is still first-shown
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(savedBlock(page, "g1").imageUrls).toEqual([LOCAL, B, C]);
    expect(savedBlock(page, "g1").selectedImageIndex).toBe(1); // B
  });

  it("a thumbnail picked to look at is not a change: the bar stays clean and nothing about it is saved", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    previewPicture(3);
    expect(barState()).toBe(CLEAN);
    // Press บันทึก after another edit: the first picture is still the first one.
    type(galleryField(3), "x");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(savedBlock(page, "g1").selectedImageIndex).toBe(0);
  });

  it("a picture's ✕ takes its description with it", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    type(galleryField(1), "บี");
    previewPicture(2);
    type(galleryField(2), "ซี");
    fireEvent.click(galleryButton("เลื่อนรูปที่ 3 ไปทางซ้าย")); // [B, LOCAL, C], descriptions [บี, "", ซี]
    fireEvent.click(galleryButton("ลบรูปที่ 1")); // B goes — it was the first-shown one, so the front one is first again
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(savedBlock(page, "g1").imageUrls).toEqual([LOCAL, C]);
    expect(savedBlock(page, "g1").selectedImageIndex).toBe(0);
    expect(savedBlock(page, "g1").imageAlts).toEqual(["", "ซี"]);
  });
});
