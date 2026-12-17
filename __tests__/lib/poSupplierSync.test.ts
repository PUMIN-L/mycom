// @vitest-environment node
/**
 * poSupplierSync — step P.3: what saving a purchase order does to the supplier list (the pure plan). The owner (2026-12-17): "ถ้าเป็นข้อมูลใหม่
 * ให้เซฟข้อมูลใหม่ของรายชื่อผู้ขายไปด้วย สามารถเพิ่มผู้ขายได้ในหน้านี้ไม่ต้องไปเพิ่มที่หน้ารายชื่อผู้ขาย".
 *   • a supplier typed on the PO that the list does not have → `create`;
 *   • a supplier that IS in the list (picked, or the same name typed) → `linked`, with what the PO says differently (`changes`, `patch`);
 *   • a blank supplier name → `none`.
 * The page's wiring (the note, the checkbox, the requests) is guarded in pages/purchaseOrderSupplierSync.test.tsx.
 */
import { describe, it, expect } from "vitest";
import { supplierPlan, type SupplierPlan } from "@/app/purchase-order/poSupplierSync";
import type { Supplier } from "@/app/lib/types";

const sup = (id: string, patch: Partial<Supplier> = {}): Supplier => ({
  id,
  companyName: "บริษัท เอ จำกัด",
  contactName: "",
  phone: "",
  note: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...patch,
});

/** The PO's supplier boxes — a PO with the supplier's name and nothing else filled unless a test says so. */
const po = (patch: Record<string, unknown> = {}) => ({
  supplierCompany: "บริษัท เอ จำกัด",
  supplierContact: "",
  supplierPhone: "",
  supplierAddress: "",
  supplierTaxId: "",
  ...patch,
});

/** The plan, narrowed to `linked` (the test fails when it is anything else). */
function linked(plan: SupplierPlan) {
  if (plan.kind !== "linked") throw new Error(`expected a linked plan, got ${plan.kind}`);
  return plan;
}

describe("supplierPlan — no supplier name", () => {
  it("is `none` for a blank name — empty, spaces only, missing or not a text", () => {
    const list = [sup("s1")];
    expect(supplierPlan(po({ supplierCompany: "" }), list)).toEqual({ kind: "none" });
    expect(supplierPlan(po({ supplierCompany: "  \n " }), list)).toEqual({ kind: "none" });
    expect(supplierPlan({}, list)).toEqual({ kind: "none" });
    expect(supplierPlan(po({ supplierCompany: 42 }), list)).toEqual({ kind: "none" });
    expect(supplierPlan(po({ supplierCompany: null }), list)).toEqual({ kind: "none" });
  });
});

describe("supplierPlan — a supplier the list does not have is created", () => {
  it("carries all six details, trimmed; a box that was never filled is an empty text", () => {
    const plan = supplierPlan(
      po({
        supplierCompany: "  บริษัท ใหม่ จำกัด ",
        supplierContact: " สมใจ ",
        supplierPhone: " 081-234-5678 ",
        supplierEmail: " somjai@new.co.th ",
        supplierAddress: " 1 ถนนทดสอบ\nกรุงเทพฯ \n",
        supplierTaxId: " 0105500000000 ",
      }),
      [sup("s1")]
    );
    expect(plan).toEqual({
      kind: "create",
      data: {
        companyName: "บริษัท ใหม่ จำกัด",
        contactName: "สมใจ",
        phone: "081-234-5678",
        email: "somjai@new.co.th",
        address: "1 ถนนทดสอบ\nกรุงเทพฯ",
        taxId: "0105500000000",
      },
    });

    expect(supplierPlan({ supplierCompany: "ใหม่" }, [])).toEqual({
      kind: "create",
      data: { companyName: "ใหม่", contactName: "", phone: "", email: "", address: "", taxId: "" },
    });
  });

  it("is a create for an empty list, and for names that only look alike", () => {
    expect(supplierPlan(po(), []).kind).toBe("create");
    expect(supplierPlan(po({ supplierCompany: "บริษัท เอ จำกัด (สาขา 2)" }), [sup("s1")]).kind).toBe("create");
  });
});

describe("supplierPlan — which supplier a PO is linked to", () => {
  it("links the picked supplier by its id (the name still equal)", () => {
    const list = [sup("s1", { companyName: "บริษัท ก จำกัด" }), sup("s2")];
    const plan = linked(supplierPlan(po({ supplierId: "s2" }), list));
    expect(plan.supplierId).toBe("s2");
  });

  it("goes by the id when two suppliers share a name — the picked one, not the first", () => {
    const list = [sup("head"), sup("branch")]; // the same name, as a head office and a branch can
    expect(linked(supplierPlan(po({ supplierId: "branch" }), list)).supplierId).toBe("branch");
    expect(linked(supplierPlan(po({ supplierId: "head" }), list)).supplierId).toBe("head");
  });

  it("links by NAME when the PO has no id — however the case, spacing or Co., Ltd. punctuation was typed", () => {
    const list = [sup("s1", { companyName: "บริษัท ก จำกัด" }), sup("imada", { companyName: "IMADA Co., Ltd." })];
    expect(linked(supplierPlan(po({ supplierCompany: "imada  co ltd" }), list)).supplierId).toBe("imada");
    expect(linked(supplierPlan(po({ supplierCompany: " บริษัท  ก  จำกัด " }), list)).supplierId).toBe("s1");
    expect(linked(supplierPlan(po({ supplierCompany: "IMADA CO., LTD" }), list)).supplierId).toBe("imada");
  });

  it("a name with several matches links the first", () => {
    const list = [sup("first"), sup("second")];
    expect(linked(supplierPlan(po(), list)).supplierId).toBe("first");
  });

  it("a STALE id (the supplier was deleted) is found by name — or created when the name is not there either", () => {
    const list = [sup("s1", { companyName: "บริษัท ก จำกัด" })];
    expect(linked(supplierPlan(po({ supplierId: "gone", supplierCompany: "บริษัท ก จำกัด" }), list)).supplierId).toBe("s1");
    const plan = supplierPlan(po({ supplierId: "gone", supplierCompany: "บริษัท ที่ถูกลบ จำกัด" }), list);
    expect(plan.kind).toBe("create");
  });

  it("a picked supplier whose name was typed over with ANOTHER company's: that other company, never the picked one", () => {
    const list = [sup("s1", { companyName: "บริษัท ก จำกัด" }), sup("s2", { companyName: "บริษัท ข จำกัด" })];
    // Picked s1, then the name typed over with s2's → s2.
    expect(linked(supplierPlan(po({ supplierId: "s1", supplierCompany: "บริษัท ข จำกัด" }), list)).supplierId).toBe("s2");
    // Typed over with a company the list does not have → a new supplier; s1 is neither renamed nor linked.
    const plan = supplierPlan(po({ supplierId: "s1", supplierCompany: "บริษัท ค จำกัด", supplierPhone: "02" }), list);
    expect(plan).toEqual({
      kind: "create",
      data: { companyName: "บริษัท ค จำกัด", contactName: "", phone: "02", email: "", address: "", taxId: "" },
    });
  });

  it("a name made only of punctuation matches only an identical one — it normalizes to nothing, which equals every other such name", () => {
    const list = [sup("dot", { companyName: "." }), sup("dash", { companyName: "-" })];
    expect(linked(supplierPlan(po({ supplierCompany: "-" }), list)).supplierId).toBe("dash");
    expect(linked(supplierPlan(po({ supplierCompany: " . " }), list)).supplierId).toBe("dot");
    expect(supplierPlan(po({ supplierCompany: "--" }), list).kind).toBe("create");
  });
});

describe("supplierPlan — what the PO says differently from the supplier", () => {
  const full = sup("s1", {
    contactName: "สมชาย",
    phone: "02-111-1111",
    email: "old@a.co.th",
    address: "ที่อยู่เก่า",
    taxId: "0105500000000",
  });

  it("is no change at all when the PO repeats the supplier", () => {
    const plan = linked(
      supplierPlan(
        po({ supplierId: "s1", supplierContact: "สมชาย", supplierPhone: "02-111-1111", supplierEmail: "old@a.co.th", supplierAddress: "ที่อยู่เก่า", supplierTaxId: "0105500000000" }),
        [full]
      )
    );
    expect(plan.changes).toEqual([]);
    expect(plan.patch).toEqual({ companyName: "บริษัท เอ จำกัด" });
  });

  it("lists each change in the order contact, phone, e-mail, address, tax id — with its Thai label, what the supplier has and what the PO says", () => {
    const plan = linked(
      supplierPlan(
        po({
          supplierId: "s1",
          supplierTaxId: "0105511111111",
          supplierAddress: "ที่อยู่ใหม่",
          supplierEmail: "new@a.co.th",
          supplierPhone: "02-222-2222",
          supplierContact: "สมหญิง",
        }),
        [full]
      )
    );
    expect(plan.changes).toEqual([
      { field: "contactName", label: "ผู้ติดต่อ", from: "สมชาย", to: "สมหญิง" },
      { field: "phone", label: "เบอร์โทร", from: "02-111-1111", to: "02-222-2222" },
      { field: "email", label: "อีเมล", from: "old@a.co.th", to: "new@a.co.th" },
      { field: "address", label: "ที่อยู่", from: "ที่อยู่เก่า", to: "ที่อยู่ใหม่" },
      { field: "taxId", label: "เลขผู้เสียภาษี", from: "0105500000000", to: "0105511111111" },
    ]);
  });

  it("a field the supplier never had is a change from an empty text (an old supplier has no address, tax id or e-mail at all)", () => {
    const old = sup("s1"); // no address / taxId / email keys, contact and phone empty
    const plan = linked(
      supplierPlan(
        po({ supplierId: "s1", supplierContact: "สมชาย", supplierAddress: "1 ถนน", supplierEmail: "a@b.co" }),
        [old]
      )
    );
    expect(plan.changes.map((c) => [c.field, c.from, c.to])).toEqual([
      ["contactName", "", "สมชาย"],
      ["email", "", "a@b.co"],
      ["address", "", "1 ถนน"],
    ]);
  });

  it("a BLANK PO value never erases what the supplier has — empty, spaces only or a box never filled", () => {
    const plan = linked(
      supplierPlan(
        { supplierId: "s1", supplierCompany: "บริษัท เอ จำกัด", supplierContact: "", supplierPhone: "   ", supplierAddress: "\n", supplierTaxId: "" },
        [full]
      )
    );
    expect(plan.changes).toEqual([]);
    expect(plan.patch).toEqual({ companyName: "บริษัท เอ จำกัด" });
  });

  it("values are compared trimmed, and the change shows both trimmed", () => {
    const spaced = sup("s1", { phone: " 02-111-1111 ", address: "ที่อยู่  " });
    const same = linked(supplierPlan(po({ supplierId: "s1", supplierPhone: "02-111-1111", supplierAddress: " ที่อยู่" }), [spaced]));
    expect(same.changes).toEqual([]);
    const diff = linked(supplierPlan(po({ supplierId: "s1", supplierPhone: "  02-999  " }), [spaced]));
    expect(diff.changes).toEqual([{ field: "phone", label: "เบอร์โทร", from: "02-111-1111", to: "02-999" }]);
  });

  it("compares the tax id by its DIGITS — dashes and spaces are not a change — and shows what was typed", () => {
    const list = [sup("s1", { taxId: "0105556123456" })];
    expect(linked(supplierPlan(po({ supplierId: "s1", supplierTaxId: "0-1055-56123-45-6" }), list)).changes).toEqual([]);
    expect(linked(supplierPlan(po({ supplierId: "s1", supplierTaxId: "0 1055 56123 456" }), list)).changes).toEqual([]);
    const other = linked(supplierPlan(po({ supplierId: "s1", supplierTaxId: "0-1055-56999-99-9" }), list));
    expect(other.changes).toEqual([{ field: "taxId", label: "เลขผู้เสียภาษี", from: "0105556123456", to: "0-1055-56999-99-9" }]);
    // The supplier's stored one may be the dashed one.
    const dashed = [sup("s1", { taxId: "0-1055-56123-45-6" })];
    expect(linked(supplierPlan(po({ supplierId: "s1", supplierTaxId: "0105556123456" }), dashed)).changes).toEqual([]);
  });

  it("a tax id with no digits at all (\"-\" means none) is never a change — it must not overwrite a real number", () => {
    const list = [sup("s1", { taxId: "0105556123456" }), sup("s2")];
    expect(linked(supplierPlan(po({ supplierId: "s1", supplierTaxId: "-" }), list)).changes).toEqual([]);
    expect(linked(supplierPlan(po({ supplierCompany: "บริษัท เอ จำกัด", supplierId: "s2", supplierTaxId: "-" }), [list[1]])).changes).toEqual([]);
  });

  it("a name that differs only in case, spacing or punctuation is NO change — a supplier is never renamed for that", () => {
    const list = [sup("imada", { companyName: "IMADA Co., Ltd.", phone: "02" })];
    const plan = linked(supplierPlan(po({ supplierCompany: "imada  CO LTD", supplierPhone: "03" }), list));
    expect(plan.changes.map((c) => c.field)).toEqual(["phone"]);
    // The patch names the supplier as the LIST has it, not as it was typed on the PO.
    expect(plan.patch).toEqual({ companyName: "IMADA Co., Ltd.", phone: "03" });
  });
});

describe("supplierPlan — the patch", () => {
  it("holds exactly the changed fields and the supplier's current name (the PUT route requires it) — the values as typed, trimmed", () => {
    const list = [sup("s1", { companyName: "บริษัท เอ จำกัด", contactName: "สมชาย", phone: "02", address: "เก่า", taxId: "0105500000000" })];
    const plan = linked(
      supplierPlan(
        po({ supplierId: "s1", supplierContact: "สมชาย", supplierPhone: " 03 ", supplierAddress: "ใหม่ ", supplierEmail: "a@b.co", supplierTaxId: "0-1055-00000-00-0" }),
        list
      )
    );
    expect(plan.patch).toEqual({ companyName: "บริษัท เอ จำกัด", phone: "03", address: "ใหม่", email: "a@b.co" });
    expect(Object.keys(plan.patch)).not.toContain("contactName"); // unchanged: not sent
    expect(Object.keys(plan.patch)).not.toContain("taxId"); // the same digits: not sent
  });

  it("the patch's companyName is the supplier's own name, trimmed: stray spaces stored with a supplier stay out of the PUT", () => {
    const list = [sup("s1", { companyName: "  บริษัท เอ จำกัด " })];
    const plan = linked(supplierPlan(po({ supplierId: "s1" }), list));
    expect(plan.patch.companyName).toBe("บริษัท เอ จำกัด");
  });
});

describe("supplierPlan — odd JSON never throws", () => {
  it("a PO that is not an object", () => {
    for (const bad of [null, undefined, 0, "text", [], true]) {
      expect(() => supplierPlan(bad as never, [sup("s1")])).not.toThrow();
      expect(supplierPlan(bad as never, [sup("s1")])).toEqual({ kind: "none" });
    }
  });

  it("a list that is not a list, or holds things that are not suppliers", () => {
    for (const bad of [null, undefined, "x", 3, {}]) {
      expect(supplierPlan(po({ supplierCompany: "ใหม่" }), bad as never).kind).toBe("create");
    }
    const mixed = [null, undefined, 7, "s", [], {}, { id: 5, companyName: 9 }, sup("good")] as unknown as Supplier[];
    expect(linked(supplierPlan(po(), mixed)).supplierId).toBe("good");
  });

  it("keys of the wrong type read as empty — on the PO and on the supplier", () => {
    const weird = { id: "s1", companyName: "บริษัท เอ จำกัด", contactName: 5, phone: null, email: {}, address: ["x"], taxId: 105, note: "", createdAt: "" } as unknown as Supplier;
    const plan = linked(
      supplierPlan(
        { supplierId: 12, supplierCompany: "บริษัท เอ จำกัด", supplierContact: 7, supplierPhone: null, supplierEmail: [], supplierAddress: {}, supplierTaxId: 3 },
        [weird]
      )
    );
    expect(plan.supplierId).toBe("s1");
    expect(plan.changes).toEqual([]);
  });

  it("a supplier with no id or no name can not be linked to", () => {
    const noId = { companyName: "บริษัท เอ จำกัด" } as unknown as Supplier;
    expect(supplierPlan(po(), [noId]).kind).toBe("create");
  });
});
