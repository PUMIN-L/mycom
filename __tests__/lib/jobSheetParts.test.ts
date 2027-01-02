/**
 * `jobSheetParts` (app/service-job/jobSheetPaper.ts) — the job sheet (ใบบันทึกงานบริการ) as its paper prints it, step C.2. Pure, so every rule of
 * ARCHITECTURE §13 is pinned here instead of being read off a rendered page:
 *
 *  · the งานที่ทำ column is BLANK (the technician writes in it by hand) and its rows are tall (the `bn-job` class);
 *  · the handwriting area is RULED, and its line count follows the machine count (3 to 12);
 *  · the serial number is never typed — it is the machine row's own;
 *  · a blank optional value (the technician) prints as a LINE to write on (`blank: true`);
 *  · the number shows only once it is minted;
 *  · ONE signature block — the customer's — and a cancelled sheet carries the "ยกเลิก" stamp.
 *
 * Nothing is in English any more (no "SERVICE REPORT", no English company name). The paper itself (JobSheetPaper) is in
 * pages/jobSheetPaper.test.tsx.
 */
import { describe, it, expect } from "vitest";
import { MAX_DESCRIPTION_LINES, MIN_DESCRIPTION_LINES, descriptionLines, jobSheetJump, jobSheetParts, type JobSheetInput } from "@/app/service-job/jobSheetParts";
import { COMPANY } from "@/app/quotation/quoteCompany";

const input = (over: Partial<JobSheetInput> = {}): JobSheetInput => ({
  jobNo: "JOB161226-01",
  jobDate: "2026-12-16",
  technicianName: "",
  companyName: "บริษัท ทดสอบ จำกัด",
  contacts: [{ name: "สมใจ ใจดี", phone: "0812345678" }],
  machines: [{ productName: "เครื่องชั่ง 3 ตำแหน่ง", serialNumber: "SN-001" }],
  profile: { address: "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน\nตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000", phone: "0620129895" },
  status: "issued",
  ...over,
});

const machine = (n: number) => ({ productName: `เครื่อง ${n}`, serialNumber: `SN-${n}` });

describe("descriptionLines — the handwriting area grows as the machine table shrinks", () => {
  it("is bounded at both ends: 3 and 12", () => {
    expect(MIN_DESCRIPTION_LINES).toBe(3);
    expect(MAX_DESCRIPTION_LINES).toBe(12);
  });

  it("no machine and one machine both get the most, 12 lines", () => {
    expect(descriptionLines(0)).toBe(12);
    expect(descriptionLines(1)).toBe(12);
  });

  it("each machine after the first takes two lines back", () => {
    expect(descriptionLines(2)).toBe(10);
    expect(descriptionLines(3)).toBe(8);
    expect(descriptionLines(5)).toBe(4);
  });

  it("never fewer than 3, however many machines", () => {
    expect(descriptionLines(6)).toBe(3);
    expect(descriptionLines(20)).toBe(3);
  });
});

describe("jobSheetParts — the title and the ruled box", () => {
  it("the title is ใบบันทึกงานบริการ — and nothing English", () => {
    const parts = jobSheetParts(input());
    expect(parts.title).toBe("ใบบันทึกงานบริการ");
    expect(JSON.stringify(parts)).not.toMatch(/SERVICE REPORT/i);
    expect(JSON.stringify(parts)).not.toMatch(/PROFIN LAB SCALE/i);
  });

  it("three rows: เลขที่, วันที่เข้าบริการ, ช่างผู้ปฏิบัติงาน — in that order", () => {
    expect(jobSheetParts(input()).details.map((d) => d.label)).toEqual(["เลขที่", "วันที่เข้าบริการ", "ช่างผู้ปฏิบัติงาน"]);
  });

  it("a minted number is printed as it is", () => {
    expect(jobSheetParts(input({ jobNo: "JOB161226-01" })).details[0]).toEqual({ label: "เลขที่", value: "JOB161226-01" });
  });

  it("before the number is minted the row says it will come when the sheet is saved", () => {
    expect(jobSheetParts(input({ jobNo: "" })).details[0]).toEqual({ label: "เลขที่", value: "— ออกเลขที่เมื่อบันทึก —" });
  });

  it("the date is dd/mm/yyyy, as every other paper writes it", () => {
    const row = jobSheetParts(input({ jobDate: "2026-12-16" })).details[1];
    expect(row.value).toBe("16/12/2026");
    // A date is written by hand when the office left it out, so the row draws a line.
    expect(row.blank).toBe(true);
  });

  it("no date, or one that is no date, is an empty value (a line to write on) — never the raw text", () => {
    expect(jobSheetParts(input({ jobDate: "" })).details[1]).toEqual({ label: "วันที่เข้าบริการ", value: "", blank: true });
    expect(jobSheetParts(input({ jobDate: "not a date" })).details[1].value).toBe("");
    expect(jobSheetParts(input({ jobDate: "2026-02-31" })).details[1].value).toBe("");
  });

  it("an empty technician is a BLANK row with no value — it prints as a line to write on", () => {
    expect(jobSheetParts(input({ technicianName: "" })).details[2]).toEqual({ label: "ช่างผู้ปฏิบัติงาน", value: "", blank: true });
  });

  it("a technician of only spaces is the same as none", () => {
    expect(jobSheetParts(input({ technicianName: "   " })).details[2]).toEqual({ label: "ช่างผู้ปฏิบัติงาน", value: "", blank: true });
  });

  it("a named technician prints the name, trimmed", () => {
    const row = jobSheetParts(input({ technicianName: "  ช่างสมชาย  " })).details[2];
    expect(row.value).toBe("ช่างสมชาย");
    expect(row.label).toBe("ช่างผู้ปฏิบัติงาน");
  });
});

describe("jobSheetParts — our block", () => {
  it("is the company's Thai name, its fixed tax id, the head office and no e-mail", () => {
    const { seller } = jobSheetParts(input());
    expect(seller.name).toBe("บริษัท โปรฟิน แล็บสเกล จำกัด");
    expect(seller.taxId).toBe("0125569024424");
    expect(seller.taxId).toBe(COMPANY.taxId);
    expect(seller.branchCode).toBe("00000");
    expect(seller.email).toBe("");
  });

  it("the address is the settings' one, its line break kept", () => {
    expect(jobSheetParts(input()).seller.address).toBe("93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน\nตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000");
  });

  it("the address is tidied: a non-breaking space and double spaces collapse, an empty line goes, each line is trimmed", () => {
    const address = "  93  ซอย\u00a0งามวงศ์วาน \n\n   \r\n ตำบล\u00a0\u00a0บางเขน   อำเภอเมือง \r";
    expect(jobSheetParts(input({ profile: { address, phone: "" } })).seller.address).toBe("93 ซอย งามวงศ์วาน\nตำบล บางเขน อำเภอเมือง");
  });

  it("an address with no text is empty", () => {
    expect(jobSheetParts(input({ profile: { address: " \n\u00a0 ", phone: "" } })).seller.address).toBe("");
  });

  it("the phone is formatted like every paper's", () => {
    expect(jobSheetParts(input({ profile: { address: "x", phone: "0620129895" } })).seller.phone).toBe("062-012-9895");
  });

  it("no phone stays no phone", () => {
    expect(jobSheetParts(input({ profile: { address: "x", phone: "" } })).seller.phone).toBe("");
  });

  it("a phone that is not 9 or 10 digits is printed as typed", () => {
    expect(jobSheetParts(input({ profile: { address: "x", phone: "02-123-45" } })).seller.phone).toBe("02-123-45");
  });
});

describe("jobSheetParts — the customer's block", () => {
  it("the company's name is the name; there is no address, tax id or branch", () => {
    const { buyer } = jobSheetParts(input({ companyName: "บริษัท ทดสอบ จำกัด" }));
    expect(buyer).toMatchObject({ name: "บริษัท ทดสอบ จำกัด", address: "", taxId: "", branch: "" });
  });

  it("each contact is a line of its own with คุณ and a formatted phone", () => {
    const { buyer } = jobSheetParts(
      input({
        contacts: [
          { name: "สมใจ ใจดี", phone: "0812345678" },
          { name: "สมศักดิ์ มั่นคง", phone: "021234567" },
        ],
      }),
    );
    expect(buyer.linesAfterName).toEqual(["ผู้ติดต่อ คุณสมใจ ใจดี โทร. 081-234-5678", "ผู้ติดต่อ คุณสมศักดิ์ มั่นคง โทร. 02-123-4567"]);
  });

  it("a name that has a title keeps it (no คุณนาย…)", () => {
    expect(jobSheetParts(input({ contacts: [{ name: "นายสมชาย", phone: "" }] })).buyer.linesAfterName).toEqual(["ผู้ติดต่อ นายสมชาย"]);
  });

  it("a contact without a phone has no โทร.", () => {
    const lines = jobSheetParts(input({ contacts: [{ name: "สมใจ", phone: "" }] })).buyer.linesAfterName ?? [];
    expect(lines).toEqual(["ผู้ติดต่อ คุณสมใจ"]);
    expect(lines.join("")).not.toContain("โทร.");
  });

  it("a phone of only spaces is no phone", () => {
    expect(jobSheetParts(input({ contacts: [{ name: "สมใจ", phone: "  " }] })).buyer.linesAfterName).toEqual(["ผู้ติดต่อ คุณสมใจ"]);
  });

  it("a contact with a blank name is skipped, even with a phone", () => {
    const { buyer } = jobSheetParts(
      input({
        contacts: [
          { name: "   ", phone: "0812345678" },
          { name: "สมใจ", phone: "" },
        ],
      }),
    );
    expect(buyer.linesAfterName).toEqual(["ผู้ติดต่อ คุณสมใจ"]);
  });

  it("with no contact at all `linesAfterName` is absent, not an empty list", () => {
    const { buyer } = jobSheetParts(input({ contacts: [] }));
    expect("linesAfterName" in buyer).toBe(false);
    const onlyBlank = jobSheetParts(input({ contacts: [{ name: "", phone: "0812345678" }] })).buyer;
    expect("linesAfterName" in onlyBlank).toBe(false);
  });

  it("no company name is an empty name (the paper draws a dash)", () => {
    expect(jobSheetParts(input({ companyName: "" })).buyer.name).toBe("");
  });
});

describe("jobSheetParts — the machine table", () => {
  it("is the machine table's class and four columns whose widths add up to 100", () => {
    const { table } = jobSheetParts(input());
    expect(table.className).toBe("bn-docs bn-job");
    expect(table.columns.map((c) => c.label)).toEqual(["ลำดับ", "ชื่อเครื่อง", "หมายเลขเครื่อง", "งานที่ทำ"]);
    expect(table.columns.map((c) => c.width)).toEqual([8, 37, 20, 35]);
    expect(table.columns.reduce((sum, c) => sum + c.width, 0)).toBe(100);
  });

  it("the columns are aligned: ลำดับ and หมายเลขเครื่อง centred, the names and the work left", () => {
    const { columns } = jobSheetParts(input()).table;
    expect(columns.map((c) => [c.headAlign, c.cellAlign])).toEqual([
      ["center", "center"],
      ["left", "left"],
      ["center", "center"],
      ["left", "left"],
    ]);
  });

  it("a machine is a row: its number, its name, ITS serial — and the งานที่ทำ cell stays EMPTY (written by hand)", () => {
    const { rows } = jobSheetParts(input({ machines: [machine(1), machine(2)] })).table;
    expect(rows).toEqual([
      { key: "m0", cells: ["1", "เครื่อง 1", "SN-1", ""], ruleAfter: true },
      { key: "m1", cells: ["2", "เครื่อง 2", "SN-2", ""], ruleAfter: true },
    ]);
  });

  it("the name and the serial are trimmed; a machine's last cell is never filled", () => {
    const { rows } = jobSheetParts(input({ machines: [{ productName: "  เครื่องชั่ง  ", serialNumber: " 123 " }] })).table;
    expect(rows[0].cells).toEqual(["1", "เครื่องชั่ง", "123", ""]);
  });

  it('"-" stands in for an empty name and for an empty serial number', () => {
    const { rows } = jobSheetParts(input({ machines: [{ productName: "", serialNumber: "" }, { productName: "   ", serialNumber: "  " }] })).table;
    expect(rows[0].cells).toEqual(["1", "-", "-", ""]);
    expect(rows[1].cells).toEqual(["2", "-", "-", ""]);
  });

  it("no machine yet is ONE row that says so", () => {
    const { rows } = jobSheetParts(input({ machines: [] })).table;
    expect(rows).toEqual([{ key: "none", cells: ["", "— ยังไม่ได้เลือกเครื่อง —", "", ""], ruleAfter: true }]);
  });

  it("every row has the rule under it", () => {
    for (const machines of [[], [machine(1)], [machine(1), machine(2), machine(3)]]) {
      expect(jobSheetParts(input({ machines })).table.rows.every((r) => r.ruleAfter === true)).toBe(true);
    }
  });

  it("the keys are unique", () => {
    const keys = jobSheetParts(input({ machines: [machine(1), machine(2), machine(3)] })).table.rows.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("jobSheetParts — the handwriting area", () => {
  it("is labelled รายละเอียดงานที่ทำ / หมายเหตุ", () => {
    expect(jobSheetParts(input()).ruledNote.label).toBe("รายละเอียดงานที่ทำ / หมายเหตุ");
  });

  it("its lines follow descriptionLines of the machine count", () => {
    for (const n of [0, 1, 2, 3, 5, 6, 9]) {
      const machines = Array.from({ length: n }, (_, i) => machine(i + 1));
      expect(jobSheetParts(input({ machines })).ruledNote.lines, `${n} machines`).toBe(descriptionLines(n));
    }
  });
});

describe("jobSheetParts — the handwriting area grows into the room the sheet leaves", () => {
  it("asks to fill up to 12 lines (MAX_DESCRIPTION_LINES) on the closing sheet — whatever the machine count", () => {
    for (const n of [0, 1, 2, 5, 6, 20]) {
      const machines = Array.from({ length: n }, (_, i) => machine(i + 1));
      expect(jobSheetParts(input({ machines })).ruledNote.fillTo, `${n} machines`).toBe(MAX_DESCRIPTION_LINES);
      expect(MAX_DESCRIPTION_LINES).toBe(12);
    }
  });

  it("descriptionLines stays the MINIMUM the paginator reserves: `lines` is never more than fillTo, and never less than 3", () => {
    for (const n of [0, 1, 2, 5, 6, 20]) {
      const { ruledNote } = jobSheetParts(input({ machines: Array.from({ length: n }, (_, i) => machine(i + 1)) }));
      expect(ruledNote.lines).toBeGreaterThanOrEqual(MIN_DESCRIPTION_LINES);
      expect(ruledNote.lines).toBeLessThanOrEqual(ruledNote.fillTo ?? 0);
    }
  });
});

describe("jobSheetParts — the foot", () => {
  it("has ONE signature block: the customer's, in the company's name", () => {
    const { signatures } = jobSheetParts(input({ companyName: "บริษัท ทดสอบ จำกัด" }));
    expect(signatures).toHaveLength(1);
    expect(signatures[0]).toEqual({ party: "ในนาม บริษัท ทดสอบ จำกัด", role: "ผู้รับบริการ" });
  });

  it("with no company the party is empty", () => {
    expect(jobSheetParts(input({ companyName: "" })).signatures[0]).toEqual({ party: "", role: "ผู้รับบริการ" });
  });

  it("is never signed by a picture — the customer signs by hand", () => {
    const [signature] = jobSheetParts(input()).signatures;
    expect(signature.imageUrl).toBeUndefined();
    expect(signature.dateText).toBeUndefined();
  });
});

describe("jobSheetParts — a cancelled sheet", () => {
  it("is voided only when its status is cancelled", () => {
    expect(jobSheetParts(input({ status: "cancelled" })).voided).toBe(true);
    expect(jobSheetParts(input({ status: "issued" })).voided).toBe(false);
    expect(jobSheetParts(input({ status: "completed" })).voided).toBe(false);
  });
});

describe("jobSheetParts — a machine's id is only for the page's jumps, never printed", () => {
  it("a machine with an `equipmentId` prints exactly as one without", () => {
    const plain = jobSheetParts(input({ machines: [machine(1), machine(2)] }));
    const withIds = jobSheetParts(input({ machines: [{ ...machine(1), equipmentId: "eq-1" }, { ...machine(2), equipmentId: "eq-2" }] }));
    expect(withIds).toEqual(plain);
    expect(JSON.stringify(withIds)).not.toContain("eq-1");
  });
});

describe("jobSheetJump — where a click on each part of the paper leads (step S.1)", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ ...machine(i + 1), equipmentId: `eq-${i + 1}` }));

  it("the customer's block leads to the customer", () => {
    expect(jobSheetJump({ machines: ids(1) }).buyer).toBe("customer");
  });

  it("the three rows of the ruled box: the number, the date and the technician — by their place", () => {
    const jump = jobSheetJump({ machines: ids(1) });
    expect(jump.details).toEqual(["jobNo", "jobDate", "technician"]);
    // One entry per row the paper prints, so the two lists cannot drift apart.
    expect(jump.details).toHaveLength(jobSheetParts(input()).details.length);
  });

  it("the table's head leads to the machines", () => {
    expect(jobSheetJump({ machines: ids(2) }).tableHead).toBe("machines");
    expect(jobSheetJump({ machines: [] }).tableHead).toBe("machines");
  });

  it("each machine's row (`m<i>`, the key the paper gives it) leads to that machine's card", () => {
    expect(jobSheetJump({ machines: ids(3) }).tableRows).toEqual({ m0: "machine:eq-1", m1: "machine:eq-2", m2: "machine:eq-3" });
  });

  it("its keys are exactly the paper's row keys", () => {
    const machines = ids(4);
    const rowKeys = jobSheetParts(input({ machines })).table.rows.map((r) => r.key);
    expect(Object.keys(jobSheetJump({ machines }).tableRows ?? {})).toEqual(rowKeys);
  });

  it("the row that says no machine is picked leads to the machines", () => {
    const rowKeys = jobSheetParts(input({ machines: [] })).table.rows.map((r) => r.key);
    expect(rowKeys).toEqual(["none"]);
    expect(jobSheetJump({ machines: [] }).tableRows).toEqual({ none: "machines" });
  });

  it("a machine with no `equipmentId` (or an empty one) leads to the machines, not to a card that is not there", () => {
    const jump = jobSheetJump({ machines: [{ ...machine(1), equipmentId: "eq-1" }, machine(2), { ...machine(3), equipmentId: "" }] });
    expect(jump.tableRows).toEqual({ m0: "machine:eq-1", m1: "machines", m2: "machines" });
  });

  it("the signature block leads to the customer — it is the customer who signs", () => {
    expect(jobSheetJump({ machines: ids(1) }).signatures).toEqual(["customer"]);
    expect(jobSheetJump({ machines: ids(1) }).signatures).toHaveLength(jobSheetParts(input()).signatures.length);
  });

  it("nothing on the ruled handwriting area, the logo or the date line of the signature", () => {
    const jump = jobSheetJump({ machines: ids(2) });
    expect(jump.note).toBeUndefined();
    expect(jump.logo).toBeUndefined();
    expect(jump.signatureDates).toBeUndefined();
    expect(jump.items).toBeUndefined();
    expect(jump.totals).toBeUndefined();
    expect(jump.rows).toBeUndefined();
    expect(jump.detailsAfter).toBeUndefined();
  });

  it("is pure: the same machines give an equal jump, and the input is not changed", () => {
    const machines = ids(2);
    const before = JSON.stringify(machines);
    expect(jobSheetJump({ machines })).toEqual(jobSheetJump({ machines }));
    expect(JSON.stringify(machines)).toBe(before);
  });
});

// ── งานที่ทำ typed in the office (v73) ─────────────────────────────────────────

describe("jobSheetParts — a work note typed in the office", () => {
  const noted = (n: number, workNote: string) => ({ ...machine(n), workNote });
  const lines = (machines: JobSheetInput["machines"]) => jobSheetParts(input({ machines })).ruledNote.lines;

  it("prints in that machine's งานที่ทำ cell, trimmed, its line breaks kept (CRLF → LF)", () => {
    const rows = jobSheetParts(input({ machines: [noted(1, "  ล้าง\r\n\r\nสอบเทียบ \n"), machine(2)] })).table.rows;
    expect(rows).toMatchObject([{ cells: ["1", "เครื่อง 1", "SN-1", "ล้าง\n\nสอบเทียบ"] }, { cells: ["2", "เครื่อง 2", "SN-2", ""] }]);
  });

  it("only white space is blank", () => {
    expect(jobSheetParts(input({ machines: [noted(1, " \n ")] })).table.rows).toMatchObject([{ cells: ["1", "เครื่อง 1", "SN-1", ""] }]);
  });

  it("without notes the reserved ruled lines are what they always were, for every machine count", () => {
    for (let n = 0; n <= 20; n++) {
      const machines = Array.from({ length: n }, (_, i) => noted(i + 1, ""));
      expect(lines(machines), `${n} machines`).toBe(descriptionLines(n));
    }
  });

  it("a note that fits the 17mm row (3 lines) takes nothing back", () => {
    expect(lines([noted(1, "a\nb\nc")])).toBe(12);
    expect(lines([noted(1, "x".repeat(38 * 3))])).toBe(12);
  });

  it("each 1.6 lines beyond 3 take one ruled line back — explicit breaks and wrapping both count", () => {
    expect(lines([noted(1, "a\nb\nc\nd")])).toBe(11);
    expect(lines([noted(1, Array(10).fill("a").join("\n"))])).toBe(12 - Math.ceil(7 / 1.6));
    expect(lines([noted(1, "x".repeat(38 * 8))])).toBe(12 - Math.ceil(5 / 1.6));
    // The extra lines of all machines are added up.
    expect(lines([noted(1, "a\nb\nc\nd\ne"), noted(2, "a\nb\nc\nd\ne")])).toBe(10 - Math.ceil(4 / 1.6));
  });

  it("never below the minimum, and the area can still grow to the most", () => {
    const long = Array.from({ length: 5 }, (_, i) => noted(i + 1, Array(10).fill("a").join("\n")));
    expect(lines(long)).toBe(MIN_DESCRIPTION_LINES);
    expect(jobSheetParts(input({ machines: long })).ruledNote.fillTo).toBe(MAX_DESCRIPTION_LINES);
  });
});
