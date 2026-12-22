/**
 * /showcase/[id] editor — a small picture is uploaded WITH a warning.
 *
 * The three uploads (replace, add image, add to a gallery) measure the file the
 * admin chose, in the browser, while it uploads. Once the picture is on the page
 * (not yet saved — "บันทึก" is the one save): a large picture gets a green toast
 * saying so; a small one gets ONE amber toast "{those words} — {the warning}",
 * kept for 8 seconds. The upload and the save are the same either way, and a
 * browser that cannot measure the file (or fails to) changes nothing. The toasts
 * sit at the top while the save bar is shown, so they carry no icon there.
 */

import { render, screen, fireEvent, waitFor, cleanup, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { MockInstance } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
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

import ShowcaseClient from "@/app/showcase/[id]/ShowcaseClient";
import type { ContentBlock } from "@/app/lib/types";

const OLD = "/images/old.jpg"; // not Cloudinary: replacing it raises no "delete the old file?" dialog
const SMALL_WARNING = "ภาพนี้เล็ก (595×842) ขยายแล้วอาจไม่ชัด";

let uploads = 0;
let putBodies: { blocks: ContentBlock[] }[] = [];

function renderEditor(blocks: ContentBlock[]) {
  uploads = 0;
  putBodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/upload") {
        uploads += 1;
        return { ok: true, status: 200, json: async () => ({ url: `https://res.cloudinary.com/demo/image/upload/v1/mycom/new${uploads}.jpg` }) } as unknown as Response;
      }
      if (url.startsWith("/api/contents/") && init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        putBodies.push(body);
        return { ok: true, status: 200, json: async () => ({ id: "c1", title: body.title, blocks: body.blocks }) } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
    })
  );
  return render(
    <ShowcaseClient
      initialContent={{ id: "c1", title: "เครื่องชั่ง", blocks, createdAt: "2026-09-01", productId: "p1" }}
      initialAllContents={[]}
      initialProducts={[]}
      initialCategories={[]}
      companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
      maintenanceOn={false}
      adminView
    />
  );
}

/** The page's Toast: a fixed, animated panel — at the top while the save bar is shown. */
const TOAST = ".animate-slideUp, .animate-fade-in";
const toast = () => document.querySelector(TOAST) as HTMLElement | null;
const toastText = () => toast()?.textContent ?? "";

/** [replace, add image, gallery] — the page's three hidden file inputs, in that order. */
const fileInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));

const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });

/** Pretend the browser measured each file by its name. */
function measuring(sizes: Record<string, { width: number; height: number }>) {
  const create = vi.fn(async (blob: Blob) => {
    const size = sizes[(blob as File).name];
    return { ...size, close: vi.fn() };
  });
  vi.stubGlobal("createImageBitmap", create);
  return create;
}

async function enterEditMode() {
  fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: /บันทึก$/ })).toBeInTheDocument());
}

const imageBlock = (): ContentBlock => ({ id: "b1", type: "image", imageUrl: OLD }) as ContentBlock;
const galleryBlock = (): ContentBlock =>
  ({ id: "g1", type: "gallery", imageUrls: [OLD], selectedImageIndex: 0 }) as ContentBlock;

async function replacePicture(f: File) {
  fireEvent.click(screen.getByRole("button", { name: /เปลี่ยนรูป$/ }));
  fireEvent.change(fileInputs()[0], { target: { files: [f] } });
}

let setTimeoutSpy: MockInstance;
let clearTimeoutSpy: MockInstance;
let timers: { id: unknown; ms: unknown }[];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  timers = [];
  const realSetTimeout = globalThis.setTimeout;
  setTimeoutSpy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
    const id = realSetTimeout(fn, ms);
    if (ms === 3000 || ms === 8000) timers.push({ id, ms });
    return id;
  }) as never);
  clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("replacing a picture", () => {
  it("a small one: ONE amber toast, the usual words and the warning, kept for 8 seconds", async () => {
    measuring({ "a4.jpg": { width: 595, height: 842 } });
    renderEditor([imageBlock()]);
    await enterEditMode();
    await replacePicture(file("a4.jpg"));
    await waitFor(() => expect(toastText()).toContain("เปลี่ยนรูปแล้ว"));
    expect(toastText()).toBe(`เปลี่ยนรูปแล้ว (ยังไม่ได้บันทึก) — ${SMALL_WARNING}`);
    expect(toast()!.className).toMatch(/\bbg-amber-/);
    expect(document.querySelectorAll(TOAST)).toHaveLength(1);
    expect(timers.at(-1)?.ms).toBe(8000);
  });

  it("a large one: the same green toast as ever, for 3 seconds", async () => {
    measuring({ "big.jpg": { width: 4000, height: 3000 } });
    renderEditor([imageBlock()]);
    await enterEditMode();
    await replacePicture(file("big.jpg"));
    await waitFor(() => expect(toastText()).toContain("เปลี่ยนรูปแล้ว"));
    expect(toastText()).toBe("เปลี่ยนรูปแล้ว (ยังไม่ได้บันทึก)");
    expect(toast()!.className).toContain("bg-emerald-500");
    expect(timers.at(-1)?.ms).toBe(3000);
  });

  it("puts the same picture on the page whether it is small or large, and one บันทึก sends the last", async () => {
    measuring({ "a4.jpg": { width: 595, height: 842 }, "big.jpg": { width: 4000, height: 3000 } });
    renderEditor([imageBlock()]);
    await enterEditMode();
    await replacePicture(file("a4.jpg"));
    await waitFor(() => expect(toastText()).toContain("เปลี่ยนรูปแล้ว"));
    await replacePicture(file("big.jpg"));
    await waitFor(() => expect(uploads).toBe(2));
    await waitFor(() => expect(toastText()).toBe("เปลี่ยนรูปแล้ว (ยังไม่ได้บันทึก)"));
    // Both pictures went to the server at once; the page was sent to it never.
    expect(putBodies).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(putBodies).toHaveLength(1));
    expect(putBodies[0].blocks[0].imageUrl).toBe("https://res.cloudinary.com/demo/image/upload/v1/mycom/new2.jpg");
  });

  it("a browser that cannot measure the file changes nothing: the green toast, the save", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    renderEditor([imageBlock()]);
    await enterEditMode();
    await replacePicture(file("a4.jpg"));
    await waitFor(() => expect(toastText()).toContain("เปลี่ยนรูปแล้ว"));
    expect(toastText()).toBe("เปลี่ยนรูปแล้ว (ยังไม่ได้บันทึก)");
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(putBodies).toHaveLength(1));
  });

  it("a file that cannot be read changes nothing either", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new Error("bad image"))));
    renderEditor([imageBlock()]);
    await enterEditMode();
    await replacePicture(file("a4.jpg"));
    await waitFor(() => expect(toastText()).toContain("เปลี่ยนรูปแล้ว"));
    expect(toastText()).toBe("เปลี่ยนรูปแล้ว (ยังไม่ได้บันทึก)");
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(putBodies).toHaveLength(1));
  });

  it("measures while it uploads — the file goes to the server as it always did", async () => {
    const create = measuring({ "a4.jpg": { width: 595, height: 842 } });
    renderEditor([imageBlock()]);
    await enterEditMode();
    const f = file("a4.jpg");
    await replacePicture(f);
    expect(create).toHaveBeenCalledWith(f);
    await waitFor(() => expect(uploads).toBe(1));
  });

  it("a failed upload shows the error, not the warning", async () => {
    measuring({ "a4.jpg": { width: 595, height: 842 } });
    renderEditor([imageBlock()]);
    const fetchMock = globalThis.fetch as unknown as MockInstance;
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === "/api/upload"
        ? ({ ok: false, status: 500, json: async () => ({}) } as unknown as Response)
        : original(input, init)
    );
    await enterEditMode();
    await replacePicture(file("a4.jpg"));
    await waitFor(() => expect(toastText()).toContain("อัปโหลดรูปใหม่ไม่สำเร็จ"));
    expect(toast()!.className).toContain("bg-red-500");
    expect(toastText()).not.toContain("ภาพนี้เล็ก");
  });
});

describe("adding an image block", () => {
  it("a small one: the amber toast with เพิ่มรูปภาพแล้ว", async () => {
    measuring({ "a4.jpg": { width: 595, height: 842 } });
    renderEditor([]);
    await enterEditMode();
    fireEvent.change(fileInputs()[1], { target: { files: [file("a4.jpg")] } });
    await waitFor(() => expect(toastText()).toContain("เพิ่มรูปภาพแล้ว"));
    expect(toastText()).toBe(`เพิ่มรูปภาพแล้ว (ยังไม่ได้บันทึก) — ${SMALL_WARNING}`);
    expect(toast()!.className).toMatch(/\bbg-amber-/);
    expect(putBodies).toHaveLength(0);
    expect(timers.at(-1)?.ms).toBe(8000);
  });

  it("a large one: the green toast", async () => {
    measuring({ "big.jpg": { width: 1600, height: 1200 } });
    renderEditor([]);
    await enterEditMode();
    fireEvent.change(fileInputs()[1], { target: { files: [file("big.jpg")] } });
    await waitFor(() => expect(toastText()).toContain("เพิ่มรูปภาพแล้ว"));
    expect(toastText()).toBe("เพิ่มรูปภาพแล้ว (ยังไม่ได้บันทึก)");
    expect(putBodies).toHaveLength(0);
  });
});

describe("adding pictures to a gallery", () => {
  const addToGallery = async (files: File[]) => {
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มรูปภาพ \(1\/10\)/ }));
    fireEvent.change(fileInputs()[2], { target: { files } });
  };

  it("one small picture: its size in the warning", async () => {
    measuring({ "tiny.jpg": { width: 300, height: 200 } });
    renderEditor([galleryBlock()]);
    await enterEditMode();
    await addToGallery([file("tiny.jpg")]);
    await waitFor(() => expect(toastText()).toContain("เพิ่มรูปลงแกลลอรี่แล้ว"));
    expect(toastText()).toBe("เพิ่มรูปลงแกลลอรี่แล้ว (ยังไม่ได้บันทึก) — ภาพนี้เล็ก (300×200) ขยายแล้วอาจไม่ชัด");
  });

  it("several at once: ONE toast, with how many are small", async () => {
    measuring({
      "a.jpg": { width: 300, height: 200 },
      "b.jpg": { width: 4000, height: 3000 },
      "c.jpg": { width: 595, height: 842 },
    });
    renderEditor([galleryBlock()]);
    await enterEditMode();
    await addToGallery([file("a.jpg"), file("b.jpg"), file("c.jpg")]);
    await waitFor(() => expect(toastText()).toContain("เพิ่มรูปลงแกลลอรี่แล้ว"));
    expect(toastText()).toBe("เพิ่มรูปลงแกลลอรี่แล้ว (ยังไม่ได้บันทึก) — มี 2 ภาพที่เล็ก ขยายแล้วอาจไม่ชัด");
    expect(document.querySelectorAll(TOAST)).toHaveLength(1);
    expect(uploads).toBe(3);
    expect(putBodies).toHaveLength(0);
    // The three pictures go with the page, in the one save.
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(putBodies).toHaveLength(1));
    expect(putBodies[0].blocks[0].imageUrls).toHaveLength(4);
  });

  it("all large: the green toast", async () => {
    measuring({ "a.jpg": { width: 3000, height: 2000 }, "b.jpg": { width: 4000, height: 3000 } });
    renderEditor([galleryBlock()]);
    await enterEditMode();
    await addToGallery([file("a.jpg"), file("b.jpg")]);
    await waitFor(() => expect(toastText()).toContain("เพิ่มรูปลงแกลลอรี่แล้ว"));
    expect(toastText()).toBe("เพิ่มรูปลงแกลลอรี่แล้ว (ยังไม่ได้บันทึก)");
    expect(toast()!.className).toContain("bg-emerald-500");
  });
});

describe("the toast's timer", () => {
  it("is cleared by the next toast, so an older toast's timer cannot take the warning away early", async () => {
    measuring({ "big.jpg": { width: 4000, height: 3000 }, "a4.jpg": { width: 595, height: 842 } });
    renderEditor([imageBlock()]);
    await enterEditMode();
    await replacePicture(file("big.jpg"));
    await waitFor(() => expect(toastText()).toBe("เปลี่ยนรูปแล้ว (ยังไม่ได้บันทึก)"));
    const greenTimer = timers.at(-1)!;
    expect(greenTimer.ms).toBe(3000);

    await replacePicture(file("a4.jpg"));
    await waitFor(() => expect(toastText()).toContain("ภาพนี้เล็ก"));
    expect(clearTimeoutSpy).toHaveBeenCalledWith(greenTimer.id);
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 8000);
  });
});
