"use client";

// The closing box under /catalog's list: "need a price or advice?", with the two
// ways to ask (a link to the quotation request and the LINE button) and the
// phone. It is the first thing a visitor can do after reading a catalog, and
// until now the page ended on the last card.
//
// The same two buttons as the home page's last call (HomeLastCall): the orange
// "ขอใบเสนอราคา" with navy words, and the navy-outline LINE button, which does
// what the hero's does (useLineContact: the pop-up with the QR on a computer,
// the LINE app on a phone — the LINE ID is written by the pop-up only).
//
// MAINTENANCE MODE: the same rule as the Footer (`hideContact`, read its long
// comment): while the flag is on and nobody is logged in, no route to reach the
// company is shown on a page left browsable — so this box renders NOTHING then.
// The layout reads the flag on the server and hands it down (a client fetch here
// would show the phone for a moment before removing it). The planned
// maintenance-mode removal deletes the `maintenanceOn` prop with the check.
//
// Rendered by catalog/layout.tsx after {children}, so the box is not part of the
// ISR page or of loading.tsx's skeleton: it is there while the list loads.

import Link from "next/link";
import { useAuth } from "../context/AuthContext";
import { useLineContact } from "../hooks/useLineContact";
import { useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";
import LineQrModal from "../components/LineQrModal";
import { LineBadge } from "../components/LineMark";
import PhoneText from "../components/PhoneText";

const BUTTON =
  "inline-flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-[10px] px-6 text-[17px] font-bold whitespace-nowrap focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-orange)] md:w-auto";

export default function CatalogContact({ phone, maintenanceOn }: { phone: string; maintenanceOn: boolean }) {
  const t = useT();
  const { isLoggedIn } = useAuth();
  const { isLineModalOpen, closeLineModal, handleLineClick } = useLineContact();

  // After the hooks: a component may not return before them.
  if (maintenanceOn && !isLoggedIn) return null;

  const phoneText = phone.trim();

  return (
    <div className="section-wrapper">
      <section aria-labelledby="catalog-contact-title" className="mx-auto mt-16 max-w-5xl">
        <div className="flex flex-col gap-7 rounded-2xl bg-[var(--brand-peach)] px-6 py-9 md:flex-row md:items-center md:justify-between md:gap-10 md:px-12 md:py-12">
          <div className="min-w-0 md:max-w-xl">
            <h2
              id="catalog-contact-title"
              className="text-balance text-2xl font-bold leading-snug text-[var(--brand-navy)] md:text-3xl"
            >
              {t(translations.catalogPage.contactTitle)}
            </h2>
            <p className="mt-3 text-pretty text-lg leading-[1.7] text-[var(--brand-navy)]">
              {t(translations.catalogPage.contactText)}
            </p>
            {phoneText !== "" && (
              <p className="mt-3 text-lg leading-[1.7] text-[var(--brand-navy)]">
                {t(translations.catalogPage.orCall)}{" "}
                <PhoneText
                  phone={phoneText}
                  // nowrap: a number must never break inside itself on a narrow phone;
                  // the line may only break between numbers (after the comma or space).
                  linkClassName="font-bold whitespace-nowrap underline underline-offset-4 hover:text-[var(--brand-orange-text)] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-orange)]"
                />
              </p>
            )}
          </div>

          <div className="flex flex-col gap-3.5 md:shrink-0">
            <Link
              href="/contact"
              className={`${BUTTON} bg-[var(--brand-orange)] text-[var(--brand-navy)] hover:bg-[var(--brand-orange-hover)]`}
            >
              {t(translations.home.askQuotation)}
            </Link>
            <button
              type="button"
              onClick={handleLineClick}
              className={`${BUTTON} gap-2.5 border-2 border-[var(--brand-navy)] text-[var(--brand-navy)] hover:bg-white`}
            >
              <LineBadge />
              {t(translations.hero.ctaLine)}
            </button>
          </div>
        </div>

        <LineQrModal isOpen={isLineModalOpen} onClose={closeLineModal} />
      </section>
    </div>
  );
}
