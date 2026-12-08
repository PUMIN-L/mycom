"use client";

import { Fragment, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { bahtText } from "../../lib/bahtText";
import { formatSlashDate } from "../../lib/dateFormat";
import { branchLabel, formatTaxIdPlain } from "../../lib/thaiTaxId";
import { formatSatang, satangToBaht } from "../../lib/accounting/money";
import { billingCreditOf } from "../../lib/accounting/billingRules";
import { billingPaperFigures, type BillingPaperFigures, type PaperGroup, type PaperInvoiceIn, type PaperRow } from "../../lib/accounting/billingPaperTotals";
import { billingBodyLimits, paginateBillingPaper, type PaperPage } from "../../lib/accounting/billingPages";
import { breakAtDistrict } from "../../lib/accounting/billingAddress";
import type { SellerProfile } from "../../lib/accounting/types";
import SellerLogo from "../SellerLogo";
import FitToWidth from "../../quotation/FitToWidth";
import { PAPER_PRINT_CSS } from "../paperPrint";
import { spaceAddressLabels } from "../../lib/thaiAddressSpacing";
import { BILLING_PAPER_CSS, BILLING_PURPLE, BILLING_SCREEN_MAX_SCALE } from "./billingPaperStyle";
import { measureBillingPaper, type BillingPaperMeasure } from "./measureBillingPaper";

export interface BillingPaperDocument {
  docNo: string | null;
  status: string;
  issueDate: string;
  /** The date it falls due, and the credit it was made with — an old note may have only the date. */
  dueDate: string | null;
  creditDays: number;
  buyerName: string;
  buyerAddress: string;
  buyerTaxId: string;
  buyerBranch: string;
  note: string;
  /** ผู้ขาย — the note's salesperson; "" when none. */
  salespersonName: string;
}

export type BillingPaperInvoice = PaperInvoiceIn;

/** What the page's print button asks of the paper before `window.print()`. */
export interface BillingPaperHandle {
  /**
   * Make sure the sheets on the page are the ones to print: the font in, the
   * parts measured, the sheets dealt. Returns nothing when that is already done
   * (the usual case — the paper itself is on screen, so the font has long been
   * loaded); otherwise a promise that settles when it is.
   */
  prepareForPrint(): Promise<void> | void;
}

const PURPLE = { color: BILLING_PURPLE };
/** The sample's nine columns — the unit has a column of its own, its heading empty. */
const COLUMNS = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"];
/** Their widths, in % of the table, as the sample's cells are (36 | 69 | 165.3 | 216.3 | 259.3 | 327.3 | 385.3 | 433.3 | 491.3 | 559.3 pt). */
const COLUMN_WIDTHS = [6.31, 18.4, 9.75, 8.22, 12.99, 11.08, 9.17, 11.08, 12.99];
/** How a heading is aligned: # and รายละเอียด centred, the unit left, the figures right. */
const HEAD_ALIGN = ["text-center", "text-center", "text-right", "text-left", "text-right", "text-right", "text-right", "text-right", "text-right"];
/** …and its cells: the description and the unit left. */
const CELL_ALIGN = ["text-center", "text-left", "text-right", "text-left", "text-right", "text-right", "text-right", "text-right", "text-right"];
/** Which totals rows belong to which group of the sample (the second group sits looser, between the two gaps). */
const TAX_GROUP = new Set(["exempt", "taxable", "vat", "grand"]);
const ALL_INCLUSIVE_NOTE = "ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว";

/** One thing the paginator moves as a whole: an item row, with its invoice's sub-heading when it is the invoice's first. */
interface TableUnit {
  key: string;
  subhead: PaperGroup | null;
  row: PaperRow | null;
}

function unitsOf(groups: PaperGroup[]): TableUnit[] {
  const withHeadings = groups.length > 1;
  const units: TableUnit[] = [];
  for (const g of groups) {
    if (g.rows.length === 0) {
      // An invoice with no items still shows its heading, as before.
      if (withHeadings) units.push({ key: `${g.invoiceId}-heading`, subhead: g, row: null });
      continue;
    }
    g.rows.forEach((row, j) => units.push({ key: `row-${row.number}`, subhead: withHeadings && j === 0 ? g : null, row }));
  }
  return units;
}

/** What every sheet shares. */
interface PaperContext {
  doc: BillingPaperDocument;
  seller: SellerProfile;
  figures: BillingPaperFigures;
  units: TableUnit[];
  credit: ReturnType<typeof billingCreditOf>;
  voided: boolean;
}

const sameMeasure = (a: BillingPaperMeasure | null, b: BillingPaperMeasure | null) => {
  if (a === b) return true;
  if (!a || !b || a.units.length !== b.units.length) return false;
  const near = (x: number, y: number) => Math.abs(x - y) < 0.01;
  return near(a.bodyTop, b.bodyTop) && near(a.tableHead, b.tableHead) && near(a.totals, b.totals) && near(a.note, b.note) && a.units.every((u, i) => near(u, b.units[i]));
};

/**
 * The billing note (ใบวางบิล) on A4, as the owner's FlowAccount samples have it:
 * who bills whom, the items of the invoices billed (a heading above each
 * invoice's when there are several), the totals, the note, and where both sides
 * sign. ONE print root holds both copies — the original, then the copy; on screen
 * only the original shows. Printing hides everything else on the page, as the
 * other papers do — no PDF is stored.
 *
 * The text, the rules and the signatures are the sample's, measured (see
 * billingPaperStyle.ts): nothing is bold, the ink is black with purple labels,
 * and there is no corner.
 *
 * The paper is a pile of fixed A4 SHEETS. When the items run past one the paper
 * cuts itself (billingPages.ts) the way FlowAccount does: every sheet repeats the
 * whole heading and the table head, rows are never split, the totals stay whole
 * (or move to the next sheet under a repeated head), the note and the signatures
 * close the LAST sheet — or have one to themselves — and each sheet says
 * "หน้าที่ n/N" when there is more than one. The browser can do none of that, so
 * the parts are MEASURED in a hidden copy in the real layout and the real font
 * (measureBillingPaper.ts), again when the data changes, when the font arrives and
 * just before printing. Until there is a measure (the first paint, or no layout
 * engine) the paper is ONE sheet holding everything.
 */
export default function BillingNotePaper({
  doc,
  invoices,
  seller,
  whtPercent,
  ref,
}: {
  doc: BillingPaperDocument;
  invoices: BillingPaperInvoice[];
  seller: SellerProfile;
  /** The customer's usual withholding rate — what the items' หัก ณ ที่จ่าย column and the totals use. */
  whtPercent: number;
  ref?: Ref<BillingPaperHandle>;
}) {
  const figures = useMemo(() => billingPaperFigures(invoices, whtPercent), [invoices, whtPercent]);
  const units = useMemo(() => unitsOf(figures.groups), [figures]);
  const credit = billingCreditOf(doc);
  const ctx: PaperContext = { doc, seller, figures, units, credit, voided: doc.status === "void" };

  // ── The sheets ──────────────────────────────────────────────────────────────
  const [measured, setMeasured] = useState<BillingPaperMeasure | null>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const measureNow = useCallback(() => {
    const el = measureRef.current;
    if (!el) return;
    const next = measureBillingPaper(el);
    setMeasured((prev) => (sameMeasure(prev, next) ? prev : next));
  }, []);

  // A measure that does not match the rows on the page (data just changed, not measured again yet) is not believed.
  const usable = measured && measured.units.length === units.length && Number.isFinite(measured.bodyTop) ? measured : null;
  const pages: PaperPage[] = useMemo(
    () =>
      usable
        ? paginateBillingPaper({ ...billingBodyLimits(usable.bodyTop), tableHead: usable.tableHead, units: usable.units, totals: usable.totals, note: usable.note })
        : [{ from: 0, to: units.length, tableHead: true, totals: true, closing: true }],
    [usable, units.length],
  );

  // When the data changes. The key is the CONTENT, so a parent that renders again with new objects but
  // the same note does not measure again.
  const dataKey = useMemo(() => JSON.stringify([doc, invoices, seller, whtPercent]), [doc, invoices, seller, whtPercent]);
  useLayoutEffect(() => {
    measureNow();
  }, [dataKey, measureNow]);

  // When the font arrives (the measure made before it is of the fallback font), or the measuring copy changes size.
  useEffect(() => {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    let alive = true;
    const onDone = () => measureNow();
    if (fonts) {
      void fonts.ready?.then(() => {
        if (alive) measureNow();
      });
      fonts.addEventListener?.("loadingdone", onDone);
    }
    let observer: ResizeObserver | undefined;
    const sheet = measureRef.current?.querySelector("[data-bn-sheet]");
    if (typeof ResizeObserver !== "undefined" && sheet) {
      observer = new ResizeObserver(() => measureNow());
      observer.observe(sheet);
    }
    return () => {
      alive = false;
      fonts?.removeEventListener?.("loadingdone", onDone);
      observer?.disconnect();
    };
  }, [measureNow]);

  // Just before the browser prints (Ctrl+P too): whatever the sheets are by now, they are measured. The
  // sheets are committed to the page at once (flushSync) — the print layout comes straight after this.
  useEffect(() => {
    const before = () => flushSync(measureNow);
    window.addEventListener("beforeprint", before);
    return () => window.removeEventListener("beforeprint", before);
  }, [measureNow]);

  useImperativeHandle(
    ref,
    () => ({
      prepareForPrint() {
        const run = () => flushSync(measureNow);
        const fonts = typeof document !== "undefined" ? document.fonts : undefined;
        if (!fonts || fonts.status === "loaded") {
          run();
          return;
        }
        return fonts.ready.then(run);
      },
    }),
    [measureNow],
  );

  // The room a closing sheet has above its pinned signatures: a note taller than that is clipped there.
  const closingRoom = usable ? billingBodyLimits(usable.bodyTop).closingLimit : undefined;
  const sheet = (kind: "original" | "duplicate", page: PaperPage, i: number) => (
    <Sheet key={i} ctx={ctx} kind={kind} page={page} index={i} count={pages.length} flow={!usable} closingRoom={closingRoom} />
  );

  return (
    <div data-print-root="" data-testid="billing-paper" className="billing-paper relative mx-auto w-full">
      <style>{PAPER_PRINT_CSS}</style>
      <style>{BILLING_PAPER_CSS}</style>
      <section data-testid="billing-copy-original" className="bn-copy">
        {pages.map((page, i) => (
          <FitToWidth key={i} className="bn-fit" maxScale={BILLING_SCREEN_MAX_SCALE}>
            {sheet("original", page, i)}
          </FitToWidth>
        ))}
      </section>
      <section data-testid="billing-copy-duplicate" className="bn-copy bn-copy-2">
        {pages.map((page, i) => sheet("duplicate", page, i))}
      </section>
      {/* The hidden copy the parts are measured on: every row once, the totals, the note. Never printed. */}
      <div ref={measureRef} data-testid="billing-measurer" aria-hidden="true" className="bn-measure">
        <Sheet ctx={ctx} kind="original" page={{ from: 0, to: units.length, tableHead: true, totals: true, closing: true }} index={0} count={1} measuring />
      </div>
    </div>
  );
}

/** One A4 sheet: the heading, what the paginator put under it, and the signatures + page number pinned at the foot. */
function Sheet({
  ctx,
  kind,
  page,
  index,
  count,
  flow = false,
  closingRoom,
  measuring = false,
}: {
  ctx: PaperContext;
  kind: "original" | "duplicate";
  page: PaperPage;
  index: number;
  count: number;
  /** Not measured yet: the one sheet grows to hold everything. */
  flow?: boolean;
  /** How tall the body of a closing sheet may be (the room above the signatures); undefined = not limited. */
  closingRoom?: number;
  /** The measuring copy: no test ids, no stamp, no signatures. */
  measuring?: boolean;
}) {
  const { doc, seller, figures, units, voided } = ctx;
  const ids = !measuring;
  const mark = (name: string) => (measuring ? { [name]: "" } : {});
  return (
    <section
      data-testid={ids ? "billing-sheet" : undefined}
      data-page={ids ? index + 1 : undefined}
      className={`bn-sheet${flow ? " bn-sheet-flow" : ""}`}
      {...mark("data-bn-sheet")}
    >
      {voided && !measuring && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
          <span className="text-[90px] font-black text-red-200/80 -rotate-12 select-none">ยกเลิก</span>
        </div>
      )}

      {kind === "duplicate" && !measuring && (
        // The สำเนา's mark: a small purple triangle in the bottom-right corner (BILLING_SHEET.copyCorner),
        // its right angle in the corner.
        <svg data-testid="billing-copy-corner" aria-hidden="true" className="bn-copy-corner" viewBox="0 0 100 100" preserveAspectRatio="none">
          <polygon points="100,0 100,100 0,100" fill={BILLING_PURPLE} />
        </svg>
      )}

      <Heading ctx={ctx} original={kind === "original"} ids={ids} />

      <div
        className="bn-body"
        style={page.closing && closingRoom !== undefined ? { maxHeight: closingRoom, overflow: "hidden" } : undefined}
        {...mark("data-bn-body")}
      >
        {page.tableHead && <ItemsTable units={units.slice(page.from, page.to)} ids={ids} measuring={measuring} />}
        {page.totals && <Totals figures={figures} measuring={measuring} ids={ids} />}
        {page.closing && doc.note && (
          <div className="bn-note" {...mark("data-bn-note")}>
            <p style={PURPLE}>หมายเหตุ</p>
            <p className="whitespace-pre-line">{doc.note}</p>
          </div>
        )}
      </div>

      {page.closing && !measuring && (
        <div data-testid="billing-signatures" className="bn-sign">
          <Signature party={`ในนาม ${doc.buyerName || "—"}`} role="ผู้รับวางบิล" />
          <Signature party={`ในนาม ${seller.name || "—"}`} role="ผู้วางบิล" ours />
        </div>
      )}
      {count > 1 && !measuring && (
        <p data-testid="billing-page-number" className="bn-pageno">
          หน้าที่ {index + 1}/{count}
        </p>
      )}
    </section>
  );
}

/** The heading every sheet repeats: our company and the customer on the left, the title and the details on the right. */
function Heading({ ctx, original, ids }: { ctx: PaperContext; original: boolean; ids: boolean }) {
  const { doc, seller, credit } = ctx;
  const sellerBranch = branchLabel(seller.branchCode);
  const buyerBranch = branchLabel(doc.buyerBranch);
  const contact = [seller.phone && `โทร. ${seller.phone}`, seller.email].filter(Boolean).join(" · ");
  const id = (name: string) => (ids ? name : undefined);
  return (
    <div className="bn-head">
      <div className="bn-head-left min-w-0">
        <div className="flex items-start gap-3">
          <SellerLogo />
          <div className="min-w-0">
            <p data-testid={id("billing-seller-name")}>
              {seller.name || "— ยังไม่ได้ตั้งชื่อบริษัท —"}
              {sellerBranch && <> <span>({sellerBranch})</span></>}
            </p>
            <p data-testid={id("billing-seller-address")} className="whitespace-pre-line">{breakAtDistrict(spaceAddressLabels(seller.address))}</p>
            <p className="tabular-nums">เลขประจำตัวผู้เสียภาษี {formatTaxIdPlain(seller.taxId) || "—"}</p>
            {contact && <p>{contact}</p>}
          </div>
        </div>
        <div className="bn-customer min-w-0">
          <p style={PURPLE}>ลูกค้า</p>
          <p data-testid={id("billing-buyer-name")}>
            {doc.buyerName || "—"}
            {buyerBranch && <> <span>({buyerBranch})</span></>}
          </p>
          {doc.buyerAddress && (
            <p data-testid={id("billing-buyer-address")} className="whitespace-pre-line">
              {breakAtDistrict(spaceAddressLabels(doc.buyerAddress))}
            </p>
          )}
          {doc.buyerTaxId && <p className="tabular-nums">เลขประจำตัวผู้เสียภาษี {formatTaxIdPlain(doc.buyerTaxId)}</p>}
        </div>
      </div>

      <div className="shrink-0">
        <p className="bn-title text-center" style={PURPLE}>ใบวางบิล</p>
        <p data-testid={id("billing-copy-label")} className="bn-copy-word text-center" style={PURPLE}>{original ? "ต้นฉบับ" : "สำเนา"}</p>
        <dl className="bn-details tabular-nums">
          <dt style={PURPLE}>เลขที่</dt>
          <dd>{doc.docNo}</dd>
          <dt style={PURPLE}>วันที่</dt>
          <dd>{formatSlashDate(doc.issueDate)}</dd>
          <dt style={PURPLE}>เครดิต</dt>
          <dd>{credit.days === null ? "—" : `${credit.days} วัน`}</dd>
          <dt style={PURPLE}>ครบกำหนด</dt>
          <dd>{credit.dueDate ? formatSlashDate(credit.dueDate) : "—"}</dd>
          <dt style={PURPLE}>ผู้ขาย</dt>
          <dd>{doc.salespersonName || "—"}</dd>
        </dl>
      </div>
    </div>
  );
}

/** The table: its head, and the units given — each unit's first row is marked for the measuring copy. */
function ItemsTable({ units, ids, measuring }: { units: TableUnit[]; ids: boolean; measuring: boolean }) {
  const unitMark: Record<string, string> = measuring ? { "data-bn-unit": "" } : {};
  return (
    <table className="bn-items tabular-nums" data-testid={ids ? "billing-paper-items" : undefined} {...(measuring ? { "data-bn-table": "" } : {})}>
      <colgroup>
        {COLUMN_WIDTHS.map((w, i) => (
          <col key={i} style={{ width: `${w}%` }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {COLUMNS.map((c, i) => (
            <th key={i} className={HEAD_ALIGN[i]}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {units.map((u) => (
          <Fragment key={u.key}>
            {u.subhead && (
              <tr className="bn-subhead" {...unitMark}>
                <td colSpan={COLUMNS.length}>
                  ใบแจ้งหนี้ {u.subhead.docNo} · {formatSlashDate(u.subhead.issueDate)}
                  {u.subhead.inclusive && " · ราคารวมภาษี"}
                </td>
              </tr>
            )}
            {u.row && <ItemRow row={u.row} unitMark={u.subhead ? {} : unitMark} />}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

function ItemRow({ row: r, unitMark }: { row: PaperRow; unitMark: Record<string, string> }) {
  const cells = [
    r.number,
    r.name,
    r.qty.toLocaleString("en-US", { maximumFractionDigits: 2 }),
    r.unit,
    formatSatang(r.unitPriceSatang),
    r.discountSatang > 0 ? formatSatang(r.discountSatang) : "",
    r.vatText,
    r.whtText,
    formatSatang(r.valueSatang),
  ];
  return (
    <tr className="bn-row" {...unitMark}>
      {cells.map((c, i) => (
        <td key={i} className={CELL_ALIGN[i]}>{c}</td>
      ))}
    </tr>
  );
}

/** The totals in the sample's three groups, the amount in words on the left, and the "prices include VAT" line. */
function Totals({ figures, measuring, ids }: { figures: BillingPaperFigures; measuring: boolean; ids: boolean }) {
  return (
    <div {...(measuring ? { "data-bn-totals": "" } : {})}>
      <div data-testid={ids ? "billing-paper-totals" : undefined} className="bn-totals tabular-nums">
        {figures.rows.map((r, i) => (
          <Fragment key={r.key}>
            {figures.rows[i - 1]?.key === "grand" && <div data-testid={ids ? "billing-totals-rule" : undefined} aria-hidden="true" className="bn-trule" />}
            <div data-row={r.key} className={`bn-trow${r.key === "exempt" ? " bn-trow-b1" : TAX_GROUP.has(r.key) ? " bn-trow-b" : ""}`}>
              {r.key === "grand" ? (
                <span data-testid={ids ? "billing-baht-text" : undefined} className="bn-baht">({bahtText(satangToBaht(figures.grandTotalSatang))})</span>
              ) : (
                <span />
              )}
              <span className="bn-tl text-right" style={PURPLE}>{r.label}</span>
              <span data-amount="" className="bn-ta text-right">{formatSatang(r.amountSatang)}</span>
              <span className="bn-tb">บาท</span>
            </div>
          </Fragment>
        ))}
      </div>
      {figures.allInclusive && <p className="mt-2">{ALL_INCLUSIVE_NOTE}</p>}
    </div>
  );
}

/**
 * "ในนาม …" over a pair of lines — one to sign on for the role, one for the
 * date — as the sample has it. The customer's side is flush left, ours flush
 * right (`ours`).
 */
function Signature({ party, role, ours = false }: { party: string; role: string; ours?: boolean }) {
  return (
    <div className={ours ? "bn-sig-right ml-auto" : undefined}>
      <p>{party}</p>
      <div className="bn-sig-pair">
        <div className="bn-sig-box">
          <div className="bn-sig-line" />
          <p>{role}</p>
        </div>
        <div className="bn-sig-box">
          <div className="bn-sig-line" />
          <p>วันที่</p>
        </div>
      </div>
    </div>
  );
}
