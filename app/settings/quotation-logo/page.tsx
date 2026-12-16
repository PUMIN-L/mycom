import QuotationLogoSettings from "./QuotationLogoSettings";

// /settings/quotation-logo — the library of quotation logos (the owner, 2026-12-16). Behind the login proxy
// (`/settings/:path*`); the page itself is QuotationLogoSettings, and the helpers and cards sit beside it.
export default function QuotationLogoPage() {
  return <QuotationLogoSettings />;
}
