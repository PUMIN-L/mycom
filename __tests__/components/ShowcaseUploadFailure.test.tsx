/**
 * /showcase/[id] editor — a picture that fails to upload says WHY.
 *
 * The three uploads (replace, add an image block, add to a gallery) used to throw
 * the answer away: a toast with no reason, and for the gallery the English
 * "Upload failed". Now the toast carries the reason the answer has ({ error }, in
 * Thai — e.g. the picture is over 10 MB). The words each toast had before are what
 * is left when the answer carries none. Nothing is changed on the page after a failed upload.
 */

import { render, screen, fireEvent, waitFor, cleanup, configure, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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
import { SESSION_EXPIRED_MESSAGE } from "@/app/lib/apiErrorMessage";
import { fileTooLargeMessage } from "@/app/lib/uploadLimits";
import { settle, advance } from "../helpers/toastTimers";

const OLD = "/images/old.jpg"; // not Cloudinary: replacing it raises no "delete the old file?" dialog
const TOO_BIG = fileTooLargeMessage(11 * 1024 * 1024, false);

type Answer = { status: number; body?: unknown; notJson?: boolean };
let answer: Answer;
let putBodies: unknown[];

function renderEditor(blocks: ContentBlock[]) {
  putBodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/upload") {
        const a = answer;
        return {
          ok: a.status < 400,
          status: a.status,
          json: async () => {
            if (a.notJson) throw new SyntaxError("Unexpected token <");
            return a.body;
          },
        } as unknown as Response;
      }
      if (url.startsWith("/api/contents/") && init?.method === "PUT") {
        putBodies.push(JSON.parse(String(init.body)));
        return { ok: true, status: 200, json: async () => ({ id: "c1", title: "x", blocks: [] }) } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
    })
  );
  return render(
    <ShowcaseClient
      initialContent={{ id: "c1", title: "เครื่องชั่ง", blocks, createdAt: "2026-09-01", productId: null }}
      initialAllContents={[]}
      initialProducts={[]}
      initialCategories={[]}
      companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
      maintenanceOn={false}
      adminView
    />
  );
}

// The toast is at the top of the screen while the save bar is shown (see Toast `placement`).
const toast = () => document.querySelector(".animate-slideUp, .animate-fade-in") as HTMLElement | null;
const toastText = () => toast()?.textContent ?? "";
/** [replace, add image, gallery] — the page's three hidden file inputs, in that order. */
const fileInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });

async function enterEditMode() {
  fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: /บันทึก$/ })).toBeInTheDocument());
}

const imageBlock = (): ContentBlock => ({ id: "b1", type: "image", imageUrl: OLD }) as ContentBlock;
const galleryBlock = (): ContentBlock =>
  ({ id: "g1", type: "gallery", imageUrls: [OLD], selectedImageIndex: 0 }) as ContentBlock;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("createImageBitmap", undefined);
  answer = { status: 413, body: { error: TOO_BIG } };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("replacing a picture", () => {
  async function replace() {
    renderEditor([imageBlock()]);
    await enterEditMode();
    fireEvent.click(screen.getByRole("button", { name: /เปลี่ยนรูป$/ }));
    fireEvent.change(fileInputs()[0], { target: { files: [file("big.jpg")] } });
  }

  it("shows the answer's reason in the red toast, and saves nothing", async () => {
    await replace();
    await waitFor(() => expect(toastText()).toContain(TOO_BIG));
    expect(toast()!.className).toContain("bg-red-500");
    expect(putBodies).toHaveLength(0);
  });

  it("an answer with no reason: the words the toast always had", async () => {
    answer = { status: 500, body: {} };
    await replace();
    await waitFor(() => expect(toastText()).toContain("อัปโหลดรูปใหม่ไม่สำเร็จ"));
    expect(putBodies).toHaveLength(0);
  });

  it("an answer that is not JSON: the same words", async () => {
    answer = { status: 413, notJson: true };
    await replace();
    await waitFor(() => expect(toastText()).toContain("อัปโหลดรูปใหม่ไม่สำเร็จ"));
  });

  it("an expired session says so", async () => {
    answer = { status: 401, body: { error: "Unauthorized" } };
    await replace();
    await waitFor(() => expect(toastText()).toContain(SESSION_EXPIRED_MESSAGE));
    expect(toastText()).not.toContain("Unauthorized");
  });
});

describe("adding an image block", () => {
  async function add() {
    renderEditor([]);
    await enterEditMode();
    fireEvent.change(fileInputs()[1], { target: { files: [file("big.jpg")] } });
  }

  it("shows the answer's reason in the red toast, and saves nothing", async () => {
    await add();
    await waitFor(() => expect(toastText()).toContain(TOO_BIG));
    expect(toast()!.className).toContain("bg-red-500");
    expect(putBodies).toHaveLength(0);
  });

  it("an answer with no reason: the words the toast always had", async () => {
    answer = { status: 500, body: {} };
    await add();
    await waitFor(() => expect(toastText()).toContain("อัปโหลดรูปไม่สำเร็จ"));
    expect(putBodies).toHaveLength(0);
  });
});

describe("how long the red toast stays, and its ✕", () => {
  /** A refused picture, with the clock faked from the moment the file is chosen. */
  async function refusedUpload() {
    renderEditor([]);
    await enterEditMode();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.change(fileInputs()[1], { target: { files: [file("big.jpg")] } });
    await settle(() => toast() !== null);
  }

  it("stays 8 seconds: still there at 7.9, gone at 8.1", async () => {
    await refusedUpload();
    expect(toastText()).toContain(TOO_BIG);
    await advance(7900);
    expect(toast()).not.toBeNull();
    await advance(200);
    expect(toast()).toBeNull();
  });

  it("the ✕ removes it at once", async () => {
    await refusedUpload();
    fireEvent.click(within(toast()!).getByRole("button", { name: "ปิดข้อความ" }));
    expect(toast()).toBeNull();
  });
});

describe("adding pictures to a gallery", () => {
  async function addToGallery() {
    renderEditor([galleryBlock()]);
    await enterEditMode();
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มรูปภาพ \(1\/10\)/ }));
    fireEvent.change(fileInputs()[2], { target: { files: [file("big.jpg")] } });
  }

  it("names the reason after the usual words — never the English 'Upload failed'", async () => {
    await addToGallery();
    await waitFor(() => expect(toastText()).toContain(`เพิ่มรูปลงแกลลอรี่ไม่สำเร็จ: ${TOO_BIG}`));
    expect(toast()!.className).toContain("bg-red-500");
    expect(toastText()).not.toContain("Upload failed");
    expect(putBodies).toHaveLength(0);
  });

  it("an answer with no reason: a Thai sentence after the usual words", async () => {
    answer = { status: 500, body: {} };
    await addToGallery();
    await waitFor(() => expect(toastText()).toContain("เพิ่มรูปลงแกลลอรี่ไม่สำเร็จ: กรุณาลองใหม่อีกครั้ง"));
    expect(toastText()).not.toContain("Upload failed");
  });
});
