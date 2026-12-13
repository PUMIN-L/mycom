// What the signature controls of the quotation do to the document (step 5.2): the picture of ผู้เสนอราคา (the
// salesperson), the tick that hides it, and ผู้อนุมัติ (the approver). Pure, so the rule below is pinned by a test
// (__tests__/lib/quotationSignatures.test.ts) instead of trusted to the page.
//
// THE RULE — the same as `creditDays` and `noCompany`: a quotation is one JSON blob, so one saved before these keys
// existed simply has none of them and must open with the SAME fingerprint (otherwise it would open as "unsaved"). A key
// is therefore written only when it holds something, and REMOVED (never `undefined` / `null` / `false` left behind)
// when it does not; and every function here hands back the very SAME object when nothing would change, so the page's
// dirty check never moves for no reason.
//
// A picture is a SNAPSHOT: the address the person had when it was picked. Changing a salesperson's picture later does
// not touch a quotation that was already saved, and a person who is deleted or renamed leaves old quotations as they
// were printed. Only an address that passes `isSignatureUrl` (a Cloudinary picture in the signatures folder) is ever
// stored — the server checks the cloud as well (api/quotations).

import { isSignatureUrl } from "../lib/uploadLimits";
import type { QuoteState } from "./quoteTypes";

/** A salesperson as these functions need them — the rows of GET /api/salespeople. */
export interface SignaturePerson {
  id: string;
  name: string;
  signatureUrl?: unknown;
}

/** The person's signature address, or undefined when they have none (or what they have is no signature address). */
export function signatureOf(person: { signatureUrl?: unknown } | null | undefined): string | undefined {
  const url = person?.signatureUrl;
  return typeof url === "string" && isSignatureUrl(url) ? url : undefined;
}

/** The keys of the document that the signatures own — all optional. */
type SignatureKey = "sellerSignatureUrl" | "hideSellerSignature" | "approverId" | "approverName" | "approverSignatureUrl";

/** `key` holds `value` — or is absent when `value` is undefined. Same object back when it already does. */
function withKey<K extends SignatureKey>(q: QuoteState, key: K, value: QuoteState[K]): QuoteState {
  if (value === undefined) {
    if (!(key in q)) return q;
    const next = { ...q };
    delete next[key];
    return next;
  }
  return q[key] === value ? q : { ...q, [key]: value };
}

/** ผู้เสนอราคา's picture: the address of the chosen salesperson's signature, or none (the key is removed). */
export function withSellerSignature(q: QuoteState, url: string | undefined): QuoteState {
  return withKey(q, "sellerSignatureUrl", url);
}

/** The tick "ไม่แสดงลายเซ็นผู้เสนอราคา": `true` when ticked, the key removed when not. */
export function withHideSellerSignature(q: QuoteState, hide: boolean): QuoteState {
  return withKey(q, "hideSellerSignature", hide ? true : undefined);
}

/**
 * ผู้อนุมัติ as picked: the person's id, name and picture — or `null` for "ไม่ใส่ลายเซ็น (เซ็นมือ)", which removes all
 * three keys. A person with no picture leaves `approverSignatureUrl` out: the paper still prints their name.
 */
export function withApprover(q: QuoteState, person: SignaturePerson | null): QuoteState {
  let next = q;
  next = withKey(next, "approverId", person ? person.id : undefined);
  next = withKey(next, "approverName", person ? person.name : undefined);
  next = withKey(next, "approverSignatureUrl", person ? signatureOf(person) : undefined);
  return next;
}

/**
 * What a NEW quotation is given once the salespeople (and the default approver) are known:
 *  - the remembered seller's picture, when a seller was picked (`sellerId`), no snapshot is there yet, and the person
 *    still has a picture;
 *  - the default approver, when the document has no approver key at all and the list still has that person.
 * Nothing else is touched, and nothing is ever written over what is there — the page calls it on a fresh document only.
 */
export function withDefaultSignatures(
  q: QuoteState,
  people: readonly SignaturePerson[],
  defaultApproverId: string | null,
): QuoteState {
  let next = q;

  if (next.sellerId && !("sellerSignatureUrl" in next)) {
    const seller = people.find((p) => p.id === next.sellerId);
    next = withSellerSignature(next, signatureOf(seller));
  }

  const hasApprover = "approverId" in next || "approverName" in next || "approverSignatureUrl" in next;
  if (!hasApprover && defaultApproverId) {
    const approver = people.find((p) => p.id === defaultApproverId);
    if (approver) next = withApprover(next, approver);
  }

  return next;
}
