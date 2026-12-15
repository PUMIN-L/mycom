// The step after a company is picked in the quotation builder: the contact is
// chosen next — unless the company has exactly one, who is then filled in
// automatically (the owner, 2026-12-15). Pure.

import { thCompare } from "../lib/thCompare";

/** What the step reads of a contact (`GET /api/customers?fields=list`). */
export interface CompanyContact {
  id: string;
  name?: string | null;
  companyId?: string | null;
  phone?: string | null;
  email?: string | null;
}

/** The "type a name that is not in the list" choice of the contact picker: a value
 *  that is never the id of a contact. */
export const CONTACT_TYPED_OWN = "__typed_own__";

/**
 * The contacts of ONE company, by name in Thai order. A contact with no name is
 * nobody to call by, and one with no id is nobody to pick by, so both are left
 * out; no company id (a blank one is not "the company of" a contact without one)
 * means nobody. The rows it was given are not changed.
 */
export function contactsOfCompany<T extends CompanyContact>(customers: readonly T[], companyId: string): T[] {
  if (!companyId) return [];
  return customers
    .filter(
      (c) =>
        c.companyId === companyId &&
        String(c.id ?? "").trim() !== "" &&
        String(c.name ?? "").trim() !== ""
    )
    .sort((a, b) => thCompare(String(a.name), String(b.name)));
}

/**
 * What filling a contact into the document writes — the rules of picking that
 * contact: the contact's name and id; their phone, else the company's, else what
 * the document had; their e-mail, else what the document had. The company is
 * not touched here.
 */
export function contactFields(
  c: CompanyContact,
  company: { phone?: string | null } | null | undefined,
  prev: { customerPhone: string; customerEmail: string }
): { customerContact: string; customerId: string; customerPhone: string; customerEmail: string } {
  return {
    customerContact: String(c.name ?? ""),
    customerId: String(c.id ?? ""),
    customerPhone: c.phone || company?.phone || prev.customerPhone,
    customerEmail: c.email || prev.customerEmail,
  };
}
