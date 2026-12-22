/**
 * /create-content: the editors of the TEXT in a block (a `text` block and a
 * `text-image` block) get the content tools — the heading picker, the link button,
 * the cleaning of a paste. The title's editor does not.
 */
import { render, screen, fireEvent, cleanup, configure, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/create-content",
  useSearchParams: () => new URLSearchParams("productId=p1"),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
// The editor (Quill) is not what is tested: an input that says whether it got the tools.
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({
    value,
    onChange,
    placeholder,
    contentTools,
  }: {
    value: string;
    onChange: (html: string) => void;
    placeholder?: string;
    contentTools?: boolean;
  }) => (
    <input
      data-testid={`rich:${placeholder}`}
      data-content-tools={contentTools ? "yes" : "no"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import CreateContent from "@/app/create-content/page";

const TITLE = "rich:พิมพ์หัวข้อ...";
const BLOCK = "rich:พิมพ์ข้อความของคุณที่นี่...";

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body =
        url === "/api/products"
          ? [{ id: "p1", categoryId: 1, title_th: "ก", title_en: "Scale A", title_zh: "" }]
          : url === "/api/products/categories"
            ? [{ id: 1, name_th: "ก", name_en: "Scales", name_zh: "" }]
            : [];
      return { ok: true, status: 200, json: async () => body } as unknown as Response;
    })
  );
  window.history.replaceState(null, "", "/create-content");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("create-content — which editors get the content tools", () => {
  it("the title's editor does not", () => {
    render(<CreateContent />);
    expect(screen.getByTestId(TITLE).getAttribute("data-content-tools")).toBe("no");
  });

  it("the editor of a text block does, and so does that of a text-image block", async () => {
    render(<CreateContent />);
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มบล็อกข้อความ/ }));
    fireEvent.click(screen.getByRole("button", { name: /เพิ่มข้อความและรูปภาพ/ }));
    // The block list loads its editors on demand (next/dynamic): they arrive a moment later.
    await waitFor(() => expect(screen.getAllByTestId(BLOCK)).toHaveLength(2));
    const editors = screen.getAllByTestId(BLOCK);
    for (const el of editors) expect(el.getAttribute("data-content-tools")).toBe("yes");
    // the title's is still without
    expect(screen.getByTestId(TITLE).getAttribute("data-content-tools")).toBe("no");
  });
});
