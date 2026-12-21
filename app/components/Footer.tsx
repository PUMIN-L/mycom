"use client";

import Link from "next/link";
import PhoneText from "./PhoneText";
import { useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";
import { useAuth } from "../context/AuthContext";
import { useLineContact } from "../hooks/useLineContact";
import { LINE_URL } from "../lib/contact";
import LineQrModal from "./LineQrModal";
import BackToTopButton from "./BackToTopButton";

interface FooterProps {
  /** Live values from Settings (app/lib/companyInfo.ts) — this is a client
   * component, so the parent server component fetches them and passes them
   * down as props rather than this component reading them directly. */
  email: string;
  phone: string;
  address: string;
  /** Read on the server by the parent page. It arrives with the first paint, so
   * the contact block is already hidden in the delivered HTML — it used to be
   * fetched here on mount, which published the phone and LINE id for a moment
   * on every page before removing them again. */
  maintenanceOn: boolean;
}

export default function Footer({ email, phone, address, maintenanceOn }: FooterProps) {
  const t = useT();
  const { isLoggedIn } = useAuth();
  const { isLineModalOpen, closeLineModal, handleLineClick } = useLineContact();

  // When maintenance mode is on, hide phone/LINE/address from non-admin
  // visitors — the admin still sees everything.
  //
  // DELIBERATELY SITE-WIDE, on every page Footer is mounted on
  // (/, /contact, /catalog, /about, /showcase/[id]) — NOT limited to the two
  // paths `MaintenanceOverlay` full-screen-blocks. The overlay leaves
  // /catalog, /about and /showcase browsable on purpose (an earlier version
  // of this file scoped the hiding to match, on the reasoning that a page
  // left open should stay FULLY open) — but the owner confirmed the actual
  // intent is the opposite: those pages stay browsable, while every route to
  // actually reach the company (phone, LINE) disappears from them too. Do
  // not re-add a path check here without asking again; the reasoning
  // changed once already.
  const hideContact = maintenanceOn && !isLoggedIn;

  // Home-section anchors need the leading "/" so they work from any page
  // (navigate to home, then scroll) — matching the Navbar. Without it they only
  // resolve on the home page itself.
  const quickLinks = [
    { href: "/", label: t(translations.nav.home) },
    { href: "/#services", label: t(translations.nav.services) },
    // The full catalog page, not the home page's category sheet: on every page,
    // this is the link that puts every product one click from anywhere
    // (app/products).
    { href: "/products", label: t(translations.nav.products) },
    { href: "/catalog", label: t(translations.nav.catalog) },
    { href: "/about", label: t(translations.nav.about) },
    // { href: "/#clients", label: t(translations.nav.clients) },
    // Contact is a standalone page (not a home section) — match the Navbar.
    { href: "/contact", label: t(translations.nav.contact) },
    // The admin hub. Written out here, not read from AdminHomeButton: Footer is
    // on every public page, and that import would put the admin buttons in
    // everybody's JavaScript (__tests__/components/Footer.test.tsx checks the link).
    ...(isLoggedIn ? [{ href: "/lol", label: "Content" }] : []),
  ];

  return (
    <>
    {/* "Back to top" for a page longer than one screen — here, above the dark
        area on the page's own background (the layout's copy would land below
        the footer). data-site-footer tells the layout's copy to stand down. */}
    <BackToTopButton />
    <footer data-site-footer className="bg-[#2d2e38] text-white pt-24 pb-12">
      <div className="section-wrapper">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-16 mb-20">
          {/* Brand Column */}
          <div className="md:col-span-1">
            <Link href="/" className="flex items-center gap-3 mb-8 group cursor-pointer">
              <div className="w-12 h-12 flex items-center justify-center bg-[var(--accent)] text-white font-serif italic font-bold text-2xl transition-transform group-hover:scale-110">
                PF
              </div>
              <div className="flex flex-col">
                <span className="text-xl font-serif font-bold tracking-tight group-hover:text-[var(--accent)] transition-colors">
                  PROFIN LAB SCALE
                </span>
                <span className="text-sm font-semibold text-white/80">
                  โปรฟิน แล็บสเกล
                </span>
                <span className="text-xs uppercase  text-[var(--accent)] font-medium">
                  Premium Testing Equipments
                </span>
              </div>
            </Link>
            <p className="text-white/60 text-base leading-relaxed font-light">
              {t(translations.footer.description)}
            </p>
            <p className="text-white/40 text-sm mt-4">บริษัท โปรฟิน แล็บสเกล จำกัด</p>
          </div>

          {/* Navigation Column */}
          <div>
            <h3 className="text-xl font-bold uppercase tracking-[0.4em] text-[var(--accent)] mb-8">
              {t(translations.footer.quickLinks)}
            </h3>
            <ul className="space-y-4">
              {quickLinks.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-white/70 hover:text-white transition-all text-base font-light flex items-center group"
                  >
                    <span className="w-0 h-[1px] bg-[var(--accent)] transition-all group-hover:w-4 group-hover:mr-3" />
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Contact Column */}
          <div>
            <h3 className="text-xl font-bold uppercase tracking-[0.4em] text-[var(--accent)] mb-8">
              {t(translations.footer.contactInfo)}
            </h3>
            <div className="space-y-6 text-white/70 text-base font-light">
              {hideContact ? (
                <p className="leading-relaxed text-white/40 italic">ข้อมูลการติดต่อไม่พร้อมใช้งานในขณะนี้</p>
              ) : (
                <>
                  <p className="leading-relaxed">{address}</p>
                  <div className="space-y-2">
                    {/* The numbers are tel: links (tap to call on a phone);
                        min-w-0 + break-all so a long email wraps on a phone
                        instead of running off the screen. */}
                    <p className="flex items-center gap-3">
                      <span className="text-[var(--accent)]">P:</span>
                      <span><PhoneText phone={phone} linkClassName="hover:text-white transition-colors" /></span>
                    </p>
                    <p className="flex items-center gap-3 min-w-0">
                      <span className="text-[var(--accent)]">E:</span> <span className="min-w-0 break-all">{email}</span>
                    </p>
                    <p className="flex items-center gap-3">
                      <span className="text-[var(--accent)]">L:</span>
                      <a href={LINE_URL} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">LINE Official</a>
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Social/CTA Column — hide LINE button during maintenance */}
          <div>
            <h3 className="text-xl font-bold uppercase tracking-[0.4em] text-[var(--accent)] mb-8">
              Connect
            </h3>
            <div className="flex gap-4">
              {!hideContact && (
                <button
                  type="button"
                  onClick={handleLineClick}
                  className="w-12 h-12 border border-white/20 flex items-center justify-center hover:bg-white hover:text-footer transition-all cursor-pointer"
                  aria-label="LINE"
                >
                  <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current">
                    <path d="M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63h2.386c.346 0 .627.285.627.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63.346 0 .628.285.628.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.282.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314" />
                  </svg>
                </button>
              )}
              {!hideContact && (
                <a
                  href={`mailto:${email}`}
                  className="w-12 h-12 border border-white/20 flex items-center justify-center hover:bg-white hover:text-footer transition-all"
                  aria-label="Email"
                >
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
                  </svg>
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-8 border-t border-white/10 flex flex-col md:flex-row items-center justify-between gap-4">
          <p className="text-xl text-white/40 uppercase tracking-widest">
            {t(translations.footer.copyright)}
          </p>

          {/* Admin Login / Logout */}
          {/* 
          {isLoggedIn ? (
            <div className="flex items-center gap-3">
              <span className="text-xs text-white/40 uppercase tracking-widest">
                {user?.username}
              </span>
              <button
                onClick={logout}
                className="px-4 py-2 text-xs font-bold uppercase tracking-widest border border-white/20 text-white/50 hover:border-red-400 hover:text-red-400 transition rounded"
              >
                Logout
              </button>
            </div>
          ) : (
            <Link
              href={LOGIN_PATH}
              className="px-4 py-2 text-xs font-bold uppercase tracking-widest border border-white/20 text-white/50 hover:border-[var(--accent)] hover:text-[var(--accent)] transition rounded"
            >
              Admin Login
            </Link>
          )}
          */}
        </div>
      </div>

      {/* Only reachable through the LINE button above, which is itself hidden
          while maintenance mode is on — so this cannot become a way around that. */}
      <LineQrModal isOpen={isLineModalOpen} onClose={closeLineModal} />
    </footer>
    </>
  );
}
