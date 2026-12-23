/**
 * The sale's view window (app/dashboard/ViewRecordModal.tsx), item 8: a real
 * dialog drawn over the admin bell (z-90) — it used to open under it — that
 * Esc closes, with the sale's date in the Christian year
 */
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import ViewRecordModal from "@/app/dashboard/ViewRecordModal";
import type { SalesRecord } from "@/app/lib/types";

const RECORD = {
  id: "s1", saleDate: "2026-10-05", saleType: "service", customerName: "คุณเอ", companyName: "บริษัท เอ", productName: "สอบเทียบ",
  qty: 1, salespersonName: "สมชาย", totalAmount: 5000, costAmount: 2000, quotationRef: "", poRef: "PO-1", deliveryRef: "", invoiceRef: "", note: "",
} as unknown as SalesRecord;

describe("ViewRecordModal", () => {
  it("is a dialog over the admin bell, dated in the Christian year", () => {
    render(<ViewRecordModal record={RECORD} onClose={vi.fn()} onEdit={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "รายละเอียดยอดขาย" });
    expect(dialog.parentElement!.className).toContain("z-[100]");
    expect(screen.getByText("5 ต.ค. 2026")).toBeTruthy();
  });

  it("closes on Esc, and on its ✕", () => {
    const onClose = vi.fn();
    render(<ViewRecordModal record={RECORD} onClose={onClose} onEdit={vi.fn()} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    // The ✕ in the corner (the footer has its own ปิด too).
    fireEvent.click(screen.getAllByRole("button", { name: "ปิด" })[0]);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

// A sale an accounting document made: say where it came from, link to it, and
// offer no edit window for a credit note's negative sale (the server refuses it).
describe("ViewRecordModal — a sale an accounting document made", () => {
  const withDoc = (doc: { id: string; docType: string; docNo: string | null } | null, over: Partial<SalesRecord> = {}) =>
    ({ ...RECORD, accountingDoc: doc, ...over }) as unknown as SalesRecord;
  const editButton = () => screen.queryByRole("button", { name: "แก้ไขยอดขาย" });

  it("says it came from the invoice and links to it — and still offers แก้ไขยอดขาย (the costs are typed there)", () => {
    render(<ViewRecordModal record={withDoc({ id: "inv-1", docType: "INV", docNo: "INV-2026-0007" })} onClose={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.getByTestId("sale-accounting-source").textContent).toBe("มาจาก ใบแจ้งหนี้ INV-2026-0007");
    const link = screen.getByRole("link", { name: "INV-2026-0007" });
    expect(link.getAttribute("href")).toBe("/accounting/invoices/inv-1");
    expect(editButton()).not.toBeNull();
  });

  it("hides แก้ไขยอดขาย for a credit note's sale, and links to the credit note", () => {
    render(<ViewRecordModal record={withDoc({ id: "cn-1", docType: "CN", docNo: "CN-2026-0002" }, { totalAmount: -1000 })} onClose={vi.fn()} onEdit={vi.fn()} />);
    expect(editButton()).toBeNull();
    expect(screen.getByTestId("sale-accounting-source").textContent).toBe("มาจาก ใบลดหนี้ CN-2026-0002");
    expect(screen.getByRole("link", { name: "CN-2026-0002" }).getAttribute("href")).toBe("/accounting/credit-notes/cn-1");
  });

  it("reads a negative total as a credit note even with no document attached", () => {
    render(<ViewRecordModal record={withDoc(null, { totalAmount: -50 })} onClose={vi.fn()} onEdit={vi.fn()} />);
    expect(editButton()).toBeNull();
  });

  it("says nothing of a document for a sale none made", () => {
    render(<ViewRecordModal record={withDoc(null)} onClose={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.queryByTestId("sale-accounting-source")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(editButton()).not.toBeNull();
  });
});

// Round 2, step 1 — the site's own colours and Thai words (no figure changes).
describe("ViewRecordModal — the brand colours and Thai words", () => {
  it("has แก้ไขยอดขาย in brand orange with navy words — never white on orange", () => {
    render(<ViewRecordModal record={RECORD} onClose={vi.fn()} onEdit={vi.fn()} />);
    const edit = screen.getByRole("button", { name: "แก้ไขยอดขาย" });
    expect(edit.className).toContain("bg-[var(--brand-orange)]");
    expect(edit.className).toContain("text-[var(--brand-navy)]");
    expect(edit.className).toContain("hover:bg-[var(--brand-orange-hover)]");
    expect(edit.className).not.toContain("text-white");
  });

  it("shows the sale in orange text and the cost in ink, and the note on a soft orange ground", () => {
    render(<ViewRecordModal record={{ ...RECORD, note: "ส่งของวันศุกร์" } as unknown as SalesRecord} onClose={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.getByText("฿5,000.00").className).toContain("text-[var(--brand-orange-text)]");
    expect(screen.getByText("฿2,000.00").className).not.toMatch(/amber|indigo|orange/);
    expect(screen.getByText("ส่งของวันศุกร์").className).toContain("bg-orange-50");
  });

  it("links to the accounting document in orange, and has no decorative hue anywhere", () => {
    const withDoc = { ...RECORD, accountingDoc: { id: "inv-1", docType: "INV", docNo: "INV-2026-0007" } } as unknown as SalesRecord;
    render(<ViewRecordModal record={withDoc} onClose={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.getByRole("link", { name: "INV-2026-0007" }).className).toContain("text-[var(--brand-orange-text)]");
    expect(document.body.innerHTML).not.toMatch(/\b(?:indigo|sky|violet|purple|blue|yellow)-\d/);
  });

  it("names the serial numbers and the invoice reference in Thai", () => {
    const equipment = { ...RECORD, saleType: "equipment", serialNumbers: ["SN-1", "SN-2"] } as unknown as SalesRecord;
    render(<ViewRecordModal record={equipment} onClose={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.getByText("หมายเลขซีเรียล")).toBeTruthy();
    expect(screen.getByText("อ้างอิงใบแจ้งหนี้")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Serial|Invoice/);
  });
});
