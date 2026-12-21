"use client";

// The site's footer, on every public page. White, with a thin line on top, and
// four columns (two on a tablet; on a phone the brand and the contact take a
// full row each): the logo, the menu, the three service pages, the contact.
// The width is CONTENT_WIDTH (components/home/homeStyles.ts), the site's new
// width — the older pages' wrapper class is not used here. The colours are the
// variables in globals.css, never hex codes.
//
// The logo is the one link home ("หน้าแรก" is not in the menu). LINE is ONE
// link: it opens the pop-up with the QR on a computer and the LINE app on a
// phone (useLineContact), and without JavaScript it simply goes to the LINE
// Official Account. The LINE ID is written by the pop-up only, never here.

import Image from "next/image";
import Link from "next/link";
import PhoneText from "./PhoneText";
import { LineBadge } from "./LineMark";
import Phrases from "./home/Phrases";
import { CONTENT_WIDTH } from "./home/homeStyles";
import { useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";
import { useAuth } from "../context/AuthContext";
import { useLineContact } from "../hooks/useLineContact";
import { LINE_URL } from "../lib/contact";
import { serviceByIcon, servicePath, type ServiceSlug } from "../lib/servicePages";
import LineQrModal from "./LineQrModal";
import BackToTopButton from "./BackToTopButton";

interface FooterProps {
  /** Live values from Settings (app/lib/companyInfo.ts) — this is a client
   * component, so the parent server component fetches them and passes them
   * down as props rather than this component reading them directly. A blank
   * one draws no line at all. */
  email: string;
  phone: string;
  address: string;
  /** Read on the server by the parent page. It arrives with the first paint, so
   * the contact block is already hidden in the delivered HTML — it used to be
   * fetched here on mount, which published the phone and LINE id for a moment
   * on every page before removing them again. */
  maintenanceOn: boolean;
}

const FOCUS_RING =
  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-orange)]";
// A link (or a line) in a column: 17px navy, 44px tall at the least, orange on hover.
const LINK =
  "min-h-11 items-center text-[17px] text-[var(--brand-navy)] hover:text-[var(--brand-orange-text)] " + FOCUS_RING;
// The title of a column: plain words, no capitals, no wide letter-spacing.
const TITLE = "mb-1.5 text-[17px] leading-[1.7] font-bold text-[var(--brand-navy)]";

// Where a phone may cut each Thai service name — the places the design cuts them.
// Thai has no spaces and a browser cuts it wherever its word list allows, which
// splits "เครื่อง" from "มือ" and "สอบ" from "เทียบ". Each entry is the start of
// the name, and the name is drawn in two phrases (Phrases) split just after it.
// A name that does not start with it (English, Chinese, or reworded) is drawn as it is.
const SERVICE_NAME_CUTS: Record<ServiceSlug, string> = {
  "equipment-sales": "จำหน่าย",
  "calibration-repair": "ซ่อมบำรุง",
  "lab-design-construction": "ออกแบบและ",
};

function cutServiceName(name: string, slug: ServiceSlug): string {
  const head = SERVICE_NAME_CUTS[slug];
  return name.startsWith(head) && name.length > head.length ? head + "\u200b" + name.slice(head.length) : name;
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
  // resolve on the home page itself. No "หน้าแรก": the logo is that link.
  const menuLinks = [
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

  // The three service pages, in the order the home page lists them.
  const serviceLinks = translations.services.items.flatMap((item) => {
    const page = serviceByIcon(item.icon);
    return page ? [{ href: servicePath(page.slug), label: cutServiceName(t(item.title), page.slug) }] : [];
  });

  const phoneText = phone.trim();
  const emailText = email.trim();
  const addressText = address.trim();

  return (
    <>
    {/* "Back to top" for a page longer than one screen — here, above the footer
        on the page's own background (the layout's copy would land below it).
        data-site-footer tells the layout's copy to stand down. */}
    <BackToTopButton />
    <footer data-site-footer className="border-t border-[var(--brand-line)] bg-white">
      <div className={`${CONTENT_WIDTH} pt-14 pb-7`}>
        <div className="grid grid-cols-2 gap-x-5 gap-y-2 min-[760px]:gap-x-10 min-[760px]:gap-y-7 min-[1000px]:grid-cols-[1.3fr_1fr_1.2fr_1.3fr] min-[1000px]:gap-10">
          {/* Brand: the one link home — the logo and the two names. */}
          <div className="col-span-2 mb-6 min-w-0 min-[760px]:col-span-1 min-[760px]:mb-0">
            <Link href="/" className={`flex w-fit min-h-11 items-center gap-3 ${FOCUS_RING}`}>
              <Image
                src="/images/profin-logo-3.png"
                alt=""
                width={300}
                height={548}
                sizes="24px"
                className="block h-10 w-auto min-[760px]:h-11"
              />
              <span className="block leading-[1.2]">
                <span className="block text-[17px] font-bold tracking-[.06em] text-[var(--brand-navy)]">PROFIN LAB SCALE</span>
                <span className="mt-px block text-[14px] leading-[1.5] text-[var(--brand-text-soft)]">โปรฟิน แล็บสเกล</span>
              </span>
            </Link>
          </div>

          {/* Menu */}
          <nav aria-label={t(translations.footer.menu)} className="min-w-0">
            <p className={TITLE}>{t(translations.footer.menu)}</p>
            <ul role="list">
              {menuLinks.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className={`flex ${LINK}`}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* The three service pages */}
          <nav aria-label={t(translations.nav.services)} className="min-w-0">
            <p className={TITLE}>{t(translations.nav.services)}</p>
            <ul role="list">
              {serviceLinks.map((link) => (
                <li key={link.href}>
                  {/* Phrases: a phone breaks a Thai name between its two parts (SERVICE_NAME_CUTS); text-balance cuts an English one into two even lines. */}
                  <Link href={link.href} className={`flex text-balance ${LINK}`}>
                    {/* In a span of its own: a flex link would make every phrase a flex item of its own. */}
                    <span>
                      <Phrases text={link.label} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Contact */}
          <div className="col-span-2 mt-3.5 min-w-0 min-[760px]:col-span-1 min-[760px]:mt-0">
            <p className={TITLE}>{t(translations.nav.contact)}</p>
            {hideContact ? (
              <p className="py-2 text-[17px] leading-[1.7] text-[var(--brand-text-soft)]">ข้อมูลการติดต่อไม่พร้อมใช้งานในขณะนี้</p>
            ) : (
              <>
                {/* The numbers are tel: links (tap to call on a phone). */}
                {phoneText && (
                  <p className="flex min-h-11 items-center text-[17px] text-[var(--brand-navy)]">
                    <span>
                      <PhoneText phone={phoneText} linkClassName={`inline-flex ${LINK}`} />
                    </span>
                  </p>
                )}
                {/* break-all: a long e-mail wraps on a phone instead of running off the screen. */}
                {emailText && (
                  <a href={`mailto:${emailText}`} className={`flex break-all ${LINK}`}>
                    {emailText}
                  </a>
                )}
                {addressText && (
                  <p className="py-2 text-[17px] leading-[1.7] text-[var(--brand-navy)]">
                    {/* Phrases: a phone breaks the address between its parts ("ถนนงามวงศ์วาน" / "ตำบลบางเขน"), never inside one. */}
                    <Phrases text={addressText} />
                  </p>
                )}
                {/* Hidden with the rest while maintenance mode is on, so the pop-up below cannot be reached then. */}
                <a
                  href={LINE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleLineClick}
                  className={`flex gap-2.5 ${LINK}`}
                >
                  <LineBadge />
                  <span>{t(translations.hero.ctaLine)}</span>
                </a>
              </>
            )}
          </div>
        </div>

        {/* Bottom bar */}
        <div className="mt-10 border-t border-[var(--brand-line)] pt-[22px]">
          <p className="text-[15px] leading-[1.7] text-[var(--brand-navy)]">{t(translations.footer.copyright)}</p>
        </div>
      </div>

      {/* Only reachable through the LINE link above, which is itself hidden
          while maintenance mode is on — so this cannot become a way around that. */}
      <LineQrModal isOpen={isLineModalOpen} onClose={closeLineModal} />
    </footer>
    </>
  );
}
