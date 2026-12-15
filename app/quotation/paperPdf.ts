// "บันทึก + ดาวน์โหลด PDF" of the quotation: the quotation paper as an image PDF — one A4 page for each sheet of the original, cut
// exactly where the paper cuts itself (SheetPaper measures its parts in the real layout and deals them onto fixed sheets), so
// there is no hand-made pagination any more. Client-only: html2canvas-pro (it understands Tailwind v4's oklch colours) and jsPDF
// are imported when the button is pressed and never run on the server.
import type { jsPDF } from "jspdf";
import { BILLING_SHEET } from "../lib/accounting/billingPages";
import { resampleImgForCanvas } from "./resampleImage";

/** A4's width in mm — the paper's sheet is as wide as the page. */
const PAGE_WIDTH_MM = 210;

/**
 * The scale html2canvas draws a sheet at: 3 canvas pixels to a CSS pixel, so the 210 mm sheet is about 2381 px wide (2 gave 1587 px;
 * 3 keeps more of a thin stroke, and is still far under the browsers' canvas limits — about 8 million pixels a sheet). The
 * signature pictures are resampled for this same scale (see `resampleImgForCanvas`).
 */
const SCALE = 3;

/**
 * The paper (`[data-testid="quotation-paper"]`) as an image PDF: every sheet of its ORIGINAL — never the hidden measuring copy,
 * which repeats every text, nor a duplicate — is cloned into an off-screen container that carries the paper's own classes (so
 * its stylesheet, `.billing-paper …` and `.bn-single …`, applies to the clone) and none of the screen's scale (the clone leaves
 * `FitToWidth`'s transform behind), drawn with html2canvas and placed on a page of its own. A sheet is 210 mm × 296 mm
 * (`BILLING_SHEET.heightMm`), so it is placed at its own height, not stretched to 297 mm. The signature pictures of the clone are
 * resampled to their final pixels first (`resampleImage.ts`), because html2canvas's own one-step shrink makes their strokes jagged.
 *
 * Whoever calls this makes sure the paper is up to date first (`prepareForPrint`: the font and the item pictures in, the sheets
 * dealt). It throws — before importing anything — when the paper has no sheet, and also when a sheet cannot be drawn; the
 * container is taken off the page either way. The caller saves the PDF it gets back.
 */
export async function paperToPdf(paper: HTMLElement): Promise<jsPDF> {
  const sheets = paper.querySelectorAll<HTMLElement>(".bn-copy:not(.bn-copy-2) .bn-sheet");
  if (sheets.length === 0) throw new Error("The quotation paper has no sheet to make a PDF of.");

  // The libraries load only now, on the button's press.
  const [{ default: html2canvas }, { jsPDF: PDF }] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);

  // Off-screen, as wide as the sheet, and wearing the paper's classes: the stylesheet's rules all start at `.billing-paper`.
  const container = document.createElement("div");
  container.className = paper.className;
  container.style.position = "absolute";
  container.style.left = "-10000px";
  container.style.top = "0";
  container.style.width = `${PAGE_WIDTH_MM}mm`;
  document.body.appendChild(container);

  try {
    const pdf = new PDF({ unit: "mm", format: "a4", orientation: "portrait" });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = (pageW * BILLING_SHEET.heightMm) / PAGE_WIDTH_MM;

    for (let i = 0; i < sheets.length; i++) {
      const clone = sheets[i].cloneNode(true) as HTMLElement;
      // The on-screen sheet has a shadow round it; the picture of it must not.
      clone.style.boxShadow = "none";
      container.appendChild(clone);
      // html2canvas shrinks a picture in one step at a canvas's default ("low") smoothing, which makes the thin strokes of a
      // signature jagged (the owner, 2026-12-15). So each signature picture OF THE CLONE (never the paper's own) is first put at
      // exactly the pixels it will occupy, resampled well — and left as it was when that cannot be done (it never throws).
      for (const signature of clone.querySelectorAll<HTMLImageElement>("img[data-bn-signature]")) {
        await resampleImgForCanvas(signature, SCALE);
      }
      const canvas = await html2canvas(clone, {
        scale: SCALE, // sharper text and pictures
        useCORS: true,
        backgroundColor: "#ffffff",
        // A canvas's own default is "low" (one aliased step for a big shrink): the item pictures are shrunk by html2canvas too.
        imageSmoothingQuality: "high",
      });
      // Only one clone is ever on the page while it is drawn (html2canvas copies the whole document each time).
      container.removeChild(clone);
      if (i > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, pageW, pageH);
    }
    return pdf;
  } finally {
    document.body.removeChild(container);
  }
}
