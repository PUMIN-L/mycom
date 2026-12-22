/**
 * The link box of the content editors (the link button of RichTextEditor with
 * `contentTools`): what it starts with, and what a typed address is saved as.
 *
 * Quill saves the typed text as the link's href as it is. "www.example.com" has no
 * scheme, so a browser reads it as a path under the page's own address — a link
 * to nowhere. normalizeLinkHref puts the missing scheme in front, and only where
 * it is plain that one is missing.
 */

// A host name: dotted labels of letters, digits and hyphens (a hyphen never first or
// last in a label), the last label 2–24 letters ("example.co.th", "shop.my-store.com").
const LABEL = "[a-z0-9]+(?:-+[a-z0-9]+)*";
const HOST = `${LABEL}(?:\\.${LABEL})*\\.[a-z]{2,24}`;
// What may follow a host: a port, then a path, a query or a fragment. A space never
// gets here (a text with one is not an address, and is answered before).
const AFTER_HOST = "(?::\\d{1,5})?(?:[/?#]\\S*)?";

/** "www.…" always; any other host when it ends in a real-looking ending. */
const WEB_ADDRESS = new RegExp(`^(?:www\\.[a-z0-9]\\S*|${HOST}${AFTER_HOST})$`, "i");
/** name@host.tld — no scheme, no slash or colon before the "@". */
const EMAIL_ADDRESS = new RegExp(`^[^\\s@/:?#]+@${HOST}$`, "i");
/** A path under the site, a place in the page, a query, or a relative path: the admin meant it so. */
const RELATIVE_START = /^[/#?.]/;

/**
 * The href to save for what the admin typed in the link box. Trimmed, and:
 *  - an email address (no scheme) gets `mailto:` in front;
 *  - `www.…`, or a host that ends like a real one (`example.co.th`, with or without
 *    a port, a path, a query or a fragment), gets `https://` in front;
 *  - everything else comes out as typed: anything with a scheme (`https://…`,
 *    `HTTPS://…`, `tel:`, and `javascript:` too — it is the editor's own
 *    sanitiser that turns that one away, not this), a path or a `#` / `?` start, a
 *    text with a space in it, Thai words, a word with no dot, an empty box.
 */
export function normalizeLinkHref(value: string): string {
  const href = value.trim();
  if (href === "" || /\s/.test(href) || RELATIVE_START.test(href)) return href;
  if (EMAIL_ADDRESS.test(href)) return `mailto:${href}`;
  // "example.com:8080" begins the way a scheme does ("https:", "tel:"), and is a host
  // and a port. A real scheme never matches this: it has no dot before its colon, or
  // no digits after it, so "https://…", "tel:…" and "javascript:…" fall through.
  if (WEB_ADDRESS.test(href)) return `https://${href}`;
  return href;
}

/**
 * What the link box starts with when the link button is pressed on `selectedText`.
 * Quill started with the selected text itself, whatever it was, and saving that
 * unchanged made a link to a page that does not exist. Now the box is empty,
 * unless the selected text is itself a web or email address: then it is there to
 * be kept or changed (a bare email with `mailto:` in front, as Quill does).
 */
export function linkBoxPrefill(selectedText: string): string {
  const text = selectedText.trim();
  if (text === "" || /\s/.test(text)) return "";
  if (/^(?:https?:\/\/|mailto:)\S+$/i.test(text)) return text;
  const href = normalizeLinkHref(text);
  if (href.startsWith("mailto:")) return href;
  if (href.startsWith("https://")) return text;
  return "";
}
