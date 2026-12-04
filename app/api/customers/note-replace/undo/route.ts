import { NextRequest, NextResponse } from "next/server";
import { withRoute, requireAuth, jsonError } from "../../../../lib/apiHelpers";
import {
  NoteReplaceRefusedError,
  undoNoteReplace,
} from "../../../../lib/customerNoteSearchStore";
import type { NoteUndoItem } from "../../../../lib/customerNoteSearchStore";
import { readIdentityToken, validateUndoItemCount } from "../../../../lib/noteSearch";

/**
 * POST /api/customers/note-replace/undo
 *
 * Body: `{ items: [{ customerId, revisionId, expectedNote }] }` — one entry per
 * customer a word change just wrote, taken from that change's own answer
 * (`revisionId` is the snapshot of the note as it was; `expectedNote` is the
 * note the change wrote).
 *
 * "เลิกทำ" on /customers. It puts the old note back — but ONLY for a customer
 * whose note is still exactly what the change wrote. One edited since is named
 * in the answer and NOT overwritten. Every guard is enforced HERE and in the
 * store, not only in the browser:
 *
 *   • signed in, and a same-origin POST (`withRoute`);
 *   • the batch cap is a refusal, never a trim;
 *   • the revision must be that customer's own "customer" snapshot holding a
 *     note — a hand-built request cannot write somebody else's old note;
 *   • history first: the current note is snapshotted before it is overwritten,
 *     so the undo can itself be undone from the customer's history.
 *
 * THE ROUTE WRITES NOTHING ITSELF. It validates the envelope and hands one
 * transaction to `customerNoteSearchStore.undoNoteReplace`, whose only write
 * touches `customers.note` (and its `noteUpdatedAt` stamp) plus `revisions`.
 *
 * Answer: `{ restoredCount, refusedCount, results[] }` in submission order —
 * a 200 when at least one customer was restored, and a 400 with the SAME shape
 * when every one was refused, so the screen renders the reasons and not a
 * success toast for a request in which nothing happened.
 */
export const POST = withRoute(
  "เลิกทำการเปลี่ยนคำในบันทึกลูกค้าไม่สำเร็จ",
  async (request: NextRequest) => {
    await requireAuth();

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง", 400);
    }
    const payload = (body ?? {}) as Record<string, unknown>;

    const rawItems = payload.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      return jsonError("กรุณาระบุอย่างน้อย 1 รายที่ต้องการเลิกทำ", 400);
    }
    const countError = validateUndoItemCount(rawItems.length);
    if (countError) return jsonError(countError, 400);

    // READ VERBATIM, NOT SANITISED — identity tokens, compared against what is
    // stored (see "Values that cross a boundary" in `app/lib/noteSearch.ts`).
    const items: NoteUndoItem[] = rawItems.map((raw) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      return {
        customerId: readIdentityToken(item.customerId).trim(),
        revisionId: readIdentityToken(item.revisionId).trim(),
        expectedNote: readIdentityToken(item.expectedNote),
      };
    });

    let report;
    try {
      report = await undoNoteReplace(items);
    } catch (error) {
      // The store enforces the batch cap beside the statements it protects;
      // reaching this means the check above was bypassed.
      if (error instanceof NoteReplaceRefusedError) {
        return jsonError(error.message, 400);
      }
      throw error;
    }

    const everythingRefused =
      report.results.length > 0 && report.results.every((r) => r.status === "refused");

    return NextResponse.json(report, { status: everythingRefused ? 400 : 200 });
  }
);
