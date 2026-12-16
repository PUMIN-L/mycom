"use client";

import type { CSSProperties } from "react";
import { PAPER_FONT_FACE_CSS } from "../../accounting/billing-notes/billingPaperStyle";
import { LOGO_PRINT_HEIGHT_PX, LOGO_PRINT_MAX_WIDTH_PX } from "../../lib/quotationLogo";
import { COMPANY } from "../../quotation/quoteCompany";

// A small piece of the quotation paper: the logo above our company's name and address, drawn the way the paper
// prints them — the paper's font, size, line height and black, and the logo at the paper's size
// (LOGO_PRINT_HEIGHT_PX high, at most LOGO_PRINT_MAX_WIDTH_PX wide, kept at the left; the quotation paper's CSS
// uses the same two numbers). The font itself comes from PAPER_FONT_FACE_CSS, the same @font-face rules as the
// paper's stylesheet, the way the product-specs editor's preview has them.

const PAPER_STYLE: CSSProperties = {
  fontFamily: '"CS ChatThai", var(--font-thai, system-ui), system-ui, sans-serif',
  fontSize: 15,
  lineHeight: 1.165,
  color: "#000000",
};

const LOGO_STYLE: CSSProperties = {
  display: "block",
  height: `${LOGO_PRINT_HEIGHT_PX}px`,
  width: "auto",
  maxWidth: `${LOGO_PRINT_MAX_WIDTH_PX}px`,
  objectFit: "contain",
  objectPosition: "left center",
  // The paper's gap between the logo and our company's name (billingPaperStyle .bn-logo-above).
  marginBottom: "16.95px",
};

export default function LogoPaperPreview({ logoUrl, logoName }: { logoUrl: string; logoName: string }) {
  return (
    // lg:w-96 = 384 px: less the sheet's border (1 px) and p-5 (20 px) on each side, 342 px for the content — room
    // for a logo at its widest (LOGO_PRINT_MAX_WIDTH_PX, 280 px) with no sideways scrollbar, and close to the
    // real paper's left column (about 352 px). lg:w-80 left 278 px and the widest logo overflowed.
    <aside aria-label="ตัวอย่างบนใบเสนอราคา" className="min-w-0 lg:sticky lg:top-6 lg:w-96 lg:shrink-0">
      <style>{PAPER_FONT_FACE_CSS}</style>
      <h2 className="text-sm font-semibold text-gray-700">ตัวอย่างบนใบเสนอราคา</h2>
      <div data-testid="paper-sheet" style={PAPER_STYLE} className="mt-3 overflow-x-auto rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img data-testid="paper-logo" src={logoUrl} alt={logoName} style={LOGO_STYLE} />
        <p>{COMPANY.name}</p>
        <p data-testid="paper-address" style={{ whiteSpace: "pre-line" }}>
          {COMPANY.address}
        </p>
      </div>
      <p className="mt-2 text-xs text-gray-400">ขนาดจริงเมื่อพิมพ์ใกล้เคียงกับตัวอย่างนี้</p>
    </aside>
  );
}
