// The quotation builder's ONE customer search: contacts and companies in a
// single list for a SearchableDropdown, so the salesperson types a name, a
// phone number or a province and does not first have to decide which of two
// pickers to open. Pure.
//
// The sub-line carries what tells namesakes apart (a contact's company and
// phone, a company's province and phone). What a typed search MATCHES is not
// the dropdown's own filter — that is a plain substring test on label and
// sub-line, which misses "0812345678" in "081-234-5678" and "กทม" in
// กรุงเทพมหานคร — but the rules /customers already uses (`matchesCustomerSearch`,
// `matchesCompanySearch`): phone by its digits, a province under any name.

import type { SearchableDropdownOption } from "../components/SearchableDropdown";
import {
  matchesCompanySearch,
  matchesCustomerSearch,
  provincesByCompany,
  type CompanyLike,
} from "../customers/listHelpers";
import { provinceName } from "../lib/thaiProvinces";
import { thCompare } from "../lib/thCompare";

/** What the list reads of a contact (`GET /api/customers?fields=list`). */
export interface PartyCustomer {
  id: string;
  name?: string | null;
  /** Their company's id — where the search finds the contact's province. */
  companyId?: string | null;
  companyName?: string | null;
  department?: string | null;
  email?: string | null;
  phone?: string | null;
}

/** What the list reads of a company (`GET /api/companies`). */
export interface PartyCompany {
  id: string;
  name?: string | null;
  province?: string | null;
  district?: string | null;
  subDistrict?: string | null;
  postalCode?: string | null;
  phone?: string | null;
}

export type PartyKind = "customer" | "company";

const clean = (v: string | null | undefined) => (v ?? "").trim();

/** "ผู้ติดต่อ · …": the kind first, then the parts that exist — no dangling " · ". */
const subLine = (kind: string, ...parts: (string | null | undefined)[]) =>
  [kind, ...parts.map(clean).filter(Boolean)].join(" · ");

/** A company as /customers' search reads it (no nulls). */
const asCompanyLike = (c: PartyCompany): CompanyLike => ({
  id: c.id,
  name: c.name ?? "",
  province: c.province ?? "",
  district: c.district ?? "",
  subDistrict: c.subDistrict ?? "",
  postalCode: c.postalCode ?? "",
  phone: c.phone ?? "",
});

/**
 * One option list: the contacts first, then the companies, each group in Thai
 * order by name. A value says which it is — `customer:<id>` / `company:<id>` —
 * because a contact's id and a company's id are from different tables and may
 * be equal. Rows without an id are left out: there is nothing to pick them by.
 *
 * With a `query`, only what it finds: a contact by name, company, department,
 * e-mail or phone, and by the province of the company it belongs to (as stored,
 * so "กทม" finds a contact of a กรุงเทพมหานคร company); a company by name,
 * district, province or postcode, or its phone. Phones match by their digits
 * ("0812345678", "081-234-5678" and "+66 81 234 5678" are one number); several
 * words may be found across the fields ("สมชาย ชลบุรี"). A blank query is the
 * whole list.
 */
export function partyOptions(
  customers: readonly PartyCustomer[],
  companies: readonly PartyCompany[],
  query = ""
): SearchableDropdownOption[] {
  const byLabel = (a: SearchableDropdownOption, b: SearchableDropdownOption) => thCompare(a.label, b.label);
  const searching = query.trim() !== "";
  const provinces = searching ? provincesByCompany(companies.map(asCompanyLike)) : null;

  const contacts = customers
    .filter((c) => clean(c.id))
    .filter(
      (c) =>
        !searching ||
        matchesCustomerSearch(
          {
            name: c.name ?? "",
            companyName: c.companyName ?? "",
            department: c.department ?? "",
            email: c.email ?? "",
            phone: c.phone ?? "",
          },
          query,
          undefined,
          (c.companyId && provinces?.get(c.companyId)) || undefined
        )
    )
    .map((c) => ({
      value: `customer:${c.id}`,
      label: clean(c.name),
      subLabel: subLine("ผู้ติดต่อ", c.companyName, c.phone),
    }))
    .sort(byLabel);

  const firms = companies
    .filter((c) => clean(c.id))
    .filter((c) => !searching || matchesCompanySearch(asCompanyLike(c), query))
    .map((c) => ({
      value: `company:${c.id}`,
      label: clean(c.name),
      subLabel: subLine("บริษัท", provinceName(c.province), c.phone),
    }))
    .sort(byLabel);

  return [...contacts, ...firms];
}

/** What a picked option value names, or null when it is not one `partyOptions`
 *  wrote. The id is everything after the FIRST colon (an id may hold one). */
export function parsePartyValue(value: string): { kind: PartyKind; id: string } | null {
  const at = value.indexOf(":");
  if (at < 0) return null;
  const kind = value.slice(0, at);
  const id = value.slice(at + 1);
  if ((kind !== "customer" && kind !== "company") || !id) return null;
  return { kind, id };
}
