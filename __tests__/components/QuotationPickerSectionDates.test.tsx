/**
 * QuotationPickerSection — the "ออกเมื่อ …" line under each quotation in the
 * picker. The date a person reads is "23 ธ.ค. 2026": Thai short month, CHRISTIAN
 * year (it used to be `toLocaleDateString("th-TH")`, i.e. "23/12/2569").
 */
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import QuotationPickerSection from "@/app/components/QuotationPickerSection";

const ROWS = [
  { id: "q1", docNo: "QT-0001", customer: "คุณเอ", total: 1000, createdAt: "2026-12-23T03:00:00.000Z" },
  // 18:00 UTC on the 31st is already 1 January in Bangkok.
  { id: "q2", docNo: "QT-0002", customer: "คุณบี", total: 2000, createdAt: "2026-12-31T18:00:00.000Z" },
  { id: "q3", docNo: "QT-0003", customer: "คุณซี", total: 3000, createdAt: "ไม่ใช่วันที่" },
  { id: "q4", docNo: "QT-0004", customer: "คุณดี", total: 4000 },
];

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.startsWith("/api/quotations?") ? ROWS : [];
      return { ok: true, status: 200, json: async () => body } as unknown as Response;
    })
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("QuotationPickerSection — the date under each quotation", () => {
  it("is Thai short month and the Christian year, on Bangkok's calendar; nothing when it cannot be read", async () => {
    stubFetch();
    render(
      <QuotationPickerSection
        quotationId=""
        quotationRef=""
        customerId=""
        companyId=""
        customers={[]}
        companies={[]}
        onQuotationRefChange={vi.fn()}
        onQuotationSelect={vi.fn()}
        onCustomerChange={vi.fn()}
        onCompanyChange={vi.fn()}
      />
    );

    // The list has loaded once its "loading" line is gone.
    await waitFor(() => expect(screen.queryByText("กำลังโหลดรายการใบเสนอราคา...")).not.toBeInTheDocument());
    // Nothing is picked, so the closed picker shows the "no quotation" row as its label.
    fireEvent.click(screen.getByRole("button", { name: /ไม่อ้างอิงใบเสนอราคา/ }));

    expect(await screen.findByText("ออกเมื่อ 23 ธ.ค. 2026")).toBeInTheDocument();
    expect(screen.getByText("ออกเมื่อ 1 ม.ค. 2027")).toBeInTheDocument();
    // Two rows have no readable date, so only two "ออกเมื่อ" lines exist, and none is a Buddhist year or a slash date.
    expect(screen.getAllByText(/^ออกเมื่อ /)).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/25[6-9]\d|\d{1,2}\/\d{1,2}\/\d{4}/);
  });
});
