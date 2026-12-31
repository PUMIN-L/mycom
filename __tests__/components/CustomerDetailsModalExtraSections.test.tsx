/**
 * CustomerDetailsModal's one new, optional prop for /customers step 4:
 * `extraSections`, a slot between the แผนก / เบอร์โทร / อีเมล box and the
 * call schedule, which is above บันทึกลูกค้า. /customers fills it (the customer's company, their machines);
 * /crm/alerts and /crm/tasks do not pass it and must look exactly as they did.
 */
import type { ReactNode } from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import CustomerDetailsModal from "@/app/components/modals/CustomerDetailsModal";
import type { Customer } from "@/app/lib/types";

vi.mock("@/app/components/modals/CustomerCallScheduleSection", () => ({
  default: () => <div data-testid="call-schedule" />,
}));

const CUSTOMER: Customer = {
  id: "c1",
  companyId: "co1",
  companyName: "บริษัท ก",
  name: "สมชาย ใจดี",
  department: "ฝ่ายแล็บ",
  phone: "020000000",
  email: "somchai@example.com",
  note: "โทรติดตามใบเสนอราคา",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function renderModal(extraSections?: ReactNode) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => [] })));
  render(
    <CustomerDetailsModal
      customer={CUSTOMER}
      onClose={vi.fn()}
      onSaved={vi.fn()}
      showToast={vi.fn()}
      extraSections={extraSections}
    />
  );
  return screen.getByRole("dialog", { name: "สมชาย ใจดี" });
}
/** The scrolling body of the window: the box of department / phone / e-mail, the call schedule, the note. */
const bodyOf = (dialog: HTMLElement) => dialog.querySelector(".overflow-y-auto") as HTMLElement;

describe("CustomerDetailsModal — extraSections", () => {
  it("shows what it is given after the แผนก / เบอร์โทร / อีเมล box, before the call schedule and บันทึกลูกค้า", () => {
    const dialog = renderModal(<div data-testid="extra">เนื้อหาเพิ่ม</div>);
    const extra = screen.getByTestId("extra");
    const details = dialog.querySelector("dl") as HTMLElement;
    const calls = screen.getByTestId("call-schedule");
    const noteTitle = screen.getByText("บันทึกลูกค้า", { selector: "h3" });
    expect(details.compareDocumentPosition(extra) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(extra.compareDocumentPosition(calls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // …and the note, which may be very long, is last.
    expect(calls.compareDocumentPosition(noteTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("puts it inside the scrolling body, one more block among the others", () => {
    const dialog = renderModal(<div data-testid="extra" />);
    expect(bodyOf(dialog)).toContainElement(screen.getByTestId("extra"));
    expect(bodyOf(dialog).children).toHaveLength(4);
  });

  it("without it (the /crm pages) the window is: details box, call schedule, note — nothing else", () => {
    const dialog = renderModal();
    const children = Array.from(bodyOf(dialog).children);
    expect(children).toHaveLength(3);
    expect(children[0].tagName).toBe("DL");
    expect(children[1]).toBe(screen.getByTestId("call-schedule"));
    expect(children[2]).toHaveTextContent("บันทึกลูกค้า");
    expect(screen.queryByTestId("customer-company-box")).not.toBeInTheDocument();
    expect(screen.queryByTestId("machine-list")).not.toBeInTheDocument();
    expect(screen.queryByText("เครื่องที่ซื้อไป", { exact: false })).not.toBeInTheDocument();
    // …and it asked for no machines.
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/api/admin/equipments"))).toBe(false);
  });

  it("nothing (null, undefined, false) is the same as not passing it", () => {
    for (const none of [null, undefined, false]) {
      const dialog = renderModal(none);
      expect(bodyOf(dialog).children).toHaveLength(3);
      cleanup();
    }
  });
});
