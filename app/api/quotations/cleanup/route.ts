import { NextRequest, NextResponse } from "next/server";
import { withRoute } from "../../../lib/apiHelpers";
import { purgeExpiredQuotations } from "../../../lib/quotationStore";
import { purgeExpiredAlertSnoozes } from "../../../lib/crmStore";
import { purgeExpiredPurchaseOrders } from "../../../lib/poStore";
import { purgeExpiredLoginFailures } from "../../../lib/loginThrottle";
import { QUOTATION_RETENTION_DAYS } from "../../../lib/quotationRetention";
import { sendRetentionNotices, type RetentionNoticeResult } from "../../../lib/accounting/retentionNotice";
import { runRetentionDeletes } from "../../../lib/accounting/retentionDelete";

// GET /api/quotations/cleanup — invoked daily by Vercel Cron (see vercel.json)
// to delete quotations past their retention window (RETENTION_DAYS below) plus
// their uploaded Cloudinary images.
//
// Secured with CRON_SECRET: when that env var is set, Vercel sends it as
// `Authorization: Bearer <CRON_SECRET>`. If CRON_SECRET is unset the endpoint
// fails closed (401), so auto-cleanup only runs once the secret is configured —
// and says so in the log, because "the cron is switched off" otherwise looks
// exactly like "somebody knocked on the door". /api/health also names it in its
// admin-only `warnings`.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The 6-year delete (Q7.3) is up to 100 transactions after the purges and the notice; it starts no new set after 25 seconds
// (DELETE_TIME_BUDGET_MS), so the run — and the e-mail after it — fits inside this.
export const maxDuration = 60;

// 2 years. This business's sales cycle runs for months to years, so the old
// 30-day window purged the quotation right about when the customer decided to
// buy — leaving the sale form's quotation picker empty exactly when it matters.
// Shared with the quotation page, which TELLS the admin how long a save keeps.
const RETENTION_DAYS = QUOTATION_RETENTION_DAYS;
// NOTE: the docNo ledger (used_docnos) is deliberately NOT purged here — it is
// kept for conversion-rate analytics (see app/lib/quotationStore.ts, the
// used_docnos section). There is no docNo retention constant and no
// purgeOldDocNos import in this route on purpose; if you ever reinstate it, its
// window is its OWN (~2 days, a docNo only has to outlive its date prefix) and
// must never be tied to RETENTION_DAYS.

export const GET = withRoute(
  "ล้างใบเสนอราคาไม่สำเร็จ",
  async (request: NextRequest) => {
    const secret = process.env.CRON_SECRET;
    const auth = request.headers.get("authorization");

    // Two different situations used to be one silent 401: "someone knocked
    // without the secret" and "this cron is switched off entirely". The second
    // one is an operator problem — Vercel's nightly call is rejected too, so
    // nothing is EVER purged and the Cloudinary images of dead quotations pile
    // up — and it has to be visible in the logs. Grep `cron:quotations-cleanup`.
    //
    // Logged on every unauthenticated hit rather than once per process. Note
    // what that exposes: proxy.ts gates no /api path, so ANY anonymous
    // caller can drive this line. That is acceptable, but not because the route
    // is unlisted — obscurity is not the argument. It is acceptable because
    // Vercel already writes a request log for every one of those hits, so the
    // marginal cost is one extra line per request rather than a new channel,
    // and because the string is a CONSTANT: nothing the caller sends (header,
    // query, body) reaches the log, so there is no log-injection surface. A
    // once-per-process guard would buy back that one line at the price of a
    // worse failure — the line missing from exactly the nightly run an operator
    // goes looking for.
    if (!secret) {
      console.error(
        "[cron:quotations-cleanup] DISABLED CRON_SECRET is not set — every caller (including Vercel Cron) gets 401, so NO quotation will ever be purged and their Cloudinary images will keep accumulating. Set CRON_SECRET in the Vercel project env to enable the nightly cleanup."
      );
    }

    // Fails closed either way, and the RESPONSE is byte-identical in both
    // cases: an unauthorised caller must not be able to probe whether
    // CRON_SECRET is configured. The distinction lives in the server log only.
    if (!secret || auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
      const deleted = await purgeExpiredQuotations(RETENTION_DAYS);
      // Accounting documents (invoice / billing note / receipt / credit and
      // debit note) are real financial and tax records, unlike throwaway
      // quotation drafts. The owner's decision of 2026-12-14 replaced "never
      // auto-deleted": they are kept 6 years and then deleted, 30 days after
      // the owner is told — this job sends that 30-day notice (Q7.2, see
      // sendRetentionNotices below) and then does the deletion (Q7.3, see
      // runRetentionDeletes below).
      // `billingDeleted` is how many accounting DOCUMENTS that delete removed
      // tonight (0 until it has run, and when it fails). It keeps its old name
      // in the response shape for compatibility with anything parsing this
      // cron's JSON output.
      let billingDeleted = 0;
      const docNosPurged = 0; // Legacy: docNos are no longer purged to preserve conversion rate analytics.
      // Expired alert snoozes. A snoozed alert whose snooze has run out is
      // already being shown again by every query in crmStore — the row is dead
      // data nothing reads, and nothing has ever deleted one. The purge is
      // strictly conservative (see purgeExpiredAlertSnoozes): it only removes
      // rows the alert queries have already stopped honouring, so no alert
      // changes state because of this line.
      //
      // Deliberately NOT purged here, and not by accident:
      //   • `service_logs` — real service history, the record that a technician
      //     visited a customer. Never auto-deleted.
      //   • `used_docnos` — kept forever on purpose for conversion-rate
      //     analytics (see the NOTE at the top of this file).
      const snoozesPurged = await purgeExpiredAlertSnoozes();
      // Purchase orders older than RETENTION_DAYS are also purged. A printed
      // paper copy is kept by the office, so the DB row after 2 years is
      // redundant. Reuses the same retention window as quotations.
      const posPurged = await purgeExpiredPurchaseOrders(RETENTION_DAYS);
      // Login lockout rows whose 15-minute window has ended. Every failed
      // login writes one — for a made-up username too — and nothing else
      // deletes them; an ended window already counts as no failures, so no
      // login's outcome changes (see purgeExpiredLoginFailures).
      const loginFailuresPurged = await purgeExpiredLoginFailures();
      // The 30-day notice before accounting documents are deleted (Q7.2): the
      // sets that are due within 30 days go to the owner in one email with an
      // Excel list. It deletes nothing, and it is its OWN try/catch on purpose —
      // an email that will not go must not fail the cleanups above (the run
      // would be marked FAILED for something that is not theirs); it can only
      // DELAY a deletion, because the delete needs the notice on record. A
      // failure is logged here, and tomorrow's run tries again.
      let retentionNotice: RetentionNoticeResult["status"] | "failed" = "failed";
      let retentionSets = 0;
      let retentionDocs = 0;
      try {
        const notice = await sendRetentionNotices();
        retentionNotice = notice.status;
        retentionSets = notice.sets;
        retentionDocs = notice.documents;
      } catch (err) {
        console.error("[cron:quotations-cleanup] retention notice FAILED", err);
      }
      // The 6-year delete (Q7.3): only the sets the owner was told about (this
      // exact set, 30 or more days ago) and that are still exactly that set and
      // still due, each in its own transaction. Its OWN try/catch for the same
      // reason as the notice above — and it runs even when the notice failed,
      // because it never deletes a set without a notice already on record. A
      // failure here can only leave documents for tomorrow; it must not turn
      // the quotation purges (already done) into a FAILED run. When the owner
      // has paused the automatic delete (Q7.4a) both this and the notice above
      // do nothing: `retentionNotice` is "paused" and `retentionPaused` is true.
      let retentionDelete: "ok" | "failed" = "failed";
      let retentionDeletedSets = 0;
      let retentionWaiting = 0;
      let retentionMore = false;
      let retentionPaused = false;
      try {
        const removed = await runRetentionDeletes();
        retentionDelete = "ok";
        billingDeleted = removed.deletedDocs;
        retentionDeletedSets = removed.deletedSets;
        retentionWaiting = removed.waiting;
        retentionMore = removed.more;
        retentionPaused = removed.paused;
      } catch (err) {
        console.error("[cron:quotations-cleanup] retention delete FAILED", err);
      }
      // Structured success line so a MISSING nightly run is detectable in logs.
      console.log(
        `[cron:quotations-cleanup] ok deleted=${deleted} billingDeleted=${billingDeleted} docNosPurged=${docNosPurged} snoozesPurged=${snoozesPurged} posPurged=${posPurged} loginFailuresPurged=${loginFailuresPurged} retentionNotice=${retentionNotice} retentionSets=${retentionSets} retentionDocs=${retentionDocs} retentionDelete=${retentionDelete} retentionDeletedSets=${retentionDeletedSets} retentionWaiting=${retentionWaiting} retentionMore=${retentionMore} retentionPaused=${retentionPaused}`
      );
      return NextResponse.json({
        ok: true,
        deleted,
        billingDeleted,
        docNosPurged,
        snoozesPurged,
        posPurged,
        loginFailuresPurged,
        retentionNotice,
        retentionSets,
        retentionDocs,
        retentionDelete,
        retentionDeletedSets,
        retentionWaiting,
        retentionMore,
        retentionPaused,
      });
    } catch (err) {
      // Log then rethrow so withRoute returns 500 → Vercel marks the cron run
      // FAILED instead of the failure disappearing silently. (Note: withRoute
      // converts this into a 500 Response, so Next's onRequestError hook does NOT
      // fire for it — the structured log here + the failed-run status are the
      // signals; a future tracker should hook withRoute's 500 branch, not rely on
      // onRequestError for route handlers.)
      console.error("[cron:quotations-cleanup] FAILED", err);
      throw err;
    }
  }
);
