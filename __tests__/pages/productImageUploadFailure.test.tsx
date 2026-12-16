/**
 * /create-product and /edit-product/[id] — a product picture that fails to upload
 * says WHY.
 *
 * Both used to throw the answer away ("Failed to upload image") and show
 * "Error uploading image. Please try again." in English. Now the toast carries the
 * reason the answer has ({ error }, Thai — e.g. the picture is over 10 MB), a Thai
 * sentence when it has none, and never the old English words.
 */
import { Suspense } from "react";
import { render, fireEvent, waitFor, cleanup, configure, act, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

// ONE router object, as in Next: edit-product refetches its product whenever
// `router` changes identity, so the setup file's router (new on every call)
// would make it reload forever.
const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/create-product",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
// The rich-text editor (Quill) is not what is being tested here.
vi.mock("@/app/components/RichTextEditor", () => ({ default: () => <div data-testid="rich-text-editor" /> }));

import CreateProduct from "@/app/create-product/page";
import EditProduct from "@/app/edit-product/[id]/page";
import { SESSION_EXPIRED_MESSAGE } from "@/app/lib/apiErrorMessage";
import { fileTooLargeMessage } from "@/app/lib/uploadLimits";
import { settle, advance } from "../helpers/toastTimers";

const FALLBACK = "อัปโหลดรูปไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
const TOO_BIG = fileTooLargeMessage(11 * 1024 * 1024, false);
const NEW_URL = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/new.jpg";

type Answer = { status: number; body?: unknown; notJson?: boolean } | "network-error";
let answer: Answer;

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response;
      if (url === "/api/upload") {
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
      if (url === "/api/products/p1") {
        return json({ title_th: "เครื่องชั่ง", title_en: "Scale", categoryId: 1, image: "", supplierIds: [] });
      }
      return json([]);
    })
  );
}

const toast = () => document.querySelector(".animate-slideUp") as HTMLElement | null;
const toastText = () => toast()?.textContent ?? "";
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const picture = (name = "big.jpg") => new File(["x"], name, { type: "image/jpeg" });

async function openCreate() {
  const utils = render(<CreateProduct />);
  await waitFor(() => expect(fileInput()).not.toBeNull());
  return utils;
}
async function openEdit() {
  // The page reads its params with React's use(): the render is awaited inside act.
  const params = Promise.resolve({ id: "p1" });
  let utils!: ReturnType<typeof render>;
  await act(async () => {
    utils = render(
      <Suspense fallback={null}>
        <EditProduct params={params} />
      </Suspense>
    );
    await params;
  });
  await waitFor(() => expect(fileInput()).not.toBeNull());
  return utils;
}

beforeEach(() => {
  answer = { status: 413, body: { error: TOO_BIG } };
  stubFetch();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each([
  ["create-product", openCreate],
  ["edit-product", openEdit],
])("%s — the picture upload", (_name, open) => {
  it("shows the answer's reason in the red toast", async () => {
    await open();
    fireEvent.change(fileInput(), { target: { files: [picture()] } });
    await waitFor(() => expect(toastText()).toContain(TOO_BIG));
    expect(toast()!.className).toContain("bg-red-500");
    expect(toastText()).not.toContain("Error uploading");
  });

  it("an answer with no reason: a Thai sentence, not English", async () => {
    answer = { status: 500, body: {} };
    await open();
    fireEvent.change(fileInput(), { target: { files: [picture()] } });
    await waitFor(() => expect(toastText()).toContain(FALLBACK));
    expect(toastText()).not.toContain("Error uploading");
    expect(toastText()).not.toContain("Failed to upload");
  });

  it("an answer that is not JSON: the same Thai sentence", async () => {
    answer = { status: 413, notJson: true };
    await open();
    fireEvent.change(fileInput(), { target: { files: [picture()] } });
    await waitFor(() => expect(toastText()).toContain(FALLBACK));
  });

  it("an expired session says so, not the English word Unauthorized", async () => {
    answer = { status: 401, body: { error: "Unauthorized" } };
    await open();
    fireEvent.change(fileInput(), { target: { files: [picture()] } });
    await waitFor(() => expect(toastText()).toContain(SESSION_EXPIRED_MESSAGE));
    expect(toastText()).not.toContain("Unauthorized");
  });

  it("the network failing is the Thai sentence too", async () => {
    answer = "network-error";
    await open();
    fireEvent.change(fileInput(), { target: { files: [picture()] } });
    await waitFor(() => expect(toastText()).toContain(FALLBACK));
    expect(toastText()).not.toContain("Failed to fetch");
  });

  it("the red toast stays 8 seconds: still there at 7.9, gone at 8.1", async () => {
    await open();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.change(fileInput(), { target: { files: [picture()] } });
    await settle(() => toast() !== null);
    expect(toastText()).toContain(TOO_BIG);
    await advance(7900);
    expect(toast()).not.toBeNull();
    await advance(200);
    expect(toast()).toBeNull();
  });

  it("the ✕ on the red toast removes it at once", async () => {
    await open();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.change(fileInput(), { target: { files: [picture()] } });
    await settle(() => toast() !== null);
    fireEvent.click(within(toast()!).getByRole("button", { name: "ปิดข้อความ" }));
    expect(toast()).toBeNull();
  });

  it("a good upload still shows the picture and no error", async () => {
    answer = { status: 200, body: { url: NEW_URL } };
    await open();
    fireEvent.change(fileInput(), { target: { files: [picture()] } });
    await waitFor(() => expect(document.querySelector(`img[src="${NEW_URL}"]`)).not.toBeNull());
    expect(toast()).toBeNull();
  });
});
