import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDocument, isDocumentPublic } from "../../lib/documentStore";
import { getSession } from "../../lib/session";
import { isMaintenanceMode } from "../../lib/settingsStore";
import { SITE_NAME, SITE_URL } from "../../lib/site";
import { jsonLdHtml } from "../../lib/jsonLd";
import { pageMetadata } from "../../lib/pageMetadata";
import { documentDownloadUrl, documentPdfUrl } from "../../lib/documentLinks";
import Link from "next/link";
import PdfViewerWrapper from "./PdfViewerWrapper";

export const dynamic = "force-dynamic";

/** The document, or null when there is none — or it is hidden and the viewer
 *  is not an admin: to a visitor a hidden catalog does not exist. The session
 *  comes back with it: the page needs it for the quote button below. */
async function documentAndSession(id: string) {
  const [doc, session] = await Promise.all([getDocument(id), getSession()]);
  if (!doc || (!session && !isDocumentPublic(doc))) return { doc: null, session };
  return { doc, session };
}

async function visibleDocument(id: string) {
  return (await documentAndSession(id)).doc;
}

// The buttons of the top bar share one shape: 44px tall at least, never
// wrapping, never shrinking (a long title is what gives way: it is cut to one
// line), with the same orange focus ring as the rest of the public site. The
// display class is NOT here: "เปิดไฟล์ PDF" is hidden below lg, and `hidden`
// and `inline-flex` on one element would leave the winner to CSS order.
const BAR_BUTTON =
  "min-h-11 shrink-0 items-center justify-center gap-2 rounded-[10px] text-sm font-bold whitespace-nowrap transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-orange)] sm:text-base";
const NAVY_OUTLINE =
  "border-2 border-[var(--brand-navy)] text-[var(--brand-navy)] hover:bg-gray-50";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const doc = await visibleDocument(id);
  if (!doc) return { title: "ไม่พบเอกสาร" };
  // No brand in the title: the root template appends it (this used to add
  // " - Profin Lab Scale" too, so <title> carried the brand twice).
  return pageMetadata({
    title: doc.title,
    description: doc.description || `เอกสารดาวน์โหลด: ${doc.title} จาก ${SITE_NAME}`,
    path: `/document/${id}`,
    image: doc.coverUrl || undefined,
  });
}

export default async function DocumentPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ doc, session }, maintenanceOn] = await Promise.all([documentAndSession(id), isMaintenanceMode()]);

  if (!doc) {
    notFound();
  }

  // The Footer's rule (read its long comment): while maintenance mode is on, a
  // visitor (no session) is shown no route to reach the company. This page is
  // not covered by the maintenance overlay, so the quote button follows the
  // rule itself. The planned maintenance-mode removal deletes this check.
  const showQuoteButton = !maintenanceOn || !!session;

  // `name` makes the saved file carry the document's title, not "document.pdf".
  const proxyUrl = documentPdfUrl(doc);
  const downloadUrl = documentDownloadUrl(doc);

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: "แคตตาล็อกสินค้า", item: `${SITE_URL}/catalog` },
      { "@type": "ListItem", position: 3, name: doc.title, item: `${SITE_URL}/document/${doc.id}` },
    ],
  };

  return (
    // h-dvh, not h-screen: on a phone 100vh is the height WITHOUT the
    // browser's bars, so the bottom of the viewer sat behind them. h-screen
    // stays as the fallback: a browser without dvh drops h-dvh, and with no
    // height at all this column — and the PDF viewer in it — collapsed.
    <div className="flex flex-col h-screen supports-[height:100dvh]:h-dvh bg-gray-50">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(breadcrumbLd) }} />
      {/* Header Bar */}
      {/* min-w-0 down the title's side, so a long title is cut to one line
          (line-clamp) instead of pushing the download button off a phone. */}
      <div className="flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 py-3 sm:py-4 bg-white border-b border-gray-200 shadow-sm shrink-0">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-1">
          {/* Back to the public catalog this page is opened from. It used to
              go to the admin hub — login-only, so a visitor landed on the login page. */}
          {/* A bordered pill: the arrow and "แคตตาล็อกทั้งหมด" from sm up; on a
              phone the arrow alone, in a 44px square (min-w-11 + min-h-11). */}
          <Link
            href="/catalog"
            className={`${BAR_BUTTON} inline-flex min-w-11 border border-gray-300 text-[var(--brand-navy)] hover:bg-gray-50 sm:px-4`}
            title="กลับไปหน้าแคตตาล็อก"
            aria-label="กลับไปหน้าแคตตาล็อก"
          >
            <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            <span className="hidden sm:inline">แคตตาล็อกทั้งหมด</span>
          </Link>
          <div className="min-w-0">
            <h1 className="text-base sm:text-xl font-bold text-[var(--brand-navy)] line-clamp-1 wrap-break-word">{doc.title}</h1>
            {doc.description && (
              <p className="text-sm text-gray-500 line-clamp-1">{doc.description}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* A plain link to the PDF itself: the viewer below loads it with
              JavaScript, so without this a crawler never sees the file. */}
          <a
            href={proxyUrl}
            target="_blank"
            rel="noopener"
            className={`${BAR_BUTTON} ${NAVY_OUTLINE} hidden px-4 lg:inline-flex`}
          >
            เปิดไฟล์ PDF
          </a>
          {/* nofollow + the proxy's X-Robots-Tag: noindex — the download is
              the same file under a second URL. The icon alone on a phone. */}
          <a
            href={downloadUrl}
            rel="nofollow"
            aria-label="ดาวน์โหลด PDF"
            className={`${BAR_BUTTON} ${NAVY_OUTLINE} inline-flex min-w-11 px-2.5 sm:px-4`}
          >
            <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            <span className="hidden sm:inline">ดาวน์โหลด</span>
          </a>
          {/* The primary button: orange with navy words (white on this orange
              fails contrast). The short "ขอราคา" on a phone, so it fits at 320px
              beside the back square, the title and the download icon. */}
          {showQuoteButton && (
            <Link
              href="/contact"
              className={`${BAR_BUTTON} inline-flex bg-[var(--brand-orange)] px-3 text-[var(--brand-navy)] hover:bg-[var(--brand-orange-hover)] sm:px-5`}
            >
              <span className="hidden sm:inline">ขอใบเสนอราคา</span>
              <span className="sm:hidden">ขอราคา</span>
            </Link>
          )}
        </div>
      </div>

      {/* Only an admin reaches a hidden catalog's page (visibleDocument). */}
      {!isDocumentPublic(doc) && (
        <div className="px-3 sm:px-6 py-2 bg-amber-50 border-b border-amber-200 text-amber-800 text-sm font-semibold shrink-0">
          แคตตาล็อกนี้ถูกซ่อนอยู่ ผู้เข้าชมทั่วไปจะไม่เห็นในหน้าแคตตาล็อก และเปิดหน้านี้ไม่ได้
        </div>
      )}

      {/* PDF Viewer */}
      <div className="flex-1 w-full bg-gray-200 overflow-hidden relative">
        <PdfViewerWrapper url={proxyUrl} />
      </div>
    </div>
  );
}
