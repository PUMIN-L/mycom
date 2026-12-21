// Where the login page sends someone once they are in: the page they were
// sent away from (proxy.ts puts it in ?next=), or the admin hub (/lol). Pure.
//
// The point is a sticker's QR (/assets/item/…, /stock/item/…): scanned on a
// phone that is not logged in, it used to land on the admin hub after the
// login, not on the piece.
//
// The hub's old address is still a fair `next` (nothing here singles it out):
// proxy.ts puts it there for a bookmark or an open tab, and moves the visitor
// on to /lol once they are in.
//
// `next` comes from the address bar, so only a page of THIS site is followed
// — never another site ("//evil.example", "/\evil.example", which browsers
// read as //, "https://…", "javascript:…"): the login page must not be a way
// to send someone elsewhere looking like they came from us.

import { LOGIN_PATH } from "./loginPath";

const BASE = "http://this-site.invalid";

/** The login page's address before it moved to LOGIN_PATH. next.config.ts
 *  still redirects it there, so it can still turn up in a ?next=. */
const OLD_LOGIN_PATH = "/login";

const isLoginPage = (pathname: string) =>
  [LOGIN_PATH, OLD_LOGIN_PATH].some((page) => pathname === page || pathname.startsWith(`${page}/`));

export function loginDestination(next: string | null | undefined, fallback = "/lol"): string {
  if (!next || !next.startsWith("/")) return fallback;
  // Parsed the way a browser parses it — "/\x" and "/<tab>/x" both become
  // "//x" — so the origin check below sees where a navigation would go.
  let url: URL;
  try {
    url = new URL(next, BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== BASE) return fallback;
  // Back to the login page would only show the form again — at its address
  // now, or the one it had before.
  if (isLoginPage(url.pathname)) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
