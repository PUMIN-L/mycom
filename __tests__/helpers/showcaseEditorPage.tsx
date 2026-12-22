/**
 * A /showcase/[id] page in edit mode, for the tests of the editor's one save and
 * of its leave guard. The test file keeps its own vi.mock() calls (they are
 * hoisted to the file): next/navigation, AuthContext, LanguageContext, Navbar,
 * Footer, and RichTextEditor as `richTextEditorMock` below.
 *
 * Nothing here reads a real server: `fetch` answers /api/upload (a new picture
 * each time), PUT /api/contents/c1 (the row that was sent, as the real route
 * answers) and DELETE /api/upload/delete, and records every call.
 */
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { vi, expect } from "vitest";

import ShowcaseClient from "@/app/showcase/[id]/ShowcaseClient";
import type { ProductCategory, ProductItem } from "@/app/showcase/[id]/ShowcaseClient";
import type { ContentBlock } from "@/app/lib/types";

/** The saved page's title, as the page is given it. */
export const SAVED_TITLE = "หัวข้อเดิม";

/** A Cloudinary picture. */
export const cld = (name: string) => `https://res.cloudinary.com/demo/image/upload/v1/mycom/${name}.jpg`;
export const A = cld("a");
export const B = cld("b");
export const C = cld("c");
export const D = cld("d");
/** Not on Cloudinary: never offered for deletion. */
export const LOCAL = "/images/local.jpg";

/** The saved page: five blocks, pictures on four of them. `i2` shows the same file as the gallery's first picture. */
export function savedBlocks(): ContentBlock[] {
  return [
    { id: "t1", type: "text", content: "ข้อความแรก", fontSize: "16" },
    { id: "i1", type: "image", imageUrl: A },
    { id: "g1", type: "gallery", imageUrls: [B, C, LOCAL], selectedImageIndex: 0 },
    { id: "ti1", type: "text-image", imageUrl: D, content: "ข้อความคู่รูป", imagePosition: "right" },
    { id: "i2", type: "image", imageUrl: B },
  ] as ContentBlock[];
}

export const PRODUCTS: ProductItem[] = [
  { id: "p1", categoryId: 1, title_th: "เครื่องชั่ง A", title_en: "Scale A", title_zh: "" },
  { id: "p2", categoryId: 1, title_th: "เครื่องชั่ง B", title_en: "Scale B", title_zh: "" },
];
export const CATEGORIES: ProductCategory[] = [{ id: 1, name_th: "เครื่องชั่ง", name_en: "Scales", name_zh: "" }];

/** The editor mock: an input for the text, and a button that makes the editor
 *  rewrite what it was given (as Quill does when it opens stored HTML). */
export const richTextEditorMock = {
  default: ({ value, onChange, placeholder }: { value: string; onChange: (html: string, source?: string) => void; placeholder?: string }) => (
    <>
      <input data-testid={`rich:${placeholder}`} value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" data-testid={`rewrite:${placeholder}`} onClick={() => onChange(`<p>${value}</p>`, "api")}>
        rewrite
      </button>
    </>
  ),
};
export const TITLE_EDITOR = "rich:หัวข้อ...";
export const BLOCK_EDITOR = "rich:พิมพ์ข้อความของคุณที่นี่...";

export interface Calls {
  /** The parsed body of every PUT /api/contents/c1. */
  puts: Array<{ title: string; blocks: ContentBlock[]; productId: string | null }>;
  /** The url of every picture uploaded. */
  uploads: string[];
  /** The imageUrl of every DELETE /api/upload/delete. */
  deletes: string[];
}

export interface Page {
  calls: Calls;
  fetchMock: ReturnType<typeof vi.fn>;
  /** What the next PUT answers; the default is the row that was sent. */
  putAnswer: { current: ((body: Calls["puts"][number]) => Response | Promise<Response>) | null };
  /** Holds every upload until released (the picture is "still uploading"). */
  holdUploads: { current: boolean; release: () => void };
}

const json = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

export function renderShowcaseEditor(
  opts: { blocks?: ContentBlock[]; title?: string; productId?: string | null } = {}
): Page {
  const calls: Calls = { puts: [], uploads: [], deletes: [] };
  const putAnswer: Page["putAnswer"] = { current: null };
  let releaseUploads: () => void = () => undefined;
  const hold = { current: false, release: () => releaseUploads() };
  let uploadNumber = 0;

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/upload") {
      uploadNumber += 1;
      const picture = cld(`new${uploadNumber}`);
      if (hold.current) {
        await new Promise<void>((resolve) => {
          releaseUploads = resolve;
        });
      }
      calls.uploads.push(picture);
      return json({ url: picture });
    }
    if (url === "/api/upload/delete" && init?.method === "DELETE") {
      calls.deletes.push(JSON.parse(String(init.body)).imageUrl);
      return json({ success: true });
    }
    if (url.startsWith("/api/contents/") && init?.method === "PUT") {
      const body = JSON.parse(String(init.body));
      calls.puts.push(body);
      if (putAnswer.current) return putAnswer.current(body);
      return json({ id: "c1", title: body.title, blocks: body.blocks, createdAt: "2026-09-01", productId: body.productId });
    }
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("createImageBitmap", undefined);

  render(
    <ShowcaseClient
      initialContent={{
        id: "c1",
        title: opts.title ?? SAVED_TITLE,
        blocks: opts.blocks ?? savedBlocks(),
        createdAt: "2026-09-01",
        productId: opts.productId === undefined ? "p1" : opts.productId,
      }}
      initialAllContents={[]}
      initialProducts={PRODUCTS}
      initialCategories={CATEGORIES}
      companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
      maintenanceOn={false}
      adminView
    />
  );
  return { calls, fetchMock, putAnswer, holdUploads: hold };
}

// ─── what is on the screen ───────────────────────────────────────────────────

/** The blocks on screen, top to bottom. */
export const blockOrder = () => Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id.slice("block-".length));
/** The page's corner toast: at the bottom normally, at the top while the save bar is shown. */
export const toastEl = () => document.querySelector<HTMLElement>(".animate-slideUp, .animate-fade-in");
export const toastText = () => toastEl()?.textContent ?? "";
/** [replace, add image, gallery] — the page's hidden file inputs, in that order. */
export const fileInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
export const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });
/** The bar's two buttons, and its state text. */
export const saveButton = () => screen.getByRole("button", { name: /^(บันทึก|กำลังบันทึก\.\.\.)$/ }) as HTMLButtonElement;
export const cancelButton = () => screen.getByRole("button", { name: "ยกเลิก" }) as HTMLButtonElement;
export const barState = () => screen.getByRole("status").textContent;
export const block = (id: string) => document.getElementById(`block-${id}`) as HTMLElement;

export async function enterEditMode() {
  fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
  await screen.findByRole("status");
  await waitFor(() => expect(screen.getAllByTitle("เลื่อนบล็อกลง").length).toBeGreaterThan(0));
}

/** Let promises settle, then say nothing further happened. */
export const settle = () => act(async () => new Promise((r) => setTimeout(r, 60)));

/** Press ✕ on the n-th block and answer ลบ in the question that opens. */
export async function deleteBlock(n: number) {
  fireEvent.click(screen.getAllByTitle("ลบบล็อกนี้")[n]);
  const question = await screen.findByText(/^ต้องการลบ/);
  fireEvent.click(within(question.parentElement!).getByRole("button", { name: "ลบ" }));
}

/** Press ▲ / ▼ on the block with this id. */
export function moveBlock(id: string, direction: "up" | "down") {
  fireEvent.click(within(block(id)).getByTitle(direction === "up" ? "เลื่อนบล็อกขึ้น" : "เลื่อนบล็อกลง"));
}

/** The ✕ on a gallery's thumbnail ("ลบรูปที่ N", under each picture — not the block's own ✕, "ลบบล็อกนี้"). */
export const thumbnailCrosses = (blockId: string) =>
  within(block(blockId)).getAllByRole("button", { name: /^ลบรูปที่ \d+$/ });

/** Choose a file for a hidden input and wait until its picture has been put on the page. */
export async function upload(input: 0 | 1 | 2, name = "pic.jpg") {
  fireEvent.change(fileInputs()[input], { target: { files: [file(name)] } });
}

export const DIALOG_TITLE = "ยืนยันการลบรูปภาพจาก Cloudinary";
export const dialogOpen = () => screen.queryByText(DIALOG_TITLE, { exact: false }) !== null;

/** Walk through the "delete these from Cloudinary?" dialog, keeping every picture,
 *  and say what it offered: the picture's file name and the reason given. */
export async function offeredPictures(): Promise<Array<{ name: string; reason: string }>> {
  await screen.findByText(DIALOG_TITLE, { exact: false });
  const offered: Array<{ name: string; reason: string }> = [];
  while (dialogOpen()) {
    const src = document.querySelector<HTMLImageElement>('img[alt="รูปที่จะลบ"]')!.getAttribute("src") ?? "";
    const reason = screen.getByText("เหตุผล:").parentElement!.textContent!.replace("เหตุผล:", "").trim();
    offered.push({ name: /mycom\/([^./]+)/.exec(decodeURIComponent(src))?.[1] ?? src, reason });
    fireEvent.click(screen.getByRole("button", { name: "เก็บไว้ไม่ลบ" }));
    await act(async () => undefined);
  }
  return offered;
}

/** Click like the browser would and say whether the PAGE cancelled the navigation:
 *  the test's own listener runs last (bubble phase) and cancels it afterwards, so
 *  jsdom never tries to navigate. */
export function clickLink(el: Element, init: MouseEventInit = {}): boolean {
  let cancelledByPage = false;
  const last = (e: Event) => {
    cancelledByPage = e.defaultPrevented;
    e.preventDefault();
  };
  document.addEventListener("click", last);
  fireEvent.click(el, { button: 0, ...init });
  document.removeEventListener("click", last);
  return cancelledByPage;
}

/** What the browser asks the page when the tab is closed or reloaded: does the page object? */
export function tabClosing(): boolean {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}

