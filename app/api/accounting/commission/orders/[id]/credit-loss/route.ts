import { NextRequest } from "next/server";
import { withRoute } from "../../../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../../../lib/accounting/guard";
import { editCreditLoss } from "../../../../../../lib/accounting/commissionCreditLoss";

type Ctx = { params: Promise<{ id: string }> };

// PUT /api/accounting/commission/orders/[id]/credit-loss — { saleId, expectedLossSatang, lossSatang }: how much profit one
// credit note really took ("กำไรลดไปเท่าไหร่"), edited right on the commission screen (ARCHITECTURE.md §8h): null = the full
// credit amount, a figure from 0 up to the credit's amount ex VAT. Checked against what the sale stores now, with a line in
// the PO's history. Answers the PO's costs as they are now.
export const PUT = withRoute("บันทึกกำไรที่ลดไม่สำเร็จ", async (request: NextRequest, { params }: Ctx) => {
  const { actor } = await requireAccountingUser();
  const { id } = await params;
  const body = (await request.json()) as unknown;
  return noStoreJson(await editCreditLoss(id, body, actor));
});
