import type { NextConfig } from "next";

// Content-Security-Policy — enforced. Tuned against production traffic to
// allow Next.js inline scripts/styles, Quill editor, react-pdf blob workers,
// and the YouTube embed content block. Anything outside this set (unknown
// scripts, event handlers, iframes from other origins) is blocked.
//
// 'unsafe-eval' is DEV ONLY. React uses eval in development to rebuild server
// error stacks, but neither React nor Next.js use it in production (Next's own
// CSP guide). The libraries shipped to the browser either never reach eval on
// a modern browser (jsPDF's File polyfill, Recharts/Quill's globalThis shim)
// or feature-test it and fall back (pdf.js compiles glyph paths with
// `new Function` only when a try/catch probe succeeds) — verified by running
// them in Chrome under this exact policy. Dropping it stops injected script
// from turning strings into code with eval/new Function/setTimeout(string).
//
// 'unsafe-inline' stays: removing it needs a per-request nonce, and Next only
// applies nonces during dynamic rendering, which would turn every statically
// cached page (/, /about, /catalog) into a per-request render.
const isDev = process.env.NODE_ENV === "development";

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  // YouTube video blocks only. www.google.com went with the contact page's
  // map (customers never come to the premises): nothing frames it any more.
  "frame-src https://www.youtube-nocookie.com",
  "form-action 'self'",
  "img-src 'self' data: blob: https://res.cloudinary.com https://flagcdn.com",
  "media-src 'self' https://res.cloudinary.com",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "worker-src 'self' blob:",
  // api.cloudinary.com: files over 4 MB upload from the browser straight to
  // Cloudinary with a server-signed request (lib/uploadClient.ts) — Vercel
  // refuses bodies that large before they reach /api/upload.
  "connect-src 'self' https://res.cloudinary.com https://api.cloudinary.com",
].join("; ");

// Which remote images /_next/image will resize. Each one it serves is work on
// Vercel's image-optimization quota, and the endpoint is public: anyone can
// ask it to resize any URL a pattern matches. So it takes ONLY the navbar's
// language flags (flagcdn.com/w40/xx.png — a small, fixed set).
//
// Cloudinary is deliberately NOT here. Even pinned to our own cloud's
// /image/upload/, a pattern let anyone mint endless "new" images to resize —
// Cloudinary accepts any transformation in front of a real public id (w_1/,
// w_2/, …), each a distinct URL and a fresh optimization. Product and content
// photos are resized by Cloudinary itself instead, through next/image's
// `loader` (components/SkeletonImage.tsx, lib/cloudinaryUrl.ts), so nothing
// public points the optimizer at Cloudinary at all.
//
// The LINE QR is the owner's own file (public/images/line-oa-qr.png), served
// from this site and rendered `unoptimized`: a QR must reach the browser as it
// is, never re-encoded by a resizer. Cloudinary photos load directly too, which
// is why img-src lists Cloudinary.
const remotePatterns: NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> = [
  { protocol: "https", hostname: "flagcdn.com", pathname: "/w40/*.png", search: "" },
];

const nextConfig: NextConfig = {
  images: {
    remotePatterns,
  },
  async redirects() {
    return [
      {
        // The admin hub first moved from /showcase, and is now at /lol — but
        // this still points at /adminpanel, its old address, which proxy.ts
        // handles: a visitor without a session goes on to the login page, one
        // with a session is moved on to /lol. Redirecting straight to /lol
        // would name the hub's address to anybody who types /showcase, logged
        // in or not. Exact path only — /showcase/{id} content pages are PUBLIC
        // and must not redirect.
        source: "/showcase",
        destination: "/adminpanel",
        permanent: false,
      },
      {
        // The login page moved from /login to /loginlol (app/lib/loginPath.ts).
        // A bookmark or a tab that predates the move would otherwise get a 404.
        // Exact path: nothing else starts here — /api/auth/login and
        // /forgot-password are other addresses and did not move. Next passes
        // the request's query on, so /login?next=/assets/x keeps its ?next.
        // `permanent: false` like the others: a 308 would be cached by the
        // browser forever. This address is not hidden from anybody — every
        // admin page sends a logged-out visitor to it.
        source: "/login",
        destination: "/loginlol",
        permanent: false,
      },
      {
        // The header/footer wizard was replaced by the general PDF editor and
        // its page.tsx deleted. Anyone holding a bookmark (or an open tab that
        // predates the deploy) would otherwise hit a 404. `permanent: false`
        // like the entry above: a 308 would be cached by the browser forever,
        // which is not a promise worth making about an admin-only tool path.
        source: "/tools/pdf-header-footer",
        destination: "/tools/pdf-editor",
        permanent: false,
      },
      // The old billing module (/billing) was replaced by the accounting
      // module and removed. A bookmark of one of its pages lands on what took
      // its place: its saved list held the quotations, its receivables are the
      // module's now, and anything else is the module itself. The two exact
      // paths come first — the catch-all below would take them too.
      { source: "/billing/saved", destination: "/quotation/saved", permanent: false },
      { source: "/billing/receivables", destination: "/accounting/receivables", permanent: false },
      { source: "/billing/:path*", destination: "/accounting", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
