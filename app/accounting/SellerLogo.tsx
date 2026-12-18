/** The website's own logo — the file the site's header shows. */
export const SELLER_LOGO_SRC = "/images/profin-logo-3.png";

/**
 * The website's small logo in front of our company's name — NO paper uses it
 * any more. The owner asked for it on every paper this module prints on
 * 2026-11-20 (invoice / tax invoice, receipt, billing note, credit note); on
 * 2026-12-18 the new PROFINLAB logo went ABOVE the name instead, on the five
 * accounting papers and on the commission payout paper, as the quotation, the
 * purchase order and the job sheet have it (`logoAbove` = `BUILTIN_LOGO_URL`,
 * see SheetPaper). It stays only as SheetPaper's fallback: a paper that passes
 * no `logoAbove` still gets this logo beside the name. A plain <img>, as on the
 * quotation's paper: a printed page wants the file itself, loaded at once,
 * not next/image's lazy, resized copy. Its width is fixed in millimetres, as
 * the quotation's is, so it prints the same size whatever the screen.
 */
export default function SellerLogo() {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={SELLER_LOGO_SRC}
      alt="โลโก้บริษัท"
      className="shrink-0 object-contain"
      style={{ width: "11mm", height: "auto" }}
    />
  );
}
