/**
 * /quotation — the "อัปโหลดรูป" button on a line. A picture that fails to upload
 * used to show "อัปโหลดรูปไม่สำเร็จ" whatever the reason; now the toast carries the
 * reason the answer has ({ error }, in Thai — e.g. the picture is over 10 MB), and
 * those same words are what is left when the answer carries none.
 */
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/quotation",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false, user: null }),
}));
vi.mock("html2canvas-pro", () => ({ default: vi.fn(async () => ({ toDataURL: () => "data:image/jpeg;base64,AA==" })) }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    addImage() {}
    addPage() {}
    save = vi.fn();
  },
}));

import QuotationPage from "@/app/quotation/page";
import { SESSION_EXPIRED_MESSAGE } from "@/app/lib/apiErrorMessage";
import { fileTooLargeMessage } from "@/app/lib/uploadLimits";
import { settle, advance } from "../helpers/toastTimers";

const TOO_BIG = fileTooLargeMessage(11 * 1024 * 1024, false);
const NEW_URL = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/line.jpg";

type Answer = { status: number; body?: unknown; notJson?: boolean };
let answer: Answer;

function installFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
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
      if (url === "/api/quotations/company-defaults") {
        return { ok: false, status: 500, json: async () => ({ error: "x" }) } as unknown as Response;
      }
      if (url === "/api/product-specs") return { ok: true, status: 200, json: async () => ({ data: [] }) } as unknown as Response;
      return { ok: true, status: 200, json: async () => [] } as unknown as Response;
    })
  );
}

const toast = () => document.querySelector(".animate-slideUp") as HTMLElement | null;
const toastText = () => toast()?.textContent ?? "";
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;

/** The "เลขที่ (No.)" box fills once the page has loaded. */
async function openNew() {
  window.history.replaceState(null, "", "/quotation?new=1");
  render(<QuotationPage />);
  await waitFor(() => expect(screen.getAllByTestId("quote-item").length).toBeGreaterThan(0));
}
/** `fakeClock`: the toast timer runs on a fake clock, installed once the page has loaded. */
async function uploadAPicture(fakeClock = false) {
  await openNew();
  const card = screen.getAllByTestId("quote-item")[0];
  fireEvent.click(within(card).getByRole("button", { name: "อัปโหลดรูป" }));
  if (fakeClock) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  fireEvent.change(fileInput(), { target: { files: [new File(["x"], "big.jpg", { type: "image/jpeg" })] } });
  return card;
}

const realScrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  window.localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn() as unknown as typeof Element.prototype.scrollIntoView;
  answer = { status: 413, body: { error: TOO_BIG } };
  installFetch();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Element.prototype.scrollIntoView = realScrollIntoView;
  window.history.replaceState(null, "", "/");
});

describe("quotation — uploading a picture for a line", () => {
  it("a refused picture: the answer's reason in the red toast, and the line gets no picture", async () => {
    const card = await uploadAPicture();
    await waitFor(() => expect(toastText()).toContain(TOO_BIG));
    expect(toast()!.className).toContain("bg-red-500");
    expect(within(card).queryByRole("button", { name: "เอารูปออก" })).toBeNull();
    // The button is usable again.
    expect(within(card).getByRole("button", { name: "อัปโหลดรูป" })).toBeEnabled();
  });

  it("an answer with no reason: the words the toast always had", async () => {
    answer = { status: 500, body: {} };
    await uploadAPicture();
    await waitFor(() => expect(toastText()).toContain("อัปโหลดรูปไม่สำเร็จ"));
  });

  it("an answer that is not JSON: the same words", async () => {
    answer = { status: 413, notJson: true };
    await uploadAPicture();
    await waitFor(() => expect(toastText()).toContain("อัปโหลดรูปไม่สำเร็จ"));
  });

  it("an expired session says so, not the English word Unauthorized", async () => {
    answer = { status: 401, body: { error: "Unauthorized" } };
    await uploadAPicture();
    await waitFor(() => expect(toastText()).toContain(SESSION_EXPIRED_MESSAGE));
    expect(toastText()).not.toContain("Unauthorized");
  });

  it("the network failing says the usual words", async () => {
    (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/upload") throw new TypeError("Failed to fetch");
      return { ok: true, status: 200, json: async () => [] } as unknown as Response;
    });
    await uploadAPicture();
    await waitFor(() => expect(toastText()).toContain("อัปโหลดรูปไม่สำเร็จ"));
    expect(toastText()).not.toContain("Failed to fetch");
  });

  it("the red toast stays 8 seconds: still there at 7.9, gone at 8.1", async () => {
    await uploadAPicture(true);
    await settle(() => toast() !== null);
    expect(toastText()).toContain(TOO_BIG);
    await advance(7900);
    expect(toast()).not.toBeNull();
    await advance(200);
    expect(toast()).toBeNull();
  });

  it("the ✕ on the red toast removes it at once", async () => {
    await uploadAPicture(true);
    await settle(() => toast() !== null);
    fireEvent.click(within(toast()!).getByRole("button", { name: "ปิดข้อความ" }));
    expect(toast()).toBeNull();
  });

  it("a good upload gives the line its picture and shows no error", async () => {
    answer = { status: 200, body: { url: NEW_URL } };
    const card = await uploadAPicture();
    await waitFor(() => expect(within(card).getByRole("button", { name: "เอารูปออก" })).toBeInTheDocument());
    expect(card.querySelector(`img[src="${NEW_URL}"]`)).not.toBeNull();
    expect(toast()).toBeNull();
  });
});
