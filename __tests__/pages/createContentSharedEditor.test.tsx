/**
 * /create-content — the same editor as /showcase/[id], in Thai.
 *
 * The page had its own older copy of the block markup (a different look, `alt="Content"`,
 * English words, a block deleted without a question). It now draws its blocks with the
 * shared ContentBlockList / AddBlockBar / BlockStartPanel (components/contentBlocks/), so
 * the two editors are one: the same wrapper, the same ▲ ▼ ✕, the same starting values
 * (newBlocks), the same question before a block with something in it is deleted, the same
 * column width, the same picture alt text.
 */
import { render, screen, fireEvent, waitFor, cleanup, configure, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() },
  search: { current: "productId=p1" },
  /** The page suspends on its query string: its Suspense fallback shows. */
  suspend: { current: false },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/create-content",
  useSearchParams: () => {
    if (nav.suspend.current) throw new Promise(() => undefined);
    return new URLSearchParams(nav.search.current);
  },
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
// The editor (Quill) is not what is tested: an input that says which props it got.
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({
    value,
    onChange,
    placeholder,
    contentTools,
    compact,
  }: {
    value: string;
    onChange: (html: string) => void;
    placeholder?: string;
    contentTools?: boolean;
    compact?: boolean;
  }) => (
    <input
      data-testid={`rich:${placeholder}`}
      data-content-tools={contentTools ? "yes" : "no"}
      data-compact={compact ? "yes" : "no"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));
// The embed watches the screen with an IntersectionObserver, which jsdom does not have.
vi.mock("@/app/components/YoutubeEmbed", () => ({
  default: ({ url }: { url: string }) => <div data-testid="youtube" data-url={url} />,
}));

import CreateContent from "@/app/create-content/page";
import { newTextBlock } from "@/app/components/contentBlocks/newBlocks";

const TITLE = "rich:พิมพ์หัวข้อ...";
const BLOCK = "rich:พิมพ์ข้อความของคุณที่นี่...";
const START = "เริ่มจากเลือกบล็อกแรก";
const PICTURE = "https://res.cloudinary.com/demo/image/upload/v1/mycom/new.jpg";
const COLUMN = "max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl";

let postBodies: Array<{ title: string; blocks: Array<Record<string, unknown>> }>;
let uploadGate: { on: boolean; release: () => void };

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
      if (url === "/api/contents" && init?.method === "POST") {
        postBodies.push(JSON.parse(String(init.body)));
        return reply({});
      }
      if (url === "/api/upload") {
        if (uploadGate.on) await new Promise<void>((resolve) => (uploadGate.release = resolve));
        return reply({ url: PICTURE });
      }
      if (url === "/api/products") return reply([{ id: "p1", categoryId: 1, title_th: "ก", title_en: "Scale A", title_zh: "" }]);
      if (url === "/api/products/categories") return reply([{ id: 1, name_th: "ก", name_en: "Scales", name_zh: "" }]);
      return reply([]);
    })
  );
}

// ─── what is on the screen ───────────────────────────────────────────────────

const blockIds = () => Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id.slice("block-".length));
const block = (id: string) => document.getElementById(`block-${id}`) as HTMLElement;
const toastText = () => (document.querySelector(".animate-slideUp, .animate-fade-in") as HTMLElement | null)?.textContent ?? "";
const fileInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });
/** The buttons that add a block, by name: the bar's ("📝 เพิ่มบล็อกข้อความ") or the panel's (icon, name and one line). */
const addButton = (name: RegExp | string) => screen.getByRole("button", { name });
const barText = () => screen.queryByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" });
const startPanel = () => screen.queryByRole("heading", { name: START })?.parentElement ?? null;
const question = () => screen.queryByText(/^ต้องการลบ/);

async function addText(text?: string) {
  fireEvent.click(addButton(/เพิ่มบล็อกข้อความ/));
  const editors = await screen.findAllByTestId(BLOCK);
  const editor = editors[editors.length - 1];
  if (text !== undefined) fireEvent.change(editor, { target: { value: text } });
  return editor as HTMLInputElement;
}

async function uploadPicture() {
  const before = blockIds().length;
  fireEvent.change(fileInputs()[0], { target: { files: [file("pic.jpg")] } });
  await waitFor(() => expect(blockIds()).toHaveLength(before + 1));
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  postBodies = [];
  uploadGate = { on: false, release: () => undefined };
  nav.search.current = "productId=p1";
  nav.suspend.current = false;
  nav.router.push.mockReset();
  window.history.replaceState(null, "", "/create-content");
  vi.stubGlobal("createImageBitmap", undefined);
  stubFetch();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

// ─── the shared list and bar ─────────────────────────────────────────────────

describe("create-content — the blocks are drawn by the shared list", () => {
  it("a block has the same wrapper and controls as on the showcase page: block-<id>, ▲ ▼ ✕ with their titles", async () => {
    render(<CreateContent />);
    await addText();
    const [id] = blockIds();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const wrapper = block(id);
    expect(wrapper.className).toContain("border-dashed");
    expect(within(wrapper).getByTitle("เลื่อนบล็อกขึ้น")).toBeInTheDocument();
    expect(within(wrapper).getByTitle("เลื่อนบล็อกลง")).toBeInTheDocument();
    expect(within(wrapper).getByTitle("ลบบล็อกนี้")).toBeInTheDocument();
    // …and the spacing control of every block.
    await waitFor(() => expect(within(wrapper).getByText("↕ ระยะห่างล่าง")).toBeInTheDocument());
  });

  it("▲ and ▼ move a block, and the end blocks cannot move out", async () => {
    render(<CreateContent />);
    await addText("หนึ่ง");
    await addText("สอง");
    const [first, second] = blockIds();
    expect((within(block(first)).getByTitle("เลื่อนบล็อกขึ้น") as HTMLButtonElement).disabled).toBe(true);
    expect((within(block(second)).getByTitle("เลื่อนบล็อกลง") as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(block(first)).getByTitle("เลื่อนบล็อกลง"));
    expect(blockIds()).toEqual([second, first]);
    fireEvent.click(within(block(first)).getByTitle("เลื่อนบล็อกขึ้น"));
    expect(blockIds()).toEqual([first, second]);
  });

  it("with a block on the page the add bar is the shared one: five buttons, the names the showcase page has", async () => {
    render(<CreateContent />);
    await addText();
    for (const label of [
      "📝 เพิ่มบล็อกข้อความ",
      "🖼️ เพิ่มรูปภาพ",
      "📝🖼️ เพิ่มข้อความและรูปภาพ",
      "🖼️🖼️ เพิ่มแกลลอรี่ (Gallery)",
      "▶️ เพิ่มลิงก์ YouTube",
    ]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("a picture block's picture is no longer called 'Content'", async () => {
    render(<CreateContent />);
    await uploadPicture();
    expect(document.querySelector('img[alt="Content"]')).toBeNull();
    expect(block(blockIds()[0]).querySelector("img")).not.toBeNull();
  });
});

describe("create-content — the alt text of the pictures is the page's, as on the real page", () => {
  it("the title and the product's names (showcasePageTitle)", async () => {
    render(<CreateContent />);
    fireEvent.change(screen.getByTestId(TITLE), { target: { value: "GM-4" } });
    await uploadPicture();
    // The product the page was opened for is loaded a moment later.
    await waitFor(() => expect(block(blockIds()[0]).querySelector("img")!.getAttribute("alt")).toBe("GM-4 – ก (Scale A)"));
  });

  it("no title yet: the product's names alone", async () => {
    render(<CreateContent />);
    await uploadPicture();
    await waitFor(() => expect(block(blockIds()[0]).querySelector("img")!.getAttribute("alt")).toBe("ก Scale A"));
  });

  it("no title and no product: 'Profin Lab Scale', as the real page falls back", async () => {
    nav.search.current = "";
    render(<CreateContent />);
    await uploadPicture();
    expect(block(blockIds()[0]).querySelector("img")!.getAttribute("alt")).toBe("Profin Lab Scale");
  });
});

// ─── the empty start ─────────────────────────────────────────────────────────

describe("create-content — an empty page starts with the start panel", () => {
  it("shows the panel (heading and five buttons) and no add bar, and not the old empty sentence", () => {
    render(<CreateContent />);
    const panel = startPanel()!;
    expect(panel).not.toBeNull();
    expect(within(panel).getAllByRole("button")).toHaveLength(5);
    expect(barText()).toBeNull();
    expect(screen.queryByRole("button", { name: "🖼️ เพิ่มรูปภาพ" })).toBeNull();
    expect(screen.queryByText("ไม่มีบล็อกใดแล้ว")).toBeNull();
  });

  it("a panel button adds its block; the panel gives way to the add bar", async () => {
    render(<CreateContent />);
    await addText();
    expect(blockIds()).toHaveLength(1);
    expect(startPanel()).toBeNull();
    expect(barText()).not.toBeNull();
  });

  it("each of the five panel buttons adds the right kind (the text-and-picture one shown here)", async () => {
    render(<CreateContent />);
    fireEvent.click(addButton(/เพิ่มข้อความและรูปภาพ/));
    expect(blockIds()).toHaveLength(1);
    await screen.findByRole("button", { name: /\+ เพิ่มรูปภาพ/ });
  });

  it("the gallery and YouTube buttons of the panel add theirs", async () => {
    render(<CreateContent />);
    fireEvent.click(addButton(/เพิ่มลิงก์ YouTube/));
    await waitFor(() => expect(document.querySelector('input[type="url"]')).not.toBeNull());
    cleanup();
    render(<CreateContent />);
    fireEvent.click(addButton(/เพิ่มแกลลอรี่/));
    await screen.findByRole("button", { name: /เพิ่มรูปภาพ \(0\/10\)/ });
  });

  it("deleting the last block brings the panel back", async () => {
    render(<CreateContent />);
    await addText();
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    expect(blockIds()).toEqual([]);
    expect(startPanel()).not.toBeNull();
    expect(barText()).toBeNull();
  });

  it("while the first picture uploads, the panel's picture button spins and is off", async () => {
    render(<CreateContent />);
    uploadGate.on = true;
    fireEvent.change(fileInputs()[0], { target: { files: [file("pic.jpg")] } });
    const busy = await within(startPanel()!).findByRole("button", { name: "กำลังอัปโหลด..." });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    expect(busy.querySelector("svg.animate-spin")).not.toBeNull();

    uploadGate.on = false;
    act(() => uploadGate.release());
    await waitFor(() => expect(blockIds()).toHaveLength(1));
    expect(startPanel()).toBeNull();
  });

  it("the panel's picture button opens the add-picture file input (the page's own upload code)", () => {
    render(<CreateContent />);
    const click = vi.spyOn(fileInputs()[0], "click");
    fireEvent.click(addButton(/เพิ่มรูปภาพ/));
    expect(click).toHaveBeenCalledTimes(1);
  });
});

// ─── the starting values ─────────────────────────────────────────────────────

describe("create-content — a new block starts empty", () => {
  it("a text block and a text-and-picture block: nothing in the editor, not 'Edit this text'", async () => {
    render(<CreateContent />);
    await addText();
    fireEvent.click(addButton("📝🖼️ เพิ่มข้อความและรูปภาพ"));
    await waitFor(() => expect(screen.getAllByTestId(BLOCK)).toHaveLength(2));
    for (const editor of screen.getAllByTestId(BLOCK)) expect((editor as HTMLInputElement).value).toBe("");
    expect(screen.queryByDisplayValue("Edit this text")).toBeNull();
    expect(document.body.textContent).not.toContain("Edit this text");
  });

  it("what is published is newBlocks' text block plus what was typed", async () => {
    render(<CreateContent />);
    fireEvent.change(screen.getByTestId(TITLE), { target: { value: "หัวข้อ" } });
    await addText("ข้อความ");
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่เนื้อหา" }));
    await waitFor(() => expect(postBodies).toHaveLength(1));
    expect(postBodies[0].blocks).toEqual([{ ...newTextBlock(), id: expect.any(String), content: "ข้อความ" }]);
  });
});

// ─── the question before a delete ────────────────────────────────────────────

describe("create-content — ✕ on a block", () => {
  it("a block with nothing in it goes at once: no question, no toast", async () => {
    render(<CreateContent />);
    await addText();
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    expect(blockIds()).toEqual([]);
    expect(question()).toBeNull();
    expect(toastText()).toBe("");
  });

  it("an editor holding only an empty paragraph is still nothing", async () => {
    render(<CreateContent />);
    await addText("<p><br></p>");
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    expect(blockIds()).toEqual([]);
    expect(question()).toBeNull();
  });

  it("an empty gallery, an empty YouTube block and an empty text-and-picture block go at once too", async () => {
    render(<CreateContent />);
    fireEvent.click(addButton(/เพิ่มแกลลอรี่/));
    fireEvent.click(await screen.findByRole("button", { name: "▶️ เพิ่มลิงก์ YouTube" }));
    fireEvent.click(screen.getByRole("button", { name: "📝🖼️ เพิ่มข้อความและรูปภาพ" }));
    expect(blockIds()).toHaveLength(3);
    for (let left = 3; left > 0; left -= 1) {
      fireEvent.click(screen.getAllByTitle("ลบบล็อกนี้")[0]);
      expect(blockIds()).toHaveLength(left - 1);
    }
    expect(question()).toBeNull();
  });

  it("a text block with text asks, in Thai, and says nothing about saving later", async () => {
    render(<CreateContent />);
    await addText("สวัสดี");
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    const asked = await screen.findByText("ต้องการลบบล็อกข้อความนี้ใช่ไหม?");
    expect(asked).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("การลบจะมีผลเมื่อกดบันทึก");
    // Nothing is gone while the question is open.
    expect(blockIds()).toHaveLength(1);
  });

  it("ยกเลิก keeps the block; ลบ removes it, and no toast follows", async () => {
    render(<CreateContent />);
    await addText("สวัสดี");
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    let asked = await screen.findByText("ต้องการลบบล็อกข้อความนี้ใช่ไหม?");
    fireEvent.click(within(asked.parentElement!).getByRole("button", { name: "ยกเลิก" }));
    expect(question()).toBeNull();
    expect(blockIds()).toHaveLength(1);
    expect((screen.getByTestId(BLOCK) as HTMLInputElement).value).toBe("สวัสดี");

    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    asked = await screen.findByText("ต้องการลบบล็อกข้อความนี้ใช่ไหม?");
    fireEvent.click(within(asked.parentElement!).getByRole("button", { name: "ลบ" }));
    expect(blockIds()).toEqual([]);
    expect(question()).toBeNull();
    expect(toastText()).toBe("");
  });

  it("the question is about the block whose ✕ was pressed", async () => {
    render(<CreateContent />);
    await addText("หนึ่ง");
    await addText("สอง");
    const [first, second] = blockIds();
    fireEvent.click(within(block(second)).getByTitle("ลบบล็อกนี้"));
    const asked = await screen.findByText(/^ต้องการลบ/);
    fireEvent.click(within(asked.parentElement!).getByRole("button", { name: "ลบ" }));
    expect(blockIds()).toEqual([first]);
  });

  it("a picture block asks about the picture", async () => {
    render(<CreateContent />);
    await uploadPicture();
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    expect(await screen.findByText("ต้องการลบรูปภาพนี้ใช่ไหม?")).toBeInTheDocument();
  });

  it("a text-and-picture block with text asks about both", async () => {
    render(<CreateContent />);
    fireEvent.click(addButton(/เพิ่มข้อความและรูปภาพ/));
    fireEvent.change(await screen.findByTestId(BLOCK), { target: { value: "ข้อความ" } });
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    expect(await screen.findByText("ต้องการลบบล็อกข้อความและรูปภาพนี้ใช่ไหม?")).toBeInTheDocument();
  });

  it("a gallery with pictures asks, with how many", async () => {
    render(<CreateContent />);
    fireEvent.click(addButton(/เพิ่มแกลลอรี่/));
    fireEvent.click(await screen.findByRole("button", { name: /เพิ่มรูปภาพ \(0\/10\)/ }));
    fireEvent.change(fileInputs()[2], { target: { files: [file("a.jpg"), file("b.jpg")] } });
    await screen.findByRole("button", { name: /เพิ่มรูปภาพ \(2\/10\)/ });
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    expect(await screen.findByText("ต้องการลบแกลเลอรีนี้ (2 รูป) ใช่ไหม?")).toBeInTheDocument();
  });

  it("a YouTube block with a link asks", async () => {
    render(<CreateContent />);
    fireEvent.click(addButton(/เพิ่มลิงก์ YouTube/));
    await waitFor(() => expect(document.querySelector('input[type="url"]')).not.toBeNull());
    fireEvent.change(document.querySelector('input[type="url"]')!, { target: { value: "https://youtu.be/dQw4w9WgXcQ" } });
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    expect(await screen.findByText("ต้องการลบวิดีโอ YouTube นี้ใช่ไหม?")).toBeInTheDocument();
  });
});

// ─── the page in Thai ────────────────────────────────────────────────────────

describe("create-content — the page is in Thai", () => {
  it("the heading, the line under it, the title's label and placeholder, the way home", () => {
    render(<CreateContent />);
    expect(screen.getByRole("heading", { level: 1, name: "สร้างเนื้อหาใหม่" })).toBeInTheDocument();
    expect(
      screen.getByText('เพิ่มข้อความ รูปภาพ แกลเลอรี หรือวิดีโอ แล้วกด "เผยแพร่เนื้อหา" ที่แถบด้านล่าง')
    ).toBeInTheDocument();
    expect(screen.getByText("หัวข้อ")).toBeInTheDocument();
    expect(screen.getByTestId(TITLE)).toBeInTheDocument();
    const home = screen.getByRole("link", { name: "← กลับหน้าแรก" });
    expect(home.getAttribute("href")).toBe("/");
  });

  it("the old English words are gone", async () => {
    render(<CreateContent />);
    await addText();
    fireEvent.click(addButton("📝🖼️ เพิ่มข้อความและรูปภาพ"));
    const text = document.body.textContent ?? "";
    for (const english of ["Create Content", "Content Title", "Back to Home", "Edit this text", "Loading...", "Build your content", "Enter your content title"]) {
      expect(text, english).not.toContain(english);
    }
    expect(document.querySelector('[placeholder*="Enter your"]')).toBeNull();
    expect(document.querySelector('img[alt="Content"]')).toBeNull();
  });

  it("while the page waits for its query string, the fallback is กำลังโหลด..., not Loading...", () => {
    nav.suspend.current = true;
    render(<CreateContent />);
    expect(screen.getByText("กำลังโหลด...")).toBeInTheDocument();
    expect(screen.queryByText("Loading...")).toBeNull();
  });
});

// ─── the title box and the column ────────────────────────────────────────────

describe("create-content — a shorter title box", () => {
  it("the title's editor is compact; the editors of the blocks are not", async () => {
    render(<CreateContent />);
    await addText();
    fireEvent.click(addButton("📝🖼️ เพิ่มข้อความและรูปภาพ"));
    await waitFor(() => expect(screen.getAllByTestId(BLOCK)).toHaveLength(2));
    expect(screen.getByTestId(TITLE).getAttribute("data-compact")).toBe("yes");
    for (const editor of screen.getAllByTestId(BLOCK)) {
      expect(editor.getAttribute("data-compact")).toBe("no");
      expect(editor.getAttribute("data-content-tools")).toBe("yes");
    }
    expect(screen.getByTestId(TITLE).getAttribute("data-content-tools")).toBe("no");
  });
});

describe("create-content — the column is the real page's", () => {
  it("the title card, the product card and the blocks share one column of the width the showcase page has", async () => {
    render(<CreateContent />);
    await addText();
    const column = screen.getByTestId(TITLE).closest<HTMLElement>("div.max-w-4xl")!;
    expect(column.className).toContain(COLUMN);
    expect(column.className).toContain("mx-auto");
    expect(column.className).toContain("px-6 sm:px-10 lg:px-16");
    expect(column.className).not.toMatch(/(?:^|\s)px-4(?:\s|$)/);
    // the product card and the blocks are in it too
    expect(column.contains(screen.getByText("ผูกกับ Product (จำเป็น)"))).toBe(true);
    expect(column.contains(block(blockIds()[0]))).toBe(true);
  });

  it("the save bar lines up with it", () => {
    render(<CreateContent />);
    const barRow = screen.getByRole("status").parentElement as HTMLElement;
    expect(barRow.className).toContain(`${COLUMN} px-6 sm:px-10 lg:px-16`);
  });
});

// ─── what is kept ────────────────────────────────────────────────────────────

describe("create-content — what the page keeps for itself", () => {
  it("the three hidden file inputs are still there, add / replace / gallery, with no block on the page", () => {
    render(<CreateContent />);
    const inputs = fileInputs();
    expect(inputs).toHaveLength(3);
    expect(inputs.map((i) => i.multiple)).toEqual([false, false, true]);
  });

  it("the add-picture input adds a picture block, and the save bar tells it is unsaved", async () => {
    render(<CreateContent />);
    await uploadPicture();
    expect(screen.getByRole("status").textContent).toBe("มีการแก้ไขที่ยังไม่ได้บันทึก");
  });
});
