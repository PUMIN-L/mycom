import { isOurSignatureUrl } from "./salesStore";

// The pictures a purchase order keeps in its data and PRINTS on a paper that goes to a supplier: the approver's signature picture (step D.1 —
// a snapshot of the address the person had when picked). A PO's data is client JSON, so only a picture in OUR signatures folder on OUR cloud
// is stored: anything else (another cloud, another folder, not an address at all, not even text) is taken out of the data and the save goes on
// without it — it is not refused. The same check as the salesperson's own picture (salesStore.isOurSignatureUrl) and the quotation's
// (api/quotations). Kept out of the route files, which export only their handlers.
const PICTURE_CHECKS = {
  approverSignatureUrl: isOurSignatureUrl,
} as const;

/** `data` with a signature picture that is not ours left out — the very same object when there is none to leave out. */
export function withoutForeignPoPictures<T>(data: T): T {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  const record = data as Record<string, unknown>;
  const bad = (Object.keys(PICTURE_CHECKS) as (keyof typeof PICTURE_CHECKS)[]).filter(
    (key) => key in record && !PICTURE_CHECKS[key](record[key]),
  );
  if (bad.length === 0) return data;
  const clean = { ...record };
  for (const key of bad) delete clean[key];
  return clean as T;
}
