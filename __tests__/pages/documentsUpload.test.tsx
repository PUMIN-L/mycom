/**
 * /documents — the "อัปโหลดเอกสาร PDF" dialog.
 *
 * A catalogue of 10,929,489 bytes (10.4 MB) was refused by Cloudinary (its plan
 * allows 10 MB a file) and the page only said "Upload failed", in English. Now:
 *  - the limit is told under the file box, from the one constant in uploadLimits;
 *  - a file that is not a PDF, or is over the limit, is refused THE MOMENT it is
 *    chosen — a red message under the box, the file is not kept, nothing is sent;
 *  - when an upload or the save fails anyway, the reason the server's answer
 *    carries is what the error dialog says (never "Upload failed" / "Save failed"),
 *    with a Thai sentence when the answer has none.
 */
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false, user: null, logout: vi.fn() }),
}));
vi.mock("@/app/lib/uploadClient", () => ({ uploadFormData: vi.fn() }));

import DocumentListClient from "@/app/documents/DocumentListClient";
import { uploadFormData } from "@/app/lib/uploadClient";
import { SESSION_EXPIRED_MESSAGE } from "@/app/lib/apiErrorMessage";
import { MAX_PDF_BYTES, NOT_A_PDF_MESSAGE, fileTooLargeMessage } from "@/app/lib/uploadLimits";

const OWNERS_PDF_BYTES = 10_929_489; // the catalogue that was refused on the live site
const UPLOAD_FALLBACK = "อัปโหลดไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
const PDF_URL = "https://res.cloudinary.com/demo/raw/upload/v1/samples/mycom/doc_1.pdf";
const COVER_URL = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/doc_1.jpg";

/** A real PDF-shaped File whose size is whatever the test says (no megabytes allocated). */
function pdfOf(bytes: number, name = "catalogue.pdf", type = "application/pdf"): File {
  const file = new File(["%PDF-1.4"], name, { type });
  Object.defineProperty(file, "size", { value: bytes });
  return file;
}

/** What `fetch` / `uploadFormData` hand back: ok, status and a json() that reads. */
function reply(status: number, body: unknown): Response {
  return { ok: status < 400, status, json: async () => body } as unknown as Response;
}
/** An answer that is not JSON at all (a proxy's HTML error page, an empty body). */
function notJson(status: number): Response {
  return {
    ok: status < 400,
    status,
    json: async () => {
      throw new SyntaxError("Unexpected token <");
    },
  } as unknown as Response;
}

const EXISTING = {
  id: "d1",
  title: "Catalog 2026",
  description: "",
  pdfUrl: PDF_URL,
  coverUrl: COVER_URL,
  createdAt: "2026-01-01",
  sortOrder: 0,
};

let fetchMock: ReturnType<typeof vi.fn>;
let documentsPosted: unknown[];

beforeEach(() => {
  documentsPosted = [];
  vi.mocked(uploadFormData).mockReset();
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/documents" && init?.method === "POST") {
      documentsPosted.push(JSON.parse(String(init.body)));
      return reply(200, { ...EXISTING, ...JSON.parse(String(init.body)), createdAt: "2026-12-16", sortOrder: 0 });
    }
    return reply(200, {});
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const renderPage = () => render(<DocumentListClient initialDocuments={[EXISTING]} />);
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const saveButton = () => screen.getByRole("button", { name: "บันทึกเอกสาร" }) as HTMLButtonElement;
const dialogForm = () => fileInput().closest("form")!;
const fileProblem = () => screen.queryByRole("alert");

function openDialog() {
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: /อัปโหลด PDF/ }));
}
function typeTitle(title = "แคตตาล็อกใหม่") {
  fireEvent.change(screen.getByPlaceholderText(/โบรชัวร์/), { target: { value: title } });
}
function choose(file: File) {
  fireEvent.change(fileInput(), { target: { files: [file] } });
}
/** Open the dialog, name the document, choose a good PDF and save. The form is
 *  submitted by event, not by a click on the button: jsdom checks the `required`
 *  box against a file list of its own, which a test cannot fill. */
async function saveAGoodPdf() {
  openDialog();
  typeTitle();
  choose(pdfOf(2 * 1024 * 1024));
  expect(saveButton()).toBeEnabled();
  fireEvent.submit(dialogForm());
}

describe("the hint under the file box", () => {
  it("still says the cover comes from the first page, and now the size limit — from the constant", () => {
    openDialog();
    expect(screen.getByText(/ระบบจะดึงรูปหน้าแรกของ PDF มาเป็นหน้าปกให้อัตโนมัติ/)).toBeInTheDocument();
    expect(MAX_PDF_BYTES).toBe(10 * 1024 * 1024);
    expect(screen.getByText(/ไฟล์ PDF ขนาดไม่เกิน 10 MB/)).toBeInTheDocument();
  });

  it("no message is showing before a file is chosen", () => {
    openDialog();
    expect(fileProblem()).toBeNull();
  });
});

describe("choosing a file — told at once, not after a long upload", () => {
  it("a 10.4 MB PDF: the red message, in the alert role, under the file box — right away", () => {
    openDialog();
    choose(pdfOf(OWNERS_PDF_BYTES));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(fileTooLargeMessage(OWNERS_PDF_BYTES, true));
    expect(alert).toHaveTextContent("ไฟล์ขนาด 10.4 MB ใหญ่เกินไป");
    expect(alert).toHaveTextContent("ไม่เกิน 10 MB ต่อไฟล์");
    expect(alert.className).toMatch(/\btext-red-/);
    // Under the file input, inside the same field.
    expect(fileInput().parentElement!.contains(alert)).toBe(true);
    expect(fileInput().compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the file is not kept: the box is emptied, the save button is off, and saving asks for a file — nothing is uploaded", () => {
    openDialog();
    typeTitle();
    choose(pdfOf(OWNERS_PDF_BYTES));
    expect(fileInput().value).toBe("");
    expect(saveButton()).toBeDisabled();

    fireEvent.submit(dialogForm()); // as if saved by the keyboard
    expect(uploadFormData).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText(/กรุณากรอกชื่อและเลือกไฟล์/)).toBeInTheDocument(); // the toast: "❌ …"
  });

  it("exactly 10 MB is accepted: no message, the save button is on", () => {
    openDialog();
    typeTitle();
    choose(pdfOf(MAX_PDF_BYTES));
    expect(fileProblem()).toBeNull();
    expect(saveButton()).toBeEnabled();
  });

  it("one byte over is refused", () => {
    openDialog();
    choose(pdfOf(MAX_PDF_BYTES + 1));
    expect(fileProblem()).toHaveTextContent("ไฟล์ขนาด 10.1 MB ใหญ่เกินไป");
  });

  it("a file that is not a PDF is refused with the route's own words", () => {
    openDialog();
    typeTitle();
    choose(pdfOf(1024, "photo.jpg", "image/jpeg"));
    expect(fileProblem()).toHaveTextContent(NOT_A_PDF_MESSAGE);
    expect(saveButton()).toBeDisabled();
    expect(fileInput().value).toBe("");
  });

  it("choosing a good PDF afterwards takes the message away", () => {
    openDialog();
    typeTitle();
    choose(pdfOf(OWNERS_PDF_BYTES));
    expect(fileProblem()).not.toBeNull();
    choose(pdfOf(3 * 1024 * 1024, "smaller.pdf"));
    expect(fileProblem()).toBeNull();
    expect(saveButton()).toBeEnabled();
  });

  it("clearing the choice (no file) also takes the message away", () => {
    openDialog();
    choose(pdfOf(OWNERS_PDF_BYTES));
    expect(fileProblem()).not.toBeNull();
    fireEvent.change(fileInput(), { target: { files: [] } });
    expect(fileProblem()).toBeNull();
  });

  it("closing the dialog and opening it again starts clean — the old message is not left behind", () => {
    openDialog();
    choose(pdfOf(OWNERS_PDF_BYTES));
    expect(fileProblem()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    fireEvent.click(screen.getByRole("button", { name: /อัปโหลด PDF/ }));
    expect(fileProblem()).toBeNull();
  });
});

describe("a good save", () => {
  it("uploads the file as a document, saves the record, adds the card and closes the dialog", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(reply(200, { url: PDF_URL, coverUrl: COVER_URL }));
    await saveAGoodPdf();
    await waitFor(() => expect(screen.getByText(/อัปโหลดเอกสารสำเร็จ/)).toBeInTheDocument());

    const sent = vi.mocked(uploadFormData).mock.calls[0][0] as FormData;
    expect(sent.get("isDocument")).toBe("true");
    expect(documentsPosted).toHaveLength(1);
    expect(documentsPosted[0]).toMatchObject({ title: "แคตตาล็อกใหม่", pdfUrl: PDF_URL, coverUrl: COVER_URL });
    expect(screen.queryByRole("button", { name: "บันทึกเอกสาร" })).toBeNull(); // dialog closed
    expect(screen.getByText("แคตตาล็อกใหม่")).toBeInTheDocument();
  });
});

describe("the upload fails anyway — the error dialog carries the answer's reason", () => {
  it("the server's Thai error, word for word — never 'Upload failed'", async () => {
    const reason = fileTooLargeMessage(OWNERS_PDF_BYTES, true);
    vi.mocked(uploadFormData).mockResolvedValue(reply(413, { error: reason }));
    await saveAGoodPdf();
    await waitFor(() => expect(screen.getByText(reason)).toBeInTheDocument());
    expect(document.body.textContent).not.toContain("Upload failed");
    expect(documentsPosted).toHaveLength(0); // nothing was saved
  });

  it("an answer that is not JSON: a Thai sentence instead", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(notJson(413));
    await saveAGoodPdf();
    await waitFor(() => expect(screen.getByText(UPLOAD_FALLBACK)).toBeInTheDocument());
    expect(document.body.textContent).not.toContain("Upload failed");
  });

  it("an answer with no error text: the same Thai sentence", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(reply(500, {}));
    await saveAGoodPdf();
    await waitFor(() => expect(screen.getByText(UPLOAD_FALLBACK)).toBeInTheDocument());
  });

  it("an expired session is said as such, not as the English word Unauthorized", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(reply(401, { error: "Unauthorized" }));
    await saveAGoodPdf();
    await waitFor(() => expect(screen.getByText(SESSION_EXPIRED_MESSAGE)).toBeInTheDocument());
    expect(document.body.textContent).not.toContain("Unauthorized");
  });

  it("a network failure (the request itself throws) is a Thai sentence, not the browser's English", async () => {
    vi.mocked(uploadFormData).mockRejectedValue(new TypeError("Failed to fetch"));
    await saveAGoodPdf();
    await waitFor(() =>
      expect(screen.getByText("เกิดข้อผิดพลาดในการบันทึกข้อมูล กรุณาลองใหม่อีกครั้ง")).toBeInTheDocument()
    );
    expect(document.body.textContent).not.toContain("Failed to fetch");
  });

  it("the dialog stays open with the title and file, so the owner can try again", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(reply(502, { error: "อัปโหลดไป Cloudinary ไม่สำเร็จ: Invalid Signature" }));
    await saveAGoodPdf();
    await waitFor(() => expect(screen.getByText("อัปโหลดไป Cloudinary ไม่สำเร็จ: Invalid Signature")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "ตกลง" }));
    expect(screen.getByRole("button", { name: "บันทึกเอกสาร" })).toBeEnabled();
  });
});

describe("the save to /api/documents fails", () => {
  it("shows the server's message — never 'Save failed'", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(reply(200, { url: PDF_URL, coverUrl: COVER_URL }));
    fetchMock.mockImplementation(async () => reply(409, { error: "มีเอกสารรหัสนี้อยู่แล้ว" }));
    await saveAGoodPdf();
    await waitFor(() => expect(screen.getByText("มีเอกสารรหัสนี้อยู่แล้ว")).toBeInTheDocument());
    expect(document.body.textContent).not.toContain("Save failed");
  });

  it("an answer that is not JSON: a Thai sentence", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(reply(200, { url: PDF_URL, coverUrl: COVER_URL }));
    fetchMock.mockImplementation(async () => notJson(500));
    await saveAGoodPdf();
    await waitFor(() => expect(screen.getByText("บันทึกเอกสารไม่สำเร็จ กรุณาลองใหม่อีกครั้ง")).toBeInTheDocument());
    expect(document.body.textContent).not.toContain("Save failed");
  });
});

describe("editing a document fails", () => {
  async function editAndSave() {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข" }));
    const modal = screen.getByRole("heading", { name: "แก้ไขเอกสาร" }).closest("div.bg-white")!;
    fireEvent.change(within(modal as HTMLElement).getAllByRole("textbox")[0], { target: { value: "ชื่อใหม่" } });
    fireEvent.click(within(modal as HTMLElement).getByRole("button", { name: "บันทึก" }));
  }

  it("shows the server's message, not 'Save failed: 500 …'", async () => {
    fetchMock.mockImplementation(async () => reply(500, { error: "บันทึกเอกสารไม่สำเร็จ" }));
    await editAndSave();
    await waitFor(() => expect(screen.getByText("บันทึกเอกสารไม่สำเร็จ")).toBeInTheDocument());
    expect(document.body.textContent).not.toContain("Save failed");
  });

  it("an answer that is not JSON (a page of HTML) is not pasted into the dialog — a Thai sentence instead", async () => {
    fetchMock.mockImplementation(async () => notJson(502));
    await editAndSave();
    await waitFor(() => expect(screen.getByText("บันทึกการเปลี่ยนแปลงไม่สำเร็จ กรุณาลองใหม่อีกครั้ง")).toBeInTheDocument());
    expect(document.body.textContent).not.toContain("Save failed");
  });

  it("an expired session is said as such", async () => {
    fetchMock.mockImplementation(async () => reply(401, { error: "Unauthorized" }));
    await editAndSave();
    await waitFor(() => expect(screen.getByText(SESSION_EXPIRED_MESSAGE)).toBeInTheDocument());
  });
});
