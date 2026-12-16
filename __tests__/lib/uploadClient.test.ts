// @vitest-environment node
/**
 * uploadFormData — the drop-in for fetch("/api/upload"). Small files keep the
 * route; files over DIRECT_UPLOAD_THRESHOLD go straight to Cloudinary with
 * signatures from /api/upload/sign, because Vercel refuses a request body over
 * 4.5 MB before /api/upload ever sees it. Either way the caller gets the same
 * Response shape it always read.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { uploadFormData } from "@/app/lib/uploadClient";
import {
  CLOUDINARY_MAX_FILE_BYTES,
  DIRECT_UPLOAD_THRESHOLD,
  MAX_IMAGE_BYTES,
  MAX_PDF_BYTES,
  fileTooLargeMessage,
} from "@/app/lib/uploadLimits";

const MB = 1024 * 1024;

function fileOf(bytes: number, name: string, type: string): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

function form(file: File, isDocument = false): FormData {
  const fd = new FormData();
  fd.append("file", file);
  if (isDocument) fd.append("isDocument", "true");
  return fd;
}

const SIGNED_IMAGE = {
  cloudName: "demo-cloud",
  apiKey: "key-123",
  uploads: [
    { resourceType: "image", params: { folder: "samples/mycom", timestamp: 1700000000, allowed_formats: "jpg,png" }, signature: "sig-img" },
  ],
};
const SIGNED_DOC = {
  cloudName: "demo-cloud",
  apiKey: "key-123",
  uploads: [
    { resourceType: "image", params: { folder: "samples/mycom", timestamp: 1700000000, allowed_formats: "pdf" }, signature: "sig-cover" },
    { resourceType: "raw", params: { folder: "samples/mycom", timestamp: 1700000000, public_id: "doc_1_x.pdf" }, signature: "sig-raw" },
  ],
};

type Answer = { status: number; body: unknown } | "network-error";
function stubFetch(routes: Record<string, Answer | ((init?: RequestInit) => Answer)>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const entry = routes[url];
    if (!entry) throw new Error(`unexpected fetch ${url}`);
    const answer = typeof entry === "function" ? entry(init) : entry;
    if (answer === "network-error") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const CLOUD_IMAGE = "https://api.cloudinary.com/v1_1/demo-cloud/image/upload";
const CLOUD_RAW = "https://api.cloudinary.com/v1_1/demo-cloud/raw/upload";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("uploadFormData — small files keep /api/upload", () => {
  it("sends the very same FormData to /api/upload and returns its answer", async () => {
    const fetchMock = stubFetch({ "/api/upload": { status: 200, body: { url: "https://res.cloudinary.com/x.jpg" } } });
    const fd = form(fileOf(DIRECT_UPLOAD_THRESHOLD, "a.jpg", "image/jpeg"));
    const res = await uploadFormData(fd);
    expect(await res.json()).toEqual({ url: "https://res.cloudinary.com/x.jpg" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", body: fd });
  });
});

describe("uploadFormData — large files go straight to Cloudinary", () => {
  it("uploads an image with the signed parameters and answers { url }", async () => {
    const fetchMock = stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_IMAGE },
      [CLOUD_IMAGE]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/big.jpg" } },
    });
    const file = fileOf(DIRECT_UPLOAD_THRESHOLD + 1, "big.jpg", "image/jpeg");
    const res = await uploadFormData(form(file));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/big.jpg" });
    // Never through /api/upload — Vercel would refuse it.
    expect(fetchMock.mock.calls.some(([u]) => u === "/api/upload")).toBe(false);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]!.body))).toEqual({ kind: "image" });
    const sent = fetchMock.mock.calls.find(([u]) => u === CLOUD_IMAGE)![1]!.body as FormData;
    expect(sent.get("file")).toBe(file);
    expect(sent.get("api_key")).toBe("key-123");
    expect(sent.get("signature")).toBe("sig-img");
    expect(sent.get("folder")).toBe("samples/mycom");
    expect(sent.get("timestamp")).toBe("1700000000");
    expect(sent.get("allowed_formats")).toBe("jpg,png");
  });

  it("uploads a PDF twice and answers { url: raw copy, coverUrl: .jpg of the image copy }", async () => {
    const fetchMock = stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_DOC },
      [CLOUD_IMAGE]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/samples/mycom/abc.pdf" } },
      [CLOUD_RAW]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/raw/upload/v1/samples/mycom/doc_1_x.pdf" } },
    });
    const res = await uploadFormData(form(fileOf(8 * MB, "catalog.pdf", "application/pdf"), true));
    expect(await res.json()).toEqual({
      url: "https://res.cloudinary.com/demo-cloud/raw/upload/v1/samples/mycom/doc_1_x.pdf",
      coverUrl: "https://res.cloudinary.com/demo-cloud/image/upload/v1/samples/mycom/abc.jpg",
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]!.body))).toEqual({ kind: "document" });
    const raw = fetchMock.mock.calls.find(([u]) => u === CLOUD_RAW)![1]!.body as FormData;
    expect(raw.get("public_id")).toBe("doc_1_x.pdf");
  });

  it("refuses a file over the limit before asking for anything", async () => {
    const fetchMock = stubFetch({});
    const res = await uploadFormData(form(fileOf(MAX_IMAGE_BYTES + 1, "huge.jpg", "image/jpeg")));
    expect(res.status).toBe(413);
    const doc = await uploadFormData(form(fileOf(MAX_PDF_BYTES + 1, "huge.pdf", "application/pdf"), true));
    expect(doc.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a type /api/upload would refuse", async () => {
    stubFetch({});
    expect((await uploadFormData(form(fileOf(5 * MB, "x.svg", "image/svg+xml")))).status).toBe(400);
    expect((await uploadFormData(form(fileOf(5 * MB, "x.docx", "application/msword"), true))).status).toBe(400);
  });

  it("passes the signing route's refusal through (e.g. an expired session)", async () => {
    stubFetch({ "/api/upload/sign": { status: 401, body: { error: "Unauthorized" } } });
    const res = await uploadFormData(form(fileOf(5 * MB, "big.jpg", "image/jpeg")));
    expect(res.status).toBe(401);
  });

  it("reports Cloudinary refusing the upload, with its reason", async () => {
    stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_IMAGE },
      [CLOUD_IMAGE]: { status: 400, body: { error: { message: "Invalid Signature" } } },
    });
    const res = await uploadFormData(form(fileOf(5 * MB, "big.jpg", "image/jpeg")));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toContain("Invalid Signature");
  });

  it("reports a PDF whose second copy failed — never half an answer", async () => {
    stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_DOC },
      [CLOUD_IMAGE]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/a.pdf" } },
      [CLOUD_RAW]: "network-error",
    });
    const res = await uploadFormData(form(fileOf(8 * MB, "c.pdf", "application/pdf"), true));
    expect(res.status).toBe(502);
  });
});

// The Cloudinary account refuses any file over 10 MB (image and raw alike) with a
// 400 "File size too large…". Our own limit is that number, so a file over it is
// refused HERE, before anything is signed or sent, in Thai and with the numbers —
// and if Cloudinary refuses anyway, its English text becomes the same Thai words.
describe("uploadFormData — a file over Cloudinary's 10 MB", () => {
  const OWNERS_PDF = 10_929_489; // the catalogue that was refused on the live site, 10.4 MB
  const CLOUDINARY_TOO_LARGE = {
    status: 400,
    body: { error: { message: "File size too large. Got 10929489. Maximum is 10485760." } },
  } as const;

  it("refuses a 10.4 MB PDF before ANY request: no signature, no Cloudinary, no /api/upload", async () => {
    const fetchMock = stubFetch({});
    const res = await uploadFormData(form(fileOf(OWNERS_PDF, "catalogue.pdf", "application/pdf"), true));
    expect(res.status).toBe(413);
    const { error } = await res.json();
    expect(error).toBe(fileTooLargeMessage(OWNERS_PDF, true));
    expect(error).toContain("ไฟล์ขนาด 10.4 MB ใหญ่เกินไป");
    expect(error).toContain("ไม่เกิน 10 MB ต่อไฟล์");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a 10.4 MB image the same way, without the PDF hint", async () => {
    const fetchMock = stubFetch({});
    const res = await uploadFormData(form(fileOf(OWNERS_PDF, "huge.jpg", "image/jpeg")));
    expect(res.status).toBe(413);
    const { error } = await res.json();
    expect(error).toBe(fileTooLargeMessage(OWNERS_PDF, false));
    expect(error).not.toContain("Reduced Size PDF");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a PDF of 9.9 MB still goes the signed way", async () => {
    const fetchMock = stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_DOC },
      [CLOUD_IMAGE]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/a.pdf" } },
      [CLOUD_RAW]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/raw/upload/v1/a.pdf" } },
    });
    const res = await uploadFormData(form(fileOf(Math.round(9.9 * MB), "catalogue.pdf", "application/pdf"), true));
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual(["/api/upload/sign", CLOUD_IMAGE, CLOUD_RAW]);
  });

  it("exactly 10 MB is allowed; one byte more is not", async () => {
    stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_DOC },
      [CLOUD_IMAGE]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/a.pdf" } },
      [CLOUD_RAW]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/raw/upload/v1/a.pdf" } },
    });
    expect((await uploadFormData(form(fileOf(CLOUDINARY_MAX_FILE_BYTES, "a.pdf", "application/pdf"), true))).status).toBe(200);
    vi.unstubAllGlobals();
    const fetchMock = stubFetch({});
    expect((await uploadFormData(form(fileOf(CLOUDINARY_MAX_FILE_BYTES + 1, "a.pdf", "application/pdf"), true))).status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("when Cloudinary refuses a PDF as too large anyway, the answer is the Thai message with 413 — not the English text", async () => {
    stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_DOC },
      [CLOUD_IMAGE]: CLOUDINARY_TOO_LARGE,
      [CLOUD_RAW]: CLOUDINARY_TOO_LARGE,
    });
    const res = await uploadFormData(form(fileOf(9 * MB, "catalogue.pdf", "application/pdf"), true));
    expect(res.status).toBe(413);
    const { error } = await res.json();
    expect(error).toBe(fileTooLargeMessage(9 * MB, true));
    expect(error).not.toContain("File size too large");
    expect(error).not.toContain("Cloudinary");
  });

  it("the same for an image", async () => {
    stubFetch({ "/api/upload/sign": { status: 200, body: SIGNED_IMAGE }, [CLOUD_IMAGE]: CLOUDINARY_TOO_LARGE });
    const res = await uploadFormData(form(fileOf(5 * MB, "big.jpg", "image/jpeg")));
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe(fileTooLargeMessage(5 * MB, false));
  });

  it("if only ONE of a PDF's two copies is refused as too large, that still says so", async () => {
    stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_DOC },
      [CLOUD_IMAGE]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/a.pdf" } },
      [CLOUD_RAW]: CLOUDINARY_TOO_LARGE,
    });
    const res = await uploadFormData(form(fileOf(9 * MB, "c.pdf", "application/pdf"), true));
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe(fileTooLargeMessage(9 * MB, true));
  });

  it("the too-large text is recognised by how it starts, whatever the numbers", async () => {
    stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_IMAGE },
      [CLOUD_IMAGE]: { status: 400, body: { error: { message: "File size too large. Got 99. Maximum is 5." } } },
    });
    expect((await uploadFormData(form(fileOf(5 * MB, "big.jpg", "image/jpeg")))).status).toBe(413);
  });

  it("any OTHER Cloudinary error keeps its own words: อัปโหลดไป Cloudinary ไม่สำเร็จ: {message}", async () => {
    stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_IMAGE },
      [CLOUD_IMAGE]: { status: 400, body: { error: { message: "Invalid Signature" } } },
    });
    const res = await uploadFormData(form(fileOf(5 * MB, "big.jpg", "image/jpeg")));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("อัปโหลดไป Cloudinary ไม่สำเร็จ: Invalid Signature");
  });

  it("an error that only MENTIONS size later in its text is not mistaken for a too-large file", async () => {
    stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_IMAGE },
      [CLOUD_IMAGE]: { status: 400, body: { error: { message: "Invalid image file. File size too large to decode" } } },
    });
    const res = await uploadFormData(form(fileOf(5 * MB, "big.jpg", "image/jpeg")));
    expect(res.status).toBe(502);
  });
});

// A salesperson's signature picture is uploaded with a `purpose` field in the
// SAME FormData. A small file still goes through /api/upload (which reads it);
// a large one asks /api/upload/sign for permission, naming the purpose so the
// signature fixes the signatures folder.
describe("uploadFormData — a purpose", () => {
  const SIGNED_SIGNATURE = {
    cloudName: "demo-cloud",
    apiKey: "key-123",
    uploads: [
      { resourceType: "image", params: { folder: "samples/mycom/signatures", timestamp: 1700000000, allowed_formats: "jpg,png" }, signature: "sig-signature" },
    ],
  };
  const withPurpose = (file: File, purpose: string) => {
    const fd = form(file);
    fd.append("purpose", purpose);
    return fd;
  };

  it("a small file: the very same FormData — purpose in it — reaches /api/upload", async () => {
    const fetchMock = stubFetch({
      "/api/upload": { status: 200, body: { url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/samples/mycom/signatures/a.png" } },
    });
    const fd = withPurpose(fileOf(1024, "sig.png", "image/png"), "signature");
    const res = await uploadFormData(fd);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = fetchMock.mock.calls[0][1]!.body as FormData;
    expect(sent).toBe(fd);
    expect(sent.get("purpose")).toBe("signature");
  });

  it('a large image with a purpose: the sign request is { kind: "image", purpose: "signature" }', async () => {
    const fetchMock = stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_SIGNATURE },
      [CLOUD_IMAGE]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/samples/mycom/signatures/big.png" } },
    });
    const file = fileOf(DIRECT_UPLOAD_THRESHOLD + 1, "big.png", "image/png");
    const res = await uploadFormData(withPurpose(file, "signature"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/samples/mycom/signatures/big.png" });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]!.body))).toEqual({ kind: "image", purpose: "signature" });
    // What goes to Cloudinary is what the server signed — the folder is its.
    const sent = fetchMock.mock.calls.find(([u]) => u === CLOUD_IMAGE)![1]!.body as FormData;
    expect(sent.get("folder")).toBe("samples/mycom/signatures");
    expect(sent.get("signature")).toBe("sig-signature");
    expect(sent.get("purpose")).toBeNull(); // not a Cloudinary parameter
  });

  it("without a purpose the sign request does not mention one", async () => {
    const fetchMock = stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_IMAGE },
      [CLOUD_IMAGE]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/big.jpg" } },
    });
    await uploadFormData(form(fileOf(DIRECT_UPLOAD_THRESHOLD + 1, "big.jpg", "image/jpeg")));
    const signBody = JSON.parse(String(fetchMock.mock.calls[0][1]!.body));
    expect(Object.keys(signBody)).toEqual(["kind"]);
  });

  it("an empty purpose counts as none", async () => {
    const fetchMock = stubFetch({
      "/api/upload/sign": { status: 200, body: SIGNED_IMAGE },
      [CLOUD_IMAGE]: { status: 200, body: { secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/big.jpg" } },
    });
    await uploadFormData(withPurpose(fileOf(DIRECT_UPLOAD_THRESHOLD + 1, "big.jpg", "image/jpeg"), ""));
    expect(Object.keys(JSON.parse(String(fetchMock.mock.calls[0][1]!.body)))).toEqual(["kind"]);
  });

  it("passes the signing route's refusal through (a document cannot be a signature)", async () => {
    stubFetch({ "/api/upload/sign": { status: 400, body: { error: "ลายเซ็นต้องเป็นไฟล์รูปเท่านั้น" } } });
    const fd = form(fileOf(8 * MB, "c.pdf", "application/pdf"), true);
    fd.append("purpose", "signature");
    const res = await uploadFormData(fd);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("ลายเซ็นต้องเป็นไฟล์รูปเท่านั้น");
  });
});
