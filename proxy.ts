// Next 16's `proxy` file convention — formerly middleware.ts, which Next 16
// deprecates (renamed, same behaviour; see node_modules/next/dist/docs/
// 01-app/03-api-reference/03-file-conventions/proxy.md). Runs before every
// page in `config.matcher` and sends a visitor without a validly SIGNED
// session cookie to the login page (LOGIN_PATH). It checks the signature only
// — no database, so a revoked session still passes here; every protected API
// rejects it through getSession() (ARCHITECTURE.md §10). Proxy runs on the
// Node.js runtime; a `runtime` export here is an error.
//
// The admin hub's address. The hub is /lol (app/lol); its old address,
// /adminpanel, is kept in the matcher below on purpose, for bookmarks and open
// tabs. The rule: a visitor who is not logged in is never told the new address
// by the server — not by robots.txt (robots.ts leaves it out), not by a
// redirect from the old address. So:
//   - no session: the old address goes to the login page like any other gated
//     page, with ?next=/adminpanel (what was asked for — never /lol);
//   - a validly signed session: the old address is moved on to /lol (307, the
//     rest of the path and the query kept).
// The address is in the site's JavaScript too, for the links a logged-in admin
// sees. The login is the protection; the address only keeps the noise away.
// (next.config.ts sends /showcase to /adminpanel for the same reason: straight
// to /lol would name it to anybody.)
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from "jose";
import { SESSION_HINT_COOKIE, sessionHintCookieOptions } from "./app/lib/sessionHint";
import { LOGIN_PATH } from "./app/lib/loginPath";

const secretKey = process.env.SESSION_SECRET;
const encodedKey = secretKey ? new TextEncoder().encode(secretKey) : null;

const HUB_PATH = '/lol';
const OLD_HUB_PATH = '/adminpanel';

async function decrypt(token: string | undefined) {
  if (!token || !encodedKey) return null;
  try {
    const { payload } = await jwtVerify(token, encodedKey, {
      algorithms: ["HS256"],
    });
    return payload;
  } catch {
    return null;
  }
}

/** Where the hub's old address leads now — "/adminpanel" → "/lol",
 *  "/adminpanel/x" → "/lol/x" — or null for any other path. Whole path
 *  segments: "/adminpanelx" is not it. */
function hubPathNow(pathname: string): string | null {
  if (pathname === OLD_HUB_PATH) return HUB_PATH;
  if (pathname.startsWith(`${OLD_HUB_PATH}/`)) return HUB_PATH + pathname.slice(OLD_HUB_PATH.length);
  return null;
}

export async function proxy(request: NextRequest) {
  const session = request.cookies.get('session')?.value;
  const payload = await decrypt(session);

  if (!payload) {
    // Back here after the login (app/lib/loginDestination.ts) — a sticker's
    // QR scanned on a logged-out phone opens the piece, not the admin hub.
    // `next` is the address that was asked for, whichever it was: for the hub's
    // old address that is the old address, so the new one is not given away.
    const login = new URL(LOGIN_PATH, request.url);
    login.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(login);
  }

  // A valid session on the hub's old address: on to the hub (307), the rest of
  // the path and the query as they were. Anything else goes through.
  const hub = hubPathNow(request.nextUrl.pathname);
  let response: NextResponse;
  if (hub !== null) {
    const url = request.nextUrl.clone();
    url.pathname = hub;
    response = NextResponse.redirect(url);
  } else {
    response = NextResponse.next();
  }

  // A signed session without the "a session exists" hint — one issued before
  // the hint existed (lib/sessionHint.ts). Give it one, expiring with the
  // session, so AuthContext asks /api/auth/me for this browser again. On the
  // redirect to the hub too: the browser lands on /lol with it.
  if (!request.cookies.has(SESSION_HINT_COOKIE) && typeof payload.exp === "number") {
    response.cookies.set(SESSION_HINT_COOKIE, "1", sessionHintCookieOptions(new Date(payload.exp * 1000)));
  }
  return response;
}

export const config = {
  matcher: [
    '/create-content',
    '/create-content/:path*',
    '/create-product',
    '/create-product/:path*',
    '/customers',
    '/customers/:path*',
    '/edit-product',
    '/edit-product/:path*',
    '/quotation',
    '/quotation/:path*',
    // ใบ Job — the printed service job sheet builder and its list. The sheet is
    // assembled from customer names, machines and SERIAL NUMBERS, so an ungated
    // page here hands the whole equipment registry to anyone with the URL.
    // Nothing under /service-job is ever meant to be public — unlike
    // /document/[id] and /showcase/{id} below, there is no customer-facing
    // counterpart to keep out of the matcher.
    '/service-job',
    '/service-job/:path*',
    '/settings',
    '/settings/:path*',
    // NOTE: /document/[id] (singular) is the PUBLIC catalog PDF viewer reached
    // from /catalog — it must NOT be gated. Only /documents (plural) is the admin
    // management page.
    '/documents',
    '/documents/:path*',
    '/product-specs',
    '/product-specs/:path*',
    '/suppliers',
    '/suppliers/:path*',
    '/purchase-order',
    '/purchase-order/:path*',
    '/crm',
    '/crm/:path*',
    '/dashboard',
    '/dashboard/:path*',
    '/expenses',
    '/expenses/:path*',
    // The accounting module — tax invoices, receipts, every customer's money.
    // Its routes also demand two-factor login (lib/accounting/guard.ts).
    '/accounting',
    '/accounting/:path*',
    // Asset register + stock — also the pages a sticker's QR opens, so a
    // phone that is not logged in lands on the login page first.
    '/assets',
    '/assets/:path*',
    '/stock',
    '/stock/:path*',
    // The admin hub (moved from /showcase, then from /adminpanel to /lol).
    // NOTE: /showcase/{id} content pages and /showcase/product/{pid} are PUBLIC
    // — never add /showcase back here (doing so bounced customers + Google to
    // the login page). /adminpanel stays only as the hub's old address: see the
    // top of this file for what it does.
    '/lol',
    '/lol/:path*',
    '/adminpanel',
    '/adminpanel/:path*',
    '/tools',
    '/tools/:path*'
  ],
};
