import "server-only";
import { buildExcelWorkbook, type ExcelSheet } from "./xlsxExport";

// The .xlsx as bytes in memory, for an email attachment (the 30-day notice before accounting documents are deleted,
// accounting/retentionNotice.ts, Q7.2) — the same workbook the download buttons write (buildExcelWorkbook in
// xlsxExport.ts: heading lines, money shown as money, formula-looking text made safe), written to a Buffer instead of
// a file. "xlsx" is imported here, on the server, the way the client imports it only when a button is pressed: it is
// ~7 MB and must never reach a page's bundle.

/** The .xlsx file for these sheets, as a Buffer. */
export async function excelFileBuffer(sheets: ExcelSheet[]): Promise<Buffer> {
  const XLSX = await import("xlsx");
  const workbook = buildExcelWorkbook(XLSX, sheets);
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
