// Shared contact details — the single source of truth used by the Contact
// section, the Footer, the LINE modal and the product showcase pages, so the
// LINE / email shown everywhere stay in sync.
//
// LINE is the company's LINE Official Account (owner, 2026-12-16): one add-friend
// link and the owner's own QR image of it. There is no PERSONAL LINE ID any
// more — __tests__/lib/lineOfficialOnly.test.ts keeps it out of the source. The
// Official Account's own ID (LINE_OA_ID) is shown beside the QR, for a visitor
// who cannot scan it.
//
// Pure constants only — safe to import from server and client components.

/**
 * The LINE Official Account's add-friend link — what the QR image encodes. On a
 * phone it opens the LINE app.
 */
export const LINE_URL = "https://lin.ee/ucMv0v9";

/**
 * The LINE Official Account's own ID — what a visitor types in the LINE app's
 * friend search when the QR cannot be scanned. It is the same account LINE_URL
 * opens (not a personal LINE ID).
 */
export const LINE_OA_ID = "@598bhfvv";

/** The owner's QR image of LINE_URL, a file in public/ (served as it is). */
export const LINE_QR_IMAGE = "/images/line-oa-qr.png";

/** LINE_QR_IMAGE's own pixel size (it is square) — the file is 540 x 540. */
export const LINE_QR_SIZE = 540;

/**
 * The company's registered (legal) name, as the /contact page's company card
 * shows it. It is the same name as `COMPANY.name` in app/quotation/quoteCompany.ts
 * (the seller on every quotation); __tests__/lib/contact.test.ts keeps the two equal.
 * It is repeated here, not imported, so the public site's contact details do not depend on the quotation feature.
 */
export const COMPANY_LEGAL_NAME = "บริษัท โปรฟิน แล็บสเกล จำกัด";

/**
 * The company's tax id, 13 digits with no dashes (show it with `formatTaxId`).
 * The same number as `COMPANY.taxId` in app/quotation/quoteCompany.ts, the one fixed
 * id on every quotation; __tests__/lib/contact.test.ts keeps the two equal.
 */
export const COMPANY_TAX_ID = "0125569024424";

// Fallback default only — the live, admin-editable value is
// settingsStore.getContactEmail(). Company address/phone used to live here
// too (COMPANY_ADDRESS/COMPANY_ADDRESS_QUERY) but are now fully owned by
// app/lib/settingsStore.ts (getCompanyProfile) / app/lib/companyInfo.ts
// (cached public read), editable from /settings.
export const CONTACT_EMAIL = "ampumin@gmail.com";
