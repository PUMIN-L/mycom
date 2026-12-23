"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { DocumentData } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useT } from "../i18n/LanguageContext";
import { translations } from "../i18n/translations";
import SkeletonImage from "../components/SkeletonImage";
import Toast, { useToastMessage } from "../components/Toast";
import Link from "next/link";
import { documentDownloadUrl } from "../lib/documentLinks";

// The size and shape both buttons of a card share. 44px tall at least, and
// nowrap with a small padding on a phone: on a 320px screen a card is ~230px
// inside, and "ดาวน์โหลด PDF" with its icon must sit beside "เปิดดู" without
// overflowing. flex-1 shares a row equally when there is room; a button never
// shrinks below its words.
const ACTION =
  "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-[10px] px-3 text-sm font-bold whitespace-nowrap focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-orange)] sm:px-4 sm:text-base";

interface CatalogClientProps {
  initialDocuments: DocumentData[];
  /** The copy was rendered for an admin (page.tsx): hidden catalogs included,
   *  each with the button that hides or shows it. */
  adminView: boolean;
}

export default function CatalogClient({ initialDocuments, adminView }: CatalogClientProps) {
  const t = useT();
  const router = useRouter();
  const { isLoggedIn, isLoading: authLoading } = useAuth();
  const [documents, setDocuments] = useState(initialDocuments);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const { toast, show: showToast, close: closeToast } = useToastMessage();

  // A copy rendered for the other kind of viewer — the cached visitor's copy
  // in an admin's tab (prefetched before logging in), or an admin's copy kept
  // after logging out: render again, once, for whoever is looking. The same
  // check as ShowcaseClient; page.tsx keys this component on the copy, so the
  // fresh list reseeds the state above.
  const checkedViewer = useRef(false);
  useEffect(() => {
    if (authLoading || checkedViewer.current) return;
    checkedViewer.current = true;
    if (isLoggedIn !== adminView) router.refresh();
  }, [authLoading, isLoggedIn, adminView, router]);

  async function togglePublished(doc: DocumentData) {
    if (togglingId) return;
    const next = doc.isPublished === false;
    setTogglingId(doc.id);
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublished: next }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "เปลี่ยนการแสดงแคตตาล็อกไม่สำเร็จ");
      }
      setDocuments((prev) => prev.map((d) => (d.id === doc.id ? { ...d, isPublished: next } : d)));
      showToast(next ? "แสดงแคตตาล็อกแล้ว" : "ซ่อนแคตตาล็อกแล้ว ผู้เข้าชมจะไม่เห็นอีก", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "เปลี่ยนการแสดงแคตตาล็อกไม่สำเร็จ", "error");
    } finally {
      setTogglingId(null);
    }
  }

  const hiddenCount = documents.filter((d) => d.isPublished === false).length;

  return (
    <div className="section-wrapper">
      {/* One centred column: the breadcrumb, the header and the list share its
          left edge, and the closing box (CatalogContact, in the layout) is as wide. */}
      <div className="mx-auto max-w-5xl pt-8">
        <nav aria-label="Breadcrumb" className="mb-8 text-sm text-gray-500">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <Link href="/" className="hover:text-[var(--accent)]">
                {t(translations.nav.home)}
              </Link>
            </li>
            <li aria-hidden="true">›</li>
            <li aria-current="page" className="text-gray-700">
              {t(translations.catalogPage.title)}
            </li>
          </ol>
        </nav>

        <header className="mb-10 max-w-4xl">
          <h1 className="mb-4 text-3xl font-bold leading-tight text-[var(--brand-navy)] md:text-5xl">
            {t(translations.catalogPage.title)}
          </h1>
          <p className="text-lg leading-relaxed text-gray-600">{t(translations.catalogPage.description)}</p>
          {adminView && hiddenCount > 0 && (
            <p className="mt-4 inline-block px-4 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-sm font-semibold">
              ซ่อนอยู่ {hiddenCount} รายการ — เห็นเฉพาะแอดมิน
            </p>
          )}
        </header>

        {documents.length === 0 ? (
          <p className="py-20 text-center text-gray-400">{t(translations.catalogPage.noCatalogs)}</p>
        ) : (
          // Three to a row at most; a last row with fewer cards is CENTRED
          // (justify-center), so no empty gap sits beside it. A card is one third
          // (minus its gaps) from lg, a half from sm, the whole row on a phone.
          <ul className="flex flex-wrap justify-center gap-8">
            {documents.map((doc) => {
              const hidden = doc.isPublished === false;
              return (
                // The card is ONE link: the title's <a> is stretched over it
                // (after:absolute after:inset-0), so a press anywhere opens the
                // viewer — in the SAME tab (the viewer has a back arrow to here).
                // The two buttons and the admin's controls sit above it (z-10, z-20)
                // and BESIDE it, never inside it: a link in a link, or a button in
                // one, is invalid HTML, and its click would open the PDF.
                <li
                  key={doc.id}
                  className={`group relative flex w-full flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:w-[calc((100%-2rem)/2)] lg:w-[calc((100%-4rem)/3)] ${hidden ? "border-dashed border-gray-300" : "border-gray-200"}`}
                >
                  {/* The cover: a portrait, shown WHOLE (object-contain) on a soft
                      ground, with a book-like shadow that follows its own edges. It is
                      a drop-shadow filter, not shadow-*, because the picture's box is
                      bigger than the picture. */}
                  <div className={`relative aspect-[4/5] bg-gray-100 ${hidden ? "opacity-50 grayscale" : ""}`}>
                    {doc.coverUrl ? (
                      <div className="absolute inset-5 sm:inset-6">
                        <SkeletonImage
                          src={doc.coverUrl}
                          alt={doc.title}
                          fill
                          sizes="(min-width: 1024px) 300px, (min-width: 640px) 45vw, 90vw"
                          className="object-contain drop-shadow-[0_8px_14px_rgba(23,13,62,0.3)]"
                        />
                      </div>
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-gray-400">
                        <svg className="h-12 w-12" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col p-5">
                    <h2 className={`line-clamp-2 text-lg font-bold leading-snug group-hover:text-[var(--brand-orange-text)] ${hidden ? "text-gray-500" : "text-[var(--brand-navy)]"}`}>
                      {/* The keyboard ring is drawn on the stretched layer, inside the
                          card (the card clips outside it), not round the title alone. */}
                      <Link
                        href={`/document/${doc.id}`}
                        className="focus-visible:outline-none after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:after:outline-3 focus-visible:after:-outline-offset-3 focus-visible:after:outline-[var(--brand-orange)]"
                      >
                        {doc.title}
                      </Link>
                    </h2>
                    {doc.description && (
                      <p className="mt-1 text-sm text-gray-600 line-clamp-2">{doc.description}</p>
                    )}

                    {/* The two ways to use a catalog, visible on a computer AND on a
                        phone (the old "open" hint appeared on mouse hover only). Small
                        padding and nowrap so both fit side by side on a 320px phone. */}
                    <div className="relative z-10 mt-auto flex gap-3 pt-4">
                      <Link
                        href={`/document/${doc.id}`}
                        aria-label={`${t(translations.catalogPage.viewPdf)} ${doc.title}`}
                        className={`${ACTION} bg-[var(--brand-orange)] text-[var(--brand-navy)] hover:bg-[var(--brand-orange-hover)]`}
                      >
                        {t(translations.catalogPage.viewPdf)}
                      </Link>
                      {/* The download is the same file under a second URL: nofollow
                          here, and the proxy marks it noindex (see ARCHITECTURE.md). */}
                      <a
                        href={documentDownloadUrl(doc)}
                        rel="nofollow"
                        aria-label={`${t(translations.catalogPage.download)} ${doc.title}`}
                        className={`${ACTION} border-2 border-[var(--brand-navy)] text-[var(--brand-navy)] hover:bg-gray-50`}
                      >
                        <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                        </svg>
                        {t(translations.catalogPage.download)}
                      </a>
                    </div>
                  </div>

                  {adminView && hidden && (
                    <span className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-full bg-gray-800/85 text-white text-xs font-bold shadow pointer-events-none">
                      ซ่อนอยู่
                    </span>
                  )}

                  {adminView && (
                    <button
                      type="button"
                      onClick={() => togglePublished(doc)}
                      disabled={togglingId !== null}
                      title={hidden ? "แสดงแคตตาล็อกนี้ให้ผู้เข้าชมเห็น" : "ซ่อนแคตตาล็อกนี้จากผู้เข้าชม"}
                      className={`absolute top-3 right-3 z-20 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold shadow-md border transition disabled:opacity-60 disabled:cursor-wait ${hidden ? "bg-green-600 border-green-600 text-white hover:bg-green-700" : "bg-white/95 border-gray-200 text-gray-700 hover:bg-gray-800 hover:border-gray-800 hover:text-white"}`}
                    >
                      {togglingId === doc.id ? (
                        <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                      ) : hidden ? (
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                        </svg>
                      ) : (
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                        </svg>
                      )}
                      {hidden ? "แสดง" : "ซ่อน"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {toast && <Toast message={toast.message} type={toast.type} onClose={closeToast} />}
    </div>
  );
}
