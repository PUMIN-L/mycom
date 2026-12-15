import { withRoute } from "../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../lib/accounting/guard";
import { writeAudit } from "../../../../lib/accounting/audit";
import { retentionExport } from "../../../../lib/accounting/retentionStatus";

// Reads every accounting document and the details of the next round's, on a slow link to the database.
export const maxDuration = 60;

// GET /api/accounting/retention/export — { filename, sheets }: the Excel list of the documents the next round will delete (the
// same three sheets the notice email attaches); the browser writes the .xlsx, as for the accountant's workbook. 404 when no
// document is due yet. Reads only — and leaves a line in the audit log, since it is a copy of customer and money data.
export const GET = withRoute("ดาวน์โหลดรายการเอกสารที่จะถูกลบไม่สำเร็จ", async () => {
  const { actor } = await requireAccountingUser();
  const file = await retentionExport();
  if (!file) return noStoreJson({ error: "ยังไม่มีเอกสารที่ครบกำหนดลบ" }, { status: 404 });
  await writeAudit(null, {
    ...actor,
    action: "data.export",
    detail: `ดาวน์โหลดรายการเอกสารที่จะถูกลบ (เก็บครบ 6 ปี) · ${file.sets} ชุด ${file.documents} ใบ`,
  });
  return noStoreJson({ filename: file.filename, sheets: file.sheets });
});
