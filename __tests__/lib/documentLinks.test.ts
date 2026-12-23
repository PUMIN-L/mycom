/**
 * documentLinks — the two links to a catalog's PDF, written once. /catalog's
 * cards (the download button) and /document/[id] (the viewer's "open" and
 * "download" links) both build them here, so the proxy URL has one shape.
 *
 * `name` makes the saved file carry the catalog's title, not "document.pdf";
 * `download=1` turns the response into an attachment.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

vi.mock("@/app/lib/documentStore", () => ({
  getDocument: vi.fn(),
  isDocumentPublic: (d: { isPublished?: boolean }) => d.isPublished !== false,
}));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn(async () => null) }));
// The page reads the maintenance flag (for the quote button); not the database here.
vi.mock("@/app/lib/settingsStore", () => ({ isMaintenanceMode: vi.fn(async () => false) }));
vi.mock("@/app/document/[id]/PdfViewerWrapper", () => ({ default: () => null }));

import { documentDownloadUrl, documentPdfUrl } from "@/app/lib/documentLinks";
import { getDocument } from "@/app/lib/documentStore";
import DocumentPreviewPage from "@/app/document/[id]/page";

const PDF = "https://res.cloudinary.com/demo/raw/upload/v1/c.pdf";

describe("documentPdfUrl / documentDownloadUrl", () => {
  it("builds the proxy link with the file and the title, and the download copy adds download=1", () => {
    const doc = { pdfUrl: PDF, title: "Catalog 2026" };
    expect(documentPdfUrl(doc)).toBe(
      `/api/documents/proxy?url=${encodeURIComponent(PDF)}&name=${encodeURIComponent("Catalog 2026")}`
    );
    expect(documentDownloadUrl(doc)).toBe(`${documentPdfUrl(doc)}&download=1`);
    expect(documentDownloadUrl(doc)).toBe(
      "/api/documents/proxy?url=https%3A%2F%2Fres.cloudinary.com%2Fdemo%2Fraw%2Fupload%2Fv1%2Fc.pdf&name=Catalog%202026&download=1"
    );
  });

  it("encodes a Thai title", () => {
    const doc = { pdfUrl: PDF, title: "แคตตาล็อก เครื่องมือวัด" };
    expect(documentPdfUrl(doc)).toBe(
      `/api/documents/proxy?url=${encodeURIComponent(PDF)}&name=${encodeURIComponent("แคตตาล็อก เครื่องมือวัด")}`
    );
    expect(documentPdfUrl(doc)).not.toContain("แคตตาล็อก");
    expect(documentPdfUrl(doc)).not.toContain(" ");
  });

  it("a title with & ? # and a space cannot end the name early or start a new part", () => {
    const title = "A&B ? C#D";
    const url = documentDownloadUrl({ pdfUrl: PDF, title });
    const query = new URL(url, "https://example.test").searchParams;
    expect(query.get("name")).toBe(title);
    expect(query.get("url")).toBe(PDF);
    expect(query.get("download")).toBe("1");
    expect(url.split("?")).toHaveLength(2);
    expect(url).not.toContain("#");
  });

  it("a PDF address with & ? # and a space in it stays whole inside url=", () => {
    const pdfUrl = "https://res.cloudinary.com/demo/raw/upload/v1/my file.pdf?a=1&b=2#x";
    const url = documentPdfUrl({ pdfUrl, title: "T" });
    const query = new URL(url, "https://example.test").searchParams;
    expect(query.get("url")).toBe(pdfUrl);
    expect(query.get("name")).toBe("T");
    expect(Array.from(query.keys())).toEqual(["url", "name"]);
  });
});

describe("/document/[id] uses the shared links", () => {
  beforeEach(() => {
    vi.mocked(getDocument).mockResolvedValue({
      id: "d1",
      title: "A&B แคตตาล็อก",
      description: "",
      pdfUrl: PDF,
      coverUrl: "",
      createdAt: "2026-01-01",
      sortOrder: 0,
    });
  });
  afterEach(cleanup);

  it("its open link and its download link are exactly documentPdfUrl and documentDownloadUrl", async () => {
    const doc = { pdfUrl: PDF, title: "A&B แคตตาล็อก" };
    const { container } = render(await DocumentPreviewPage({ params: Promise.resolve({ id: "d1" }) }));
    // Compared by attribute: jsdom's selector engine mis-parses "&" inside a quoted [href="…"] value.
    const hrefs = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toContain(documentPdfUrl(doc));
    expect(hrefs).toContain(documentDownloadUrl(doc));
  });
});
