/**
 * /create-content — a small picture is uploaded WITH a warning.
 *
 * The page's three uploads (add an image block, replace / add the picture of a
 * text-and-image block, add to a gallery) measure the chosen file in the browser
 * while it uploads. A small picture shows ONE amber toast with just the warning,
 * for 8 seconds; a large one shows nothing, as before (this page shows no success
 * toast for an upload, and still does not). The upload is the same either way.
 */

import { render, screen, fireEvent, waitFor, cleanup, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { MockInstance } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
// The rich-text editor (Quill) is not what is being tested here.
vi.mock("@/app/components/RichTextEditor", () => ({ default: () => <div data-testid="rich-text-editor" /> }));

import CreateContent from "@/app/create-content/page";

let uploads = 0;

function renderPage() {
  uploads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/upload") {
        uploads += 1;
        return { ok: true, status: 200, json: async () => ({ url: `https://res.cloudinary.com/demo/image/upload/v1/mycom/new${uploads}.jpg` }) } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => [] } as unknown as Response;
    })
  );
  return render(<CreateContent />);
}

// The corner toast sits at the top of the screen here: the save bar owns the bottom (Toast `placement`).
const TOAST = ".animate-slideUp, .animate-fade-in";
const toast = () => document.querySelector(TOAST) as HTMLElement | null;
const toastText = () => toast()?.textContent ?? "";
const fileInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });
// A picture on the page. Its alt text is the page's (title and product names, or "Profin Lab
// Scale"), no longer the "Content" it used to be — so it is found inside a block.
const pictureOnPage = () => document.querySelector('[id^="block-"] img');

function measuring(sizes: Record<string, { width: number; height: number }>) {
  const create = vi.fn(async (blob: Blob) => ({ ...sizes[(blob as File).name], close: vi.fn() }));
  vi.stubGlobal("createImageBitmap", create);
  return create;
}

let timers: { id: unknown; ms: unknown }[];
let clearTimeoutSpy: MockInstance;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  timers = [];
  const realSetTimeout = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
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

describe("create-content — adding an image block", () => {
  it("a small picture: the amber warning alone, for 8 seconds", async () => {
    measuring({ "a4.jpg": { width: 595, height: 842 } });
    renderPage();
    fireEvent.change(fileInputs()[0], { target: { files: [file("a4.jpg")] } });
    await waitFor(() => expect(toastText()).toContain("ภาพนี้เล็ก"));
    expect(toastText()).toBe("ภาพนี้เล็ก (595×842) ขยายแล้วอาจไม่ชัด");
    expect(toast()!.className).toMatch(/\bbg-amber-/);
    expect(timers.at(-1)?.ms).toBe(8000);
    // The block was added all the same.
    await waitFor(() => expect(pictureOnPage()).not.toBeNull());
  });

  it("a large picture: no toast at all, as before — and the block is added", async () => {
    measuring({ "big.jpg": { width: 4000, height: 3000 } });
    renderPage();
    fireEvent.change(fileInputs()[0], { target: { files: [file("big.jpg")] } });
    await waitFor(() => expect(pictureOnPage()).not.toBeNull());
    expect(toast()).toBeNull();
  });

  it("a browser that cannot measure it changes nothing", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    renderPage();
    fireEvent.change(fileInputs()[0], { target: { files: [file("a4.jpg")] } });
    await waitFor(() => expect(pictureOnPage()).not.toBeNull());
    expect(toast()).toBeNull();
  });

  it("a failed upload shows the error toast, not the warning", async () => {
    measuring({ "a4.jpg": { width: 595, height: 842 } });
    renderPage();
    (globalThis.fetch as unknown as MockInstance).mockImplementation(
      async () => ({ ok: false, status: 500, json: async () => ({}) }) as unknown as Response
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fireEvent.change(fileInputs()[0], { target: { files: [file("a4.jpg")] } });
    await waitFor(() => expect(toastText()).toContain("อัปโหลดรูปไม่สำเร็จ"));
    expect(toast()!.className).toContain("bg-red-500");
    expect(toastText()).not.toContain("ภาพนี้เล็ก");
  });
});

describe("create-content — replacing the picture of a text-and-image block", () => {
  async function pickPicture(f: File) {
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มข้อความและรูปภาพ/ }));
    fireEvent.click(await screen.findByRole("button", { name: /\+ เพิ่มรูปภาพ/ }));
    fireEvent.change(fileInputs()[1], { target: { files: [f] } });
  }

  it("a small picture: the amber warning alone", async () => {
    measuring({ "a4.jpg": { width: 595, height: 842 } });
    renderPage();
    await pickPicture(file("a4.jpg"));
    await waitFor(() => expect(toastText()).toContain("ภาพนี้เล็ก"));
    expect(toastText()).toBe("ภาพนี้เล็ก (595×842) ขยายแล้วอาจไม่ชัด");
    expect(timers.at(-1)?.ms).toBe(8000);
    await waitFor(() => expect(pictureOnPage()).not.toBeNull());
  });

  it("a large picture: no toast", async () => {
    measuring({ "big.jpg": { width: 4000, height: 3000 } });
    renderPage();
    await pickPicture(file("big.jpg"));
    await waitFor(() => expect(pictureOnPage()).not.toBeNull());
    expect(toast()).toBeNull();
  });
});

describe("create-content — adding pictures to a gallery", () => {
  async function addToGallery(files: File[]) {
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มแกลลอรี่/ }));
    fireEvent.click(await screen.findByRole("button", { name: /เพิ่มรูปภาพ \(0\/10\)/ }));
    fireEvent.change(fileInputs()[2], { target: { files } });
  }

  it("one small picture: its size", async () => {
    measuring({ "tiny.jpg": { width: 300, height: 200 } });
    renderPage();
    await addToGallery([file("tiny.jpg")]);
    await waitFor(() => expect(toastText()).toContain("ภาพนี้เล็ก"));
    expect(toastText()).toBe("ภาพนี้เล็ก (300×200) ขยายแล้วอาจไม่ชัด");
  });

  it("several at once: how many are small, in ONE toast", async () => {
    measuring({
      "a.jpg": { width: 300, height: 200 },
      "b.jpg": { width: 4000, height: 3000 },
      "c.jpg": { width: 595, height: 842 },
    });
    renderPage();
    await addToGallery([file("a.jpg"), file("b.jpg"), file("c.jpg")]);
    await waitFor(() => expect(toastText()).toContain("ที่เล็ก"));
    expect(toastText()).toBe("มี 2 ภาพที่เล็ก ขยายแล้วอาจไม่ชัด");
    expect(document.querySelectorAll(TOAST)).toHaveLength(1);
    expect(uploads).toBe(3);
    expect(timers.at(-1)?.ms).toBe(8000);
  });

  it("all large: no toast", async () => {
    measuring({ "a.jpg": { width: 3000, height: 2000 }, "b.jpg": { width: 4000, height: 3000 } });
    renderPage();
    await addToGallery([file("a.jpg"), file("b.jpg")]);
    await waitFor(() => expect(uploads).toBe(2));
    await waitFor(() => expect(screen.getByRole("button", { name: /เพิ่มรูปภาพ \(2\/10\)/ })).toBeInTheDocument());
    expect(toast()).toBeNull();
  });
});

describe("create-content — the toast's timer", () => {
  it("a warning replaces an earlier toast and its timer is cleared first", async () => {
    measuring({ "a4.jpg": { width: 595, height: 842 } });
    renderPage();
    // An earlier toast: adding more pictures than a gallery holds (a red one, so 8 seconds).
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มแกลลอรี่/ }));
    fireEvent.click(await screen.findByRole("button", { name: /เพิ่มรูปภาพ \(0\/10\)/ }));
    fireEvent.change(fileInputs()[2], { target: { files: Array.from({ length: 11 }, (_, i) => file(`f${i}.jpg`)) } });
    await waitFor(() => expect(toastText()).toContain("10 รูป"));
    const earlier = timers.at(-1)!;
    expect(earlier.ms).toBe(8000);

    fireEvent.change(fileInputs()[0], { target: { files: [file("a4.jpg")] } });
    await waitFor(() => expect(toastText()).toContain("ภาพนี้เล็ก"));
    expect(clearTimeoutSpy).toHaveBeenCalledWith(earlier.id);
  });
});
