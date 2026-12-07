"use client";

import { bahtText } from "../../lib/bahtText";
import { formatSlashDate } from "../../lib/dateFormat";
import { branchLabel, formatTaxIdPlain } from "../../lib/thaiTaxId";
import { formatSatang, satangToBaht } from "../../lib/accounting/money";
import { billingCreditOf } from "../../lib/accounting/billingRules";
import { billingPaperFigures, type PaperGroup, type PaperInvoiceIn } from "../../lib/accounting/billingPaperTotals";
import type { SellerProfile } from "../../lib/accounting/types";
import SellerLogo from "../SellerLogo";
import { PAPER_PRINT_CSS } from "../paperPrint";
import { spaceAddressLabels } from "../../lib/thaiAddressSpacing";
import { BILLING_PAPER_CSS, BILLING_PURPLE } from "./billingPaperStyle";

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

const PURPLE = { color: BILLING_PURPLE };
const COLUMNS = ["#", "รายละเอียด", "จำนวน", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"];
const ALL_INCLUSIVE_NOTE = "ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว";

/**
 * The billing note (ใบวางบิล) on A4, as the owner's FlowAccount sample has it:
 * who bills whom, the items of the invoices billed (a heading above each
 * invoice's when there are several), the totals, the note, and where both sides
 * sign. ONE print root holds both copies — the original (page 1) and the copy
 * (page 2); on screen only the original shows. Printing hides everything else
 * on the page, as the other papers do — no PDF is stored.
 */
export default function BillingNotePaper({
  doc,
  invoices,
  seller,
  whtPercent,
}: {
  doc: BillingPaperDocument;
  invoices: BillingPaperInvoice[];
  seller: SellerProfile;
  /** The customer's usual withholding rate — what the items' หัก ณ ที่จ่าย column and the totals use. */
  whtPercent: number;
}) {
  const voided = doc.status === "void";
  const figures = billingPaperFigures(invoices, whtPercent);
  const credit = billingCreditOf(doc);
  const sellerBranch = branchLabel(seller.branchCode);
  const buyerBranch = branchLabel(doc.buyerBranch);
  const contact = [seller.phone && `โทร. ${seller.phone}`, seller.email].filter(Boolean).join(" · ");

  const copy = (kind: "original" | "duplicate") => {
    const original = kind === "original";
    return (
      <section data-testid={`billing-copy-${kind}`} className={original ? "bn-copy" : "bn-copy bn-copy-2"}>
        <div data-testid="billing-corner" className="bn-corner">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polygon points="0,0 100,0 100,100" fill={BILLING_PURPLE} />
          </svg>
          <span className="bn-corner-num">{original ? 1 : 2}</span>
        </div>
        {voided && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
            <span className="text-[90px] font-black text-red-200/80 -rotate-12 select-none">ยกเลิก</span>
          </div>
        )}

        <div className="relative grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-x-8 gap-y-4 pb-4 border-b border-gray-300">
          <div className="min-w-0 space-y-4">
            <div className="flex items-start gap-3 pr-12 sm:pr-0">
              <SellerLogo />
              <div className="min-w-0">
                <p data-testid="billing-seller-name" className="text-base font-bold">
                  {seller.name || "— ยังไม่ได้ตั้งชื่อบริษัท —"}
                  {sellerBranch && <> <span>({sellerBranch})</span></>}
                </p>
                <p className="whitespace-pre-line text-gray-700">{spaceAddressLabels(seller.address)}</p>
                <p className="text-gray-700 tabular-nums">เลขประจำตัวผู้เสียภาษี {formatTaxIdPlain(seller.taxId) || "—"}</p>
                {contact && <p className="text-gray-700">{contact}</p>}
              </div>
            </div>
            <div className="min-w-0">
              <p className="font-semibold" style={PURPLE}>ลูกค้า</p>
              <p data-testid="billing-buyer-name" className="font-semibold">
                {doc.buyerName || "—"}
                {buyerBranch && <> <span>({buyerBranch})</span></>}
              </p>
              {doc.buyerAddress && <p className="whitespace-pre-line text-gray-700">{spaceAddressLabels(doc.buyerAddress)}</p>}
              {doc.buyerTaxId && <p className="text-gray-700 tabular-nums">เลขประจำตัวผู้เสียภาษี {formatTaxIdPlain(doc.buyerTaxId)}</p>}
            </div>
          </div>

          <div className="shrink-0 sm:min-w-[16rem]">
            <p className="text-[26px] leading-tight font-bold text-center" style={PURPLE}>ใบวางบิล</p>
            <p data-testid="billing-copy-label" className="text-base font-bold text-center" style={PURPLE}>{original ? "ต้นฉบับ" : "สำเนา"}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-0.5 tabular-nums mt-2 py-2 border-y border-gray-300">
              <dt style={PURPLE}>เลขที่</dt>
              <dd className="font-semibold">{doc.docNo}</dd>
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

        <div className="bn-scroll relative overflow-x-auto">
          <table className="w-full tabular-nums" data-testid="billing-paper-items">
            <thead>
              <tr className="border-b border-gray-300 font-bold">
                {COLUMNS.map((c, i) => (
                  <th key={c} className={`py-2 whitespace-nowrap ${i === 0 ? "pr-2 text-left w-8" : i === 1 ? "pr-2 text-left" : i === 5 || i === 6 ? "pr-2 text-center" : i === 7 ? "text-right" : "pr-2 text-right"}`}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {figures.groups.map((g) => (
                <GroupRows key={g.invoiceId} group={g} heading={figures.groups.length > 1} />
              ))}
            </tbody>
          </table>
        </div>

        <div data-testid="billing-keep" className="bn-keep relative">
          <div data-testid="billing-paper-totals" className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 gap-y-1 mt-3 tabular-nums">
            {figures.rows.map((r, i) => {
              const strong = r.key === "grand" || r.key === "payable";
              return (
                <div key={r.key} data-row={r.key} className="contents">
                  {figures.rows[i - 1]?.key === "grand" && <div aria-hidden="true" className="col-start-2 col-span-3 border-t border-gray-300 my-0.5" />}
                  {r.key === "grand" ? (
                    <span data-testid="billing-baht-text" className="self-center">({bahtText(satangToBaht(figures.grandTotalSatang))})</span>
                  ) : (
                    <span />
                  )}
                  <span className={`text-right${strong ? " font-bold" : ""}`} style={PURPLE}>{r.label}</span>
                  <span data-amount="" className={`text-right${strong ? " font-bold" : ""}`}>{formatSatang(r.amountSatang)}</span>
                  <span>บาท</span>
                </div>
              );
            })}
          </div>

          {figures.allInclusive && <p className="mt-2 text-xs text-gray-500">{ALL_INCLUSIVE_NOTE}</p>}
          {doc.note && (
            <div className="mt-3">
              <p className="font-semibold" style={PURPLE}>หมายเหตุ</p>
              <p className="whitespace-pre-line">{doc.note}</p>
            </div>
          )}

          <div data-testid="billing-signatures" className="bn-sign grid grid-cols-2 gap-10 mt-12">
            <Signature party={`ในนาม ${doc.buyerName || "—"}`} role="ผู้รับวางบิล" />
            <Signature party={`ในนาม ${seller.name || "—"}`} role="ผู้วางบิล" />
          </div>
        </div>
      </section>
    );
  };

  return (
    <div
      data-print-root=""
      data-testid="billing-paper"
      className="billing-paper relative bg-white text-gray-900 border border-gray-200 shadow-sm mx-auto w-full max-w-[210mm] p-6 sm:p-10 text-[14px] leading-relaxed"
    >
      <style>{PAPER_PRINT_CSS}</style>
      <style>{BILLING_PAPER_CSS}</style>
      {copy("original")}
      {copy("duplicate")}
    </div>
  );
}

/** One invoice's items — under a small heading when the note bills several invoices. */
function GroupRows({ group, heading }: { group: PaperGroup; heading: boolean }) {
  return (
    <>
      {heading && (
        <tr className="bn-subhead">
          <td colSpan={COLUMNS.length} className="pt-3 pb-1 text-xs font-semibold text-gray-600">
            ใบแจ้งหนี้ {group.docNo} · {formatSlashDate(group.issueDate)}
            {group.inclusive && " · ราคารวมภาษี"}
          </td>
        </tr>
      )}
      {group.rows.map((r) => (
        <tr key={r.number} className="border-b border-gray-200 align-top">
          <td className="py-2 pr-2">{r.number}</td>
          <td className="py-2 pr-2">{r.name}</td>
          <td className="py-2 pr-2 text-right">
            {r.qty.toLocaleString("en-US", { maximumFractionDigits: 2 })}
            {r.unit && ` ${r.unit}`}
          </td>
          <td className="py-2 pr-2 text-right">{formatSatang(r.unitPriceSatang)}</td>
          <td className="py-2 pr-2 text-right">{r.discountSatang > 0 ? formatSatang(r.discountSatang) : ""}</td>
          <td className="py-2 pr-2 text-center">{r.vatText}</td>
          <td className="py-2 pr-2 text-center">{r.whtText}</td>
          <td className="py-2 text-right">{formatSatang(r.valueSatang)}</td>
        </tr>
      ))}
    </>
  );
}

/** "ในนาม …" with a line to sign on for the role and one for the date, as the sample has it. */
function Signature({ party, role }: { party: string; role: string }) {
  return (
    <div>
      <p>{party}</p>
      <div className="grid grid-cols-2 gap-4 mt-9 text-center">
        <div>
          <div className="border-b border-gray-500 h-1" />
          <p className="mt-1">{role}</p>
        </div>
        <div>
          <div className="border-b border-gray-500 h-1" />
          <p className="mt-1">วันที่</p>
        </div>
      </div>
    </div>
  );
}
