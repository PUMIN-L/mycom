"use client";
import RequiredDialog from "../components/RequiredDialog";
import type { PoProblem } from "./poChecks";

/**
 * "กรอกข้อมูลให้ครบก่อน" — the pop-up a save, a print or a PDF of a purchase order meets while the supplier's name or the items are missing (the
 * two things `poBlockers` names; the owner, 2026-12-17). Since step S.1 the dialog itself is the shared [`RequiredDialog`](../components/RequiredDialog.tsx)
 * (the service job sheet uses it too); this only gives it the purchase order's sentence, so the page and its tests are exactly as they were.
 *
 * `problems` are the blockers, in reading order; ไปกรอก hands the FIRST of them to `onGo`.
 */
export default function PoRequiredDialog({
  problems,
  onClose,
  onGo,
}: {
  problems: PoProblem[];
  onClose: () => void;
  /** ไปกรอก: the FIRST of `problems`. */
  onGo: (first: PoProblem) => void;
}) {
  return <RequiredDialog intro="ก่อนบันทึก พิมพ์ หรือดาวน์โหลดใบสั่งซื้อ ต้องมี" problems={problems} onClose={onClose} onGo={onGo} />;
}
