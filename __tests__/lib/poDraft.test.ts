/**
 * The purchase order's unsaved work (step P.5, app/purchase-order/poDraft.ts) — pure rules:
 *   • the drafts' own bucket in the browser's storage and the key of one document's draft ("new", "supersede:<id>", the signed-in user in front);
 *   • what "unsaved" compares (`poFingerprint`: everything but the id) and what the leave guard fingerprints (`poGuardData`);
 *   • which stored drafts the page can open (`isUsablePoDraftState`) and how the offer says when one was kept (`poDraftTimeLabel`).
 * The storage functions themselves are guarded in lib/quoteDraft.test.ts (they take an optional bucket).
 */
import { describe, it, expect } from "vitest";
import { DRAFTS_STORAGE_KEY } from "@/app/quotation/quoteDraft";
import {
  PO_DRAFTS_STORAGE_KEY,
  isUsablePoDraftState,
  poDraftKey,
  poDraftTimeLabel,
  poFingerprint,
  poGuardData,
} from "@/app/purchase-order/poDraft";
import type { PoState } from "@/app/purchase-order/poTypes";

const po = (extra: Partial<PoState> = {}): PoState => ({
  id: "po-1",
  docNo: "PO171226-22",
  docDate: "2026-12-17",
  deliveryDate: "",
  issuedBy: "",
  companyTaxId: "",
  supplierCompany: "บริษัท ก จำกัด",
  supplierContact: "",
  supplierPhone: "",
  supplierAddress: "",
  supplierTaxId: "",
  items: [{ id: "i1", name: "น็อต", description: "", qty: 1, unit: "ชิ้น", unitPrice: 5 }],
  discount: 0,
  discountType: "amount",
  vatEnabled: true,
  paymentTerms: "",
  deliveryTerms: "",
  note: "",
  ...extra,
});

describe("PO_DRAFTS_STORAGE_KEY", () => {
  it("is the purchase order's own key — not the quotation's", () => {
    expect(PO_DRAFTS_STORAGE_KEY).toBe("purchase-order-drafts-v1");
    expect(PO_DRAFTS_STORAGE_KEY).not.toBe(DRAFTS_STORAGE_KEY);
  });
});

describe("poDraftKey", () => {
  it("names each document apart: a new PO, and the replacement of PO X", () => {
    expect(poDraftKey({ kind: "new" })).toBe("new");
    expect(poDraftKey({ kind: "supersede", id: "po-9" })).toBe("supersede:po-9");
  });

  it("puts the signed-in user in front, so two admins never share a draft", () => {
    expect(poDraftKey({ kind: "new" }, "u1")).toBe("u1/new");
    expect(poDraftKey({ kind: "supersede", id: "po-9" }, "u2")).toBe("u2/supersede:po-9");
    expect(poDraftKey({ kind: "new" }, "u1")).not.toBe(poDraftKey({ kind: "new" }, "u2"));
  });

  it("two replacements of different POs are two drafts", () => {
    expect(poDraftKey({ kind: "supersede", id: "a" }, "u1")).not.toBe(poDraftKey({ kind: "supersede", id: "b" }, "u1"));
  });
});

describe("poFingerprint", () => {
  it("is the same for the same content under another id (the id is a key for the stored record, not something the admin edits)", () => {
    expect(poFingerprint(po({ id: "a" }))).toBe(poFingerprint(po({ id: "b" })));
  });

  it("changes with anything the admin can edit", () => {
    const base = poFingerprint(po());
    expect(poFingerprint(po({ docNo: "PO171226-23" }))).not.toBe(base);
    expect(poFingerprint(po({ note: "x" }))).not.toBe(base);
    expect(poFingerprint(po({ supplierEmail: "a@b.co" }))).not.toBe(base);
    expect(poFingerprint(po({ items: [{ id: "i1", name: "น็อต", description: "", qty: 1, unit: "ชิ้น", unitPrice: 6 }] }))).not.toBe(base);
  });
});

describe("poGuardData", () => {
  it("is the PO without its id while editing — so a new id alone is not an edit", () => {
    const data = poGuardData(po({ id: "a" }), false);
    expect(JSON.stringify(data)).toBe(JSON.stringify(poGuardData(po({ id: "b" }), false)));
    expect(JSON.stringify(data)).not.toContain("po-1");
    expect(JSON.stringify(data)).toContain("บริษัท ก จำกัด");
  });

  it("is one fixed mark for a PO that is only looked at — whatever it says, it can never be dirty", () => {
    expect(JSON.stringify(poGuardData(po({ note: "a" }), true))).toBe(JSON.stringify(poGuardData(po({ note: "b" }), true)));
    expect(JSON.stringify(poGuardData(po(), true))).not.toBe(JSON.stringify(poGuardData(po(), false)));
  });
});

describe("isUsablePoDraftState", () => {
  it("accepts what the page itself keeps", () => {
    expect(isUsablePoDraftState(po())).toBe(true);
    expect(isUsablePoDraftState(po({ items: [] }))).toBe(true);
  });

  it("accepts a draft that lacks keys added later (a PO is one JSON blob)", () => {
    const { supplierEmail, approvedDate, approverId, ...rest } = po({ supplierEmail: "a@b.co", approvedDate: "2026-12-17", approverId: "p1" });
    void supplierEmail; void approvedDate; void approverId;
    expect(isUsablePoDraftState(rest)).toBe(true);
  });

  it("rejects anything that is not a PO-shaped object — it would crash the form on กู้คืน", () => {
    expect(isUsablePoDraftState(null)).toBe(false);
    expect(isUsablePoDraftState(undefined)).toBe(false);
    expect(isUsablePoDraftState("x")).toBe(false);
    expect(isUsablePoDraftState(5)).toBe(false);
    expect(isUsablePoDraftState([])).toBe(false);
    expect(isUsablePoDraftState({})).toBe(false);
    expect(isUsablePoDraftState({ ...po(), items: "nope" })).toBe(false);
    expect(isUsablePoDraftState({ ...po(), items: [null] })).toBe(false);
    expect(isUsablePoDraftState({ ...po(), items: [{ name: "no id" }] })).toBe(false);
    expect(isUsablePoDraftState({ ...po(), items: [{ id: "i1", name: 5, qty: 1, unitPrice: 0 }] })).toBe(false);
    expect(isUsablePoDraftState({ ...po(), items: [{ id: "i1", name: "x", qty: "1", unitPrice: 0 }] })).toBe(false);
    expect(isUsablePoDraftState({ ...po(), docNo: 5 })).toBe(false);
    expect(isUsablePoDraftState({ ...po(), supplierCompany: null })).toBe(false);
    expect(isUsablePoDraftState({ ...po(), discount: "10" })).toBe(false);
    expect(isUsablePoDraftState({ ...po(), discountType: "other" })).toBe(false);
    expect(isUsablePoDraftState({ ...po(), vatEnabled: "yes" })).toBe(false);
  });
});

describe("poDraftTimeLabel", () => {
  it("says when a draft was kept, in Thai with the Christian year, in Bangkok time", () => {
    // 03:32 UTC is 10:32 in Bangkok, whatever timezone the machine is set to.
    expect(poDraftTimeLabel("2026-12-17T03:32:00.000Z")).toBe("17 ธ.ค. 2026 10:32");
    expect(poDraftTimeLabel("2026-09-05T20:25:00Z")).toBe("06 ก.ย. 2026 03:25");
    expect(poDraftTimeLabel("2026-12-17T03:32:00.000Z")).not.toContain("2569");
  });

  it("is a dash for a time that cannot be read", () => {
    expect(poDraftTimeLabel("when?")).toBe("-");
    expect(poDraftTimeLabel("")).toBe("-");
  });
});
