/**
 * /document/[id] — the catalog viewer's look (/catalog step 2).
 *
 * It had blue buttons (not the brand), a dark-grey page-count bar in a
 * typewriter font, a bare grey arrow back to /catalog, and no way to ask for a
 * price. Now: the brand's navy and orange (orange with NAVY words), the normal
 * font, a bordered "back to the catalogs" pill, and a "request a quotation"
 * button in the top bar — which follows the Footer's maintenance rule (a
 * visitor is shown no route to reach the company while the flag is on).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

vi.mock("@/app/lib/documentStore", () => ({
  getDocument: vi.fn(),
  isDocumentPublic: (d: { isPublished?: boolean }) => d.isPublished !== false,
}));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn() }));
vi.mock("@/app/lib/settingsStore", () => ({ isMaintenanceMode: vi.fn(async () => false) }));
vi.mock("@/app/document/[id]/PdfViewerWrapper", () => ({ default: () => null }));

// react-pdf is a stand-in (as in PdfViewerClient.test.tsx). Its Document also
// draws the `loading` and `error` it was given, so the spinner and the error
// box are part of what the colour checks below look at.
vi.mock("react-pdf", async () => {
  const React = await import("react");
  return {
    pdfjs: { GlobalWorkerOptions: {} },
    Document: ({
      children,
      onLoadSuccess,
      loading,
      error,
    }: {
      children: React.ReactNode;
      onLoadSuccess: (pdf: unknown) => void;
      loading?: React.ReactNode;
      error?: React.ReactNode;
    }) => {
      const loaded = React.useRef(false);
      React.useEffect(() => {
        if (loaded.current) return;
        loaded.current = true;
        onLoadSuccess({ numPages: 30, getPage: async () => ({ getViewport: () => ({ width: 210, height: 297 }) }) });
      });
      return (
        <div>
          <div data-testid="doc-loading">{loading}</div>
          <div data-testid="doc-error">{error}</div>
          {children}
        </div>
      );
    },
    Page: () => <canvas />,
  };
});
vi.mock("react-pdf/dist/Page/AnnotationLayer.css", () => ({}));
vi.mock("react-pdf/dist/Page/TextLayer.css", () => ({}));

import { getDocument } from "@/app/lib/documentStore";
import { getSession } from "@/app/lib/session";
import { isMaintenanceMode } from "@/app/lib/settingsStore";
import { documentDownloadUrl, documentPdfUrl } from "@/app/lib/documentLinks";
import DocumentPreviewPage from "@/app/document/[id]/page";
import PdfViewerClient from "@/app/document/[id]/PdfViewerClient";

const params = { params: Promise.resolve({ id: "d1" }) };
const doc = {
  id: "d1",
  title: "Catalog 2026",
  description: "เครื่องทดสอบฟิล์ม",
  pdfUrl: "https://res.cloudinary.com/demo/raw/upload/v1/c.pdf",
  coverUrl: "https://res.cloudinary.com/demo/image/upload/v1/c.jpg",
  createdAt: "2026-01-01",
  sortOrder: 0,
};
const admin = { userId: "1", username: "admin", expiresAt: new Date() } as never;

const classesOf = (el: Element | null | undefined) =>
  (el?.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
/** Compared by attribute: jsdom's selector engine mis-parses "&" inside a quoted [href="…"] value. */
const linkTo = (container: HTMLElement, href: string) =>
  Array.from(container.querySelectorAll("a")).find((a) => a.getAttribute("href") === href) as HTMLAnchorElement | undefined;
const spanWith = (el: Element, text: string) =>
  Array.from(el.querySelectorAll("span")).find((s) => s.textContent === text);

const FOCUS_RING = "focus-visible:outline-[var(--brand-orange)]";
const NAVY_OUTLINE = ["border-2", "border-[var(--brand-navy)]", "text-[var(--brand-navy)]"];

beforeEach(() => {
  vi.mocked(getDocument).mockResolvedValue(doc as never);
  vi.mocked(getSession).mockResolvedValue(null);
  vi.mocked(isMaintenanceMode).mockResolvedValue(false);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderPage() {
  return render(await DocumentPreviewPage(params));
}

describe("/document/[id] — the way back to the catalogs", () => {
  it("is a link to /catalog with a clear label, and the words from sm up", async () => {
    const { container } = await renderPage();
    const back = linkTo(container, "/catalog")!;
    expect(back).toBeDefined();
    expect(back.getAttribute("aria-label")).toBe("กลับไปหน้าแคตตาล็อก");
    const words = spanWith(back, "แคตตาล็อกทั้งหมด")!;
    expect(words).toBeDefined();
    // Hidden on a phone (the arrow alone), shown from sm.
    expect(classesOf(words)).toEqual(expect.arrayContaining(["hidden", "sm:inline"]));
  });

  it("is a bordered pill in navy, a 44px square on a phone, with a visible focus ring", async () => {
    const { container } = await renderPage();
    const back = linkTo(container, "/catalog")!;
    expect(classesOf(back)).toEqual(
      expect.arrayContaining(["min-h-11", "min-w-11", "border", "border-gray-300", "text-[var(--brand-navy)]", "hover:bg-gray-50", FOCUS_RING])
    );
    expect(back.querySelector("svg")).not.toBeNull();
  });
});

describe("/document/[id] — the header in the brand's colours", () => {
  it("the title is navy, and still shrinks to one line", async () => {
    const { container } = await renderPage();
    const h1 = container.querySelector("h1")!;
    expect(classesOf(h1)).toEqual(expect.arrayContaining(["text-[var(--brand-navy)]", "line-clamp-1"]));
    expect(classesOf(h1)).not.toContain("text-gray-900");
  });

  it("no element on the page uses a blue class", async () => {
    const { container } = await renderPage();
    const blue = Array.from(container.querySelectorAll("*")).flatMap((el) => classesOf(el)).filter((c) => c.includes("blue-"));
    expect(blue).toEqual([]);
  });

  it('"เปิดไฟล์ PDF" is the crawler link, in a navy outline, shown from lg', async () => {
    const { container } = await renderPage();
    const open = linkTo(container, documentPdfUrl(doc))!;
    expect(open.textContent).toContain("เปิดไฟล์ PDF");
    expect(open.getAttribute("target")).toBe("_blank");
    expect(open.getAttribute("rel")).toBe("noopener");
    expect(classesOf(open)).toEqual(expect.arrayContaining([...NAVY_OUTLINE, "hidden", "lg:inline-flex", FOCUS_RING]));
    expect(classesOf(open)).not.toContain("sm:flex");
  });

  it("the download link is nofollow, in a navy outline, the icon alone on a phone", async () => {
    const { container } = await renderPage();
    const download = linkTo(container, documentDownloadUrl(doc))!;
    expect(download.getAttribute("rel")).toContain("nofollow");
    expect(download.getAttribute("aria-label")).toBe("ดาวน์โหลด PDF");
    expect(classesOf(download)).toEqual(expect.arrayContaining([...NAVY_OUTLINE, FOCUS_RING]));
    expect(download.querySelector("svg")).not.toBeNull();
    expect(classesOf(spanWith(download, "ดาวน์โหลด"))).toEqual(expect.arrayContaining(["hidden", "sm:inline"]));
  });

  it("every header button is at least 44px tall, never wraps and never shrinks", async () => {
    const { container } = await renderPage();
    const header = container.querySelector("h1")!.closest("div.shrink-0")!;
    const links = Array.from(header.querySelectorAll("a"));
    // back, open, download, quote
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/catalog",
      documentPdfUrl(doc),
      documentDownloadUrl(doc),
      "/contact",
    ]);
    for (const a of links) {
      expect(classesOf(a), a.getAttribute("href")!).toEqual(
        expect.arrayContaining(["min-h-11", "whitespace-nowrap", "shrink-0", "rounded-[10px]"])
      );
    }
  });
});

describe("/document/[id] — the 'ask for a price' button", () => {
  it("links to /contact, orange with navy words, the long words from sm and the short on a phone", async () => {
    const { container } = await renderPage();
    const quote = linkTo(container, "/contact")!;
    expect(quote).toBeDefined();
    expect(classesOf(quote)).toEqual(
      expect.arrayContaining([
        "bg-[var(--brand-orange)]",
        "text-[var(--brand-navy)]",
        "hover:bg-[var(--brand-orange-hover)]",
        "font-bold",
        FOCUS_RING,
      ])
    );
    expect(classesOf(spanWith(quote, "ขอใบเสนอราคา"))).toEqual(expect.arrayContaining(["hidden", "sm:inline"]));
    expect(classesOf(spanWith(quote, "ขอราคา"))).toContain("sm:hidden");
  });

  it("is on the page for a visitor while maintenance mode is off", async () => {
    const { container } = await renderPage();
    expect(linkTo(container, "/contact")).toBeDefined();
  });

  it("is NOT on the page for a visitor while maintenance mode is on (the Footer's rule)", async () => {
    vi.mocked(isMaintenanceMode).mockResolvedValue(true);
    const { container } = await renderPage();
    expect(linkTo(container, "/contact")).toBeUndefined();
    // The rest of the bar is still there.
    expect(linkTo(container, "/catalog")).toBeDefined();
    expect(linkTo(container, documentDownloadUrl(doc))).toBeDefined();
  });

  it("is on the page for a logged-in admin while maintenance mode is on", async () => {
    vi.mocked(isMaintenanceMode).mockResolvedValue(true);
    vi.mocked(getSession).mockResolvedValue(admin);
    const { container } = await renderPage();
    expect(linkTo(container, "/contact")).toBeDefined();
  });
});

describe("PdfViewerClient — the toolbar", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  });

  async function renderViewer() {
    const view = render(<PdfViewerClient url="/api/documents/proxy?url=x" />);
    const count = await screen.findByText("ทั้งหมด 30 หน้า");
    return { ...view, toolbar: count.parentElement! };
  }

  it("is the brand's navy, not dark grey", async () => {
    const { toolbar } = await renderViewer();
    expect(classesOf(toolbar)).toContain("bg-[var(--brand-navy)]");
    expect(classesOf(toolbar)).not.toContain("bg-gray-800");
  });

  it("writes the page count and the percentage in the normal font, not a typewriter one", async () => {
    const { container } = await renderViewer();
    expect(container.querySelector(".font-mono")).toBeNull();
  });

  it("the zoom buttons are at least 36px, softly lit on navy, with a visible focus ring", async () => {
    await renderViewer();
    for (const name of ["ซูมออก", "ซูมเข้า"]) {
      const button = screen.getByRole("button", { name });
      expect(classesOf(button), name).toEqual(
        expect.arrayContaining(["min-w-9", "min-h-9", "bg-white/10", "hover:bg-white/20", "rounded"])
      );
      expect(classesOf(button).some((c) => c.startsWith("focus-visible:outline")), name).toBe(true);
      expect(button.getAttribute("title")).toBe(name);
    }
    // The percentage keeps its aria-label and gets the same ring.
    const percent = screen.getByRole("button", { name: /ขนาด 100%/ });
    expect(classesOf(percent).some((c) => c.startsWith("focus-visible:outline"))).toBe(true);
  });

  it("the divider is a pale line on navy", async () => {
    const { toolbar } = await renderViewer();
    const divider = toolbar.querySelector("div.w-px")!;
    expect(classesOf(divider)).toContain("bg-white/25");
    expect(classesOf(divider)).not.toContain("bg-gray-600");
  });

  it("no blue class is left, and the spinner is orange", async () => {
    const { container } = await renderViewer();
    const blue = Array.from(container.querySelectorAll("*")).flatMap((el) => classesOf(el)).filter((c) => c.includes("blue-"));
    expect(blue).toEqual([]);
    const spinner = screen.getByTestId("doc-loading").querySelector(".animate-spin")!;
    expect(classesOf(spinner)).toContain("border-t-[var(--brand-orange)]");
  });
});

describe("PdfViewerWrapper — the loading spinner", () => {
  it("is orange, not blue (the real wrapper, drawn before the viewer has loaded)", async () => {
    // The lazy viewer loads after the spinner: it needs the browser's observers too.
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    const { default: RealWrapper } = await vi.importActual<typeof import("@/app/document/[id]/PdfViewerWrapper")>(
      "@/app/document/[id]/PdfViewerWrapper"
    );
    const { container } = render(<RealWrapper url="/x" />);
    const spinner = container.querySelector(".animate-spin");
    expect(spinner, "the loading spinner is drawn first").not.toBeNull();
    expect(classesOf(spinner)).toContain("border-t-[var(--brand-orange)]");
    expect(classesOf(spinner).some((c) => c.includes("blue-"))).toBe(false);
    // Let the lazy viewer settle so it does not log after the test.
    await act(async () => {});
  });
});
