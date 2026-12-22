/**
 * /create-content — a picture that fails to upload says WHY.
 *
 * The page's three uploads (add an image block, replace the picture of a
 * text-and-image block, add to a gallery) used to throw the answer away and show
 * "Error uploading image" in English. Now the toast carries the reason the answer
 * has ({ error }, in Thai — e.g. the file is over 10 MB), with a Thai sentence when
 * the answer has none, and never the old English words.
 */
import { render, screen, fireEvent, waitFor, cleanup, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
vi.mock("@/app/components/RichTextEditor", () => ({ default: () => <div data-testid="rich-text-editor" /> }));

import CreateContent from "@/app/create-content/page";
import { SESSION_EXPIRED_MESSAGE } from "@/app/lib/apiErrorMessage";
import { fileTooLargeMessage } from "@/app/lib/uploadLimits";
import { settle, advance, closeButton } from "../helpers/toastTimers";

const FALLBACK = "อัปโหลดรูปไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
const TOO_BIG = fileTooLargeMessage(11 * 1024 * 1024, false);

type Answer = { status: number; body?: unknown; notJson?: boolean } | "network-error";
let answer: Answer;
let uploads: number;

function renderPage() {
  uploads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/upload") {
        uploads += 1;
        if (answer === "network-error") throw new TypeError("Failed to fetch");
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

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("createImageBitmap", undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  answer = { status: 413, body: { error: TOO_BIG } };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function pickPictureOfTextImageBlock(f: File) {
  fireEvent.click(screen.getByRole("button", { name: /เพิ่มข้อความและรูปภาพ/ }));
  fireEvent.click(await screen.findByRole("button", { name: /\+ เพิ่มรูปภาพ/ }));
  fireEvent.change(fileInputs()[1], { target: { files: [f] } });
}
async function addToGallery(files: File[]) {
  fireEvent.click(screen.getByRole("button", { name: /เพิ่มแกลลอรี่/ }));
  fireEvent.click(await screen.findByRole("button", { name: /เพิ่มรูปภาพ \(0\/10\)/ }));
  fireEvent.change(fileInputs()[2], { target: { files } });
}

describe("create-content — adding an image block", () => {
  it("shows the answer's reason in the red toast, and adds no block", async () => {
    renderPage();
    fireEvent.change(fileInputs()[0], { target: { files: [file("big.jpg")] } });
    await waitFor(() => expect(toastText()).toContain(TOO_BIG));
    expect(toast()!.className).toContain("bg-red-500");
    expect(toastText()).not.toContain("Error uploading");
    // No block was added: nothing on the page but the start panel.
    expect(document.querySelector('[id^="block-"]')).toBeNull();
  });

  it("an answer with no reason: a Thai sentence, not English", async () => {
    answer = { status: 500, body: {} };
    renderPage();
    fireEvent.change(fileInputs()[0], { target: { files: [file("a.jpg")] } });
    await waitFor(() => expect(toastText()).toContain(FALLBACK));
    expect(toastText()).not.toContain("Error uploading");
  });

  it("an answer that is not JSON: the same Thai sentence", async () => {
    answer = { status: 413, notJson: true };
    renderPage();
    fireEvent.change(fileInputs()[0], { target: { files: [file("a.jpg")] } });
    await waitFor(() => expect(toastText()).toContain(FALLBACK));
  });

  it("an expired session says so", async () => {
    answer = { status: 401, body: { error: "Unauthorized" } };
    renderPage();
    fireEvent.change(fileInputs()[0], { target: { files: [file("a.jpg")] } });
    await waitFor(() => expect(toastText()).toContain(SESSION_EXPIRED_MESSAGE));
    expect(toastText()).not.toContain("Unauthorized");
  });

  it("the network failing is the Thai sentence too", async () => {
    answer = "network-error";
    renderPage();
    fireEvent.change(fileInputs()[0], { target: { files: [file("a.jpg")] } });
    await waitFor(() => expect(toastText()).toContain(FALLBACK));
    expect(toastText()).not.toContain("Failed to fetch");
  });
});

describe("create-content — replacing the picture of a text-and-image block", () => {
  it("shows the answer's reason", async () => {
    renderPage();
    await pickPictureOfTextImageBlock(file("big.jpg"));
    await waitFor(() => expect(toastText()).toContain(TOO_BIG));
    expect(toast()!.className).toContain("bg-red-500");
    expect(toastText()).not.toContain("Error uploading");
  });

  it("an answer with no reason: the Thai sentence", async () => {
    answer = { status: 500, body: {} };
    renderPage();
    await pickPictureOfTextImageBlock(file("a.jpg"));
    await waitFor(() => expect(toastText()).toContain(FALLBACK));
  });
});

describe("create-content — how long the red toast stays, and its ✕", () => {
  /** A refused upload, with the clock faked from the moment the file is chosen. */
  async function refusedUpload() {
    renderPage();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.change(fileInputs()[0], { target: { files: [file("big.jpg")] } });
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
    expect(closeButton(toast()!)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ปิดข้อความ" }));
    expect(toast()).toBeNull();
  });
});

describe("create-content — adding pictures to a gallery", () => {
  it("shows the answer's reason when a file is refused", async () => {
    renderPage();
    await addToGallery([file("big.jpg")]);
    await waitFor(() => expect(toastText()).toContain(TOO_BIG));
    expect(toast()!.className).toContain("bg-red-500");
    expect(toastText()).not.toContain("Upload failed");
    expect(toastText()).not.toContain("Error uploading");
  });

  it("an answer with no reason: the Thai sentence", async () => {
    answer = { status: 500, body: {} };
    renderPage();
    await addToGallery([file("a.jpg")]);
    await waitFor(() => expect(toastText()).toContain(FALLBACK));
    expect(toastText()).not.toContain("Upload failed");
  });

  it("the network failing is the Thai sentence too — not the browser's English", async () => {
    answer = "network-error";
    renderPage();
    await addToGallery([file("a.jpg")]);
    await waitFor(() => expect(toastText()).toContain(FALLBACK));
    expect(toastText()).not.toContain("Failed to fetch");
    expect(uploads).toBe(1);
  });
});
