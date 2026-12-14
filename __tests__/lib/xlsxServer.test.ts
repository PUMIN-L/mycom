// @vitest-environment node
/**
 * The .xlsx as a Buffer, for an email attachment (lib/xlsxServer.ts, Q7.2) — built with the REAL xlsx package,
 * from the same workbook builder the download button uses (xlsxExport.ts buildExcelWorkbook), then read back.
 */
import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { excelFileBuffer } from "@/app/lib/xlsxServer";
import { buildExcelWorkbook } from "@/app/lib/xlsxExport";

describe("excelFileBuffer", () => {
  it("is a real .xlsx file (a zip) that reads back with its sheets, headings, headers and money", async () => {
    const buffer = await excelFileBuffer([
      {
        name: "เอกสาร",
        title: ["รายงานทดสอบ", "จะถูกลบวันที่ 1 Jan 2033"],
        rows: [
          { "เลขที่": "INV2026030001", "ยอดรวม": 1070.5, "หมายเหตุ": "=HYPERLINK(\"http://evil\",\"click\")" },
          { "เลขที่": "INV2026030002", "ยอดรวม": 20, "หมายเหตุ": "ปกติ" },
        ],
        moneyColumns: ["ยอดรวม"],
        autoSizeColumns: true,
      },
      { name: "รับชำระ", rows: [{ "จำนวนเงิน": 5, "ข้อความ": "x" }], moneyColumns: ["จำนวนเงิน"] },
    ]);

    expect(Buffer.isBuffer(buffer)).toBe(true);
    // "PK" — every .xlsx is a zip.
    expect(buffer.subarray(0, 2).toString("latin1")).toBe("PK");

    // cellNF keeps each cell's number format (z) when the file is read back; cellStyles keeps the column widths.
    const wb = XLSX.read(buffer, { cellNF: true, cellStyles: true });
    expect(wb.SheetNames).toEqual(["เอกสาร", "รับชำระ"]);

    const docs = wb.Sheets["เอกสาร"];
    expect(docs.A1.v).toBe("รายงานทดสอบ");
    expect(docs.A2.v).toBe("จะถูกลบวันที่ 1 Jan 2033");
    // heading rows, a blank row, then the header
    expect([docs.A4.v, docs.B4.v, docs.C4.v]).toEqual(["เลขที่", "ยอดรวม", "หมายเหตุ"]);
    // Money stays a NUMBER, shown as money.
    expect(docs.B5).toMatchObject({ t: "n", v: 1070.5, z: "#,##0.00" });
    expect(docs.B6).toMatchObject({ t: "n", v: 20, z: "#,##0.00" });
    // A text that looks like a formula is neutralised, so Excel never runs it.
    expect(docs.C5.t).toBe("s");
    expect(docs.C5.v).toBe("'=HYPERLINK(\"http://evil\",\"click\")");
    expect(docs.C5.f).toBeUndefined();
    // Column widths were worked out from the content.
    expect(docs["!cols"]).toBeDefined();

    const pays = wb.Sheets["รับชำระ"];
    expect([pays.A1.v, pays.B1.v]).toEqual(["จำนวนเงิน", "ข้อความ"]);
    expect(pays.A2).toMatchObject({ t: "n", v: 5, z: "#,##0.00" });
  });

  it("an empty sheet still opens: one 'ไม่มีข้อมูล' row, as the download button writes", async () => {
    const buffer = await excelFileBuffer([{ name: "ว่าง", rows: [] }]);
    const wb = XLSX.read(buffer);
    expect(wb.SheetNames).toEqual(["ว่าง"]);
    expect(wb.Sheets["ว่าง"].A1.v).toBe("ไม่มีข้อมูล");
  });

  it("builds the same workbook the download button does (one builder for both)", async () => {
    const sheets = [{ name: "S", rows: [{ a: 1, b: "=1+1" }] }];
    const direct = buildExcelWorkbook(XLSX, sheets);
    const fromBuffer = XLSX.read(await excelFileBuffer(sheets));
    expect(fromBuffer.SheetNames).toEqual(direct.SheetNames);
    expect(fromBuffer.Sheets.S.B2.v).toBe(direct.Sheets.S.B2.v);
  });
});
