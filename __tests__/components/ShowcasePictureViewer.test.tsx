/**
 * /showcase/[id] — a picture on a content page opens full screen.
 *
 * A gallery's big box is at most 512 px high, so an A4 page (text) was too small
 * to read. The gallery has a "ขยายภาพ" button on its big box (and the picture
 * itself opens it); the `image` and `text-image` blocks have a small round
 * button on the picture's own corner. In edit mode none of it exists. The viewer
 * is loaded on demand (next/dynamic) — no visitor downloads it before pressing.
 */

import { render, screen, fireEvent, cleanup, waitFor, configure } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/showcase/c1",
  useSearchParams: () => new URLSearchParams(),
}));
let mockIsLoggedIn = false;
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: mockIsLoggedIn }),
}));
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));
vi.mock("@/app/components/Navbar", () => ({ default: () => null }));
vi.mock("@/app/components/Footer", () => ({ default: () => null }));

import ShowcaseClient from "@/app/showcase/[id]/ShowcaseClient";
import type { ContentBlock } from "@/app/lib/types";

const BASE = "https://res.cloudinary.com/demo/image/upload";
const URLS = [`${BASE}/v1/mycom/spec.jpg`, `${BASE}/v1/mycom/front.jpg`, `${BASE}/v1/mycom/side.jpg`];
const PHOTO = `${BASE}/v1/mycom/photo.jpg`;
const nearOriginal = (url: string) => url.replace("/upload/", "/upload/f_auto,q_auto:best,c_limit,w_4000/");

function renderBlocks(blocks: ContentBlock[]) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as unknown as Response));
  return render(
    <ShowcaseClient
      initialContent={{ id: "c1", title: "เครื่องชั่ง PR224", blocks, createdAt: "2026-09-01", productId: null }}
      initialAllContents={[]}
      initialProducts={[]}
      initialCategories={[]}
      companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
      maintenanceOn={false}
      adminView={mockIsLoggedIn}
    />
  );
}

const gallery = (selectedImageIndex = 0): ContentBlock =>
  ({ id: "g1", type: "gallery", imageUrls: URLS, selectedImageIndex }) as ContentBlock;

/** The gallery's big pictures — the thumbnails are the 96px ones. */
const largeImages = () =>
  Array.from(document.querySelectorAll("img")).filter(
    (img) => img.getAttribute("sizes") !== "96px" && /mycom\/(spec|front|side)/.test(img.getAttribute("src") ?? "")
  );
const visibleLarge = () => largeImages().filter((img) => !img.className.includes("opacity-0"));
const viewerImage = async () => (await screen.findByTestId("picture-viewer-image")) as HTMLImageElement;
const counter = () => screen.getByTestId("picture-viewer-counter").textContent;

function loginAsAdmin() {
  mockIsLoggedIn = true;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mockIsLoggedIn = false;
});

describe("showcase gallery — the full-screen button", () => {
  it("has a 'ขยายภาพ' button on the top right corner of the big box, and no viewer until it is pressed", () => {
    renderBlocks([gallery()]);
    const button = screen.getByTestId("enlarge-picture");
    expect(button.tagName).toBe("BUTTON");
    expect(button.textContent).toContain("ขยายภาพ");
    expect(button.className).toMatch(/\babsolute\b/);
    expect(button.className).toMatch(/\btop-\d/);
    expect(button.className).toMatch(/\bright-\d/);
    // On the big box itself — the box the big pictures are in.
    expect(button.parentElement!.contains(visibleLarge()[0])).toBe(true);
    expect(button.parentElement!.className).toMatch(/\brelative\b/);
    expect(screen.queryByTestId("picture-viewer")).toBeNull();
  });

  it("opens the viewer at the chosen picture, with all of the gallery's pictures", async () => {
    renderBlocks([gallery(1)]);
    fireEvent.click(screen.getByTestId("enlarge-picture"));
    const img = await viewerImage();
    expect(img.getAttribute("src")).toBe(nearOriginal(URLS[1]));
    expect(counter()).toBe("2 / 3");
    expect(screen.getByRole("dialog").getAttribute("aria-label")).toBe("เครื่องชั่ง PR224");
  });

  it("opens at the picture a thumbnail picked", async () => {
    renderBlocks([gallery()]);
    fireEvent.click(screen.getByAltText("เครื่องชั่ง PR224 – รูปที่ 3").closest("div")!);
    fireEvent.click(screen.getByTestId("enlarge-picture"));
    expect((await viewerImage()).getAttribute("src")).toBe(nearOriginal(URLS[2]));
    expect(counter()).toBe("3 / 3");
  });

  it("a click on the big picture itself opens it too, and shows the zoom-in cursor", async () => {
    renderBlocks([gallery()]);
    const big = visibleLarge()[0];
    expect(big.closest(".cursor-zoom-in")).not.toBeNull();
    fireEvent.click(big);
    expect((await viewerImage()).getAttribute("src")).toBe(nearOriginal(URLS[0]));
  });

  it("opens ONE viewer when the button is pressed (the click does not also reach the picture's own)", async () => {
    renderBlocks([gallery()]);
    fireEvent.click(screen.getByTestId("enlarge-picture"));
    await viewerImage();
    expect(screen.getAllByTestId("picture-viewer")).toHaveLength(1);
  });

  it("on closing, the gallery shows the picture last looked at", async () => {
    renderBlocks([gallery()]);
    fireEvent.click(screen.getByTestId("enlarge-picture"));
    await viewerImage();
    fireEvent.click(screen.getByRole("button", { name: "ภาพถัดไป" }));
    expect(counter()).toBe("2 / 3");
    fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
    await waitFor(() => expect(screen.queryByTestId("picture-viewer")).toBeNull());
    expect(visibleLarge()).toHaveLength(1);
    expect(visibleLarge()[0].getAttribute("alt")).toBe("เครื่องชั่ง PR224 – รูปที่ 2");
  });

  it("Esc closes it the same way", async () => {
    renderBlocks([gallery()]);
    fireEvent.click(screen.getByTestId("enlarge-picture"));
    await viewerImage();
    fireEvent.click(screen.getByRole("button", { name: "ภาพถัดไป" }));
    fireEvent.click(screen.getByRole("button", { name: "ภาพถัดไป" }));
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("picture-viewer")).toBeNull());
    expect(visibleLarge()[0].getAttribute("alt")).toBe("เครื่องชั่ง PR224 – รูปที่ 3");
  });

  it("has no button for a gallery with no pictures", () => {
    renderBlocks([{ id: "g1", type: "gallery", imageUrls: [], selectedImageIndex: 0 } as ContentBlock]);
    expect(screen.queryByTestId("enlarge-picture")).toBeNull();
  });

  it("in edit mode there is no button, and a click on the picture does nothing", async () => {
    loginAsAdmin();
    renderBlocks([gallery()]);
    fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /บันทึก$/ })).toBeInTheDocument());
    expect(screen.queryByTestId("enlarge-picture")).toBeNull();
    expect(screen.queryByRole("button", { name: "ขยายภาพ" })).toBeNull();
    const big = visibleLarge()[0];
    expect(big.closest(".cursor-zoom-in")).toBeNull();
    fireEvent.click(big);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("picture-viewer")).toBeNull();
  });
});

describe("showcase image and text-image blocks — the button on the picture", () => {
  const imageBlock = (): ContentBlock => ({ id: "b1", type: "image", imageUrl: PHOTO, imageWidth: 50 }) as ContentBlock;
  const textImageBlock = (): ContentBlock =>
    ({ id: "b2", type: "text-image", imageUrl: PHOTO, content: "<p>x</p>", imagePosition: "right", imageWidth: 60 }) as ContentBlock;

  it("an image block: a small round button on the picture's own corner, on a wrapper that carries the width", async () => {
    const { container } = renderBlocks([imageBlock()]);
    const button = screen.getByRole("button", { name: "ขยายภาพ" });
    expect(button.getAttribute("title")).toBe("ขยายภาพ");
    expect(button.textContent?.trim()).toBe(""); // icon only
    expect(button.className).toMatch(/\brounded-full\b/);
    expect(button.className).toMatch(/\babsolute\b/);
    expect(button.className).toMatch(/\btop-\d/);
    expect(button.className).toMatch(/\bright-\d/);
    const img = container.querySelector("img")!;
    const wrapper = button.parentElement as HTMLElement;
    expect(wrapper.contains(img)).toBe(true);
    expect(wrapper.className).toMatch(/\brelative\b/);
    expect(wrapper.style.width).toBe("50%");
    expect(img.style.width).toBe("100%");
    // The picture's `sizes` is still worked out from the 50% it is shown at.
    expect(img.getAttribute("sizes")).toBe("(max-width: 1023px) 50vw, (max-width: 1279px) 448px, (max-width: 1535px) 512px, 576px");
  });

  it("opens that one picture, with no counter or previous / next", async () => {
    renderBlocks([imageBlock()]);
    fireEvent.click(screen.getByRole("button", { name: "ขยายภาพ" }));
    expect((await viewerImage()).getAttribute("src")).toBe(nearOriginal(PHOTO));
    expect(screen.queryByTestId("picture-viewer-counter")).toBeNull();
    expect(screen.queryByRole("button", { name: "ภาพถัดไป" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
    await waitFor(() => expect(screen.queryByTestId("picture-viewer")).toBeNull());
  });

  it("a click on the picture opens it too", async () => {
    const { container } = renderBlocks([imageBlock()]);
    const img = container.querySelector("img")!;
    expect((img.parentElement as HTMLElement).className).toContain("cursor-zoom-in");
    fireEvent.click(img);
    expect((await viewerImage()).getAttribute("src")).toBe(nearOriginal(PHOTO));
  });

  it("a text-and-image block: the same on its picture, in a wrapper that carries the width", async () => {
    const { container } = renderBlocks([textImageBlock()]);
    const button = screen.getByRole("button", { name: "ขยายภาพ" });
    const img = container.querySelector("img")!;
    const wrapper = button.parentElement as HTMLElement;
    expect(wrapper.contains(img)).toBe(true);
    expect(wrapper.className).toMatch(/\brelative\b/);
    expect(wrapper.style.width).toBe("60%");
    expect(img.style.width).toBe("100%");
    fireEvent.click(button);
    expect((await viewerImage()).getAttribute("src")).toBe(nearOriginal(PHOTO));
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("picture-viewer")).toBeNull());
    fireEvent.click(img);
    expect((await viewerImage()).getAttribute("src")).toBe(nearOriginal(PHOTO));
  });

  it("a text-and-image block with no picture has no button", () => {
    renderBlocks([{ id: "b2", type: "text-image", imageUrl: "", content: "<p>x</p>" } as ContentBlock]);
    expect(screen.queryByRole("button", { name: "ขยายภาพ" })).toBeNull();
  });

  it("in edit mode: no button, no click — and the picture keeps its size and place", async () => {
    loginAsAdmin();
    const { container } = renderBlocks([imageBlock()]);
    const before = container.querySelector("img")!;
    expect(before.getAttribute("sizes")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /บันทึก$/ })).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "ขยายภาพ" })).toBeNull();
    const img = container.querySelector("img")!;
    expect(img.style.width).toBe("100%");
    expect((img.parentElement as HTMLElement).style.width).toBe("50%");
    expect((img.parentElement as HTMLElement).className).not.toContain("cursor-zoom-in");
    expect(img.getAttribute("sizes")).toBe(before.getAttribute("sizes"));
    fireEvent.click(img);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("picture-viewer")).toBeNull();
  });
});

describe("the viewer is loaded on demand", () => {
  it("ShowcaseClient imports it with next/dynamic and ssr: false, never statically", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/showcase/[id]/ShowcaseClient.tsx"), "utf8");
    expect(src).toMatch(/dynamic\(\(\) => import\("\.\.\/\.\.\/components\/PictureViewer"\), \{ ssr: false \}\)/);
    expect(src).not.toMatch(/^import .* from "\.\.\/\.\.\/components\/PictureViewer"/m);
  });
});
