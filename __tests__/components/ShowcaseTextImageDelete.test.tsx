/**
 * Showcase editor — deleting a "ข้อความ + รูป" block offers its picture for
 * deletion from Cloudinary, as deleting an image block or a gallery already did.
 *
 * handleDeleteBlock collected the pictures of `image` and `gallery` blocks only,
 * so the picture of a deleted text-and-image block stayed in Cloudinary with
 * nothing to say it was left behind.
 */
import { render, screen, fireEvent, waitFor, cleanup, within, configure } from "@testing-library/react";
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

const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/with-text.jpg";

const BLOCKS: ContentBlock[] = [
  { id: "t1", type: "text-image", imageUrl: PHOTO, content: "<p>มีรูป</p>", imagePosition: "right" } as ContentBlock,
  { id: "t2", type: "text-image", imageUrl: "", content: "<p>ไม่มีรูป</p>", imagePosition: "right" } as ContentBlock,
];

function renderEditor() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ id: "c1" }) }) as unknown as Response)
  );
  render(
    <ShowcaseClient
      initialContent={{
        id: "c1",
        title: "หัวข้อทดสอบ",
        blocks: BLOCKS.map((b) => ({ ...b })),
        createdAt: "2026-09-01",
        productId: null,
      }}
      initialAllContents={[]}
      initialProducts={[]}
      initialCategories={[]}
      companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
      maintenanceOn={false}
      adminView
    />
  );
}

async function enterEditMode() {
  fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
  await waitFor(() => expect(screen.getAllByTitle("เลื่อนบล็อกลง").length).toBe(2));
}

/** Delete the n-th block: press ✕, then "ลบ" in the question that opens. */
async function deleteBlock(n: number) {
  fireEvent.click(screen.getAllByTitle("ลบบล็อกนี้")[n]);
  const question = await screen.findByText("ต้องการลบข้อความนี้ใช่ไหม?");
  fireEvent.click(within(question.parentElement!).getByRole("button", { name: "ลบ" }));
}

const toastText = () => document.querySelector(".animate-slideUp")?.textContent ?? "";
const remaining = () => Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id);

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ShowcaseClient — deleting a text-and-picture block", () => {
  it("offers its picture for deletion, with the reason", async () => {
    renderEditor();
    await enterEditMode();

    await deleteBlock(0);

    await waitFor(() => expect(screen.getByText("ยืนยันการลบรูปภาพจาก Cloudinary", { exact: false })).toBeInTheDocument());
    expect(screen.getByText("ลบบล็อกข้อความ + รูป", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("รูปที่ 1 จาก 1")).toBeInTheDocument();
    const shown = document.querySelector<HTMLImageElement>('img[alt="รูปที่จะลบ"]');
    expect(shown?.getAttribute("src")).toContain("with-text.jpg");
    expect(remaining()).toEqual(["block-t2"]);
    expect(toastText()).toContain("กรุณายืนยันการลบรูปจาก Cloudinary");
  });

  it("a text-and-picture block with no picture offers nothing", async () => {
    renderEditor();
    await enterEditMode();

    await deleteBlock(1);

    await waitFor(() => expect(remaining()).toEqual(["block-t1"]));
    await waitFor(() => expect(toastText()).toContain("ลบข้อความแล้ว"));
    expect(screen.queryByText("ยืนยันการลบรูปภาพจาก Cloudinary", { exact: false })).toBeNull();
  });
});
