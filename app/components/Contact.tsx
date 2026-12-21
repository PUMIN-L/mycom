"use client";

import PhoneText from "./PhoneText";
import ContactProductPhotos from "./ContactProductPhotos";
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";
import Image from "next/image";
import { LINE_URL, LINE_OA_ID, LINE_QR_IMAGE, COMPANY_LEGAL_NAME, COMPANY_TAX_ID } from "../lib/contact";
import { CONTACT_HONEYPOT_FIELD } from "../lib/contactSpamGuard";
import { formatTaxId } from "../lib/thaiTaxId";
// Type only: contactShowcase reads the product store, which must stay out of the browser bundle.
import type { ContactProductPhoto } from "../lib/contactShowcase";

interface ContactProps {
  /** Live values from Settings (app/lib/settingsStore.ts) — this is a client
   * component, so the parent server component fetches them and passes them
   * down as props rather than this component reading them directly. */
  email: string;
  phone: string;
  address: string;
  /** Product photos for the header (lib/contactShowcase.ts pickContactPhotos —
   * a whole number of rows, or none). Left out, or empty: no decoration. */
  photos?: ContactProductPhoto[];
}

// One look for every field of the form.
const FIELD_CLASS =
  "w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base text-[var(--brand-navy)] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20 transition";
const LABEL_CLASS = "mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]";

// The cards' small icons (Heroicons outline). Decorative: the text beside each says it all.
function Icon({ path, className = "w-6 h-6" }: { path: string; className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={path} />
    </svg>
  );
}
const ICON_PHONE =
  "M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z";
const ICON_MAIL = "M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z";
const ICON_CLOCK = "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z";
// A pin, for "we come to you, anywhere" — it marks the area served, not a place to visit (there is no map).
const ICON_PIN =
  "M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0zM15 11a3 3 0 11-6 0 3 3 0 016 0z";

export default function Contact({ email, phone, address, photos = [] }: ContactProps) {
  const t = useT();
  const [formState, setFormState] = useState({
    name: "",
    email: "",
    phone: "",
    subject: "",
    message: "",
  });
  // The spam trap below. Only a bot ever types into it.
  const [honeypot, setHoneypot] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  // Which localized error to show — mapped from the response status so EN/ZH
  // visitors don't see the API's Thai-only error strings.
  const [errorKey, setErrorKey] = useState<"error" | "errorRateLimit" | "errorUnavailable" | "errorPhone">("error");

  // Status-reset timer. Cleared before each submit (and on unmount) so a stale
  // timer from a previous attempt can't flip "sending" back to "idle" mid-flight
  // and re-enable the button for a duplicate send.
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);
  const scheduleStatusReset = (ms: number) => {
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => setStatus("idle"), ms);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    setStatus("sending");

    try {
      // Sends a real email server-side (/api/contact → SMTP). The recipient is
      // configurable from the admin /settings page.
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...formState, [CONTACT_HONEYPOT_FIELD]: honeypot }),
      });
      if (!res.ok) {
        let errKey: typeof errorKey = "error";
        if (res.status === 429) errKey = "errorRateLimit";
        else if (res.status === 503) errKey = "errorUnavailable";
        else {
          try {
            const data = await res.json();
            if (data.error === "invalid_phone") errKey = "errorPhone";
          } catch (e) {}
        }

        setErrorKey(errKey);
        setStatus("error");
        scheduleStatusReset(5000);
        return;
      }
      setStatus("sent");
      setFormState({ name: "", email: "", phone: "", subject: "", message: "" });
      scheduleStatusReset(3000);
    } catch {
      setErrorKey("error");
      setStatus("error");
      scheduleStatusReset(5000);
    }
  };

  const hasPhone = phone.trim() !== "";
  const hasAddress = address.trim() !== "";

  return (
    <section id="contact" className="bg-white">
      {/* ── A. Header band: the title and trust chips, with product photos beside them ── */}
      <div className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] py-12 md:py-20">
        <div className="section-wrapper">
          <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div>
              <span className="inline-block text-sm font-bold uppercase tracking-[0.3em] text-[var(--accent)] mb-4">
                {t(translations.contact.sectionTag)}
              </span>
              {/* h1, not h2: this component renders only on /contact, where this is
                  the page's main heading. Starting the document at h2 left that page
                  with no h1 at all. */}
              <h1 className="text-4xl md:text-5xl font-bold text-[var(--brand-navy)] mb-6">
                {t(translations.contact.title)}
              </h1>
              <div className="w-20 h-[2px] bg-[var(--brand-orange)] mb-6" />
              <p className="text-[var(--text-secondary)] max-w-xl text-lg md:text-xl font-normal leading-relaxed">
                {t(translations.contact.subtitle)}
              </p>

              <ul className="mt-8 flex flex-wrap gap-3">
                <li className="inline-flex items-center gap-2 rounded-full border border-[var(--border-color)] bg-white px-4 py-2 text-sm text-[var(--text-secondary)]">
                  <Icon path={ICON_PIN} className="w-4 h-4 text-[var(--accent)]" />
                  {t(translations.contact.trustNationwide)}
                </li>
                <li className="inline-flex items-center gap-2 rounded-full border border-[var(--border-color)] bg-white px-4 py-2 text-sm text-[var(--text-secondary)]">
                  <Icon path={ICON_CLOCK} className="w-4 h-4 text-[var(--accent)]" />
                  {t(translations.contact.hoursValue)}
                </li>
              </ul>
            </div>

            <ContactProductPhotos photos={photos} />
          </div>
        </div>
      </div>

      {/* ── B. The ways to reach us: LINE Official first, then phone and email ──
          The vertical padding is on the OUTER div: .section-wrapper sets its own
          padding in unlayered CSS (globals.css), which beats Tailwind's layered
          py-* on the same element. Four columns from lg: LINE takes two (its text
          beside the QR needs the room), the phone and the email one each. */}
      <div className="py-12 md:py-16">
        <div className="section-wrapper">
          <div className="grid gap-6 lg:grid-cols-4">
            {/* LINE Official Account — the main channel. The QR is shown right here
                (no modal to open): a visitor on a desktop scans it with the phone
                beside them; on a phone, where the QR cannot be scanned, the button
                is the way in. */}
            <div className="flex flex-col rounded-3xl border-2 border-[#06C755]/40 bg-white p-6 sm:p-8 shadow-[0_10px_40px_rgba(6,199,85,0.12)] lg:col-span-2">
              <div className="flex items-center gap-3">
                <div className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#06C755]/10 text-[#06C755]">
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="w-7 h-7 fill-current">
                    <path d="M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63h2.386c.346 0 .627.285.627.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63.346 0 .628.285.628.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.282.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314" />
                  </svg>
                </div>
                <h2 className="text-xl font-bold text-[var(--brand-navy)]">LINE Official</h2>
                <span className="ml-auto rounded-full bg-[#06C755]/10 px-3 py-1 text-xs font-bold text-[#047a38]">
                  {t(translations.contact.lineRecommended)}
                </span>
              </div>

              <div className="mt-5 flex flex-1 items-center gap-5">
                <div className="flex-1 min-w-0">
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    {t(translations.contact.lineText)}
                  </p>
                  {/* The Official Account's own ID — in this column, not in the QR box below, because
                      a phone hides the QR and is where the ID helps most. Reads the same in every language. */}
                  <p className="mt-3 text-base text-[var(--text-muted)]">
                    LINE ID:{" "}
                    <span className="select-all whitespace-nowrap font-bold text-[var(--brand-navy)]">{LINE_OA_ID}</span>
                  </p>
                </div>
                {/* A QR cannot be scanned from the phone showing it, so a phone gets the ID and the button. */}
                <div className="hidden sm:block shrink-0 text-center">
                  <div className="rounded-2xl border border-gray-200 bg-white p-2 shadow-sm">
                    {/* The owner's QR file, served as it is (unoptimized): a QR must stay sharp. */}
                    <Image
                      src={LINE_QR_IMAGE}
                      alt="LINE Official QR Code"
                      width={140}
                      height={140}
                      unoptimized
                      className="rounded-lg"
                    />
                  </div>
                  <p className="mt-2 max-w-[156px] text-xs text-[var(--text-muted)]">
                    {t(translations.contact.lineScan)}
                  </p>
                </div>
              </div>

              <a
                href={LINE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#06C755] px-5 py-3.5 font-bold text-white shadow-md transition-colors hover:bg-[#05b34c]"
              >
                {t(translations.contact.lineAddFriend)}
              </a>
            </div>

            {/* Phone — each number a tel: link; on a phone, tapping it calls. Left out when there is none. */}
            {hasPhone && (
              <div className="flex flex-col rounded-3xl border border-[var(--border-color)] bg-white p-6 sm:p-8 shadow-[var(--shadow-premium)]">
                <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--brand-peach)] text-[var(--accent)]">
                  <Icon path={ICON_PHONE} />
                </div>
                <h2 className="mt-5 text-sm font-bold uppercase tracking-widest text-[var(--accent)]">
                  {t(translations.contact.phoneLabel)}
                </h2>
                <p className="mt-2 text-xl md:text-2xl font-semibold leading-snug text-[var(--brand-navy)] break-words">
                  <PhoneText phone={phone} linkClassName="hover:text-[var(--accent)] transition-colors" />
                </p>
                <p className="mt-auto pt-5 text-sm text-[var(--text-muted)]">{t(translations.contact.hoursValue)}</p>
              </div>
            )}

            {/* Email — with no phone card it takes the phone's column too, so the row stays full */}
            <div
              className={`flex flex-col rounded-3xl border border-[var(--border-color)] bg-white p-6 sm:p-8 shadow-[var(--shadow-premium)]${
                hasPhone ? "" : " lg:col-span-2"
              }`}
            >
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--brand-peach)] text-[var(--accent)]">
                <Icon path={ICON_MAIL} />
              </div>
              <h2 className="mt-5 text-sm font-bold uppercase tracking-widest text-[var(--accent)]">
                {t(translations.contact.emailLabel)}
              </h2>
              <a
                href={`mailto:${email}`}
                className="mt-2 text-lg md:text-xl font-semibold leading-snug text-[var(--brand-navy)] hover:text-[var(--accent)] transition-colors break-all"
              >
                {email}
              </a>
              <p className="mt-auto pt-5 text-sm text-[var(--text-muted)]">{t(translations.contact.emailHint)}</p>
            </div>
          </div>
        </div>
      </div>

      {/* ── D. The company, and the form ──
          No map anywhere on this page: customers never come to the premises —
          the equipment is delivered and serviced at theirs, anywhere in
          Thailand. The address stays, as text. Bottom padding on the outer div,
          for the same reason as in B. */}
      <div className="pb-20 md:pb-28">
        <div className="section-wrapper">
          <div className="grid items-start gap-8 lg:grid-cols-5">
            {/* Company */}
            <div className="lg:col-span-2 rounded-3xl bg-[var(--brand-navy)] p-8 md:p-10 text-white">
              <h2 className="text-2xl font-bold">{t(translations.contact.companyTitle)}</h2>
              <dl className="mt-8 space-y-5">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-widest text-white/60">
                    {t(translations.contact.legalNameLabel)}
                  </dt>
                  <dd className="mt-1 font-medium">{COMPANY_LEGAL_NAME}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-widest text-white/60">
                    {t(translations.contact.taxIdLabel)}
                  </dt>
                  <dd className="mt-1 font-medium">{formatTaxId(COMPANY_TAX_ID)}</dd>
                </div>
                {hasAddress && (
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-widest text-white/60">
                      {t(translations.contact.addressLabel)}
                    </dt>
                    <dd className="mt-1 font-medium whitespace-pre-line break-words">{address}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-widest text-white/60">
                    {t(translations.contact.hoursLabel)}
                  </dt>
                  <dd className="mt-1 font-medium">{t(translations.contact.hoursValue)}</dd>
                </div>
              </dl>

              <div className="mt-8 flex gap-4 rounded-2xl bg-white/10 p-5">
                <Icon path={ICON_PIN} className="w-6 h-6 shrink-0 text-[var(--accent-light)]" />
                <div>
                  <p className="font-semibold">{t(translations.contact.trustNationwide)}</p>
                  <p className="mt-1 text-sm leading-relaxed text-white/80">{t(translations.contact.nationwideText)}</p>
                </div>
              </div>
            </div>

            {/* Contact Form */}
            {/* p-6 on a phone: p-12 (48px a side) left the inputs ~216px wide
                on a 360px screen. The form is the card's direct child. */}
            <div className="lg:col-span-3 rounded-3xl border border-[var(--border-color)] bg-white p-6 sm:p-10 shadow-[var(--shadow-premium)]">
              <h2 className="text-2xl font-bold text-[var(--brand-navy)]">{t(translations.contact.formTitle)}</h2>
              <p className="mt-2 text-[var(--text-secondary)]">{t(translations.contact.formHint)}</p>

              <form onSubmit={handleSubmit} className="relative mt-8">
                {/* Spam trap: off-screen, out of the tab order and hidden from
                    screen readers, so no person fills it — a bot that fills every
                    input does, and /api/contact drops that submission. */}
                <div aria-hidden="true" className="absolute -left-[10000px] top-0 w-px h-px overflow-hidden">
                  <label>
                    Website
                    <input
                      type="text"
                      name={CONTACT_HONEYPOT_FIELD}
                      tabIndex={-1}
                      autoComplete="off"
                      value={honeypot}
                      onChange={(e) => setHoneypot(e.target.value)}
                    />
                  </label>
                </div>
                {/* No `name` on the visible fields: only the spam trap has one, and
                    the form is read by state, not by FormData. */}
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="contact-name" className={LABEL_CLASS}>
                      {t(translations.contact.form.name)}
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      required
                      value={formState.name}
                      onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                      className={FIELD_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-email" className={LABEL_CLASS}>
                      {t(translations.contact.form.email)}
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      required
                      value={formState.email}
                      onChange={(e) => setFormState({ ...formState, email: e.target.value })}
                      className={FIELD_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-phone" className={LABEL_CLASS}>
                      {t(translations.contact.form.phone)}
                    </label>
                    <input
                      id="contact-phone"
                      type="tel"
                      required
                      value={formState.phone}
                      onChange={(e) => setFormState({ ...formState, phone: e.target.value })}
                      className={FIELD_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-subject" className={LABEL_CLASS}>
                      {t(translations.contact.form.subject)}
                    </label>
                    <input
                      id="contact-subject"
                      type="text"
                      required
                      value={formState.subject}
                      onChange={(e) => setFormState({ ...formState, subject: e.target.value })}
                      className={FIELD_CLASS}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="contact-message" className={LABEL_CLASS}>
                      {t(translations.contact.form.message)}
                    </label>
                    <textarea
                      id="contact-message"
                      required
                      rows={5}
                      value={formState.message}
                      onChange={(e) => setFormState({ ...formState, message: e.target.value })}
                      className={`${FIELD_CLASS} resize-none`}
                    />
                  </div>
                </div>
                {status === "error" && (
                  <p className="mt-5 text-sm text-red-500 font-semibold" role="alert">
                    {t(translations.contact.form[errorKey])}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={status === "sending"}
                  className="mt-6 w-full rounded-xl bg-[var(--brand-navy)] text-white py-4 font-bold hover:bg-[var(--brand-orange)] hover:text-[var(--brand-navy)] transition-colors disabled:opacity-50 disabled:hover:bg-[var(--brand-navy)] disabled:hover:text-white"
                >
                  {status === "sending"
                    ? t(translations.contact.form.sending)
                    : status === "sent"
                      ? t(translations.contact.form.success)
                      : t(translations.contact.form.send)}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
