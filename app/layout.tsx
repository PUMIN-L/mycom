import type { Metadata } from "next";
import { Cormorant_Garamond, Inter, IBM_Plex_Sans_Thai } from "next/font/google";
import { preload } from "react-dom";
import { LanguageProvider } from "./i18n/LanguageContext";
import { NavProvider } from "./context/NavContext";
import { AuthProvider } from "./context/AuthContext";
import {
  SITE_URL,
  SITE_NAME,
  SITE_TITLE,
  SITE_META_DESCRIPTION,
} from "./lib/site";
import "./globals.css";
import GlobalAdminBell from "./components/GlobalAdminBell";
import MaintenanceOverlay from "./components/MaintenanceOverlay";
import { isMaintenanceMode } from "./lib/settingsStore";
import MaintenanceBanner from "./components/MaintenanceBanner";
import BackToTopButton from "./components/BackToTopButton";

const cormorant = Cormorant_Garamond({
  variable: "--font-serif",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
});

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

// Not preloaded. Five weights × two subsets made this ten of the twelve font
// files every page fetched at high priority (~108 KB), ahead of the hero
// image. Without the preload the @font-face rules are unchanged, so the
// browser fetches a file only when a rule reaches it (display: swap and
// adjustFontFallback are next/font's defaults).
//
// NO RULE REACHES IT TODAY. Thai letters on every page are CS ChatThai
// (globals.css, "CS ChatThai Site", preloaded below), and the --font-thai
// variable this call defines is dead: globals.css redefines it as itself on
// :root, so on <html> it is invalid — likewise Inter's --font-sans and
// Cormorant's --font-serif. All three fonts are loaded for nothing (Inter and
// Cormorant are even preloaded) and English text is drawn in the system font.
// Left as it was until the owner decides about them; the note on :root in
// globals.css says how to switch them on. Its Latin is what the `font-thai`
// utility would show then.
//
// Every weight is kept on purpose: if the variable is switched on, headings
// render at 300–700 and dropping one would make the browser fake it instead.
const ibmPlexThai = IBM_Plex_Sans_Thai({
  variable: "--font-thai",
  subsets: ["thai", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_META_DESCRIPTION,
  applicationName: SITE_NAME,
  authors: [{ name: SITE_NAME }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  // NOTE: no site-wide `alternates.canonical` here — a hardcoded "/" in the root
  // layout makes every page that forgets its own canonical self-canonicalize to
  // the homepage (that footgun already dropped /catalog from the index). Each
  // page sets its own canonical instead; the homepage's lives in app/page.tsx.
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_META_DESCRIPTION,
    url: SITE_URL,
    locale: "th_TH",
    alternateLocale: ["en_US", "zh_CN"],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_META_DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  formatDetection: {
    telephone: false,
  },
  verification: {
    // Google Search Console site-verification token. It's a PUBLIC value (it
    // ships as a <meta> tag in the HTML anyway), so the literal stays here as a
    // safe fallback — the tag renders on prod even if the Vercel env var isn't
    // set. GOOGLE_SITE_VERIFICATION (in .env.local / Vercel) overrides it.
    google:
      process.env.GOOGLE_SITE_VERIFICATION ||
      "n4kf-TMDU4HxMTos40MVd7_QKfjknNKqS5oDBwhWHdY",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Every page has Thai text, and the Thai face is a plain @font-face rule
  // (globals.css): the browser would learn of the file only once the CSS is
  // parsed and a Thai character is laid out, so the text would show in the
  // fallback first and jump when the file arrives. This starts the Regular file
  // with the HTML. `crossOrigin` is required for a font, even from the same
  // origin: a font request is CORS-mode, and a preload without it is fetched
  // twice. Only Regular: Bold is fetched by the pages that show bold Thai. The
  // @font-face rules still decide which face draws what; this is only a hint.
  preload("/fonts/cs-chatthai/CSChatThai.ttf", {
    as: "font",
    type: "font/ttf",
    crossOrigin: "anonymous",
  });

  // Read here rather than fetched in the overlay on mount, so the maintenance
  // screen is part of the delivered HTML instead of appearing a round trip
  // later. The read is cached and tag-busted by the toggle (settingsStore.ts),
  // and it touches no dynamic API, so it does not force any page out of static
  // or ISR rendering — the toggle calls revalidatePath for the two prerendered
  // paths that would otherwise hold a stale copy.
  const maintenanceOn = await isMaintenanceMode();

  return (
    <html
      lang="th"
      className={`${cormorant.variable} ${inter.variable} ${ibmPlexThai.variable} antialiased`}
    >
      <body className="min-h-screen flex flex-col font-sans">
        {/* Where the "back to top" button leaves keyboard focus (it scrolls with
            preventScroll, so focusing this does not move the page a second time). */}
        <div id="page-top" tabIndex={-1} className="outline-none" />
        <LanguageProvider>
          <AuthProvider>
            <NavProvider>{children}</NavProvider>
            {/* One button at the foot of every page longer than one screen. The
                public pages' footer draws its own, above its dark area (a button
                after the page would sit below it), and this one gives way. */}
            <BackToTopButton yieldToSiteFooter />
            <GlobalAdminBell />
            <MaintenanceOverlay initialEnabled={maintenanceOn} />
            <MaintenanceBanner />
          </AuthProvider>
        </LanguageProvider>
        <div id="root-portal" />
      </body>
    </html>
  );
}
