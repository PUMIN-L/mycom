// The login page's address, written once. Every link, router.replace and
// redirect that leads to the login page reads it — proxy.ts included — so the
// address can move again by changing this line (and app/loginlol/, the folder
// that serves it) and nothing else. Pure: no imports, safe in the proxy, a
// client component or a test.
//
// This address is not hidden from anybody: every admin page sends a logged-out
// visitor to it. (The admin hub's address is another matter — see proxy.ts.)
// /api/auth/login… and /forgot-password are not this page and do not move.
//
// The page used to live at /login. next.config.ts redirects that address here
// (a bookmark, an open tab), and robots.ts still lists /login — a prefix that
// covers this address as well.
export const LOGIN_PATH = "/loginlol";
