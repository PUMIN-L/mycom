import { NextRequest, NextResponse } from "next/server";
import { withRoute, requireAuth, jsonError } from "../../../../lib/apiHelpers";
import { sanitizePlainText } from "../../../../lib/sanitizeHtml";
import { completeJob } from "../../../../lib/serviceJobStore";
import { cleanWorkTexts, respondToJobError } from "../../serviceJobRequest";

// POST /api/service-jobs/[id]/complete — ปิดงาน: the signed paper is back.
//
// THIS is the request that writes service history — one service_logs row per
// machine on the sheet, filed under the job number the customer signed. Issuing
// the sheet deliberately wrote none: a sheet printed but never taken is not a
// visit, and a service record that claims otherwise cannot be told from a true
// one afterwards.
//
// Pressing it twice is harmless by design (see completeJob): the second call
// writes no second set of logs and returns the same closed sheet, so a
// double-click, a retried fetch or an impatient admin can never invent a visit.
// That answer says `alreadyClosed: true`, so the dialog can tell typed texts
// that were not recorded from a retry of its own.
//
// Both keys of the body are optional, and so is the body. `results`
// (equipmentId → text) is the work done per machine, typed when closing; each
// machine's log records its own, and one over the limits is a Thai 400 with
// nothing written. Without it the store records `workSummary`, else the note the
// machine was issued with (see completeJob).
export const POST = withRoute(
  "ปิดงานใบ Job ไม่สำเร็จ",
  async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    await requireAuth();
    const { id } = await params;

    // A close with no body is normal (an older tab sends nothing).
    let workSummary: string | null = null;
    let results: Record<string, string> | undefined;
    try {
      const body = await request.json();
      if (body && body.workSummary != null) {
        workSummary = sanitizePlainText(String(body.workSummary)).substring(0, 10000);
      }
      results = cleanWorkTexts(body?.results);
    } catch {
      workSummary = null;
    }

    try {
      const job = await completeJob(id, results ? { workSummary, results } : { workSummary });
      if (!job) return jsonError("ไม่พบใบ Job", 404);
      return NextResponse.json(job);
    } catch (error) {
      return respondToJobError(error);
    }
  }
);
