/**
 * /customers step 4 — "ดูในแท็บอุปกรณ์ที่ขาย" lands on the equipment tab with its
 * search box already holding the customer's (or the company's) name. The tab
 * takes that as an optional `initialSearch`: the box's first value, nothing more
 * — a tab opened without it starts empty, as it always did.
 */
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import EquipmentTab from "@/app/customers/EquipmentTab";

vi.mock("@/app/components/modals/EquipmentDetailsModal", () => ({ default: () => <div /> }));
vi.mock("@/app/components/modals/EquipmentEditModal", () => ({ default: () => <div /> }));
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn(async () => {}) }));

function machine(id: string, customerName: string, companyName: string) {
  return {
    id,
    customerId: `c-${id}`,
    productId: "p1",
    serialNumber: `SN-${id}`,
    quotationNumber: "",
    warrantyCertNumber: "",
    warrantyType: "",
    warrantyStartDate: null,
    warrantyEndDate: null,
    status: "Active",
    createdAt: "2025-01-01T00:00:00.000Z",
    customerName,
    companyName,
    productName: `เครื่อง ${id}`,
  };
}
const MACHINES = [
  machine("a", "คุณสมชาย", "บริษัท ก"),
  machine("b", "คุณสมหญิง", "บริษัท ก"),
  machine("c", "คุณอนันต์", "บริษัท ค"),
];

beforeEach(() => {
  window.history.replaceState({}, "", "/customers?tab=equipment");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      status: 200,
      json: async () => (String(input) === "/api/admin/equipments" ? MACHINES : []),
    }))
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const searchBox = () => screen.getByRole("textbox", { name: "ค้นหาอุปกรณ์" }) as HTMLInputElement;
const shownSerials = () => screen.queryAllByRole("row", { name: /^ดูข้อมูล / }).map((r) => r.querySelector("td.font-mono")?.textContent);

describe("EquipmentTab — initialSearch", () => {
  it("starts with that text in its search box, and the list is already filtered by it", async () => {
    render(<EquipmentTab showToast={vi.fn()} initialSearch="คุณสมชาย" />);
    await screen.findByText("SN-a");
    expect(searchBox().value).toBe("คุณสมชาย");
    expect(shownSerials()).toEqual(["SN-a"]);
  });

  it("a company's name finds that company's machines", async () => {
    render(<EquipmentTab showToast={vi.fn()} initialSearch="บริษัท ก" />);
    await screen.findByText("SN-a");
    expect(searchBox().value).toBe("บริษัท ก");
    expect(shownSerials()).toEqual(["SN-a", "SN-b"]);
  });

  it("is only the first value: the box can be cleared and typed in as ever", async () => {
    const { rerender } = render(<EquipmentTab showToast={vi.fn()} initialSearch="คุณสมชาย" />);
    await screen.findByText("SN-a");
    fireEvent.change(searchBox(), { target: { value: "" } });
    expect(shownSerials()).toEqual(["SN-a", "SN-b", "SN-c"]);
    // A re-render with the same prop does not put it back.
    rerender(<EquipmentTab showToast={vi.fn()} initialSearch="คุณสมชาย" />);
    expect(searchBox().value).toBe("");
  });

  it("without it the box starts empty and every machine is listed, as before", async () => {
    render(<EquipmentTab showToast={vi.fn()} />);
    await screen.findByText("SN-a");
    expect(searchBox().value).toBe("");
    expect(shownSerials()).toEqual(["SN-a", "SN-b", "SN-c"]);
  });

  it("an empty initialSearch is the same as none", async () => {
    render(<EquipmentTab showToast={vi.fn()} initialSearch="" />);
    await screen.findByText("SN-a");
    expect(searchBox().value).toBe("");
    expect(shownSerials()).toHaveLength(3);
  });
});
