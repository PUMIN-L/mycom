// What the ผู้อนุมัติ picker of the purchase order does to the document (step D.2) and the rows it offers. Pure, so the rule below is pinned by a
// test (__tests__/lib/poApprover.test.ts) instead of trusted to the page. It mirrors the quotation's `withApprover` (quotation/signatures.ts) for the
// PO's three keys, `approverId`, `approverName` and `approverSignatureUrl` (poTypes.ts).
//
// THE RULE — the same as the quotation's: a purchase order is one JSON blob, so one saved before these keys existed simply has none of them and must
// open with the SAME fingerprint. A key is therefore written only when it holds something, and REMOVED (never `undefined` / `null` / "" left behind)
// when it does not; and `withPoApprover` hands back the very SAME object when nothing would change.
//
// The picture is a SNAPSHOT: the address the person had when picked. Changing a salesperson's picture later does not touch a PO already saved. Only an
// address that passes `signatureOf` (a Cloudinary picture in the signatures folder) is ever stored — the server checks the cloud as well
// (`withoutForeignPoPictures`), since the paper goes to a supplier.
import type { SearchableDropdownOption } from "../components/SearchableDropdown";
import { thCompare } from "../lib/thCompare";
import { signatureOf, type SignaturePerson } from "../quotation/signatures";
import type { PoState } from "./poTypes";

/** The keys of the purchase order that the approver owns — all optional. */
type ApproverKey = "approverId" | "approverName" | "approverSignatureUrl";

/** `key` holds `value` — or is absent when `value` is undefined. Same object back when it already does. */
function withKey<K extends ApproverKey>(po: PoState, key: K, value: PoState[K]): PoState {
  if (value === undefined) {
    if (!(key in po)) return po;
    const next = { ...po };
    delete next[key];
    return next;
  }
  return po[key] === value ? po : { ...po, [key]: value };
}

/**
 * ผู้อนุมัติ as picked: the person's id, name and picture — or `null` for "ไม่ใส่ลายเซ็น (เซ็นมือ)", which removes all three keys. A person with no
 * picture leaves `approverSignatureUrl` out: the paper still prints their name's block, with a line to sign on.
 */
export function withPoApprover(po: PoState, person: SignaturePerson | null): PoState {
  let next = po;
  next = withKey(next, "approverId", person ? person.id : undefined);
  next = withKey(next, "approverName", person ? person.name : undefined);
  next = withKey(next, "approverSignatureUrl", person ? signatureOf(person) : undefined);
  return next;
}

/**
 * What a NEW purchase order is given once the salespeople and the default approver (the quotation's setting, `GET /api/salespeople/default-approver`)
 * are known — the quotation's `withDefaultSignatures`, for the approver only: the default person is picked (`withPoApprover`) when
 *  - the PO has NONE of the three approver keys (the admin's own choice, even "เซ็นมือ" once it has been written, is never written over — and a PO
 *    that was saved with an approver keeps it),
 *  - `defaultApproverId` is a non-empty text, and
 *  - the list still has that person (a default who has been deleted since leaves the PO without an approver, silently).
 * Anything else: the very SAME object comes back. The page calls it on a FRESH PO only (never a viewed one, never a replacement — it keeps the old
 * PO's approver), and not at all once the admin has picked in the approver's picker.
 */
export function withDefaultPoApprover(
  po: PoState,
  people: readonly SignaturePerson[],
  defaultApproverId: string | null | undefined,
): PoState {
  const hasApprover = "approverId" in po || "approverName" in po || "approverSignatureUrl" in po;
  if (hasApprover || typeof defaultApproverId !== "string" || defaultApproverId === "") return po;
  const approver = people.find((p) => p.id === defaultApproverId);
  return approver ? withPoApprover(po, approver) : po;
}

/**
 * The rows of the ผู้อนุมัติ picker, as the quotation's picker has them: nobody (to sign by hand) first, then every salesperson ก→ฮ saying whether
 * there is a picture to print. An approver the list no longer has (deleted since) is still a row, by the name the PO was saved with, so the stored
 * choice is never shown as blank.
 */
export function poApproverOptions(
  people: readonly SignaturePerson[],
  po: Pick<PoState, "approverId" | "approverName">,
): SearchableDropdownOption[] {
  return [
    { value: "", label: "ไม่ใส่ลายเซ็น (เซ็นมือ)" },
    ...(po.approverId && !people.some((p) => p.id === po.approverId)
      ? [{ value: po.approverId, label: po.approverName || po.approverId, subLabel: "ไม่อยู่ในรายชื่อพนักงานขายแล้ว" }]
      : []),
    ...[...people]
      .sort((a, b) => thCompare(a.name, b.name))
      .map((p) => ({
        value: p.id,
        label: p.name,
        subLabel: signatureOf(p) ? "มีรูปลายเซ็น" : "ยังไม่มีรูปลายเซ็น — จะเว้นเส้นให้เซ็นมือ",
      })),
  ];
}
