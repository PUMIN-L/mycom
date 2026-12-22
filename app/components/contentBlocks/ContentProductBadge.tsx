import type { Language } from "../../i18n/translations";
import { localize } from "../../lib/localize";
import { escapeHtmlText, richTextInline } from "../../lib/richTextDisplay";
import { htmlToText } from "../../lib/stripHtml";

/** What the badge reads of a product: its name in the three languages. */
export interface BadgeProduct {
  id: string;
  title_th: string;
  title_en: string;
  title_zh: string;
}

/**
 * The product's badge under a content page's heading: its name in a box (the colour the admin gave each
 * line stays as chosen), and the English name beside it when the page is in another language — buyers
 * search equipment by it, and it is crawlable text.
 *
 * ONE piece of markup for the visitor's page, the showcase editor's preview and the create page's
 * preview, so the preview cannot drift from the page. It moved out of ShowcaseClient unchanged: a
 * visitor's HTML is byte-for-byte what it was.
 *
 * A box, not a pill. Product titles are often several lines (brand / type / model), and rounded-full bent
 * those into a blob. White, so the colour the admin gave each line reads as chosen rather than tinted orange.
 */
export default function ContentProductBadge({
  productId,
  products,
  lang,
}: {
  productId: string;
  products: BadgeProduct[];
  lang: Language;
}) {
  const product = products.find((p) => p.id === productId);
  // An id with no product behind it: text, never markup.
  let nameHtml: string;
  if (!product) nameHtml = escapeHtmlText(productId);
  else if (lang === "zh") nameHtml = richTextInline(product.title_zh || product.title_en || product.title_th);
  else if (lang === "en") nameHtml = richTextInline(product.title_en || product.title_th);
  else nameHtml = richTextInline(product.title_th || product.title_en || product.title_zh);

  // The English name too when the page is in another language, unless it is the name already shown.
  let english: string | null = null;
  if (product && lang !== "en") {
    const en = htmlToText(product.title_en);
    const shown = htmlToText(localize(product, "title", lang));
    if (en && en.toLowerCase() !== shown.toLowerCase()) english = en;
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="inline-flex max-w-full items-start gap-2 rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm font-semibold leading-snug text-gray-800 shadow-sm">
        <svg className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
        </svg>
        <span className="rich-text min-w-0 wrap-break-word" dangerouslySetInnerHTML={{ __html: nameHtml }} />
      </span>
      {english !== null && <span className="text-sm text-gray-500">{english}</span>}
    </div>
  );
}
