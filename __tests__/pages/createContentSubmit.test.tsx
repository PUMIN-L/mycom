/**
 * /create-content — one press of "Publish Content", one content.
 *
 * handleSubmit had no guard: two quick presses (a double click, a slow answer)
 * published the content twice, each press making its own id. Now the first press
 * takes the lock, the button is off and says "กำลังบันทึก..." while the answer is
 * awaited, stays off after a success (the page is leaving), and is released after
 * a failure so the admin can press it again.
 */
import { render, screen, fireEvent, waitFor, cleanup, configure, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/create-content",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
// The rich-text editor (Quill) is not what is being tested here: an input.
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({ value, onChange, placeholder }: { value: string; onChange: (h: string) => void; placeholder?: string }) => (
    <input data-testid={`rich:${placeholder}`} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import CreateContent from "@/app/create-content/page";

const TITLE = "Enter your content title...";

type Answer = { status: number; body?: unknown };
/** Each POST to /api/contents waits for its answer to be handed in by the test. */
let postBodies: Array<{ id: string }>;
let pending: Array<(a: Answer) => void>;

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/contents" && init?.method === "POST") {
        postBodies.push(JSON.parse(String(init.body)));
        const a = await new Promise<Answer>((resolve) => pending.push(resolve));
        return { ok: a.status < 400, status: a.status, json: async () => a.body ?? {} } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => [] } as unknown as Response;
    })
  );
}
const answerNext = (a: Answer) => act(async () => pending.shift()!(a));

const button = () => screen.getByRole("button", { name: /Publish Content|กำลังบันทึก\.\.\./ }) as HTMLButtonElement;
const toastText = () => (document.querySelector(".animate-slideUp") as HTMLElement | null)?.textContent ?? "";

/** A page with a title and one block: ready to publish. */
function fillIn() {
  fireEvent.change(screen.getByTestId(`rich:${TITLE}`), { target: { value: "หัวข้อ" } });
  fireEvent.click(screen.getByText("📝 เพิ่มบล็อกข้อความ"));
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  postBodies = [];
  pending = [];
  nav.router.push.mockReset();
  stubFetch();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("create-content — publishing", () => {
  it("two presses in a row make one content", async () => {
    render(<CreateContent />);
    fillIn();
    fireEvent.click(button());
    fireEvent.click(button());
    await waitFor(() => expect(postBodies).toHaveLength(1));
    await act(async () => {}); // a second request would have gone out by now
    expect(postBodies).toHaveLength(1);
  });

  it("two presses in the same tick (before the page re-renders) make one content too", async () => {
    render(<CreateContent />);
    fillIn();
    const btn = button();
    act(() => {
      btn.click();
      btn.click();
    });
    await waitFor(() => expect(postBodies).toHaveLength(1));
    await act(async () => {});
    expect(postBodies).toHaveLength(1);
  });

  it("the button is off and says กำลังบันทึก... while the answer is awaited", async () => {
    render(<CreateContent />);
    fillIn();
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    await waitFor(() => expect(button().disabled).toBe(true));
    expect(button().textContent).toBe("กำลังบันทึก...");
    expect(screen.queryByText("Publish Content")).toBeNull();
  });

  it("after a success it stays off, and the page goes to the new content", async () => {
    render(<CreateContent />);
    fillIn();
    fireEvent.click(button());
    await waitFor(() => expect(pending).toHaveLength(1));
    await answerNext({ status: 201, body: {} });
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith(`/showcase/${postBodies[0].id}`));
    expect(button().disabled).toBe(true);
    fireEvent.click(button());
    await act(async () => {});
    expect(postBodies).toHaveLength(1);
  });

  it("after a refusal both are released, and the second press posts", async () => {
    render(<CreateContent />);
    fillIn();
    fireEvent.click(button());
    await waitFor(() => expect(pending).toHaveLength(1));
    await answerNext({ status: 500, body: { error: "เซิร์ฟเวอร์ขัดข้อง" } });
    await waitFor(() => expect(document.body.textContent).toContain("เซิร์ฟเวอร์ขัดข้อง"));
    expect(button().disabled).toBe(false);
    expect(button().textContent).toBe("Publish Content");
    expect(nav.router.push).not.toHaveBeenCalled();

    fireEvent.click(button());
    await waitFor(() => expect(postBodies).toHaveLength(2));
    await waitFor(() => expect(pending).toHaveLength(1));
    await answerNext({ status: 201, body: {} });
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith(`/showcase/${postBodies[1].id}`));
    // Each press is its own attempt with its own id, as before.
    expect(postBodies[0].id).not.toBe(postBodies[1].id);
  });

  it("a network failure releases them too", async () => {
    render(<CreateContent />);
    fillIn();
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }));
    fireEvent.click(button());
    await waitFor(() => expect(button().disabled).toBe(false));
    expect(button().textContent).toBe("Publish Content");
  });
});

describe("create-content — the texts of a refused publish are Thai", () => {
  it("no title: a Thai toast, and the button is not locked", async () => {
    render(<CreateContent />);
    fireEvent.click(screen.getByText("📝 เพิ่มบล็อกข้อความ"));
    fireEvent.click(button());
    await waitFor(() => expect(toastText()).toContain("กรุณากรอกหัวข้อคอนเทนต์"));
    expect(toastText()).not.toContain("Please enter a title");
    expect(button().disabled).toBe(false);
    expect(postBodies).toHaveLength(0);
  });

  it("no block: a Thai toast, and the button is not locked", async () => {
    render(<CreateContent />);
    fireEvent.change(screen.getByTestId(`rich:${TITLE}`), { target: { value: "หัวข้อ" } });
    fireEvent.click(button());
    await waitFor(() => expect(toastText()).toContain("กรุณาเพิ่มเนื้อหาอย่างน้อย 1 บล็อก"));
    expect(toastText()).not.toContain("Please add at least one");
    expect(button().disabled).toBe(false);
    expect(postBodies).toHaveLength(0);
  });

  it("a refusal with no reason says it in Thai", async () => {
    render(<CreateContent />);
    fillIn();
    fireEvent.click(button());
    await waitFor(() => expect(pending).toHaveLength(1));
    await answerNext({ status: 500, body: {} });
    await waitFor(() => expect(document.body.textContent).toContain("บันทึกคอนเทนต์ไม่สำเร็จ"));
    expect(document.body.textContent).not.toContain("Failed to save content");
  });
});
