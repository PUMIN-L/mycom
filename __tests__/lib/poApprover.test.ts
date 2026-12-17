/**
 * app/purchase-order/poApprover.ts — what the purchase order's ผู้อนุมัติ picker does to the document (step D.2) and the rows it offers.
 * The same rule as the quotation's `withApprover` (lib/quotationSignatures.test.ts), for the PO's three keys: a key is written only when it
 * holds something and REMOVED otherwise — never `undefined` / `null` / "" left behind — and the very SAME object comes back when nothing
 * changes, so "unsaved" always means the admin's own edit. A PO is one JSON blob: one saved before these keys existed has none of them.
 */
import { describe, it, expect } from "vitest";
import { poApproverOptions, withDefaultPoApprover, withPoApprover } from "@/app/purchase-order/poApprover";
import type { PoState } from "@/app/purchase-order/poTypes";

const SIG_A = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/aaa111.png";
const SIG_B = "https://res.cloudinary.com/demo/image/upload/v2/samples/mycom/signatures/bbb222.png";

const po = (over: Partial<PoState> = {}): PoState => ({
  id: "po1",
  docNo: "PO071226-22",
  docDate: "2026-12-07",
  deliveryDate: "",
  issuedBy: "คุณวิชัย ยอดขาย",
  companyTaxId: "",
  supplierCompany: "บริษัท ซัพพลาย จำกัด",
  supplierContact: "",
  supplierPhone: "",
  supplierAddress: "",
  supplierTaxId: "",
  items: [],
  discount: 0,
  discountType: "amount",
  vatEnabled: true,
  paymentTerms: "",
  deliveryTerms: "",
  note: "",
  ...over,
});

const people = [
  { id: "s1", name: "คุณวิชัย ยอดขาย", signatureUrl: SIG_A },
  { id: "s2", name: "คุณสมศรี อนุมัติ", signatureUrl: SIG_B },
  { id: "s3", name: "คุณมานะ ไม่มีลายเซ็น", signatureUrl: null },
];

/** The keys of the document that the approver owns. */
const approverKeys = (p: PoState) => Object.keys(p).filter((k) => /approver/i.test(k));

describe("withPoApprover — the person picked as ผู้อนุมัติ", () => {
  it("writes the person's id, name and signature picture", () => {
    const next = withPoApprover(po(), people[0]);
    expect(next.approverId).toBe("s1");
    expect(next.approverName).toBe("คุณวิชัย ยอดขาย");
    expect(next.approverSignatureUrl).toBe(SIG_A);
  });

  it("a person with NO picture leaves the picture key out — the paper still prints their name", () => {
    const next = withPoApprover(po(), people[2]);
    expect(next.approverId).toBe("s3");
    expect(next.approverName).toBe("คุณมานะ ไม่มีลายเซ็น");
    expect(approverKeys(next).sort()).toEqual(["approverId", "approverName"]);
    expect("approverSignatureUrl" in next).toBe(false);
  });

  it.each([
    ["undefined", undefined],
    ["an empty string", ""],
    ["another host", "https://example.com/samples/mycom/signatures/a.png"],
    ["another folder of ours", "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/a.png"],
    ["a query string", `${SIG_A}?x=1`],
    ["a number", 42],
  ])("a picture that is %s is no signature address, so it is not stored", (_name, signatureUrl) => {
    const next = withPoApprover(po(), { id: "s9", name: "คุณใคร", signatureUrl });
    expect(approverKeys(next).sort()).toEqual(["approverId", "approverName"]);
  });

  it("null (ไม่ใส่ลายเซ็น, เซ็นมือ) removes ALL THREE keys — none left as undefined, null or empty", () => {
    const signed = withPoApprover(po(), people[0]);
    const next = withPoApprover(signed, null);
    expect(approverKeys(next)).toEqual([]);
    expect("approverId" in next).toBe(false);
    expect("approverName" in next).toBe(false);
    expect("approverSignatureUrl" in next).toBe(false);
    // And what the server would be sent holds no trace of them either.
    expect(JSON.stringify(next)).not.toMatch(/approver/);
  });

  it("changing to another person replaces all three — the old picture does not stay behind a person with none", () => {
    const first = withPoApprover(po(), people[1]);
    expect(first.approverSignatureUrl).toBe(SIG_B);
    const second = withPoApprover(first, people[2]);
    expect(second.approverId).toBe("s3");
    expect(second.approverName).toBe("คุณมานะ ไม่มีลายเซ็น");
    expect("approverSignatureUrl" in second).toBe(false);
    const third = withPoApprover(second, people[0]);
    expect(third.approverId).toBe("s1");
    expect(third.approverSignatureUrl).toBe(SIG_A);
  });

  it("hands back the very SAME object when nothing changes", () => {
    const bare = po();
    expect(withPoApprover(bare, null)).toBe(bare);

    const signed = withPoApprover(bare, people[0]);
    expect(withPoApprover(signed, people[0])).toBe(signed);

    const noPicture = withPoApprover(bare, people[2]);
    expect(withPoApprover(noPicture, people[2])).toBe(noPicture);
  });

  it("never changes the object it is given, and never touches another key of the PO", () => {
    const original = po({ supplierEmail: "somjai@supply.co.th", note: "ส่งตอนเช้า" });
    const before = JSON.stringify(original);
    const next = withPoApprover(original, people[0]);
    expect(JSON.stringify(original)).toBe(before);
    expect(next).not.toBe(original);
    expect(next.supplierEmail).toBe("somjai@supply.co.th");
    expect(next.note).toBe("ส่งตอนเช้า");
    expect(next.id).toBe("po1");
    expect(withPoApprover(next, null)).toEqual(original);
  });

  it("a PO saved before the keys existed has none, and picking nobody changes nothing at all", () => {
    const old = po();
    expect(approverKeys(old)).toEqual([]);
    expect(withPoApprover(old, null)).toBe(old);
  });
});

describe("poApproverOptions — the rows of the ผู้อนุมัติ picker", () => {
  it("the first row is always ไม่ใส่ลายเซ็น (เซ็นมือ), with the empty value", () => {
    const options = poApproverOptions(people, po());
    expect(options[0]).toEqual({ value: "", label: "ไม่ใส่ลายเซ็น (เซ็นมือ)" });
    expect(poApproverOptions([], po())).toEqual([{ value: "", label: "ไม่ใส่ลายเซ็น (เซ็นมือ)" }]);
  });

  it("then every salesperson, ก to ฮ — the label is the name, the value the id", () => {
    const shuffled = [people[1], people[2], people[0]];
    const options = poApproverOptions(shuffled, po());
    // ม < ว < ส in the Thai alphabet, whatever order the list came in.
    expect(options.map((o) => o.value)).toEqual(["", "s3", "s1", "s2"]);
    expect(options.slice(1).map((o) => o.label)).toEqual(["คุณมานะ ไม่มีลายเซ็น", "คุณวิชัย ยอดขาย", "คุณสมศรี อนุมัติ"]);
  });

  it("says whether each person has a picture to print", () => {
    const options = poApproverOptions(people, po());
    const byValue = (v: string) => options.find((o) => o.value === v)!;
    // The same words as the quotation's picker (/quotation, "ผู้อนุมัติ").
    expect(byValue("s1").subLabel).toBe("มีรูปลายเซ็น");
    expect(byValue("s2").subLabel).toBe("มีรูปลายเซ็น");
    expect(byValue("s3").subLabel).toBe("ยังไม่มีรูปลายเซ็น — จะเว้นเส้นให้เซ็นมือ");
  });

  it("a stored approver who is no longer in the list is one more row, by the name the PO was saved with — never shown as blank", () => {
    const stored = po({ approverId: "gone", approverName: "คุณอดีต ลาออก", approverSignatureUrl: SIG_A });
    const options = poApproverOptions(people, stored);
    expect(options).toHaveLength(people.length + 2);
    const extra = options.find((o) => o.value === "gone")!;
    expect(extra.label).toBe("คุณอดีต ลาออก");
    expect(extra.subLabel).toBe("ไม่อยู่ในรายชื่อพนักงานขายแล้ว");
    // The "เซ็นมือ" row is still first.
    expect(options[0].value).toBe("");
  });

  it("…with no stored name, the row falls back to the id", () => {
    const options = poApproverOptions(people, po({ approverId: "gone" }));
    expect(options.find((o) => o.value === "gone")!.label).toBe("gone");
  });

  it("a stored approver who IS in the list adds no extra row", () => {
    const stored = withPoApprover(po(), people[1]);
    const options = poApproverOptions(people, stored);
    expect(options).toHaveLength(people.length + 1);
    expect(options.filter((o) => o.value === "s2")).toHaveLength(1);
  });

  it("a PO with no approver adds no extra row either", () => {
    expect(poApproverOptions(people, po())).toHaveLength(people.length + 1);
  });

  it("does not reorder or change the list it is given", () => {
    const list = [people[1], people[2], people[0]];
    const before = JSON.stringify(list);
    poApproverOptions(list, po());
    expect(JSON.stringify(list)).toBe(before);
  });
});

describe("withDefaultPoApprover — what a NEW purchase order is given by the page", () => {
  it("the default approver is written (id, name, picture) when the PO has no approver key at all", () => {
    const next = withDefaultPoApprover(po(), people, "s2");
    expect(next.approverId).toBe("s2");
    expect(next.approverName).toBe("คุณสมศรี อนุมัติ");
    expect(next.approverSignatureUrl).toBe(SIG_B);
  });

  it("it is the very same as picking the person (withPoApprover) — and the rest of the PO is left alone", () => {
    const base = po({ supplierCompany: "บริษัท ก จำกัด", note: "x" });
    const next = withDefaultPoApprover(base, people, "s1");
    expect(next).toEqual(withPoApprover(base, people[0]));
    expect({ ...next, approverId: undefined, approverName: undefined, approverSignatureUrl: undefined }).toEqual({
      ...base,
      approverId: undefined,
      approverName: undefined,
      approverSignatureUrl: undefined,
    });
  });

  it("a default approver with no picture: id and name only", () => {
    const next = withDefaultPoApprover(po(), people, "s3");
    expect(next.approverId).toBe("s3");
    expect(next.approverName).toBe("คุณมานะ ไม่มีลายเซ็น");
    expect("approverSignatureUrl" in next).toBe(false);
  });

  it.each([
    ["an id", { approverId: "s1" }],
    ["a name", { approverName: "คนอื่น" }],
    ["a picture", { approverSignatureUrl: SIG_A }],
  ] as const)("is NOT written over a PO that already has %s of an approver — the same object comes back", (_what, extra) => {
    const p = po(extra);
    expect(withDefaultPoApprover(p, people, "s2")).toBe(p);
  });

  it("no default (null, undefined or an empty text): the same object back", () => {
    const p = po();
    expect(withDefaultPoApprover(p, people, null)).toBe(p);
    expect(withDefaultPoApprover(p, people, undefined)).toBe(p);
    expect(withDefaultPoApprover(p, people, "")).toBe(p);
  });

  it("a default the list does not have (deleted since), or an empty list: no approver, silently — the same object back", () => {
    const p = po();
    expect(withDefaultPoApprover(p, people, "deleted")).toBe(p);
    expect(withDefaultPoApprover(p, [], "s2")).toBe(p);
  });

  it("does not change the PO it was given", () => {
    const p = po();
    const before = JSON.stringify(p);
    withDefaultPoApprover(p, people, "s2");
    expect(JSON.stringify(p)).toBe(before);
    expect(approverKeys(p)).toEqual([]);
  });
});
