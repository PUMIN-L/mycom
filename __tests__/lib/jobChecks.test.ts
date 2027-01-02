/**
 * What a service job sheet still lacks (app/service-job/jobChecks.ts, step S.1) — the model is the purchase order's `poChecks.ts`. Pure: the
 * page's missing-list bar lists these (each a jump to its field). Exactly FOUR things hold back a save, a print and a PDF (`jobBlockers`, the
 * rules the old toast `validationError` had): no company, no contact, no valid date of service, no machine. Everything else (`jobProblems` after
 * those four) only warns — a picked machine whose register row has no serial number, and the MAIN contact with no phone. The technician's name is
 * NOT a problem: the page says it may be left blank on purpose, and the paper prints a line to write on.
 *
 * The page's own state is not the checks' input (the contact's name and phone come from the customer list), so the input is structural. Nothing
 * here may throw on an odd value.
 */
import { describe, it, expect } from "vitest";
import { jobBlockers, jobProblems, type JobCheckInput, type JobProblem } from "@/app/service-job/jobChecks";
import type { QuoteProblem } from "@/app/quotation/quoteChecks";

/** A sheet with nothing missing. */
function complete(): JobCheckInput {
  return {
    companyId: "co-1",
    customerId: "cust-1",
    jobDate: "2026-12-17",
    machines: [
      { equipmentId: "eq-1", serialNumber: "SN-001" },
      { equipmentId: "eq-2", serialNumber: "SN-002" },
    ],
    mainContact: { name: "คุณสมชาย", phone: "081-234-5678" },
  };
}

/** A damaged input: whatever the test puts in `over`, cast through `unknown` (never `any`). */
const odd = (over: Record<string, unknown>): JobCheckInput => ({ ...complete(), ...over }) as unknown as JobCheckInput;
const keys = (problems: QuoteProblem[]) => problems.map((p) => p.key);

const COMPANY: JobProblem = { key: "company", text: "ยังไม่ได้เลือกบริษัทลูกค้า", target: "customer" };
const CONTACT: JobProblem = { key: "contact", text: "ยังไม่ได้เลือกผู้ติดต่อ", target: "customer" };
const DATE: JobProblem = { key: "jobDate", text: "ยังไม่ได้ใส่วันที่เข้าบริการ", target: "jobDate" };
const MACHINES: JobProblem = { key: "machines", text: "ยังไม่ได้เลือกเครื่อง", target: "machines" };

describe("jobBlockers — the only four things that hold a save, a print and a PDF back", () => {
  it("a complete sheet has none", () => {
    expect(jobBlockers(complete())).toEqual([]);
  });

  it("no company: that one alone, aimed at the customer's section", () => {
    expect(jobBlockers({ ...complete(), companyId: "" })).toEqual([COMPANY]);
  });

  it("no contact: that one alone, aimed at the customer's section", () => {
    expect(jobBlockers({ ...complete(), customerId: "" })).toEqual([CONTACT]);
  });

  it("no date: that one alone, aimed at the date", () => {
    expect(jobBlockers({ ...complete(), jobDate: "" })).toEqual([DATE]);
  });

  it("a date that is not a real yyyy-mm-dd blocks just the same (isValidDateString)", () => {
    for (const bad of ["2026-02-30", "17/12/2026", "2026-13-01", "tomorrow", "2026-1-5", "   "]) {
      expect(jobBlockers({ ...complete(), jobDate: bad }), bad).toEqual([DATE]);
    }
    expect(jobBlockers({ ...complete(), jobDate: "2028-02-29" })).toEqual([]);
  });

  it("no machine: that one alone, aimed at the machines", () => {
    expect(jobBlockers({ ...complete(), machines: [], mainContact: undefined })).toEqual([MACHINES]);
  });

  it("everything missing: the four in reading order — company, contact, date, machines", () => {
    const none: JobCheckInput = { companyId: "", customerId: "", jobDate: "", machines: [] };
    expect(jobBlockers(none)).toEqual([COMPANY, CONTACT, DATE, MACHINES]);
  });

  it("a sheet with no serial and no phone has NO blocker — those only warn", () => {
    const input: JobCheckInput = { ...complete(), machines: [{ equipmentId: "eq-1", serialNumber: "" }], mainContact: { name: "คุณสมชาย", phone: "" } };
    expect(jobBlockers(input)).toEqual([]);
  });

  it("a company or contact id of only spaces is no company or contact", () => {
    expect(keys(jobBlockers({ ...complete(), companyId: "  ", customerId: " " }))).toEqual(["company", "contact"]);
  });
});

describe("jobProblems — the blockers first, then what only warns", () => {
  it("a complete sheet has none at all", () => {
    expect(jobProblems(complete())).toEqual([]);
  });

  it("starts with exactly the blockers, in their order", () => {
    const none: JobCheckInput = { companyId: "", customerId: "", jobDate: "", machines: [] };
    expect(jobProblems(none)).toEqual(jobBlockers(none));
    expect(jobProblems(none)).toHaveLength(4);
  });

  it("a machine whose register row has no serial number: `serial:<id>`, aimed at that machine's card, numbered from 1", () => {
    const input: JobCheckInput = {
      ...complete(),
      machines: [
        { equipmentId: "eq-1", serialNumber: "SN-001" },
        { equipmentId: "eq-2", serialNumber: "" },
      ],
    };
    expect(jobProblems(input)).toEqual([
      { key: "serial:eq-2", text: "เครื่องที่ 2: ไม่มีหมายเลขเครื่องในทะเบียน (แก้ได้ที่หน้าจัดการลูกค้า)", target: "machine:eq-2" },
    ]);
  });

  it("a serial of only spaces counts as none; every machine without one is listed, in the order picked", () => {
    const input: JobCheckInput = {
      ...complete(),
      machines: [
        { equipmentId: "a", serialNumber: "   " },
        { equipmentId: "b", serialNumber: "SN-9" },
        { equipmentId: "c", serialNumber: "" },
      ],
    };
    expect(keys(jobProblems(input))).toEqual(["serial:a", "serial:c"]);
    expect(jobProblems(input).map((p) => p.text.split(":")[0])).toEqual(["เครื่องที่ 1", "เครื่องที่ 3"]);
  });

  it("the MAIN contact with no phone: `contactPhone`, aimed at the customer, named", () => {
    const input: JobCheckInput = { ...complete(), mainContact: { name: "คุณสมชาย", phone: "" } };
    expect(jobProblems(input)).toEqual([
      { key: "contactPhone", text: "ผู้ติดต่อ คุณสมชาย: ไม่มีเบอร์โทร (แก้ได้ที่หน้าจัดการลูกค้า)", target: "customer" },
    ]);
  });

  it("a phone of only spaces counts as none; a contact with no name is still named", () => {
    expect(keys(jobProblems({ ...complete(), mainContact: { name: "สมชาย", phone: "   " } }))).toEqual(["contactPhone"]);
    expect(jobProblems({ ...complete(), mainContact: { name: "  ", phone: "" } })[0].text).toBe("ผู้ติดต่อ (ไม่มีชื่อ): ไม่มีเบอร์โทร (แก้ได้ที่หน้าจัดการลูกค้า)");
  });

  it("no main contact given (none picked, or the list has not arrived): no phone warning", () => {
    expect(jobProblems({ ...complete(), mainContact: undefined })).toEqual([]);
    const withoutKey: Record<string, unknown> = { ...complete() };
    delete withoutKey.mainContact;
    expect(jobProblems(withoutKey as unknown as JobCheckInput)).toEqual([]);
  });

  it("the technician is never a problem — the paper prints a line to write on", () => {
    // The input has no technician at all, and a sheet with everything else filled has no problem.
    expect(Object.keys(complete())).not.toContain("technicianName");
    expect(jobProblems(complete())).toEqual([]);
  });

  it("blockers, then the serials, then the phone — all in one list, every key unique", () => {
    const input: JobCheckInput = {
      companyId: "",
      customerId: "cust-1",
      jobDate: "",
      machines: [
        { equipmentId: "eq-1", serialNumber: "" },
        { equipmentId: "eq-2", serialNumber: "" },
      ],
      mainContact: { name: "คุณสมชาย", phone: "" },
    };
    expect(keys(jobProblems(input))).toEqual(["company", "jobDate", "serial:eq-1", "serial:eq-2", "contactPhone"]);
    expect(new Set(keys(jobProblems(input))).size).toBe(5);
  });
});

describe("jobProblems / jobBlockers — never throw on an odd value", () => {
  it("null, undefined and things that are not an object read as an empty sheet — the four blockers", () => {
    for (const v of [null, undefined, 0, "x", true]) {
      const input = v as unknown as JobCheckInput;
      expect(() => jobBlockers(input), String(v)).not.toThrow();
      expect(() => jobProblems(input), String(v)).not.toThrow();
      expect(keys(jobBlockers(input)), String(v)).toEqual(["company", "contact", "jobDate", "machines"]);
    }
  });

  it("ids and a date that are not text read as blank", () => {
    expect(keys(jobBlockers(odd({ companyId: 5, customerId: null, jobDate: 20261217 })))).toEqual(["company", "contact", "jobDate"]);
  });

  it("machines that is not a list reads as no machine", () => {
    for (const machines of [null, undefined, "eq-1", 3, {}]) {
      expect(keys(jobBlockers(odd({ machines }))), String(machines)).toEqual(["machines"]);
    }
  });

  it("a machine that is null, or has no id, or repeats an id, is keyed by its row number — keys stay unique", () => {
    const input = odd({ machines: [null, { serialNumber: "" }, { equipmentId: "eq-3", serialNumber: "" }, { equipmentId: "eq-3", serialNumber: "" }] });
    const found = jobProblems(input);
    expect(keys(found)).toEqual(["serial:#1", "serial:#2", "serial:eq-3", "serial:#4"]);
    expect(found.map((p) => p.target)).toEqual(["machine:#1", "machine:#2", "machine:eq-3", "machine:#4"]);
    expect(new Set(keys(found)).size).toBe(4);
  });

  it("a serial that is not text reads as none", () => {
    expect(keys(jobProblems(odd({ machines: [{ equipmentId: "eq-1", serialNumber: 12345 }] })))).toEqual(["serial:eq-1"]);
  });

  it("a main contact that is not an object is ignored; a phone that is not text reads as none", () => {
    for (const mainContact of [null, "คุณสมชาย", 7, []]) {
      expect(() => jobProblems(odd({ mainContact })), String(mainContact)).not.toThrow();
    }
    expect(jobProblems(odd({ mainContact: "คุณสมชาย" }))).toEqual([]);
    expect(keys(jobProblems(odd({ mainContact: { name: "สมชาย", phone: 812345678 } })))).toEqual(["contactPhone"]);
    expect(jobProblems(odd({ mainContact: { phone: "" } }))[0].text).toContain("(ไม่มีชื่อ)");
  });
});

describe("a machine that has no serial number to give", () => {
  const input = (serialNotExpected?: boolean) => ({
    companyId: "c",
    customerId: "u",
    jobDate: "2026-09-12",
    machines: [{ equipmentId: "eq-1", serialNumber: "", serialNotExpected }],
  });
  it("is not warned about when flagged", () => {
    expect(jobProblems(input(true))).toEqual([]);
  });
  it("is warned about as before without the flag", () => {
    expect(jobProblems(input()).map((p) => p.key)).toEqual(["serial:eq-1"]);
    expect(jobProblems(input(false)).map((p) => p.key)).toEqual(["serial:eq-1"]);
  });
});
