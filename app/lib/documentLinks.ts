// The two links to a catalog's PDF, written once. /catalog's cards (the download
// button) and /document/[id] (the viewer's "open" and "download" links) build
// them here, so the proxy URL has one shape.
//
// Both go through /api/documents/proxy, not straight to Cloudinary: the proxy is
// what saves the file under the catalog's TITLE (`name`, not "document.pdf") and
// what hides a hidden catalog's PDF from a visitor. The download copy adds
// `download=1` — an attachment, marked noindex (the same file under a second
// URL), so a link to it should be rel="nofollow".

import type { DocumentData } from "./types";

/** The PDF itself, opened in the browser. */
export function documentPdfUrl(doc: Pick<DocumentData, "pdfUrl" | "title">): string {
  return `/api/documents/proxy?url=${encodeURIComponent(doc.pdfUrl)}&name=${encodeURIComponent(doc.title)}`;
}

/** The same PDF, sent as a download. */
export function documentDownloadUrl(doc: Pick<DocumentData, "pdfUrl" | "title">): string {
  return `${documentPdfUrl(doc)}&download=1`;
}
