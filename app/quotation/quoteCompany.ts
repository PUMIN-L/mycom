// Seller identity (fixed per the business) — who a quotation is from. It lived inside `page.tsx`; the quotation paper
// (quotePaper.ts) prints it too, so it moved here, unchanged. The paper prints `name` and `address` only — the owner dropped
// the English name from it — while the page's own sheet still prints `nameEn`.
export const COMPANY = {
  name: "บริษัท โปรฟิน แล็บสเกล จำกัด",
  nameEn: "PROFIN LAB SCALE CO., LTD.",
  address:
    "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน\nตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000",
};
