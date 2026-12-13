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
import { SIGNATURE_FOLDER, UPLOAD_FOLDER, isSignatureUrl, uploadFolderFor } from "@/app/lib/uploadLimits";

const CLD = "https://res.cloudinary.com/demo-cloud/image/upload";
const SIG = `${CLD}/v1700000000/samples/mycom/signatures/somchai.png`;

describe("SIGNATURE_FOLDER", () => {
  it("is samples/mycom/signatures — a subfolder of the upload folder, so the scan lists it too", () => {
    expect(SIGNATURE_FOLDER).toBe("samples/mycom/signatures");
    expect(SIGNATURE_FOLDER.startsWith(`${UPLOAD_FOLDER}/`)).toBe(true);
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

  it("anything else is refused (null): another word, another case, a number, a file, a list", () => {
    expect(uploadFolderFor("other")).toBeNull();
    expect(uploadFolderFor("Signature")).toBeNull();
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
});
