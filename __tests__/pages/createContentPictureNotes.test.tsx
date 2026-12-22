/**
 * /create-content — a description for every picture, and the gallery's order (editor step 3.4).
 *
 * The page draws its blocks with the same list as /showcase/[id], so the same field is under a
 * picture and the same tiles are under a gallery. Nothing is picked out of the blocks on the way
 * to the server: what is typed (imageAlt, imageAlts) and the order of the gallery are in the POST body.
 */
import { render, screen, fireEvent, waitFor, cleanup, configure, within } from "@testing-library/react";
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

import CreateContent from "@/app/create-content/page";

const TITLE = "rich:พิมพ์หัวข้อ...";
const cld = (name: string) => `https://res.cloudinary.com/demo/image/upload/v1/mycom/${name}.jpg`;

type Posted = { blocks: Array<Record<string, unknown>> };
let posts: Posted[];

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
        // The picture's address is its file's name: the test knows which picture is which.
        const sent = (init?.body as FormData).get("file") as File;
        return reply({ url: cld(sent.name.replace(/\.jpg$/, "")) });
      }
      if (url === "/api/products") return reply([{ id: "p1", categoryId: 1, title_th: "ก", title_en: "Scale A", title_zh: "" }]);
      if (url === "/api/products/categories") return reply([{ id: 1, name_th: "ก", name_en: "Scales", name_zh: "" }]);
      return reply([]);
    })
  );
}

const fileInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
const file = (name: string) => new File(["x"], `${name}.jpg`, { type: "image/jpeg" });
// By its words: the preview button (ดูตัวอย่าง) is in the bar too.
const publishButton = () =>
  within(screen.getByRole("status").closest(".fixed") as HTMLElement).getByRole("button", { name: "เผยแพร่เนื้อหา" }) as HTMLButtonElement;
const blockIds = () => Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id.slice("block-".length));
const firstBlock = () => document.getElementById(`block-${blockIds()[0]}`) as HTMLElement;

/** A page with a title, ready for a picture. */
function openPage() {
  render(<CreateContent />);
  fireEvent.change(screen.getByTestId(TITLE), { target: { value: "หัวข้อ" } });
}

/** A gallery with these pictures (named by their files). */
async function galleryOf(names: string[]) {
  fireEvent.click(screen.getByRole("button", { name: /เพิ่มแกลลอรี่/ }));
  fireEvent.click(await screen.findByRole("button", { name: /เพิ่มรูปภาพ \(0\/10\)/ }));
  fireEvent.change(fileInputs()[2], { target: { files: names.map(file) } });
  await screen.findByRole("button", { name: new RegExp(`เพิ่มรูปภาพ \\(${names.length}/10\\)`) });
}

const tiles = () => screen.getAllByTestId("gallery-tile");
const tileButton = (n: number, name: string) => within(tiles()[n - 1]).getByRole("button", { name });
const publish = async () => {
  fireEvent.click(publishButton());
  await waitFor(() => expect(posts).toHaveLength(1));
  return posts[0];
};

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  posts = [];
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

describe("create-content — a picture's description", () => {
  it("a picture block has the field once it has a picture, and the POST carries imageAlt", async () => {
    openPage();
    fireEvent.change(fileInputs()[0], { target: { files: [file("front")] } });
    await waitFor(() => expect(blockIds()).toHaveLength(1));
    const field = await within(firstBlock()).findByLabelText("คำอธิบายรูป");
    expect(screen.getByText(/ไม่บังคับ — ช่วยให้ Google/)).toBeInTheDocument();
    fireEvent.change(field, { target: { value: "เครื่องชั่ง มองจากด้านหน้า" } });
    expect((field as HTMLInputElement).value).toBe("เครื่องชั่ง มองจากด้านหน้า");

    const body = await publish();
    expect(body.blocks).toHaveLength(1);
    expect(body.blocks[0]).toMatchObject({ type: "image", imageUrl: cld("front"), imageAlt: "เครื่องชั่ง มองจากด้านหน้า" });
  });

  it("a text-and-picture block: no field until it has a picture, then the POST carries imageAlt", async () => {
    openPage();
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มข้อความและรูปภาพ/ }));
    await waitFor(() => expect(blockIds()).toHaveLength(1));
    expect(within(firstBlock()).queryByLabelText("คำอธิบายรูป")).toBeNull();
    // The picture goes in through the "replace" input (the block asks for it with "+ เพิ่มรูปภาพ").
    fireEvent.click(within(firstBlock()).getByRole("button", { name: "+ เพิ่มรูปภาพ" }));
    fireEvent.change(fileInputs()[1], { target: { files: [file("side")] } });
    const field = await within(firstBlock()).findByLabelText("คำอธิบายรูป");
    fireEvent.change(field, { target: { value: "ปุ่มกด" } });

    const body = await publish();
    expect(body.blocks[0]).toMatchObject({ type: "text-image", imageUrl: cld("side"), imageAlt: "ปุ่มกด" });
  });

  it("a gallery: the POST carries imageAlts, one per picture, in the order the pictures are in", async () => {
    openPage();
    await galleryOf(["a", "b", "c"]);
    fireEvent.change(screen.getByLabelText("คำอธิบายรูปที่ 1"), { target: { value: "หนึ่ง" } });
    // Press the third thumbnail to look at it, and describe it.
    fireEvent.click(within(tiles()[2]).getByRole("img").closest("div[class*='cursor-pointer']")!);
    fireEvent.change(screen.getByLabelText("คำอธิบายรูปที่ 3"), { target: { value: "สาม" } });

    const body = await publish();
    expect(body.blocks[0]).toMatchObject({ type: "gallery", imageUrls: [cld("a"), cld("b"), cld("c")], imageAlts: ["หนึ่ง", "", "สาม"] });
  });
});

describe("create-content — the gallery's order", () => {
  it("a new gallery: รูปแรก is its first picture, and the tiles have their buttons", async () => {
    openPage();
    await galleryOf(["a", "b", "c"]);
    expect(tiles()).toHaveLength(3);
    expect(within(tiles()[0]).getByText("รูปแรก")).toBeInTheDocument();
    expect(tileButton(1, "เลื่อนรูปที่ 1 ไปทางซ้าย")).toBeDisabled();
    expect(tileButton(3, "เลื่อนรูปที่ 3 ไปทางขวา")).toBeDisabled();
    expect(screen.getAllByRole("button", { name: "ตั้งเป็นรูปแรก" })).toHaveLength(2);
  });

  it("the POST carries the order the admin made, and which picture is first", async () => {
    openPage();
    await galleryOf(["a", "b", "c"]);
    fireEvent.click(tileButton(3, "ตั้งเป็นรูปแรก")); // [c, a, b]
    fireEvent.click(tileButton(3, "เลื่อนรูปที่ 3 ไปทางซ้าย")); // [c, b, a]
    fireEvent.click(tileButton(2, "ตั้งเป็นรูปแรก")); // [b, c, a]
    fireEvent.click(tileButton(3, "เลื่อนรูปที่ 3 ไปทางซ้าย")); // [b, a, c]

    const body = await publish();
    expect(body.blocks[0]).toMatchObject({ type: "gallery", imageUrls: [cld("b"), cld("a"), cld("c")], selectedImageIndex: 0 });
  });

  it("✕ takes a picture off the screen, and the POST has the rest", async () => {
    openPage();
    await galleryOf(["a", "b", "c"]);
    fireEvent.click(tileButton(2, "ลบรูปที่ 2"));
    const body = await publish();
    expect(body.blocks[0]).toMatchObject({ imageUrls: [cld("a"), cld("c")], selectedImageIndex: 0 });
  });
});
