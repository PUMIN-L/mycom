// What the job sheet's two writers of paper share: the builder (`/service-job` — the sheet as issued) and the register's PDF of a finished sheet
// (`useFinishedJobPdf`). Pure.

// Our ADDRESS and PHONE as the sheet prints them are the admin-editable ones
// from the company profile in /settings (GET /api/settings/company-profile);
// these are the fallback for the seconds before that fetch lands or if it
// fails — a job sheet must print with an address either way. (Our NAME, tax id
// and logo are fixed, and live with the paper: jobSheetParts / quoteCompany.)
export const SHEET_COMPANY_FALLBACK = {
  address:
    "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน ตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000",
  phone: "062-012-9895",
};

/** The name the sheet goes by as a file — `ServiceJob-<number>`, made safe for a
 *  file system. */
export function jobFileBase(docNo: string): string {
  return `ServiceJob-${(docNo || "document").replace(/[^\w.-]/g, "_")}`;
}

/** Two animation frames: a state change made just before has been committed
 *  AND painted by the time this resolves. */
export function nextPaint(): Promise<void> {
  return new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );
}

/** The people the paper names: the main contact first, then the others in their order, nobody twice. Names and phones are the customer list's; an id
 *  that is not in it has no line. */
export function sheetContacts(
  mainId: string,
  additionalIds: string[],
  customers: { id: string; name?: string; phone?: string }[]
): { name: string; phone: string }[] {
  const ids = [mainId, ...additionalIds].filter(Boolean);
  const seen = new Set<string>();
  const result: { name: string; phone: string }[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const c = customers.find((r) => r.id === id);
    if (c) result.push({ name: c.name || "", phone: c.phone || "" });
  }
  return result;
}
