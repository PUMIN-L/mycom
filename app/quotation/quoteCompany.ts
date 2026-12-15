// Seller identity (fixed per the business) — who a quotation is from. It lived inside `page.tsx`; the quotation paper
// (quotePaper.ts) prints it too, so it moved here, unchanged. The paper prints `name`, `address` and `taxId` — the owner dropped
// the English name from it — while the page's own sheet still prints `nameEn`.
export const COMPANY = {
  name: "บริษัท โปรฟิน แล็บสเกล จำกัด",
  nameEn: "PROFIN LAB SCALE CO., LTD.",
  address:
    "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน\nตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000",
  // Our tax id — ONE fixed number on every quotation, old ones too (the owner, 2026-12-15: "0125569024424
  // เลขประจำตัวผู้เสียภาษีของบริษัทในใบเสนอราคาให้ใช้เลขนี้"). 13 digits, no dashes; the form shows it grouped (`formatTaxId`),
  // the paper plain. A quotation's own `companyTaxId` is no longer read for it.
  taxId: "0125569024424",
};
