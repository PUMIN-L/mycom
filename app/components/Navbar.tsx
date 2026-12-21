"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLanguage, useT } from "../i18n/LanguageContext";
import { useNav } from "../context/NavContext";
import { translations, type Language } from "../i18n/translations";

const flags: Record<Language, string> = {
  th: "https://flagcdn.com/w40/th.png",
  en: "https://flagcdn.com/w40/gb.png",
  zh: "https://flagcdn.com/w40/cn.png",
};

const langLabels: Record<Language, string> = {
  th: "TH",
  en: "EN",
  zh: "CN",
};

/** Set once the first Navbar of this document has run its load-time scroll. */
let handledInitialLoad = false;

interface NavbarProps {
  isHomePage?: boolean;
}

export default function Navbar({ isHomePage: forceIsHome }: NavbarProps = {}) {
  const pathname = usePathname();
  // Use prop if provided, otherwise fallback to robust pathname check
  const isHome = forceIsHome !== undefined 
    ? forceIsHome 
    : (!pathname || pathname === "/" || pathname === "/th" || pathname === "/en" || pathname === "/zh");
  const { lang, setLang } = useLanguage();
  const t = useT();
  const { mobileOpen, setMobileOpen } = useNav();
  const [scrolled, setScrolled] = useState(false);
  const [langDropdown, setLangDropdown] = useState(false);
  const langDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!langDropdown) return;
    function handleClickOutside(event: MouseEvent) {
      if (!langDropdownRef.current?.contains(event.target as Node)) {
        setLangDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [langDropdown]);

  useEffect(() => {
    // Force scroll to top on page LOAD if no hash is present in URL — the
    // first Navbar of this document only. Changing page through next/link
    // scrolls by itself: to the top for a new page, and BACK to where the
    // reader was for the browser's back button. Forcing the top on every
    // mount undid the second — back from a product lost the place in the list.
    if (!handledInitialLoad) {
      handledInitialLoad = true;
      if (typeof window !== "undefined" && !window.location.hash) {
        window.scrollTo(0, 0);
      }
    }
    
    const handleScroll = () => {
      const currentScroll = window.scrollY || document.documentElement.scrollTop || 0;
      setScrolled(currentScroll > 50);
    };
    
    // Check initial state after a slight delay to account for browser scroll restoration
    // or the window.scrollTo(0,0) call settling, especially in in-app browsers.
    const initialCheckTimer = setTimeout(handleScroll, 100);

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      clearTimeout(initialCheckTimer);
      window.removeEventListener("scroll", handleScroll);
    };
  }, [pathname]);

  // Links are next/link now, so changing page no longer reloads it — and the
  // menu's open state (NavProvider, in the root layout) would survive onto
  // the next page when the change came from anything but a tap in the menu,
  // the browser's back button above all. Close it on every page change.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, setMobileOpen]);

  // While the phone menu is open the page behind it must not scroll (it
  // did: a swipe on the menu moved the page underneath).
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  // Widened to desktop (a tablet turned sideways) with the menu open: the
  // menu and its close button are hidden from lg, so close it rather than
  // leave the page locked.
  useEffect(() => {
    if (!mobileOpen) return;
    const desktop = window.matchMedia?.("(min-width: 1024px)");
    if (!desktop) return;
    const close = () => {
      if (desktop.matches) setMobileOpen(false);
    };
    close();
    desktop.addEventListener?.("change", close);
    return () => desktop.removeEventListener?.("change", close);
  }, [mobileOpen, setMobileOpen]);

  const navLinks = [
    { href: "/", label: t(translations.nav.home) },
    { href: "/#services", label: t(translations.nav.services) },
    { href: "/#products", label: t(translations.nav.products) },
    { href: "/catalog", label: t(translations.nav.catalog) },
    { href: "/about", label: t(translations.nav.about) },
    // { href: "/#clients", label: t(translations.nav.clients) },
    { href: "/contact", label: t(translations.nav.contact) },
  ];

  return (
    <nav
      id="navbar"
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 border-b ${scrolled || !isHome || mobileOpen
        ? "bg-white/90 backdrop-blur-md shadow-sm border-gray-100"
        : "bg-transparent border-transparent"
        }`}
    >
      {/* The full menu (6 links + language) needs about 1,000px, so it shows
          from lg (1024px); below that — phones AND tablets — the menu button.
          It used to switch at md (768px), crowding an iPad held upright. */}
      <div className="w-full px-4 md:px-8 xl:px-16 flex items-center justify-between h-20 md:h-24">
        {/* Logo */}
        {/* next/link throughout: a plain <a> reloaded the whole page on every
            click — all the JS, the fonts, the login check — where Link swaps
            the page in place and fetches the next one ahead of the click. */}
        <Link href="/" className="flex items-center group relative z-10">
          <div className="relative w-8 h-18 transition-transform group-hover:scale-110">
            <Image
              src="/images/profin-logo-3.png"
              alt="Profin Logo"
              fill
              sizes="40px"
              className="object-contain"
            />
          </div>
          <div className="flex flex-col">
            <span className={`text-lg font-sans font-bold tracking-tight transition-colors ${scrolled || !isHome || mobileOpen ? "text-black" : "text-white group-hover:text-[var(--brand-orange-on-navy)]"}`}>
              PROFIN LAB SCALE
            </span>
            <span className={`text-[10px] tracking-[-0.015em] ml-[1px] mt-[-2px] transition-colors ${scrolled || !isHome || mobileOpen ? "text-gray-500" : "text-white/60"}`}>
              โปรฟิน แล็บสเกล · Premium Testing Equipments
            </span>
          </div>
        </Link>

        {/* Mobile Toggle - Moved before Desktop Nav for better DOM flow */}
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className={`lg:hidden p-2 transition-all duration-300 relative z-[60] flex items-center justify-center ${scrolled || !isHome || mobileOpen ? "text-[var(--brand-navy)]" : "text-white"}`}
          aria-label="Toggle menu"
          aria-expanded={mobileOpen}
        >
          <svg className="w-10 h-10 drop-shadow-2xl" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            {mobileOpen ? (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 6h16M4 12h16M4 18h16" />
            )}
          </svg>
        </button>

        {/* Desktop Nav */}
        <div className="hidden lg:flex items-center gap-6 xl:gap-10">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`text-[15px] font-medium font-thai uppercase transition-all relative group
                ${scrolled || !isHome ? "text-gray-800" : "text-white hover:text-[var(--brand-orange-on-navy)]"}`}
            >
              {link.label}
              <span className="absolute bottom-[-8px] left-1/2 w-0 h-[1px] bg-[var(--brand-orange)] transition-all duration-300 -translate-x-1/2 group-hover:w-full" />
            </Link>
          ))}

          {/* Language Switcher */}
          <div className="relative" ref={langDropdownRef}>
            <button
              onClick={() => setLangDropdown(!langDropdown)}
              className={`flex items-center gap-2 px-4 py-2 text-[15px] font-bold uppercase tracking-widest transition-all
                ${scrolled || !isHome
                  ? "text-gray-800 border-gray-200 hover:border-[var(--accent)]"
                  : "text-white border-white/20 hover:border-white"}`}
            >
              <div className="flex items-center gap-2">
                <div className="relative w-5 h-3.5">
                  <Image
                    src={flags[lang]}
                    alt=""
                    fill
                    className="object-contain"
                  />
                </div>
                {langLabels[lang]}
              </div>
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {langDropdown && (
              <div className="absolute right-0 mt-0 w-32 bg-white shadow-2xl border border-gray-100 animate-fade-in rounded">
                {(["th", "en", "zh"] as Language[]).map((l) => (
                  <button
                    key={l}
                    onClick={() => { setLang(l); setLangDropdown(false); }}
                    className={`w-full px-5 py-3 text-left text-[15px] font-bold uppercase tracking-widest hover:bg-gray-200 cursor-pointer transition-colors flex items-center gap-2 ${lang === l ? "text-[var(--accent)]" : "text-gray-600"
                      }`}
                  >
                    <div className="relative w-5 h-3.5">
                      <Image
                        src={flags[l]}
                        alt=""
                        fill
                        className="object-contain"
                      />
                    </div>
                    {langLabels[l]}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileOpen && (
        // The rest of the screen below the bar (h-20 / md:h-24), scrolling
        // inside itself if a short phone cannot fit it. It was h-screen —
        // taller than the space left, its bottom out of reach. The 100vh
        // values are the fallback for a browser without dvh.
        <div className="lg:hidden bg-white border-t border-gray-100 animate-fade-in h-[calc(100vh-5rem)] md:h-[calc(100vh-6rem)] supports-[height:100dvh]:h-[calc(100dvh-5rem)] supports-[height:100dvh]:md:h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain">
          <div className="section-wrapper py-10 flex flex-col gap-8">
            {navLinks.map((link, index) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className={`text-2xl font-serif text-navy hover:text-[var(--accent)] transition-colors ${index === 0 ? "mt-[20px]" : ""
                  }`}
              >
                {link.label}
              </Link>
            ))}
            <div className="flex flex-col gap-4 pt-10 border-t border-gray-100">
              <span className="text-[10px] uppercase tracking-widest text-gray-400">Select Language</span>
              <div className="flex gap-4">
                {(["th", "en", "zh"] as Language[]).map((l) => (
                  <button
                    key={l}
                    onClick={() => { setLang(l); setMobileOpen(false); }}
                    className={`px-4 py-2 text-[10px] font-bold uppercase tracking-widest border transition-all flex items-center gap-2 ${lang === l
                      ? "bg-[var(--brand-orange)] text-[var(--brand-navy)] border-[var(--brand-orange)]"
                      : "text-gray-600 border-gray-200"
                      }`}
                  >
                    <div className="relative w-4 h-3">
                      <Image
                        src={flags[l]}
                        alt=""
                        fill
                        className="object-contain"
                      />
                    </div>
                    {langLabels[l]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
