/**
 * The job sheet's paper (app/service-job/JobSheetPaper.tsx, step C.2) — the ใบบันทึกงานบริการ drawn on the shared A4 SheetPaper, in the quotation's
 * look: CS ChatThai, the ruled details box, labels in the quotation's purple #462279, the PROFINLAB logo ABOVE our name, ONE paper (no copy), nothing
 * in English. It is a paper the technician fills in BY HAND, so every rule of ARCHITECTURE §13 is checked on the rendered paper:
 *
 *  · the งานที่ทำ column is blank and tall (`bn-job`);
 *  · the handwriting area is ruled — one `.bn-rule-line` per `descriptionLines(machines)`;
 *  · a blank technician prints as a LINE to write on (`.bn-blank`);
 *  · ONE signature block, the customer's (ผู้รับบริการ), with a วันที่ line;
 *  · the number shows only once it is minted; a cancelled sheet carries the "ยกเลิก" stamp.
 *
 * What is printed is `jobSheetParts` (lib/jobSheetParts.test.ts); the sheet machinery itself is guarded in accountingSheetPaper.test.tsx and
 * sheetPaperJobOptions.test.tsx.
 */
import { createRef } from "react";
import { render, within, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import JobSheetPaper, { type JobSheetPaperHandle } from "@/app/service-job/JobSheetPaper";
import { MAX_DESCRIPTION_LINES, descriptionLines, type JobSheetInput } from "@/app/service-job/jobSheetParts";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";
import { QUOTATION_PURPLE, SHEET_HANDWRITING_CSS } from "@/app/accounting/billing-notes/billingPaperStyle";
import { BUILTIN_LOGO_URL } from "@/app/lib/quotationLogo";

// jsdom has no layout: without a measure the paper is one sheet.
vi.mock("@/app/accounting/billing-notes/measureBillingPaper", () => ({ measureBillingPaper: vi.fn(() => null) }));
const measure = vi.mocked(measureBillingPaper);

const PURPLE_RGB = "rgb(70, 34, 121)";

const machine = (n: number) => ({ productName: `เครื่องชั่ง ${n}`, serialNumber: `SN-${n}` });

const INPUT: JobSheetInput = {
  jobNo: "JOB161226-01",
  jobDate: "2026-12-16",
  technicianName: "ช่างสมชาย",
  companyName: "บริษัท ทดสอบ จำกัด",
  contacts: [
    { name: "สมใจ ใจดี", phone: "0812345678" },
    { name: "สมศักดิ์", phone: "" },
  ],
  machines: [machine(1)],
  profile: { address: "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน\nตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000", phone: "0620129895" },
  status: "issued",
};

const paper = (over: Partial<JobSheetInput> = {}, props: { printable?: boolean } = {}) => <JobSheetPaper {...INPUT} {...over} {...props} />;

beforeEach(() => measure.mockReturnValue(null));
afterEach(cleanup);

const root = () => document.querySelector('[data-testid="job-paper"]') as HTMLElement;
const original = () => within(document.querySelector('[data-testid="job-copy-original"]') as HTMLElement);
const originalEl = () => document.querySelector('[data-testid="job-copy-original"]') as HTMLElement;
const sheet = () => document.querySelector('[data-testid="job-copy-original"] [data-testid="job-sheet"]') as HTMLElement;
const detailsBox = () => sheet().querySelector("dl.bn-details") as HTMLElement;
/** The value cell of a ruled-box row, found by its label. */
const valueOf = (label: string) => {
  const dt = [...detailsBox().querySelectorAll("dt")].find((el) => el.textContent === label) as HTMLElement;
  return dt.nextElementSibling as HTMLElement;
};

describe("JobSheetPaper — one paper in the quotation's look", () => {
  it("is ONE paper: the root is `bn-single`, there is no copy section, no copy word and no corner", () => {
    render(paper());
    expect(root().classList.contains("bn-single")).toBe(true);
    expect(document.querySelector('[data-testid="job-copy-duplicate"]')).toBeNull();
    expect(document.querySelector('[data-testid="job-copy-label"]')).toBeNull();
    expect(document.querySelector('[data-testid="job-copy-corner"]')).toBeNull();
    expect(root().textContent).not.toContain("ต้นฉบับ");
    expect(root().textContent).not.toContain("สำเนา");
  });

  it("is the print root by default — and a paper that is only looked at is not", () => {
    render(paper());
    expect(root().hasAttribute("data-print-root")).toBe(true);
    cleanup();
    render(paper({}, { printable: false }));
    expect(root().hasAttribute("data-print-root")).toBe(false);
  });

  it("has the title ใบบันทึกงานบริการ in the quotation's purple — and nothing in English", () => {
    render(paper());
    const title = original().getByText("ใบบันทึกงานบริการ");
    expect(title.className).toContain("bn-title");
    expect(title.style.color).toBe(PURPLE_RGB);
    expect(QUOTATION_PURPLE).toBe("#462279");
    // Neither the English title nor the English company name is on the paper (the measuring copy included).
    expect(root().textContent).not.toMatch(/SERVICE REPORT/i);
    expect(root().textContent).not.toMatch(/PROFIN LAB SCALE/i);
    expect(root().textContent).not.toMatch(/DOC NO/i);
  });

  it("draws the new PROFINLAB logo ABOVE our name, on the sheet", () => {
    render(paper());
    const logos = sheet().querySelectorAll("img.bn-logo-above");
    expect(logos).toHaveLength(1);
    expect(logos[0].getAttribute("src")).toBe(BUILTIN_LOGO_URL);
    // The website's logo beside the name is not used.
    expect(sheet().querySelector("img:not(.bn-logo-above)")).toBeNull();
  });

  it("labels (the details, ลูกค้า, the handwriting area) are in the purple", () => {
    render(paper());
    expect((detailsBox().querySelector("dt") as HTMLElement).style.color).toBe(PURPLE_RGB);
    expect((original().getByText("ลูกค้า") as HTMLElement).style.color).toBe(PURPLE_RGB);
    expect((original().getByText("รายละเอียดงานที่ทำ / หมายเหตุ") as HTMLElement).style.color).toBe(PURPLE_RGB);
  });

  it("has NO totals box — a job sheet has no money on it", () => {
    render(paper());
    expect(document.querySelector('[data-testid="job-paper-totals"]')).toBeNull();
    expect(document.querySelector('[data-testid="job-baht-text"]')).toBeNull();
    expect(root().textContent).not.toContain("บาท");
  });
});

describe("JobSheetPaper — the heading", () => {
  it("prints our company and its address, tax id and phone", () => {
    render(paper());
    expect(original().getByTestId("job-seller-name").textContent).toContain("บริษัท โปรฟิน แล็บสเกล จำกัด");
    // The sheet spaces the address labels ("ตำบล บางเขน") as every paper does, and keeps the stored line break.
    const address = original().getByTestId("job-seller-address");
    expect(address.textContent).toContain("ตำบล บางเขน");
    expect(address.textContent).toContain("93 ซอย");
    expect(sheet().textContent).toContain("0125569024424");
    expect(sheet().textContent).toContain("โทร. 062-012-9895");
  });

  it("prints the customer's company and one 'ผู้ติดต่อ' line per contact, with คุณ and the phone", () => {
    render(paper());
    expect(original().getByTestId("job-buyer-name").textContent).toBe("บริษัท ทดสอบ จำกัด");
    const customer = sheet().querySelector(".bn-customer") as HTMLElement;
    expect(customer.textContent).toContain("ผู้ติดต่อ คุณสมใจ ใจดี โทร. 081-234-5678");
    expect(customer.textContent).toContain("ผู้ติดต่อ คุณสมศักดิ์");
    expect(customer.textContent).not.toContain("คุณสมศักดิ์ โทร.");
  });

  it("the ruled box: the number, the date as dd/mm/yyyy and the technician", () => {
    render(paper());
    expect(valueOf("เลขที่").textContent).toBe("JOB161226-01");
    expect(valueOf("วันที่เข้าบริการ").textContent).toBe("16/12/2026");
    expect(valueOf("ช่างผู้ปฏิบัติงาน").textContent).toBe("ช่างสมชาย");
  });

  it("the number shows only once it is minted — before that the box says it will come when the sheet is saved", () => {
    render(paper({ jobNo: "" }));
    expect(valueOf("เลขที่").textContent).toBe("— ออกเลขที่เมื่อบันทึก —");
    cleanup();
    render(paper({ jobNo: "JOB161226-07" }));
    expect(valueOf("เลขที่").textContent).toBe("JOB161226-07");
    expect(root().textContent).not.toContain("ออกเลขที่เมื่อบันทึก");
  });

  it("an empty technician is a LINE to write on (`.bn-blank`), with no text", () => {
    render(paper({ technicianName: "" }));
    const cell = valueOf("ช่างผู้ปฏิบัติงาน");
    expect(cell.querySelectorAll(".bn-blank")).toHaveLength(1);
    expect(cell.textContent).toBe("");
  });

  it("a named technician prints the name and no line", () => {
    render(paper({ technicianName: "ช่างสมชาย" }));
    const cell = valueOf("ช่างผู้ปฏิบัติงาน");
    expect(cell.querySelector(".bn-blank")).toBeNull();
    expect(cell.textContent).toBe("ช่างสมชาย");
  });

  it("with the date and the technician filled there is no line on the sheet — and with neither there are two", () => {
    render(paper());
    expect(sheet().querySelectorAll(".bn-blank")).toHaveLength(0);
    cleanup();
    render(paper({ jobDate: "", technicianName: "" }));
    expect(sheet().querySelectorAll(".bn-blank")).toHaveLength(2);
    expect(valueOf("วันที่เข้าบริการ").querySelector(".bn-blank")).not.toBeNull();
  });
});

describe("JobSheetPaper — the machine table", () => {
  it("is the documents' table with the `bn-job` class, so its rows are tall", () => {
    render(paper());
    const table = original().getByTestId("job-paper-docs");
    expect(table.tagName).toBe("TABLE");
    expect(table.classList.contains("bn-docs")).toBe(true);
    expect(table.classList.contains("bn-job")).toBe(true);
    expect([...table.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["ลำดับ", "ชื่อเครื่อง", "หมายเลขเครื่อง", "งานที่ทำ"]);
  });

  it("a machine row: its number, name and serial — and the งานที่ทำ cell is EMPTY", () => {
    render(paper({ machines: [machine(1), machine(2)] }));
    const rows = [...original().getByTestId("job-paper-docs").querySelectorAll("tbody tr")];
    expect(rows).toHaveLength(2);
    expect([...rows[0].children].map((td) => td.textContent)).toEqual(["1", "เครื่องชั่ง 1", "SN-1", ""]);
    expect([...rows[1].children].map((td) => td.textContent)).toEqual(["2", "เครื่องชั่ง 2", "SN-2", ""]);
  });

  it("no machine yet: one row says so", () => {
    render(paper({ machines: [] }));
    const rows = [...original().getByTestId("job-paper-docs").querySelectorAll("tbody tr")];
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("— ยังไม่ได้เลือกเครื่อง —");
  });
});

describe("JobSheetPaper — the handwriting area", () => {
  it("is ruled: one `.bn-rule-line` per descriptionLines(machines) on the closing sheet — 1 machine and 6 machines", () => {
    for (const n of [1, 6]) {
      cleanup();
      render(paper({ machines: Array.from({ length: n }, (_, i) => machine(i + 1)) }));
      const lines = originalEl().querySelectorAll(".bn-rule-line");
      expect(lines, `${n} machines`).toHaveLength(descriptionLines(n));
    }
    // …and those are 12 and 3.
    expect(descriptionLines(1)).toBe(12);
    expect(descriptionLines(6)).toBe(3);
  });

  it("with no machine the area is the longest (12 lines)", () => {
    render(paper({ machines: [] }));
    expect(originalEl().querySelectorAll(".bn-rule-line")).toHaveLength(12);
  });

  it("its label is รายละเอียดงานที่ทำ / หมายเหตุ", () => {
    render(paper());
    expect(original().getByText("รายละเอียดงานที่ทำ / หมายเหตุ")).toBeInTheDocument();
  });

  it("brings the handwriting stylesheet (a second `<style>`) — the ruled lines, the line to write on and the tall rows", () => {
    render(paper());
    const styles = [...root().querySelectorAll("style")].map((s) => s.textContent);
    expect(styles).toContain(SHEET_HANDWRITING_CSS);
    expect(SHEET_HANDWRITING_CSS).toContain(".bn-rule-line");
    expect(SHEET_HANDWRITING_CSS).toContain(".bn-blank");
    expect(SHEET_HANDWRITING_CSS).toContain(".bn-job");
  });
});

describe("JobSheetPaper — the foot", () => {
  it("is ONE signature block: ในนาม <company>, ผู้รับบริการ and a วันที่ line", () => {
    render(paper());
    const foot = original().getByTestId("job-signatures");
    expect(foot.children).toHaveLength(1);
    expect(foot.querySelectorAll(".bn-sig-pair")).toHaveLength(1);
    expect(foot.textContent).toContain("ในนาม บริษัท ทดสอบ จำกัด");
    expect(within(foot).getByText("ผู้รับบริการ")).toBeInTheDocument();
    expect(within(foot).getByText("วันที่")).toBeInTheDocument();
    // The technician's block was removed on purpose (2026-09): no ช่าง… signature role.
    expect(foot.textContent).not.toContain("ช่างผู้ปฏิบัติงาน");
  });

  it("is not signed by a picture or a date — the customer signs and dates by hand", () => {
    render(paper());
    const foot = original().getByTestId("job-signatures");
    expect(foot.querySelector("img")).toBeNull();
    expect(foot.querySelector(".bn-sig-when")).toBeNull();
  });

  it("with no company the party line is empty", () => {
    render(paper({ companyName: "" }));
    expect(original().getByTestId("job-signatures").textContent).not.toContain("ในนาม");
  });
});

describe("JobSheetPaper — a cancelled sheet", () => {
  it("carries the ยกเลิก stamp, and an issued or completed one does not", () => {
    render(paper({ status: "cancelled" }));
    expect(original().getByTestId("job-void-mark").textContent).toBe("ยกเลิก");
    for (const status of ["issued", "completed"] as const) {
      cleanup();
      render(paper({ status }));
      expect(document.querySelector('[data-testid="job-void-mark"]'), status).toBeNull();
    }
  });

  it("is never a draft", () => {
    render(paper());
    expect(document.querySelector('[data-testid="job-draft-mark"]')).toBeNull();
  });
});

describe("JobSheetPaper — `jumps` (step S.1): where a click on each part of the paper leads", () => {
  const withIds = [
    { ...machine(1), equipmentId: "eq-1" },
    { ...machine(2), equipmentId: "eq-2" },
  ];
  const jumped = (el: Element | null) => el?.getAttribute("data-jump") ?? null;
  const jumpPaper = (over: Partial<JobSheetInput> = {}) => <JobSheetPaper {...INPUT} machines={withIds} {...over} jumps />;

  it("with `jumps` the paper's parts carry a data-jump: the customer, the three rows, the table's head and rows, the signature", () => {
    render(jumpPaper());
    expect(jumped(sheet().querySelector(".bn-customer"))).toBe("customer");
    // Each row of the ruled box, on its label AND its value.
    expect(["เลขที่", "วันที่เข้าบริการ", "ช่างผู้ปฏิบัติงาน"].map((l) => jumped(valueOf(l)))).toEqual(["jobNo", "jobDate", "technician"]);
    expect([...detailsBox().querySelectorAll("dt")].map(jumped)).toEqual(["jobNo", "jobDate", "technician"]);
    expect(jumped(sheet().querySelector("thead"))).toBe("machines");
    expect([...sheet().querySelectorAll("tbody tr")].map(jumped)).toEqual(["machine:eq-1", "machine:eq-2"]);
    expect(jumped(original().getByTestId("job-signatures").firstElementChild)).toBe("customer");
  });

  it("nothing on the ruled handwriting area or on the logo", () => {
    render(jumpPaper());
    expect(sheet().querySelector(".bn-note-ruled")!.hasAttribute("data-jump")).toBe(false);
    expect(sheet().querySelector(".bn-note-ruled [data-jump]")).toBeNull();
    expect(sheet().querySelector("img.bn-logo-above")!.hasAttribute("data-jump")).toBe(false);
  });

  it("no machine yet: the row that says so leads to the machines", () => {
    render(jumpPaper({ machines: [] }));
    expect([...sheet().querySelectorAll("tbody tr")].map(jumped)).toEqual(["machines"]);
  });

  it("a machine given with no id leads to the machines", () => {
    render(jumpPaper({ machines: [machine(1), { ...machine(2), equipmentId: "eq-2" }] }));
    expect([...sheet().querySelectorAll("tbody tr")].map(jumped)).toEqual(["machines", "machine:eq-2"]);
  });

  it("the measuring copy never carries one", () => {
    render(jumpPaper());
    const measurer = document.querySelector('[data-testid="job-measurer"]') as HTMLElement;
    expect(measurer).not.toBeNull();
    expect(measurer.querySelectorAll("[data-jump]")).toHaveLength(0);
  });

  it("without `jumps` (the default) there is no data-jump anywhere — a paper that is only looked at", () => {
    render(paper({ machines: withIds }));
    expect(root().querySelectorAll("[data-jump]")).toHaveLength(0);
    expect(root().innerHTML).not.toContain("data-jump");
    cleanup();
    render(<JobSheetPaper {...INPUT} machines={withIds} jumps={false} />);
    expect(root().innerHTML).not.toContain("data-jump");
  });

  it("`jumps` adds data-jump and nothing else to the markup", () => {
    render(paper({ machines: withIds }));
    const plain = root().innerHTML;
    cleanup();
    render(jumpPaper());
    expect(root().innerHTML.replace(/ data-jump="[^"]*"/g, "")).toBe(plain);
  });

  it("a machine's id is never printed", () => {
    render(jumpPaper());
    expect(sheet().textContent).not.toContain("eq-1");
  });
});

describe("JobSheetPaper — the ref", () => {
  it("forwards a handle the page's print button can ask to prepare the sheets", () => {
    const ref = createRef<JobSheetPaperHandle>();
    render(<JobSheetPaper {...INPUT} ref={ref} />);
    expect(typeof ref.current?.prepareForPrint).toBe("function");
  });
});

describe("JobSheetPaper — many machines: the signatures always belong to a listed machine", () => {
  // What the real measurer would report: the table 319.4 px down, a head of 24 px, a machine row of 75 px (17 mm + its padding) and the
  // ruled area (3 lines at 6 machines and more) with its label 130 px. A sheet holds nine rows (24 + 9 × 75 = 699 ≤ 731.3); the closing part
  // needs 130 more above the signatures, and 699 + 130 is past the closing room (577.1) — so after a full sheet it would stand ALONE.
  const measureMachines = (n: number) => measure.mockReturnValue({ bodyTop: 319.4, tableHead: 24, units: Array<number>(n).fill(75), totals: 0, note: 130 });
  const many = (n: number) => Array.from({ length: n }, (_, i) => machine(i + 1));
  const sheetsOf = () => [...document.querySelectorAll<HTMLElement>('[data-testid="job-copy-original"] [data-testid="job-sheet"]')];
  const rowsOn = (sheet: HTMLElement) => sheet.querySelectorAll("tr.bn-docrow").length;

  it("18 machines (two full sheets): the last machine goes down with the ruled area and the signature — no sheet has NO machine on it", () => {
    measureMachines(18);
    render(paper({ machines: many(18) }));
    const sheets = sheetsOf();
    expect(sheets.map(rowsOn)).toEqual([9, 8, 1]);
    // Only the last sheet closes the paper: its machine, the ruled lines (3) and the one signature block.
    expect(sheets.map((s) => s.querySelector('[data-testid="job-signatures"]') !== null)).toEqual([false, false, true]);
    // …and the ruled area has grown from its 3 lines into the room the closing sheet has (one machine, a lot of white) — up to 12.
    expect(sheets.map((s) => s.querySelectorAll(".bn-rule-line").length)).toEqual([0, 0, MAX_DESCRIPTION_LINES]);
    expect(sheets[2].querySelector("tr.bn-docrow")!.textContent).toContain("SN-18");
    // Every machine once, in order — and the heading is repeated on each sheet.
    const numbers = sheets.flatMap((s) => [...s.querySelectorAll("tr.bn-docrow")].map((tr) => tr.children[0].textContent));
    expect(numbers).toEqual(Array.from({ length: 18 }, (_, i) => String(i + 1)));
    for (const s of sheets) expect(s.querySelector(".bn-head")).not.toBeNull();
  });

  it("whatever the number of machines, no sheet is without a machine row", () => {
    for (const n of [1, 5, 8, 9, 10, 17, 18, 19, 26, 27, 28]) {
      cleanup();
      measureMachines(n);
      render(paper({ machines: many(n) }));
      const sheets = sheetsOf();
      expect(sheets.every((s) => rowsOn(s) >= 1), `${n} machines: ${sheets.map(rowsOn)}`).toBe(true);
      expect(sheets.filter((s) => s.querySelector('[data-testid="job-signatures"]') !== null), `${n} machines`).toHaveLength(1);
      expect(sheets[sheets.length - 1].querySelector('[data-testid="job-signatures"]'), `${n} machines`).not.toBeNull();
    }
  });

  it("a short list is one sheet, as it was", () => {
    measureMachines(2);
    render(paper({ machines: many(2) }));
    expect(sheetsOf().map(rowsOn)).toEqual([2]);
  });
});

describe("JobSheetPaper — the ruled area takes back the room the closing sheet has: at least descriptionLines(machines), up to 12", () => {
  // The stood-in measure of the test above: the table 319.4 px down, a head of 24 px, a machine row of 75 px and the base ruled area 130 px.
  const measureMachines = (n: number) => measure.mockReturnValue({ bodyTop: 319.4, tableHead: 24, units: Array<number>(n).fill(75), totals: 0, note: 130 });
  const many = (n: number) => Array.from({ length: n }, (_, i) => machine(i + 1));
  const sheetsOf = () => [...document.querySelectorAll<HTMLElement>('[data-testid="job-copy-original"] [data-testid="job-sheet"]')];
  const linesOn = (sheet: HTMLElement) => sheet.querySelectorAll(".bn-rule-line").length;

  it("7 machines: the closing sheet (one machine) draws 12 lines, not 3 — the room above its signature is used", () => {
    measureMachines(7);
    render(paper({ machines: many(7) }));
    expect(descriptionLines(7)).toBe(3);
    expect(sheetsOf().map(linesOn)).toEqual([0, MAX_DESCRIPTION_LINES]);
  });

  it("the measuring copy still has only descriptionLines(machines) — the fill never feeds the measure", () => {
    measureMachines(7);
    render(paper({ machines: many(7) }));
    const measurer = document.querySelector('[data-testid="job-measurer"]') as HTMLElement;
    expect(linesOn(measurer)).toBe(descriptionLines(7));
  });

  it("never fewer than descriptionLines(machines), and never more than 12, whatever the number of machines", () => {
    for (const n of [1, 3, 5, 8, 9, 10, 17, 18, 19, 27]) {
      cleanup();
      measureMachines(n);
      render(paper({ machines: many(n) }));
      const sheets = sheetsOf();
      const closing = sheets[sheets.length - 1];
      expect(linesOn(closing), `${n} machines`).toBeGreaterThanOrEqual(descriptionLines(n));
      expect(linesOn(closing), `${n} machines`).toBeLessThanOrEqual(MAX_DESCRIPTION_LINES);
      // The sheets before it draw no ruled area at all.
      expect(sheets.slice(0, -1).every((s) => linesOn(s) === 0), `${n} machines`).toBe(true);
    }
  });

  it("not measured yet (and in jsdom): exactly descriptionLines(machines), as before", () => {
    for (const n of [1, 6]) {
      cleanup();
      measure.mockReturnValue(null);
      render(paper({ machines: many(n) }));
      expect(linesOn(sheetsOf()[0]), `${n} machines`).toBe(descriptionLines(n));
    }
  });
});
