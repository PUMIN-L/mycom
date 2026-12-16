// @vitest-environment node
/**
 * lib/uploadLimits.ts — what may be uploaded and where it goes. Shared by the
 * upload route, the signing route and the browser helper, so the signature
 * pieces live here too: the folder a salesperson's signature picture goes into,
 * the purpose that picks it, and the shape of the address that is accepted as
 * one (5.2 prints that address on a paper sent to customers, so it is checked
 * strictly — by shape, not just "is it on Cloudinary").
 */
import { describe, it, expect } from "vitest";
import {
  CLOUDINARY_MAX_FILE_BYTES,
  DIRECT_UPLOAD_THRESHOLD,
  LOGO_FOLDER,
  MAX_IMAGE_BYTES,
  MAX_PDF_BYTES,
  NOT_A_PDF_MESSAGE,
  SIGNATURE_FOLDER,
  UPLOAD_FOLDER,
  fileTooLargeMessage,
  isLogoUrl,
  isSignatureUrl,
  megabytesText,
  pdfFileProblem,
  uploadFolderFor,
} from "@/app/lib/uploadLimits";

const MB = 1024 * 1024;

const CLD = "https://res.cloudinary.com/demo-cloud/image/upload";
const SIG = `${CLD}/v1700000000/samples/mycom/signatures/somchai.png`;
const LOGO = `${CLD}/v1700000000/samples/mycom/logos/acme.png`;

describe("SIGNATURE_FOLDER", () => {
  it("is samples/mycom/signatures — a subfolder of the upload folder, so the scan lists it too", () => {
    expect(SIGNATURE_FOLDER).toBe("samples/mycom/signatures");
    expect(SIGNATURE_FOLDER.startsWith(`${UPLOAD_FOLDER}/`)).toBe(true);
  });
});

describe("LOGO_FOLDER", () => {
  it("is samples/mycom/logos — a subfolder of the upload folder, so the scan lists it too (and must count the library as used)", () => {
    expect(LOGO_FOLDER).toBe("samples/mycom/logos");
    expect(LOGO_FOLDER.startsWith(`${UPLOAD_FOLDER}/`)).toBe(true);
  });

  it("is not the signatures folder", () => {
    expect(LOGO_FOLDER).not.toBe(SIGNATURE_FOLDER);
  });
});

describe("uploadFolderFor(purpose)", () => {
  it("no purpose — undefined, null or empty — is the usual upload folder", () => {
    expect(uploadFolderFor(undefined)).toBe(UPLOAD_FOLDER);
    expect(uploadFolderFor(null)).toBe(UPLOAD_FOLDER);
    expect(uploadFolderFor("")).toBe(UPLOAD_FOLDER);
  });

  it('"signature" is the signatures folder', () => {
    expect(uploadFolderFor("signature")).toBe(SIGNATURE_FOLDER);
  });

  it('"logo" is the logos folder', () => {
    expect(uploadFolderFor("logo")).toBe(LOGO_FOLDER);
    expect(uploadFolderFor("logo")).toBe("samples/mycom/logos");
  });

  it("anything else is refused (null): another word, another case, a number, a file, a list", () => {
    expect(uploadFolderFor("other")).toBeNull();
    expect(uploadFolderFor("Signature")).toBeNull();
    expect(uploadFolderFor("Logo")).toBeNull();
    expect(uploadFolderFor("logos")).toBeNull();
    expect(uploadFolderFor(" logo")).toBeNull();
    expect(uploadFolderFor(["logo"])).toBeNull();
    expect(uploadFolderFor(" signature")).toBeNull();
    expect(uploadFolderFor(5)).toBeNull();
    expect(uploadFolderFor(true)).toBeNull();
    expect(uploadFolderFor(["signature"])).toBeNull();
    expect(uploadFolderFor(new File([new Uint8Array([1])], "signature"))).toBeNull();
  });
});

describe("isSignatureUrl — only Cloudinary's own address of an image in the signatures folder", () => {
  it("accepts one with a version and one without", () => {
    expect(isSignatureUrl(SIG)).toBe(true);
    expect(isSignatureUrl(`${CLD}/samples/mycom/signatures/somchai.png`)).toBe(true);
  });

  it.each(["jpg", "jpeg", "png", "webp", "gif"])("accepts .%s", (ext) => {
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures/sig.${ext}`)).toBe(true);
  });

  it("accepts the characters Cloudinary puts in a cloud name and a file name: letters, digits, _ and -", () => {
    expect(isSignatureUrl("https://res.cloudinary.com/My_cloud-9/image/upload/v1/samples/mycom/signatures/Ab_c-9xYz.webp")).toBe(true);
  });

  it("is exactly 1,000 characters at most: 1,000 is accepted, 1,001 is not", () => {
    const head = `${CLD}/v1/samples/mycom/signatures/`;
    const tail = ".png";
    const exactly = `${head}${"a".repeat(1000 - head.length - tail.length)}${tail}`;
    expect(exactly).toHaveLength(1000);
    expect(isSignatureUrl(exactly)).toBe(true);
    expect(isSignatureUrl(`${head}${"a".repeat(1001 - head.length - tail.length)}${tail}`)).toBe(false);
  });

  it("refuses another host, even one that starts like Cloudinary's", () => {
    expect(isSignatureUrl("https://example.com/demo/image/upload/v1/samples/mycom/signatures/a.png")).toBe(false);
    expect(isSignatureUrl("https://res.cloudinary.com.evil.com/demo/image/upload/v1/samples/mycom/signatures/a.png")).toBe(false);
    expect(isSignatureUrl("https://res.cloudinary.com@evil.com/demo/image/upload/v1/samples/mycom/signatures/a.png")).toBe(false);
    expect(isSignatureUrl("https://evil.com/https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/a.png")).toBe(false);
  });

  it("refuses http:, a protocol-relative address and a bare path", () => {
    expect(isSignatureUrl(SIG.replace("https:", "http:"))).toBe(false);
    expect(isSignatureUrl(SIG.replace("https:", ""))).toBe(false);
    expect(isSignatureUrl("samples/mycom/signatures/a.png")).toBe(false);
    expect(isSignatureUrl("/samples/mycom/signatures/a.png")).toBe(false);
  });

  it("refuses a picture that is not in the signatures folder: the plain upload folder, another subfolder, a folder that only starts like it, a deeper one", () => {
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/x.png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/other/x.png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures2/x.png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures-x/x.png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures/deeper/x.png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/other/samples/mycom/signatures/x.png`)).toBe(false);
  });

  it("refuses a query string, a fragment and anything after the file name", () => {
    expect(isSignatureUrl(`${SIG}?x=1`)).toBe(false);
    expect(isSignatureUrl(`${SIG}#top`)).toBe(false);
    expect(isSignatureUrl(`${SIG}/`)).toBe(false);
    expect(isSignatureUrl(`${SIG} `)).toBe(false);
    expect(isSignatureUrl(`${SIG}\n`)).toBe(false);
    expect(isSignatureUrl(` ${SIG}`)).toBe(false);
  });

  it("refuses .. and any dot in a name — the name is letters, digits, _ and - only", () => {
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures/../a.png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/../signatures/a.png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures/a..png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures/a.b.png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures/%2e%2e/a.png`)).toBe(false);
  });

  it("refuses a raw or video upload, and a transformation in the address", () => {
    expect(isSignatureUrl("https://res.cloudinary.com/demo-cloud/raw/upload/v1/samples/mycom/signatures/a.png")).toBe(false);
    expect(isSignatureUrl("https://res.cloudinary.com/demo-cloud/video/upload/v1/samples/mycom/signatures/a.png")).toBe(false);
    expect(isSignatureUrl(`${CLD}/w_300,c_fill/v1/samples/mycom/signatures/a.png`)).toBe(false);
  });

  it("refuses a version that is not digits, and an extension that is not an image", () => {
    expect(isSignatureUrl(`${CLD}/vabc/samples/mycom/signatures/a.png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v/samples/mycom/signatures/a.png`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures/a.pdf`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures/a.svg`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures/a`)).toBe(false);
    expect(isSignatureUrl(`${CLD}/v1/samples/mycom/signatures/.png`)).toBe(false);
  });

  it("refuses anything that is not a string", () => {
    for (const value of [undefined, null, 5, true, {}, [], [SIG], new String(SIG)]) {
      expect(isSignatureUrl(value), String(value)).toBe(false);
    }
  });

  it("refuses the empty string", () => {
    expect(isSignatureUrl("")).toBe(false);
  });

  it("refuses an address in the logos folder — a logo is not a signature", () => {
    expect(isSignatureUrl(LOGO)).toBe(false);
    expect(isSignatureUrl(`${CLD}/samples/mycom/logos/acme.png`)).toBe(false);
  });
});

// The quotation logo library (the owner, 2026-12-16): an uploaded logo is printed on a paper sent to customers, so its
// address is checked as strictly as a signature's — only the folder differs.
describe("isLogoUrl — only Cloudinary's own address of an image in the logos folder", () => {
  it("accepts one with a version and one without", () => {
    expect(isLogoUrl(LOGO)).toBe(true);
    expect(isLogoUrl(`${CLD}/samples/mycom/logos/acme.png`)).toBe(true);
  });

  it.each(["jpg", "jpeg", "png", "webp", "gif"])("accepts .%s, with and without a version", (ext) => {
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos/logo.${ext}`)).toBe(true);
    expect(isLogoUrl(`${CLD}/samples/mycom/logos/logo.${ext}`)).toBe(true);
  });

  it("accepts the characters Cloudinary puts in a cloud name and a file name: letters, digits, _ and -", () => {
    expect(isLogoUrl("https://res.cloudinary.com/My_cloud-9/image/upload/v1/samples/mycom/logos/Ab_c-9xYz.webp")).toBe(true);
  });

  it("is exactly 1,000 characters at most: 1,000 is accepted, 1,001 is not", () => {
    const head = `${CLD}/v1/samples/mycom/logos/`;
    const tail = ".png";
    const exactly = `${head}${"a".repeat(1000 - head.length - tail.length)}${tail}`;
    expect(exactly).toHaveLength(1000);
    expect(isLogoUrl(exactly)).toBe(true);
    expect(isLogoUrl(`${head}${"a".repeat(1001 - head.length - tail.length)}${tail}`)).toBe(false);
  });

  it("refuses a signature picture — a signature is not a logo", () => {
    expect(isLogoUrl(SIG)).toBe(false);
    expect(isLogoUrl(`${CLD}/samples/mycom/signatures/somchai.png`)).toBe(false);
  });

  it("refuses a picture that is not in the logos folder: the plain upload folder, another subfolder, a folder that only starts like it, a deeper one", () => {
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/x.png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/other/x.png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos2/x.png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos-x/x.png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos/deeper/x.png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/other/samples/mycom/logos/x.png`)).toBe(false);
  });

  it("refuses another host, even one that starts like Cloudinary's", () => {
    expect(isLogoUrl("https://example.com/demo/image/upload/v1/samples/mycom/logos/a.png")).toBe(false);
    expect(isLogoUrl("https://res.cloudinary.com.evil.com/demo/image/upload/v1/samples/mycom/logos/a.png")).toBe(false);
    expect(isLogoUrl("https://res.cloudinary.com@evil.com/demo/image/upload/v1/samples/mycom/logos/a.png")).toBe(false);
    expect(isLogoUrl("https://evil.com/https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/logos/a.png")).toBe(false);
  });

  it("refuses http:, a protocol-relative address and a bare path — including the built-in logo's own path", () => {
    expect(isLogoUrl(LOGO.replace("https:", "http:"))).toBe(false);
    expect(isLogoUrl(LOGO.replace("https:", ""))).toBe(false);
    expect(isLogoUrl("samples/mycom/logos/a.png")).toBe(false);
    expect(isLogoUrl("/samples/mycom/logos/a.png")).toBe(false);
    expect(isLogoUrl("/images/profinlab-logo-wordmark.png")).toBe(false);
  });

  it("refuses a query string, a fragment and anything after the file name", () => {
    expect(isLogoUrl(`${LOGO}?x=1`)).toBe(false);
    expect(isLogoUrl(`${LOGO}#top`)).toBe(false);
    expect(isLogoUrl(`${LOGO}/`)).toBe(false);
    expect(isLogoUrl(`${LOGO} `)).toBe(false);
    expect(isLogoUrl(`${LOGO}\n`)).toBe(false);
    expect(isLogoUrl(` ${LOGO}`)).toBe(false);
  });

  it("refuses .. and any dot in a name — the name is letters, digits, _ and - only", () => {
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos/../a.png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/../logos/a.png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos/a..png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos/a.b.png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos/%2e%2e/a.png`)).toBe(false);
  });

  it("refuses a raw or video upload, and a transformation in the address", () => {
    expect(isLogoUrl("https://res.cloudinary.com/demo-cloud/raw/upload/v1/samples/mycom/logos/a.png")).toBe(false);
    expect(isLogoUrl("https://res.cloudinary.com/demo-cloud/video/upload/v1/samples/mycom/logos/a.png")).toBe(false);
    expect(isLogoUrl(`${CLD}/w_300,c_fill/v1/samples/mycom/logos/a.png`)).toBe(false);
  });

  it("refuses a version that is not digits, and an extension that is not an image", () => {
    expect(isLogoUrl(`${CLD}/vabc/samples/mycom/logos/a.png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v/samples/mycom/logos/a.png`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos/a.pdf`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos/a.svg`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos/a`)).toBe(false);
    expect(isLogoUrl(`${CLD}/v1/samples/mycom/logos/.png`)).toBe(false);
  });

  it("refuses anything that is not a string, and the empty string", () => {
    for (const value of [undefined, null, 5, true, {}, [], [LOGO], new String(LOGO)]) {
      expect(isLogoUrl(value), String(value)).toBe(false);
    }
    expect(isLogoUrl("")).toBe(false);
  });
});

// The account's Cloudinary plan refuses any single file over 10 MB (an image and
// a raw upload alike), so our own limit is that number — one source for the route,
// the signing path, the browser helper and the documents page.
describe("the one size limit", () => {
  it("CLOUDINARY_MAX_FILE_BYTES is 10 MB (10,485,760 bytes)", () => {
    expect(CLOUDINARY_MAX_FILE_BYTES).toBe(10 * MB);
    expect(CLOUDINARY_MAX_FILE_BYTES).toBe(10_485_760);
  });

  it("a PDF and an image are held to it — no more 25 MB the plan would refuse anyway", () => {
    expect(MAX_PDF_BYTES).toBe(CLOUDINARY_MAX_FILE_BYTES);
    expect(MAX_IMAGE_BYTES).toBe(CLOUDINARY_MAX_FILE_BYTES);
  });

  it("the direct-upload threshold stays below it (a file over 4 MB can still be allowed)", () => {
    expect(DIRECT_UPLOAD_THRESHOLD).toBeLessThan(CLOUDINARY_MAX_FILE_BYTES);
  });
});

describe("megabytesText — how a limit reads", () => {
  it("a whole number of megabytes has no decimal; otherwise one", () => {
    expect(megabytesText(10 * MB)).toBe("10");
    expect(megabytesText(25 * MB)).toBe("25");
    expect(megabytesText(5.5 * MB)).toBe("5.5");
  });
});

describe("fileTooLargeMessage(bytes, isDocument)", () => {
  const BASE_10_4 = "ไฟล์ขนาด 10.4 MB ใหญ่เกินไป — ระบบรับไฟล์ได้ไม่เกิน 10 MB ต่อไฟล์ กรุณาลดขนาดไฟล์ก่อนแล้วลองใหม่";

  it("an image: the file's own size with one decimal, the limit, and what to do", () => {
    expect(fileTooLargeMessage(10_929_489, false)).toBe(BASE_10_4);
  });

  it("a PDF: the same words, then how to make a PDF smaller", () => {
    expect(fileTooLargeMessage(10_929_489, true)).toBe(
      `${BASE_10_4} เช่น บันทึก PDF แบบลดขนาด (Reduced Size PDF) หรือลดความละเอียดรูปในไฟล์`
    );
  });

  it("the size always has its decimal, even for a whole number of megabytes", () => {
    expect(fileTooLargeMessage(12 * MB, false)).toContain("ไฟล์ขนาด 12.0 MB ใหญ่เกินไป");
  });

  it("one byte over never reads as the limit itself (10.1, not 10.0)", () => {
    const text = fileTooLargeMessage(CLOUDINARY_MAX_FILE_BYTES + 1, false);
    expect(text).toContain("ไฟล์ขนาด 10.1 MB ใหญ่เกินไป");
    expect(text).not.toContain("10.0");
  });

  it("the limit in it comes from the constant, never a typed number", () => {
    expect(fileTooLargeMessage(30 * MB, false)).toContain(`ไม่เกิน ${megabytesText(MAX_IMAGE_BYTES)} MB ต่อไฟล์`);
    expect(fileTooLargeMessage(30 * MB, true)).toContain(`ไม่เกิน ${megabytesText(MAX_PDF_BYTES)} MB ต่อไฟล์`);
  });
});

describe("pdfFileProblem(file) — what a catalogue file may be, said before anything is uploaded", () => {
  const pdf = (size: number, name = "catalogue.pdf", type = "application/pdf") => ({ name, type, size });

  it("a PDF within the limit has no problem — 10,485,760 bytes exactly is allowed", () => {
    expect(pdfFileProblem(pdf(1024))).toBeNull();
    expect(pdfFileProblem(pdf(10_485_760))).toBeNull();
  });

  it("one byte over the limit is refused with the size message", () => {
    expect(pdfFileProblem(pdf(10_485_761))).toBe(fileTooLargeMessage(10_485_761, true));
  });

  it("the owner's 10,929,489-byte catalogue: 10.4 MB against 10 MB", () => {
    const text = pdfFileProblem(pdf(10_929_489));
    expect(text).toContain("10.4 MB");
    expect(text).toContain("ไม่เกิน 10 MB");
  });

  it("a file that is not a PDF is refused with the route's own words, whatever its size", () => {
    expect(pdfFileProblem(pdf(1024, "photo.jpg", "image/jpeg"))).toBe(NOT_A_PDF_MESSAGE);
    expect(pdfFileProblem(pdf(1024, "notes.pdf.txt", "text/plain"))).toBe(NOT_A_PDF_MESSAGE);
    expect(pdfFileProblem(pdf(30 * MB, "film.mp4", "video/mp4"))).toBe(NOT_A_PDF_MESSAGE);
  });

  it("NOT_A_PDF_MESSAGE is the sentence /api/upload has always used", () => {
    expect(NOT_A_PDF_MESSAGE).toBe("เอกสารต้องเป็นไฟล์ PDF เท่านั้น");
  });
});
