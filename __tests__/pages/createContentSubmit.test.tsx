/**
 * /create-content — one press of "เผยแพร่เนื้อหา", one content.
 *
 * handleSubmit had no guard: two quick presses (a double click, a slow answer)
 * published the content twice, each press making its own id. Now the first press
 * takes the lock, the button is off and says "กำลังบันทึก..." while the answer is
 * awaited, stays off after a success (the page is leaving), and is released after
 * a failure so the admin can press it again.
 *
 * The button is the primary of the save bar fixed to the bottom of the screen
 * (EditorSaveBar), which replaced the big "Publish Content" button. A content
 * needs a product: without one the press is refused before anything is sent.
 */
import { render, screen, fireEvent, waitFor, cleanup, configure, act, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() },
  // The query string of the page: `?productId=p1` opens it with that product chosen.
  search: { current: "productId=p1" },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/create-content",
  useSearchParams: () => new URLSearchParams(nav.search.current),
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
import { EDITOR_SAVE_BAR_ATTRIBUTE } from "@/app/components/EditorSaveBar";

const TITLE = "พิมพ์หัวข้อ...";
const NO_PRODUCT = "กรุณาเลือกสินค้าที่จะผูกกับเนื้อหานี้";

type Answer = { status: number; body?: unknown };
/** Each POST to /api/contents waits for its answer to be handed in by the test. */
let postBodies: Array<{ id: string; productId: string | null }>;
let pending: Array<(a: Answer) => void>;
/** Holds /api/upload until released. */
let uploadGate: { on: boolean; release: () => void };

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
      if (url === "/api/upload") {
        if (uploadGate.on) await new Promise<void>((resolve) => (uploadGate.release = resolve));
        return { ok: true, status: 200, json: async () => ({ url: "https://res.cloudinary.com/demo/image/upload/v1/mycom/new.jpg" }) } as unknown as Response;
      }
      if (url === "/api/products") {
        return { ok: true, status: 200, json: async () => [{ id: "p1", categoryId: 1, title_th: "ก", title_en: "Scale A", title_zh: "" }] } as unknown as Response;
      }
      if (url === "/api/products/categories") {
        return { ok: true, status: 200, json: async () => [{ id: 1, name_th: "ก", name_en: "Scales", name_zh: "" }] } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => [] } as unknown as Response;
    })
  );
}
const answerNext = (a: Answer) => act(async () => pending.shift()!(a));

const PUBLISH = "เผยแพร่เนื้อหา";
// The bar's publish button — by its words, since the preview button (ดูตัวอย่าง) is in the bar too. Looked up inside
// the bar: the add-picture button above also says กำลังอัปโหลด... while a picture uploads.
const bar = () => screen.getByRole("status").closest(".fixed") as HTMLElement;
const button = () =>
  within(bar()).getByRole("button", { name: /^(เผยแพร่เนื้อหา|กำลังบันทึก\.\.\.|กำลังอัปโหลด\.\.\.)$/ }) as HTMLButtonElement;
// At the top of the screen here: the save bar owns the bottom.
const toastText = () => (document.querySelector(".animate-slideUp, .animate-fade-in") as HTMLElement | null)?.textContent ?? "";
const barState = () => screen.getByRole("status").textContent;

// The empty page shows the start panel (large buttons: icon, name, one line), so the add
// button is found by its name, as it is on the page's small add bar afterwards.
const addTextButton = () => screen.getByRole("button", { name: /เพิ่มบล็อกข้อความ/ });

/** A page with a title and one block: ready to publish. */
function fillIn() {
  fireEvent.change(screen.getByTestId(`rich:${TITLE}`), { target: { value: "หัวข้อ" } });
  fireEvent.click(addTextButton());
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  postBodies = [];
  pending = [];
  uploadGate = { on: false, release: () => undefined };
  nav.search.current = "productId=p1";
  nav.router.push.mockReset();
  window.history.replaceState(null, "", "/create-content");
  stubFetch();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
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
    expect(screen.queryByText(PUBLISH)).toBeNull();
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
    expect(button().textContent).toBe(PUBLISH);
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
    expect(button().textContent).toBe(PUBLISH);
  });

  it("sends the product the page was opened for", async () => {
    render(<CreateContent />);
    fillIn();
    fireEvent.click(button());
    await waitFor(() => expect(postBodies).toHaveLength(1));
    expect(postBodies[0].productId).toBe("p1");
  });
});

describe("create-content — the texts of a refused publish are Thai", () => {
  it("no title: a Thai toast, and the button is not locked", async () => {
    render(<CreateContent />);
    fireEvent.click(addTextButton());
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

describe("create-content — a content needs a product", () => {
  beforeEach(() => {
    nav.search.current = "";
  });

  it("no product: nothing is sent, a Thai toast says why, and the picker is brought into view", async () => {
    render(<CreateContent />);
    fillIn();
    fireEvent.click(button());

    await waitFor(() => expect(toastText()).toContain(NO_PRODUCT));
    expect(postBodies).toHaveLength(0);
    // The card that holds the picker is scrolled to, not just the toast shown.
    const scrolled = (Element.prototype.scrollIntoView as unknown as { mock: { contexts: Element[] } }).mock.contexts;
    expect(scrolled.some((el) => el.textContent?.includes("ผูกกับ Product (จำเป็น)"))).toBe(true);
  });

  it("the refusal does not lock the button: choosing a product then publishes", async () => {
    render(<CreateContent />);
    fillIn();
    fireEvent.click(button());
    await waitFor(() => expect(toastText()).toContain(NO_PRODUCT));
    expect(button().disabled).toBe(false);

    fireEvent.click(await screen.findByRole("button", { name: /กรุณาเลือก Product/ }));
    fireEvent.click(await within(document.querySelector("[data-dropdown-panel]") as HTMLElement).findByText("Scale A"));
    fireEvent.click(button());
    await waitFor(() => expect(postBodies).toHaveLength(1));
    expect(postBodies[0].productId).toBe("p1");
  });

  it("the title is asked for first, then the product, then the blocks — the order of the page", async () => {
    render(<CreateContent />);
    fireEvent.click(button());
    await waitFor(() => expect(toastText()).toContain("กรุณากรอกหัวข้อคอนเทนต์"));
    fireEvent.change(screen.getByTestId(`rich:${TITLE}`), { target: { value: "หัวข้อ" } });
    fireEvent.click(button());
    await waitFor(() => expect(toastText()).toContain(NO_PRODUCT));
    expect(postBodies).toHaveLength(0);
  });
});

describe("create-content — the save bar", () => {
  it("replaces the big Publish Content button: one publish button, in the bar — beside the preview button, with no ยกเลิก", async () => {
    render(<CreateContent />);
    expect(screen.queryByText("Publish Content")).toBeNull();
    expect(screen.getAllByRole("button", { name: PUBLISH })).toHaveLength(1);
    expect(within(bar()).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["ดูตัวอย่าง", PUBLISH]);
    expect(screen.queryByRole("button", { name: "ยกเลิก" })).toBeNull();
    expect(button().className).toContain("bg-orange-500");
    expect(barState()).toBe("ยังไม่มีการแก้ไข");
  });

  it("says there are edits once anything is typed", async () => {
    render(<CreateContent />);
    fireEvent.change(screen.getByTestId(`rich:${TITLE}`), { target: { value: "หัวข้อ" } });
    expect(barState()).toBe("มีการแก้ไขที่ยังไม่ได้บันทึก");
  });

  it("says a picture is uploading; the button is off and says กำลังอัปโหลด...", async () => {
    render(<CreateContent />);
    fillIn();
    uploadGate.on = true;
    const input = document.querySelector('input[type="file"]') as HTMLInputElement; // the add-picture input
    fireEvent.change(input, { target: { files: [new File(["x"], "pic.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(barState()).toBe("กำลังอัปโหลดรูป…"));
    expect(button().textContent).toBe("กำลังอัปโหลด...");
    expect(button().disabled).toBe(true);

    uploadGate.on = false;
    act(() => uploadGate.release());
    await waitFor(() => expect(button().textContent).toBe(PUBLISH));
    expect(button().disabled).toBe(false);
  });

  it("a gallery whose file picker was opened and closed is not an upload", async () => {
    render(<CreateContent />);
    fillIn();
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มแกลลอรี่/ }));
    fireEvent.click(await screen.findByRole("button", { name: /เพิ่มรูปภาพ \(0\/10\)/ }));
    // The admin cancels the file picker: nothing is uploading.
    expect(button().disabled).toBe(false);
    expect(barState()).not.toBe("กำลังอัปโหลดรูป…");
  });

  it("the document leaves room for the bar (through <html>, see EditorSaveBar), and not twice", async () => {
    const view = render(<CreateContent />);
    expect(document.documentElement.hasAttribute(EDITOR_SAVE_BAR_ATTRIBUTE)).toBe(true);
    // The page itself adds no bottom padding on top of the document\u0027s.
    const root = screen.getByTestId(`rich:${TITLE}`).closest("div.min-h-screen") as HTMLElement;
    expect(root.className).not.toMatch(/\bpb-/);
    view.unmount();
    expect(document.documentElement.hasAttribute(EDITOR_SAVE_BAR_ATTRIBUTE)).toBe(false);
  });
});

describe("create-content — a click on a link of the site", () => {
  /** The "← กลับหน้าแรก" link at the foot of the page. */
  const home = () => screen.getByRole("link", { name: /กลับหน้าแรก/ });
  /** Click, then say whether the page cancelled it (the test's own listener cancels it afterwards, so jsdom does not navigate). */
  function click(el: Element) {
    let cancelled = false;
    const last = (e: Event) => {
      cancelled = e.defaultPrevented;
      e.preventDefault();
    };
    document.addEventListener("click", last);
    fireEvent.click(el, { button: 0 });
    document.removeEventListener("click", last);
    return cancelled;
  }

  it("with something typed: opens the leave dialog instead of navigating", async () => {
    render(<CreateContent />);
    fireEvent.change(screen.getByTestId(`rich:${TITLE}`), { target: { value: "หัวข้อ" } });
    expect(click(home())).toBe(true);
    expect(await screen.findByText("มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก")).toBeInTheDocument();
    expect(nav.router.push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /ออกโดยไม่บันทึก/ }));
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/"));
  });

  it("อยู่ต่อ keeps the page as it was", async () => {
    render(<CreateContent />);
    fireEvent.change(screen.getByTestId(`rich:${TITLE}`), { target: { value: "หัวข้อ" } });
    click(home());
    fireEvent.click(await screen.findByRole("button", { name: /อยู่ต่อในหน้านี้/ }));
    expect(screen.queryByText("มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก")).toBeNull();
    expect((screen.getByTestId(`rich:${TITLE}`) as HTMLInputElement).value).toBe("หัวข้อ");
  });

  it("with nothing typed: links work as ever", async () => {
    render(<CreateContent />);
    expect(click(home())).toBe(false);
    expect(screen.queryByText("มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก")).toBeNull();
  });
});
