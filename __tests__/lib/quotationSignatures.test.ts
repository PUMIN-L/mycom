/**
 * app/quotation/signatures.ts — what the signature controls of the quotation do to the document (step 5.2). Pure, so the rule
 * "a key is written only when it holds something and REMOVED otherwise — never undefined / null / false left behind" (the same
 * rule as `creditDays` and `noCompany`) is pinned here rather than trusted to the page: a quotation saved before the keys
 * existed must open with the same fingerprint, and "unsaved" must mean the admin's own edits.
 */
import { describe, it, expect } from "vitest";
import {
  signatureOf,
  withApprover,
  withDefaultSignatures,
  withHideSellerSignature,
  withSellerSignature,
} from "@/app/quotation/signatures";
import type { QuoteState } from "@/app/quotation/quoteTypes";

const SIG_A = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/aaa111.png";
const SIG_B = "https://res.cloudinary.com/demo/image/upload/v2/samples/mycom/signatures/bbb222.png";

const quote = (over: Partial<QuoteState> = {}): QuoteState => ({
  id: "q1",
  docNo: "QT071226-22",
  docDate: "2026-12-07",
  validDays: 30,
  sellerName: "คุณวิชัย ยอดขาย",
  sellerPhone: "",
  sellerEmail: "",
  companyPhone: "",
  companyEmail: "",
  companyTaxId: "",
  customerContact: "คุณสมใจ",
  customerCompany: "",
  customerAddress: "",
  customerPhone: "",
  customerEmail: "",
  items: [],
  discount: 0,
  discountType: "amount",
  vatEnabled: true,
  conditions: [],
  note: "",
  ...over,
});

const people = [
  { id: "s1", name: "คุณวิชัย ยอดขาย", signatureUrl: SIG_A },
  { id: "s2", name: "คุณสมศรี อนุมัติ", signatureUrl: SIG_B },
  { id: "s3", name: "คุณมานะ ไม่มีลายเซ็น", signatureUrl: null },
];

/** The keys of the document that the signatures own. */
const signatureKeys = (q: QuoteState) =>
  Object.keys(q).filter((k) => /signature|approver/i.test(k));

describe("signatureOf — only an address of a signature picture", () => {
  it("returns a signature address as it is", () => {
    expect(signatureOf({ signatureUrl: SIG_A })).toBe(SIG_A);
  });

  it.each([
    ["none", undefined],
    ["null", null],
    ["empty", ""],
    ["another host", "https://example.com/samples/mycom/signatures/a.png"],
    ["another folder of ours", "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/a.png"],
    ["a query string", `${SIG_A}?x=1`],
    ["a number", 42],
    ["an object", { url: SIG_A }],
  ])("%s is no picture", (_name, value) => {
    expect(signatureOf({ signatureUrl: value })).toBeUndefined();
  });

  it("nobody is no picture either", () => {
    expect(signatureOf(null)).toBeUndefined();
    expect(signatureOf(undefined)).toBeUndefined();
  });
});

describe("withSellerSignature — the snapshot of ผู้เสนอราคา's picture", () => {
  it("writes the address", () => {
    expect(withSellerSignature(quote(), SIG_A).sellerSignatureUrl).toBe(SIG_A);
  });

  it("replaces another address", () => {
    expect(withSellerSignature(quote({ sellerSignatureUrl: SIG_A }), SIG_B).sellerSignatureUrl).toBe(SIG_B);
  });

  it("with no picture the key is REMOVED — never left as undefined or null", () => {
    const next = withSellerSignature(quote({ sellerSignatureUrl: SIG_A }), undefined);
    expect("sellerSignatureUrl" in next).toBe(false);
    expect(JSON.stringify(next)).not.toContain("sellerSignatureUrl");
  });

  it("gives the SAME object back when nothing changes (so the dirty check never moves)", () => {
    const same = quote({ sellerSignatureUrl: SIG_A });
    expect(withSellerSignature(same, SIG_A)).toBe(same);
    const none = quote();
    expect(withSellerSignature(none, undefined)).toBe(none);
  });

  it("does not change the document it was given", () => {
    const q = quote({ sellerSignatureUrl: SIG_A });
    const before = JSON.stringify(q);
    withSellerSignature(q, undefined);
    withSellerSignature(q, SIG_B);
    expect(JSON.stringify(q)).toBe(before);
  });
});

describe("withHideSellerSignature — the tick ไม่แสดงลายเซ็นผู้เสนอราคา", () => {
  it("ticking writes true", () => {
    expect(withHideSellerSignature(quote(), true).hideSellerSignature).toBe(true);
  });

  it("unticking REMOVES the key — never false", () => {
    const next = withHideSellerSignature(quote({ hideSellerSignature: true }), false);
    expect("hideSellerSignature" in next).toBe(false);
  });

  it("tick then untick gives back the same document, byte for byte", () => {
    const q = quote();
    expect(JSON.stringify(withHideSellerSignature(withHideSellerSignature(q, true), false))).toBe(JSON.stringify(q));
  });

  it("gives the SAME object back when nothing changes", () => {
    const on = quote({ hideSellerSignature: true });
    expect(withHideSellerSignature(on, true)).toBe(on);
    const off = quote();
    expect(withHideSellerSignature(off, false)).toBe(off);
  });
});

describe("withApprover — ผู้อนุมัติ as picked", () => {
  it("writes the id, the name and the picture", () => {
    const next = withApprover(quote(), people[1]);
    expect(next.approverId).toBe("s2");
    expect(next.approverName).toBe("คุณสมศรี อนุมัติ");
    expect(next.approverSignatureUrl).toBe(SIG_B);
  });

  it("a person with no picture: id and name only — no signature key at all", () => {
    const next = withApprover(quote(), people[2]);
    expect(next.approverId).toBe("s3");
    expect(next.approverName).toBe("คุณมานะ ไม่มีลายเซ็น");
    expect("approverSignatureUrl" in next).toBe(false);
  });

  it("changing to a person with no picture drops the earlier person's picture", () => {
    const next = withApprover(quote({ approverId: "s2", approverName: "คุณสมศรี อนุมัติ", approverSignatureUrl: SIG_B }), people[2]);
    expect("approverSignatureUrl" in next).toBe(false);
    expect(next.approverId).toBe("s3");
  });

  it("a picture that is not a signature address is never stored", () => {
    const next = withApprover(quote(), { id: "x", name: "คุณเอ็กซ์", signatureUrl: "https://example.com/a.png" });
    expect(next.approverId).toBe("x");
    expect("approverSignatureUrl" in next).toBe(false);
  });

  it("null (ไม่ใส่ลายเซ็น (เซ็นมือ)) removes ALL THREE keys", () => {
    const next = withApprover(quote({ approverId: "s2", approverName: "คุณสมศรี อนุมัติ", approverSignatureUrl: SIG_B }), null);
    expect(signatureKeys(next)).toEqual([]);
    expect(JSON.stringify(next)).not.toContain("approver");
  });

  it("gives the SAME object back when nothing changes", () => {
    const picked = quote({ approverId: "s2", approverName: "คุณสมศรี อนุมัติ", approverSignatureUrl: SIG_B });
    expect(withApprover(picked, people[1])).toBe(picked);
    const none = quote();
    expect(withApprover(none, null)).toBe(none);
  });

  it("does not change the document it was given", () => {
    const q = quote({ approverId: "s2", approverName: "คุณสมศรี อนุมัติ", approverSignatureUrl: SIG_B });
    const before = JSON.stringify(q);
    withApprover(q, null);
    withApprover(q, people[2]);
    expect(JSON.stringify(q)).toBe(before);
  });
});

describe("withDefaultSignatures — what a NEW quotation is given by the page", () => {
  it("the remembered seller's picture is snapshotted when it is not set yet", () => {
    const next = withDefaultSignatures(quote({ sellerId: "s1" }), people, null);
    expect(next.sellerSignatureUrl).toBe(SIG_A);
  });

  it("…but never over a snapshot that is already there (a stored one is what the quotation was saved with)", () => {
    const q = quote({ sellerId: "s1", sellerSignatureUrl: SIG_B });
    expect(withDefaultSignatures(q, people, null)).toBe(q);
  });

  it("…not for a seller who was only typed (no id), and not for one the list no longer has", () => {
    const typed = quote();
    expect(withDefaultSignatures(typed, people, null)).toBe(typed);
    const gone = quote({ sellerId: "deleted" });
    expect(withDefaultSignatures(gone, people, null)).toBe(gone);
  });

  it("…and a seller with no picture leaves the key absent", () => {
    const next = withDefaultSignatures(quote({ sellerId: "s3" }), people, null);
    expect("sellerSignatureUrl" in next).toBe(false);
  });

  it("the default approver is written (id, name, picture) when no approver key is there", () => {
    const next = withDefaultSignatures(quote(), people, "s2");
    expect(next.approverId).toBe("s2");
    expect(next.approverName).toBe("คุณสมศรี อนุมัติ");
    expect(next.approverSignatureUrl).toBe(SIG_B);
  });

  it("a default approver with no picture: id and name only", () => {
    const next = withDefaultSignatures(quote(), people, "s3");
    expect(next.approverId).toBe("s3");
    expect("approverSignatureUrl" in next).toBe(false);
  });

  it.each([
    ["an id", { approverId: "s1" }],
    ["a name", { approverName: "คนอื่น" }],
    ["a picture", { approverSignatureUrl: SIG_A }],
  ] as const)("is not written when the document already has %s of an approver", (_what, extra) => {
    const q = quote(extra);
    expect(withDefaultSignatures(q, people, "s2")).toBe(q);
  });

  it("no default, or a default the list does not have (deleted since): no approver, silently", () => {
    const q = quote();
    expect(withDefaultSignatures(q, people, null)).toBe(q);
    expect(withDefaultSignatures(q, people, "deleted")).toBe(q);
    expect(withDefaultSignatures(q, [], "s2")).toBe(q);
  });

  it("does both at once, and leaves everything else of the document alone", () => {
    const q = quote({ sellerId: "s1" });
    const next = withDefaultSignatures(q, people, "s2");
    expect(next.sellerSignatureUrl).toBe(SIG_A);
    expect(next.approverId).toBe("s2");
    expect({ ...next, sellerSignatureUrl: undefined, approverId: undefined, approverName: undefined, approverSignatureUrl: undefined }).toEqual({
      ...q,
      sellerSignatureUrl: undefined,
      approverId: undefined,
      approverName: undefined,
      approverSignatureUrl: undefined,
    });
  });

  it("does not change the document it was given", () => {
    const q = quote({ sellerId: "s1" });
    const before = JSON.stringify(q);
    withDefaultSignatures(q, people, "s2");
    expect(JSON.stringify(q)).toBe(before);
  });
});
