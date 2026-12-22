/**
 * Showcase editor — "บันทึก" never reports a save that did not land.
 *
 * Block operations (reorder, delete, add a picture) used to PUT at once through
 * `saveBlocks`, and an expired session or a server error left the screen showing
 * a change the database never had ("ลบข้อความแล้ว" on a delete that failed). They
 * now change only the screen; "บันทึก" is the one PUT (handleSaveEdit), and when it
 * fails every edit stays on the screen, with the reason in Thai — never the
 * route's English "Unauthorized", never a success toast.
 */

import { render, screen, fireEvent, waitFor, cleanup, within, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ShowcaseClient is the heaviest component rendered in the suite. Alone this
// file runs its tests in ~4 s; in a full parallel run (the pre-push hook) a
// starved worker has made single tests take 15–24 s and fail on the default
// 5 s limit. More headroom here, for this file only — a real hang still fails.
// testing-library's own 1 s wait gets the same headroom: on 2026-11-07 a
// starved worker ran out of it while the delete dialog (a next/dynamic import)
// was still loading. Every wait in this file is for something to APPEAR, so a
// longer ceiling costs the passing tests nothing — keep it that way.
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/showcase/c1",
  useSearchParams: () => new URLSearchParams(),
}));

let mockIsLoggedIn = true;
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

const BLOCKS: ContentBlock[] = [
  { id: "b1", type: "text", content: "บล็อกแรก", fontSize: "16" } as ContentBlock,
  { id: "b2", type: "text", content: "บล็อกที่สอง", fontSize: "16" } as ContentBlock,
];

function renderEditor(put: () => Response) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/contents/") && init?.method === "PUT") return put();
    if (url === "/api/upload") {
      return { ok: true, status: 200, json: async () => ({ url: "https://res.cloudinary.com/demo/image/upload/v1/mycom/new.jpg" }) } as unknown as Response;
    }
    return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <ShowcaseClient
      initialContent={{
        id: "c1",
        title: "หัวข้อทดสอบ",
        blocks: BLOCKS.map((b) => ({ ...b })),
        createdAt: "2026-09-01",
        productId: "p1",
      }}
      initialAllContents={[]}
      initialProducts={[]}
      initialCategories={[]}
      companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
      maintenanceOn={false}
      adminView={mockIsLoggedIn}
    />
  );
  return fetchMock;
}

const ok = () =>
  ({ ok: true, status: 200, json: async () => ({ id: "c1" }) }) as unknown as Response;
const unauthorized = () =>
  ({ ok: false, status: 401, json: async () => ({ error: "Unauthorized" }) }) as unknown as Response;
const serverError = () =>
  ({
    ok: false,
    status: 500,
    json: async () => ({ error: "บันทึกเนื้อหาไม่สำเร็จ" }),
  }) as unknown as Response;

/** Enters edit mode, which is where ▲ / ▼ / ✕ live. */
async function enterEditMode() {
  fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
  await waitFor(() => expect(screen.getAllByTitle("เลื่อนบล็อกลง").length).toBe(2));
}

/** The blocks currently on screen, top to bottom. */
function blockOrder(): string[] {
  return Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id);
}

/** The page's Toast: a fixed, animated panel — at the top of the screen while the
 *  save bar is shown (the bottom would sit on it), at the bottom otherwise. Its
 *  text is the only thing the admin is told about a failed save. */
function toastText(): string {
  return document.querySelector(".animate-slideUp, .animate-fade-in")?.textContent ?? "";
}

const puts = (m: ReturnType<typeof renderEditor>) =>
  m.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "PUT");

/** Press ✕ on the first block and answer ลบ in the question that opens. */
async function confirmDelete() {
  fireEvent.click(screen.getAllByTitle("ลบบล็อกนี้")[0]);
  const question = await screen.findByText("ต้องการลบบล็อกข้อความนี้ใช่ไหม? การลบจะมีผลเมื่อกดบันทึก");
  fireEvent.click(within(question.parentElement!).getByRole("button", { name: "ลบ" }));
}

/** The hidden file input behind the 🖼️ เพิ่มรูปภาพ button. */
function dropFile() {
  const inputs = Array.from(document.querySelectorAll('input[type="file"]')) as HTMLInputElement[];
  // [0] replace-image, [1] add-image, [2] gallery — the order they are
  // declared in, and the add button is the middle one.
  const file = new File(["x"], "pic.png", { type: "image/png" });
  fireEvent.change(inputs[1], { target: { files: [file] } });
}

beforeEach(() => {
  mockIsLoggedIn = true;
  // jsdom has no scrollIntoView. Adding a block scrolls to it 100 ms later
  // (scrollToBlock); on a busy machine that timer fired while the block was
  // still mounted and threw an unhandled TypeError that failed the whole run.
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ShowcaseClient — a save that never reached the database", () => {
  it("after a reorder: the Thai reason, no success message, and the order stays on screen", async () => {
    // The scenario from the old report: ▲ pressed, the session had expired, and the
    // screen said nothing at all about the database still holding the old order.
    const fetchMock = renderEditor(unauthorized);
    await enterEditMode();

    fireEvent.click(screen.getAllByTitle("เลื่อนบล็อกลง")[0]);
    expect(blockOrder()).toEqual(["block-b2", "block-b1"]);
    expect(puts(fetchMock)).toHaveLength(0); // the move alone sends nothing

    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(toastText()).toMatch(/เซสชันหมดอายุ/));
    // Thai, and actionable — not the route's English "Unauthorized".
    expect(toastText()).not.toMatch(/Unauthorized/);
    expect(toastText()).not.toMatch(/บันทึกสำเร็จ/);
    // Nothing was thrown away: the admin can sign in again and press บันทึก.
    expect(blockOrder()).toEqual(["block-b2", "block-b1"]);
    expect(screen.getByRole("button", { name: "บันทึก" })).toBeInTheDocument();
  });

  it("surfaces the route's own Thai message on a non-auth failure", async () => {
    renderEditor(serverError);
    await enterEditMode();

    fireEvent.click(screen.getAllByTitle("เลื่อนบล็อกลง")[0]);
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));

    await waitFor(() => expect(toastText()).toMatch(/บันทึกเนื้อหาไม่สำเร็จ/));
    expect(blockOrder()).toEqual(["block-b2", "block-b1"]);
  });

  it('a delete says "กดบันทึกเพื่อยืนยัน", and a failed save does not bring the block back or say it was saved', async () => {
    const fetchMock = renderEditor(unauthorized);
    await enterEditMode();

    await confirmDelete();
    await waitFor(() => expect(blockOrder()).toEqual(["block-b2"]));
    expect(toastText()).toMatch(/ลบบล็อกแล้ว — กดบันทึกเพื่อยืนยัน/);
    expect(puts(fetchMock)).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(toastText()).toMatch(/เซสชันหมดอายุ/));
    expect(toastText()).not.toMatch(/ลบข้อความแล้ว|บันทึกสำเร็จ/);
    expect(blockOrder()).toEqual(["block-b2"]);
  });

  it("a delete that is saved removes the block for good", async () => {
    const fetchMock = renderEditor(() =>
      ({ ok: true, status: 200, json: async () => ({ id: "c1", title: "หัวข้อทดสอบ", blocks: [BLOCKS[1]], createdAt: "2026-09-01", productId: "p1" }) }) as unknown as Response
    );
    await enterEditMode();

    await confirmDelete();
    await waitFor(() => expect(blockOrder()).toEqual(["block-b2"]));
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));

    await waitFor(() => expect(toastText()).toMatch(/บันทึกสำเร็จ/));
    expect(puts(fetchMock)).toHaveLength(1);
    expect(blockOrder()).toEqual(["block-b2"]);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("an added picture block: on the screen at once, sent only with บันทึก, and kept when the save fails", async () => {
    const fetchMock = renderEditor(unauthorized);
    await enterEditMode();

    dropFile();
    await waitFor(() => expect(blockOrder()).toHaveLength(3));
    expect(puts(fetchMock)).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(toastText()).toMatch(/เซสชันหมดอายุ/));
    expect(toastText()).not.toMatch(/บันทึกสำเร็จ/);
    expect(blockOrder()).toHaveLength(3);
  });
});

// After a save the editor's `content` baseline is what the SERVER stored, never
// the local editor copy: view mode renders `content` as HTML, and local editor
// output has not been through the server's sanitizer (quill 2.0.3 has an open
// advisory on its HTML export).
describe("ShowcaseClient — the saved baseline is the server's copy", () => {
  it("shows what the server stored once the save is done", async () => {
    const serverCopy = {
      id: "c1",
      title: "<p>หัวข้อที่เซิร์ฟเวอร์เก็บ</p>",
      blocks: [
        { id: "b2", type: "text", content: "<p>บล็อกที่สอง (เก็บแล้ว)</p>", fontSize: "16" },
        { id: "b1", type: "text", content: "<p>บล็อกแรก (เก็บแล้ว)</p>", fontSize: "16" },
      ],
      createdAt: "2026-09-01",
      productId: "p1",
    };
    const fetchMock = renderEditor(() => ({ ok: true, status: 200, json: async () => serverCopy }) as unknown as Response);
    await enterEditMode();

    fireEvent.click(screen.getAllByTitle("เลื่อนบล็อกลง")[0]);
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(puts(fetchMock)).toHaveLength(1));

    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("หัวข้อที่เซิร์ฟเวอร์เก็บ"));
    expect(document.body.textContent).toContain("บล็อกแรก (เก็บแล้ว)");
    expect(blockOrder()).toEqual(["block-b2", "block-b1"]);
  });

  it("keeps the previous baseline, not the local copy, when the reply is not a content row", async () => {
    const fetchMock = renderEditor(ok); // replies { id } only
    await enterEditMode();

    fireEvent.click(screen.getAllByTitle("เลื่อนบล็อกลง")[0]);
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(puts(fetchMock)).toHaveLength(1));

    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("หัวข้อทดสอบ"));
    expect(blockOrder()).toEqual(["block-b1", "block-b2"]);
  });
});

// A content title is limited by its TEXT and refused, never cut, when over 255
// characters (lib/richTextLimits.ts). The edit form must say so — it used to
// answer every refusal with a bare "บันทึกไม่สำเร็จ".
describe("ShowcaseClient — saving the edited title (handleSaveEdit)", () => {
  function renderWithTitle(title: string, put: () => Response) {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("/api/contents/") && init?.method === "PUT") return put();
      return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <ShowcaseClient
        initialContent={{ id: "c1", title, blocks: BLOCKS.map((b) => ({ ...b })), createdAt: "2026-09-01", productId: "p1" }}
        initialAllContents={[]}
        initialProducts={[]}
        initialCategories={[]}
        companyInfo={{ email: "x@y.z", phone: "0", address: "ที่อยู่" }}
        maintenanceOn={false}
        adminView={mockIsLoggedIn}
      />
    );
    return fetchMock;
  }

  it("stops a title over 255 characters of text before saving, and says why", async () => {
    const fetchMock = renderWithTitle(`<p><strong>${"ก".repeat(256)}</strong></p>`, ok);
    await enterEditMode();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(toastText()).toMatch(/ไม่เกิน 255 ตัวอักษร/));
    expect(puts(fetchMock)).toHaveLength(0);
  });

  it("counts text, not formatting: 255 characters in heavy formatting still saves", async () => {
    const title = `<p><strong><span class="ql-size-huge">${"ก".repeat(255)}</span></strong></p>`;
    // The PUT answers with the saved row, as the route does — the page shows it.
    const savedRow = () =>
      ({ ok: true, status: 200, json: async () => ({ id: "c1", title, blocks: BLOCKS, createdAt: "2026-09-01", productId: "p1" }) }) as unknown as Response;
    const fetchMock = renderWithTitle(title, savedRow);
    await enterEditMode();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(puts(fetchMock)).toHaveLength(1));
    await waitFor(() => expect(toastText()).toMatch(/บันทึกสำเร็จ/));
  });

  it("shows a refusal in the server's own words", async () => {
    renderWithTitle("หัวข้อทดสอบ", () =>
      ({ ok: false, status: 400, json: async () => ({ error: "หัวข้อคอนเทนต์ ต้องมีความยาวไม่เกิน 255 ตัวอักษร" }) }) as unknown as Response
    );
    await enterEditMode();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(toastText()).toContain("หัวข้อคอนเทนต์ ต้องมีความยาวไม่เกิน 255 ตัวอักษร"));
    expect(toastText()).not.toContain("บันทึกไม่สำเร็จ");
  });
});
