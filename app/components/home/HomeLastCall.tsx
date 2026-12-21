"use client";

// The home page's last call: a peach panel with a question, two buttons — a link
// to the quotation request (/contact) and a "chat via LINE" button — and our own
// product photo standing on the bottom edge of the panel.
//
// The LINE button does what the hero's does: useLineContact + LineQrModal (the
// pop-up with the QR on a computer, the LINE app itself on a phone). The LINE ID
// is written by the pop-up only, never here.
//
// Maintenance mode: nothing special here; MaintenanceOverlay covers the whole home page, as it does the hero's LINE button.
//
// The photo is decoration (alt=""): the words say everything. From 760px it is in
// the second column, cut by the bottom edge (translate down, the panel clips);
// on a phone it sits below the buttons in a 230px box, centred, its top at the
// top. The colours are the variables in globals.css, the width is CONTENT_WIDTH.

import Image from "next/image";
import Link from "next/link";
import LineQrModal from "../LineQrModal";
import { LineBadge } from "../LineMark";
import { useLineContact } from "../../hooks/useLineContact";
import { useT } from "../../i18n/LanguageContext";
import { translations } from "../../i18n/translations";
import Phrases from "./Phrases";
import { CONTENT_WIDTH } from "./homeStyles";

const BUTTON =
  "inline-flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-[10px] text-[17px] font-bold whitespace-nowrap focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-orange)] min-[760px]:w-auto";

export default function HomeLastCall() {
  const t = useT();
  const { isLineModalOpen, closeLineModal, handleLineClick } = useLineContact();

  return (
    <section className="bg-white pb-14 min-[760px]:pb-24">
      <div className={CONTENT_WIDTH}>
        <div className="relative grid grid-cols-1 overflow-hidden rounded-[14px] bg-[var(--brand-peach)] min-[760px]:min-h-[440px] min-[760px]:grid-cols-[1.2fr_.8fr] min-[1000px]:grid-cols-[1.15fr_.85fr]">
          <div className="px-6 pt-9 min-[760px]:self-center min-[760px]:py-16 min-[760px]:pr-0 min-[760px]:pl-10 min-[1000px]:pl-18">
            <h2 className="text-balance text-[28px] font-bold leading-[1.3] text-[var(--brand-navy)] min-[760px]:text-[40px]">
              <Phrases text={t(translations.home.lastCallTitle)} />
            </h2>
            <p className="mt-3.5 max-w-[520px] text-pretty text-[18px] leading-[1.7] text-[var(--brand-navy)]">
              {t(translations.home.lastCallText)}
            </p>
            <div className="mt-7 flex flex-col gap-3.5 min-[760px]:flex-row min-[760px]:flex-wrap">
              <Link
                href="/contact"
                className={`${BUTTON} bg-[var(--brand-orange)] px-[26px] text-[var(--brand-navy)] hover:bg-[var(--brand-orange-hover)]`}
              >
                {t(translations.home.askQuotation)}
              </Link>
              <button
                type="button"
                onClick={handleLineClick}
                className={`${BUTTON} gap-2.5 border-2 border-[var(--brand-navy)] px-6 text-[var(--brand-navy)] hover:bg-white`}
              >
                <LineBadge />
                {t(translations.hero.ctaLine)}
              </button>
            </div>
          </div>

          <div className="relative mt-3.5 h-[230px] min-[760px]:mt-0 min-[760px]:h-auto">
            <div className="absolute top-0 left-1/2 w-[250px] -translate-x-1/2 min-[760px]:top-auto min-[760px]:right-6 min-[760px]:bottom-0 min-[760px]:left-auto min-[760px]:w-[min(430px,88%)] min-[760px]:translate-x-0 min-[760px]:translate-y-[15%] min-[1000px]:right-14">
              <Image
                src="/images/home-last-call.webp"
                alt=""
                width={774}
                height={864}
                sizes="(min-width: 760px) 430px, 250px"
                className="h-auto w-full"
              />
            </div>
          </div>
        </div>

        <LineQrModal isOpen={isLineModalOpen} onClose={closeLineModal} />
      </div>
    </section>
  );
}
