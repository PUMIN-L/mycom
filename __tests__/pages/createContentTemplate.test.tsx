/**
 * /create-content — "เริ่มจากแม่แบบหน้าสินค้า" (editor step 4.2).
 *
 * A page with no block shows the start panel; with the template card on it ("เริ่มสร้างหน้านี้"). Pressing the
 * card puts the product-page template in as the page's blocks — five of them, in order — as ONE change: the page
 * is unsaved (leaving it asks), เผยแพร่เนื้อหา posts the five blocks, and ดูตัวอย่าง of the untouched template
 * shows the two headings and no empty picture box, gallery, table or video.
 */
import { render, screen, fireEvent, waitFor, cleanup, configure, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/create-content",
  useSearchParams: () => new URLSearchParams("productId=p1"),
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
// The embed watches the screen with an IntersectionObserver, which jsdom does not have.
vi.mock("@/app/components/YoutubeEmbed", () => ({
  default: ({ url }: { url: string }) => <div data-testid="youtube" data-url={url} />,
}));

import CreateContent from "@/app/create-content/page";
import { BLOCK_TYPE_LABELS } from "@/app/components/contentBlocks/addBlockButtons";
import { productPageTemplate } from "@/app/components/contentBlocks/newBlocks";

const TITLE = "rich:พิมพ์หัวข้อ...";
const BLOCK = "rich:พิมพ์ข้อความของคุณที่นี่...";
const START = "เริ่มสร้างหน้านี้";
const OLD_START = "เริ่มจากเลือกบล็อกแรก";
const CARD = /เริ่มจากแม่แบบหน้าสินค้า/;
const CLEAN = "ยังไม่มีการแก้ไข";
const DIRTY = "มีการแก้ไขที่ยังไม่ได้บันทึก";
const PICTURE = "https://res.cloudinary.com/demo/image/upload/v1/mycom/new.jpg";
const FIRST_HTML = "<h2>จุดเด่นของสินค้า</h2><p><br></p>";
const SECOND_HTML = "<h2>ข้อมูลทางเทคนิค</h2>";

type Posted = { title: string; blocks: Array<Record<string, unknown>> };
let posts: Posted[];
let uploadGate: { on: boolean; release: () => void };

function stubFetch() {
  const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/contents" && init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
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

const labelOf = (type: keyof typeof BLOCK_TYPE_LABELS) => `${BLOCK_TYPE_LABELS[type].icon} ${BLOCK_TYPE_LABELS[type].name}`;
const blockIds = () => Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id.slice("block-".length));
const block = (id: string) => document.getElementById(`block-${id}`) as HTMLElement;
const typeLabels = () => blockIds().map((id) => (block(id).querySelector(".rounded-full")?.textContent ?? "").trim());
const barState = () => screen.getByRole("status").textContent;
const startPanel = () => screen.queryByRole("heading", { name: START })?.parentElement ?? null;
const card = () => screen.queryByRole("button", { name: CARD }) as HTMLButtonElement | null;
const publishButton = () => screen.getByRole("button", { name: "เผยแพร่เนื้อหา" });
const previewButton = () => screen.getByRole("button", { name: "ดูตัวอย่าง" });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

/** An empty page with a title, and the template just put in. */
function pageWithTemplate() {
  render(<CreateContent />);
  type(screen.getByTestId(TITLE), "หัวข้อ");
  fireEvent.click(card()!);
  expect(blockIds()).toHaveLength(5);
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  posts = [];
  uploadGate = { on: false, release: () => undefined };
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

describe("create-content — the template card on an empty page", () => {
  it("the panel says เริ่มสร้างหน้านี้ and has the card first, then หรือเลือกบล็อกแรกเอง and the six buttons", () => {
    render(<CreateContent />);
    const panel = startPanel()!;
    expect(panel).not.toBeNull();
    expect(screen.queryByRole("heading", { name: OLD_START })).toBeNull();
    const buttons = within(panel).getAllByRole("button");
    expect(buttons).toHaveLength(7);
    expect(buttons[0]).toBe(card());
    expect(within(panel).getByText("หรือเลือกบล็อกแรกเอง")).toBeInTheDocument();
    expect(within(panel).getByText("จุดเด่น · รูปสินค้า · ข้อมูลทางเทคนิค (ตารางสเปก) · วิดีโอ — แก้หรือลบส่วนที่ไม่ใช้ได้ทีหลัง")).toBeInTheDocument();
    expect(barState()).toBe(CLEAN);
  });

  it("a page with a block has no panel and so no card", () => {
    render(<CreateContent />);
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มบล็อกข้อความ/ }));
    expect(card()).toBeNull();
    expect(startPanel()).toBeNull();
  });

  it("while the first picture uploads the card is off", async () => {
    render(<CreateContent />);
    uploadGate.on = true;
    fireEvent.change(document.querySelectorAll<HTMLInputElement>('input[type="file"]')[0], {
      target: { files: [new File(["x"], "pic.jpg", { type: "image/jpeg" })] },
    });
    await waitFor(() => expect(card()!.disabled).toBe(true));
    fireEvent.click(card()!);
    expect(blockIds()).toEqual([]);
    uploadGate.on = false;
    act(() => uploadGate.release());
    await waitFor(() => expect(blockIds()).toHaveLength(1));
    expect(card()).toBeNull();
  });
});

describe("create-content — pressing the template card", () => {
  it("puts five blocks in, in this order: จุดเด่น, the pictures, ข้อมูลทางเทคนิค, the spec table, the video", () => {
    render(<CreateContent />);
    fireEvent.click(card()!);
    expect(typeLabels()).toEqual([labelOf("text"), labelOf("gallery"), labelOf("text"), labelOf("spec-table"), labelOf("youtube")]);
  });

  it("the two text blocks hold the two headings, as the editor writes them", async () => {
    render(<CreateContent />);
    fireEvent.click(card()!);
    const editors = (await screen.findAllByTestId(BLOCK)) as HTMLInputElement[];
    expect(editors.map((e) => e.value)).toEqual([FIRST_HTML, SECOND_HTML]);
  });

  it("the gallery is empty, the table has three empty rows, the video has no link", () => {
    render(<CreateContent />);
    fireEvent.click(card()!);
    const [, gallery, , table, youtube] = blockIds().map(block);
    expect(within(gallery).getByRole("button", { name: /เพิ่มรูปภาพ \(0\/10\)/ })).toBeInTheDocument();
    expect(within(table).getAllByRole("textbox")).toHaveLength(6);
    expect((youtube.querySelector('input[type="url"]') as HTMLInputElement).value).toBe("");
  });

  it("the panel gives way to the add bar, and the card is gone", () => {
    render(<CreateContent />);
    fireEvent.click(card()!);
    expect(startPanel()).toBeNull();
    expect(card()).toBeNull();
    expect(screen.getByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" })).toBeInTheDocument();
    expect(screen.getByText("เพิ่มบล็อกท้ายหน้า")).toBeInTheDocument();
  });

  it("the page scrolls to the FIRST block, as it does for a block that was added", async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this.id);
    });
    render(<CreateContent />);
    fireEvent.click(card()!);
    await waitFor(() => expect(scrolled).toEqual([`block-${blockIds()[0]}`]));
  });

  it("the template is ONE change: the page is unsaved, with nothing typed", () => {
    render(<CreateContent />);
    expect(barState()).toBe(CLEAN);
    fireEvent.click(card()!);
    expect(barState()).toBe(DIRTY);
  });

  it("leaving then asks, as it does for any change (the link home opens the leave dialog)", async () => {
    render(<CreateContent />);
    fireEvent.click(card()!);
    let cancelled = false;
    const last = (e: Event) => {
      cancelled = e.defaultPrevented;
      e.preventDefault();
    };
    document.addEventListener("click", last);
    fireEvent.click(screen.getByRole("link", { name: /กลับหน้าแรก/ }), { button: 0 });
    document.removeEventListener("click", last);
    expect(cancelled).toBe(true);
    expect(await screen.findByText("มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก")).toBeInTheDocument();
    expect(nav.router.push).not.toHaveBeenCalled();
  });

  it("a page with the template and nothing else is not posted until เผยแพร่เนื้อหา", async () => {
    pageWithTemplate();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(posts).toHaveLength(0);
  });
});

describe("create-content — เผยแพร่เนื้อหา with the template", () => {
  it("posts the five blocks, in order, exactly what the template makes", async () => {
    pageWithTemplate();
    const onScreen = blockIds();
    fireEvent.click(publishButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    const { blocks } = posts[0];
    expect(blocks.map((b) => b.type)).toEqual(["text", "gallery", "text", "spec-table", "youtube"]);
    expect(blocks).toEqual(productPageTemplate().map((b) => ({ ...b, id: expect.any(String) })));
    expect(blocks.map((b) => b.id)).toEqual(onScreen);
    expect(new Set(blocks.map((b) => b.id)).size).toBe(5);
  });
});

describe("create-content — ดูตัวอย่าง of the untouched template", () => {
  it("shows the two headings and NO empty box, gallery, table or video", () => {
    pageWithTemplate();
    fireEvent.click(previewButton());
    const preview = screen.getByTestId("editor-preview");
    expect(preview.querySelectorAll('[id^="preview-block-"]')).toHaveLength(2);
    expect(Array.from(preview.querySelectorAll("h2")).map((h) => h.textContent)).toEqual(["จุดเด่นของสินค้า", "ข้อมูลทางเทคนิค"]);
    expect(within(preview).queryByText("ยังไม่มีรูปภาพ")).toBeNull();
    expect(preview.querySelector("table")).toBeNull();
    expect(within(preview).queryByTestId("youtube")).toBeNull();
    expect(preview.querySelector("img")).toBeNull();
    expect(preview.querySelector("input")).toBeNull();
  });

  it("is only a look: the five editors are still there, hidden, and nothing is posted", async () => {
    pageWithTemplate();
    fireEvent.click(previewButton());
    expect(barState()).toBe(DIRTY);
    expect(blockIds()).toHaveLength(5);
    expect(block(blockIds()[0]).closest("[hidden]")).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(posts).toHaveLength(0);
  });

  it("a block filled in comes into the preview at its place: the video once it has a link", () => {
    pageWithTemplate();
    const youtube = block(blockIds()[4]);
    type(youtube.querySelector('input[type="url"]') as HTMLElement, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    fireEvent.click(previewButton());
    const preview = screen.getByTestId("editor-preview");
    expect(preview.querySelectorAll('[id^="preview-block-"]')).toHaveLength(3);
    expect(within(preview).getByTestId("youtube")).toBeInTheDocument();
  });
});
