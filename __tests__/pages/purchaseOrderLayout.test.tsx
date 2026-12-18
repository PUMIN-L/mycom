/**
 * /purchase-order — step P.5, the form's layout (the owner, 2026-12-17: "ใบสั่งซื้อควรใช้ง่ายเหมือนใบเสนอราคา"), modelled on the quotation builder:
 *   • the form is six NUMBERED sections (the quotation's SectionHeading and SECTION card), every id / aria-label / test id of steps P.2–P.3 kept;
 *   • below xl (1280 px) a tablist — แก้ไข | ดูตัวอย่าง — shows the form or the paper, one at a time: only CSS classes hide the other pane, the paper is
 *     NEVER display:none (it measures its own copy to cut its sheets), the page remembers its scroll per view, the arrow keys move between the tabs, and a
 *     click on the paper (a jump) brings the form back;
 *   • a saved PO viewed alone has no form and no tabs, and its paper sits in the CENTRE.
 * The leave guard, the product picker and the drafts have their own files (purchaseOrderGuard / purchaseOrderProducts / purchaseOrderDraft).
 */
import { render, screen, fireEvent, waitFor, within, configure } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SECTION } from "@/app/quotation/formStyles";
import { SAVED_PO, stubPoFetch } from "../helpers/poPageFetch";

const pushMock = vi.fn();
const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/purchase-order",
  useSearchParams: () => new URLSearchParams(),
}));

const auth = { isLoggedIn: true, isLoading: false, user: { username: "admin", userId: "u1" } };
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => auth,
}));

vi.mock("@/app/quotation/paperPdf", () => ({
  paperToPdf: async () => ({ save: () => {} }),
}));

import PurchaseOrderPage from "@/app/purchase-order/page";

// Under the full parallel run with coverage (the pre-push hook) a starved
// worker has missed testing-library's 1 s default wait, e.g. for a save that
// is still running. No test in this file waits for something to NOT appear
// through `waitFor`, so a longer ceiling costs the passing tests nothing. The
// test's own limit is raised with it: a test that chains several 5 s waits
// can outlast even the project's 15 s default.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  window.history.pushState({}, "", "/purchase-order");
  vi.unstubAllGlobals();
});

async function freshPo() {
  const box = (await screen.findByLabelText("เลขที่ใบสั่งซื้อ")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toMatch(/^PO\d{6}-\d{2}$/));
}

async function viewedPo() {
  window.history.pushState({}, "", "/purchase-order?id=po1");
  stubPoFetch({ poById: { po1: SAVED_PO } });
  render(<PurchaseOrderPage />);
  await waitFor(() => expect(screen.getByRole("button", { name: /ออกใบใหม่แทนใบนี้/ })).toBeInTheDocument());
}

const tab = (key: "edit" | "preview") => document.getElementById(`po-tab-${key}`) as HTMLButtonElement;
const editPane = () => document.getElementById("po-edit-pane") as HTMLElement;
const previewPane = () => document.getElementById("po-preview-pane") as HTMLElement;
/** The class tokens of an element (a class string is compared by whole tokens, so "max-xl:hidden" never matches "hidden"). */
const tokens = (el: HTMLElement) => el.className.split(/\s+/).filter(Boolean);

// ── Numbered sections ────────────────────────────────────────────────────────

describe("the form is six numbered sections, like the quotation's", () => {
  const SECTIONS: Array<[string, string, string]> = [
    ["po-section-document", "1", "ข้อมูลเอกสาร"],
    ["po-section-supplier", "2", "ผู้จำหน่าย"],
    ["po-section-items", "3", "รายการสินค้า"],
    ["po-section-totals", "4", "ส่วนลด / ภาษี"],
    ["po-section-terms", "5", "เงื่อนไข / หมายเหตุ"],
    ["po-section-approver", "6", "ผู้อนุมัติ"],
  ];

  it("each section has its number badge and its heading, in this order", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    const found = [...document.querySelectorAll<HTMLElement>('section[id^="po-section-"]')].map((s) => s.id);
    expect(found).toEqual(SECTIONS.map(([id]) => id));
    for (const [id, n, words] of SECTIONS) {
      const section = document.getElementById(id)!;
      const badge = within(section).getByTestId("section-badge");
      expect(badge.textContent).toBe(n);
      expect(badge.getAttribute("aria-hidden")).toBe("true");
      // The heading's accessible name is its words alone — the badge is decoration.
      expect(within(section).getByRole("heading", { name: words })).toBeInTheDocument();
    }
  });

  it("the supplier's section says ผู้จำหน่าย (as the paper does), not the old ผู้ขาย / ซัพพลายเออร์", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    expect(screen.queryByText("ผู้ขาย / ซัพพลายเออร์")).not.toBeInTheDocument();
    const section = document.getElementById("po-section-supplier")!;
    expect(within(section).getByRole("heading", { level: 2 }).textContent).toBe("ผู้จำหน่าย");
  });

  it("every section is the quotation's card, and the form has no native <select>", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    for (const [id] of SECTIONS) expect(document.getElementById(id)!.className).toContain(SECTION);
    expect(document.querySelectorAll("select")).toHaveLength(0);
  });

  it("keeps every id, aria-label and test id of steps P.2 and P.3", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    for (const id of [
      "po-doc-no", "po-doc-date", "po-delivery-date", "po-issued-by",
      "po-supplier-company", "po-supplier-contact", "po-supplier-phone", "po-supplier-email", "po-supplier-address", "po-supplier-tax-id",
      "po-add-item", "po-discount", "po-payment-terms", "po-delivery-terms", "po-note", "po-approver", "po-approved-date",
    ]) {
      expect(document.getElementById(id), id).not.toBeNull();
    }
    for (const label of ["เลขที่ใบสั่งซื้อ", "ชื่อบริษัทซัพพลายเออร์", "อีเมลผู้ติดต่อ", "วันที่อนุมัติ", "ชื่อรายการ 1", "จำนวน 1", "ราคาต่อหน่วย 1"]) {
      expect(screen.getByLabelText(label), label).toBeInTheDocument();
    }
    expect(screen.getByTestId("po-company-tax-id")).toBeInTheDocument();
    // The summary bar still stands at the bottom of the form.
    expect(editPane().contains(screen.getByText(/ยังขาด \d+ อย่าง/))).toBe(true);
  });

  it("a PO that is only looked at has no form: no sections, no headings, no badges", async () => {
    await viewedPo();
    expect(document.querySelectorAll('section[id^="po-section-"]')).toHaveLength(0);
    expect(screen.queryAllByTestId("section-badge")).toHaveLength(0);
  });
});

// ── Edit / preview below xl ──────────────────────────────────────────────────

describe("below xl a tablist shows the form or the paper, one at a time", () => {
  it("a new PO has the two tabs, แก้ไข selected, in a strip that only shows below xl", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    const list = screen.getByRole("tablist", { name: "มุมมอง" });
    expect(tokens(list.parentElement!.parentElement!)).toContain("xl:hidden");
    expect(within(list).getAllByRole("tab").map((t) => t.textContent)).toEqual(["แก้ไข", "ดูตัวอย่าง"]);
    expect(tab("edit").getAttribute("aria-selected")).toBe("true");
    expect(tab("preview").getAttribute("aria-selected")).toBe("false");
    // Roving tab stop: only the selected tab is in the tab order.
    expect(tab("edit").tabIndex).toBe(0);
    expect(tab("preview").tabIndex).toBe(-1);
    expect(tab("edit").getAttribute("aria-controls")).toBe("po-edit-pane");
    expect(tab("preview").getAttribute("aria-controls")).toBe("po-preview-pane");
  });

  it("in แก้ไข the form shows and the paper is moved off-screen and invisible — never display:none", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    expect(tokens(editPane())).not.toContain("max-xl:hidden");
    const paper = tokens(previewPane());
    for (const c of ["max-xl:fixed", "max-xl:-left-[10000px]", "max-xl:invisible"]) expect(paper, c).toContain(c);
    expect(paper).not.toContain("max-xl:hidden");
    expect(paper).not.toContain("hidden");
    // The paper is in the page in both views (it measures its own copy there).
    expect(previewPane().querySelector('[data-testid="po-paper"]')).not.toBeNull();
    expect(editPane().contains(screen.getByLabelText("เลขที่ใบสั่งซื้อ"))).toBe(true);
  });

  it("in ดูตัวอย่าง the form is hidden by CSS class only, and the paper is in view", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.click(tab("preview"));
    expect(tab("preview").getAttribute("aria-selected")).toBe("true");
    expect(tab("edit").getAttribute("aria-selected")).toBe("false");
    expect(tokens(editPane())).toContain("max-xl:hidden");
    const paper = tokens(previewPane());
    for (const c of ["max-xl:fixed", "max-xl:-left-[10000px]", "max-xl:invisible", "max-xl:hidden", "hidden"]) expect(paper, c).not.toContain(c);
    // Nothing was unmounted: the form is still there, with what was typed.
    expect(screen.getByLabelText("เลขที่ใบสั่งซื้อ")).toBeInTheDocument();
    expect(previewPane().querySelector('[data-testid="po-paper"]')).not.toBeNull();
    // And back.
    fireEvent.click(tab("edit"));
    expect(tokens(editPane())).not.toContain("max-xl:hidden");
    expect(tokens(previewPane())).toContain("max-xl:invisible");
  });

  it("what was typed in แก้ไข is on the paper in ดูตัวอย่าง, and survives the round trip", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.change(screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์"), { target: { value: "บริษัท สลับหน้า จำกัด" } });
    fireEvent.click(tab("preview"));
    expect(previewPane().textContent).toContain("บริษัท สลับหน้า จำกัด");
    fireEvent.click(tab("edit"));
    expect((screen.getByLabelText("ชื่อบริษัทซัพพลายเออร์") as HTMLInputElement).value).toBe("บริษัท สลับหน้า จำกัด");
  });

  it("the arrow keys move between the two tabs and focus the one reached; Home and End go to the first and the last", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    tab("edit").focus();
    fireEvent.keyDown(tab("edit"), { key: "ArrowRight" });
    expect(tab("preview").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab("preview"));
    fireEvent.keyDown(tab("preview"), { key: "ArrowLeft" });
    expect(tab("edit").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab("edit"));
    fireEvent.keyDown(tab("edit"), { key: "End" });
    expect(tab("preview").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tab("preview"), { key: "Home" });
    expect(tab("edit").getAttribute("aria-selected")).toBe("true");
    // Any other key does nothing.
    fireEvent.keyDown(tab("edit"), { key: "a" });
    expect(tab("edit").getAttribute("aria-selected")).toBe("true");
  });

  it("a click on the paper (a jump) switches back to แก้ไข and puts the cursor in the box", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.click(tab("preview"));
    expect(tokens(editPane())).toContain("max-xl:hidden");
    fireEvent.click(document.querySelector('#po-paper-live [data-jump="supplier"]') as HTMLElement);
    expect(tab("edit").getAttribute("aria-selected")).toBe("true");
    expect(tokens(editPane())).not.toContain("max-xl:hidden");
    await waitFor(() => expect(document.activeElement?.id).toBe("po-supplier-company"));
  });

  it("the page remembers where it was scrolled in each view, and goes back there", async () => {
    stubPoFetch();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    try {
      render(<PurchaseOrderPage />);
      await freshPo();
      // Scrolled 340 px down the form, then to the paper: the paper's own memory (top) is restored…
      Object.defineProperty(window, "scrollY", { configurable: true, value: 340 });
      fireEvent.click(tab("preview"));
      expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
      // …and back to the form, at 340 again (the paper was left at 0).
      Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
      fireEvent.click(tab("edit"));
      expect(scrollTo).toHaveBeenLastCalledWith(0, 340);
    } finally {
      Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
      scrollTo.mockRestore();
    }
  });

  it("pressing the tab already shown changes nothing", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    fireEvent.click(tab("edit"));
    expect(tokens(editPane())).not.toContain("max-xl:hidden");
    expect(tokens(previewPane())).toContain("max-xl:invisible");
  });

  it("a PO that is only looked at has no tabs — there is no form to switch to", async () => {
    await viewedPo();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(document.getElementById("po-tab-edit")).toBeNull();
    expect(document.getElementById("po-tab-preview")).toBeNull();
    expect(document.getElementById("po-edit-pane")).toBeNull();
    // Its paper is in no off-screen pane.
    expect(tokens(previewPane())).not.toContain("max-xl:invisible");
    expect(tokens(previewPane())).not.toContain("max-xl:fixed");
  });

  it("a replacement (ออกใบใหม่แทนใบนี้) is edited like a new PO: it has the tabs again", async () => {
    await viewedPo();
    fireEvent.click(screen.getByRole("button", { name: /ออกใบใหม่แทนใบนี้/ }));
    await waitFor(() => expect(screen.getByRole("tablist", { name: "มุมมอง" })).toBeInTheDocument());
    expect(tab("edit").getAttribute("aria-selected")).toBe("true");
  });

  it("printing is not lost to the off-screen pane: the page's print rule puts the pane back in the flow", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    // Below xl the pane is `position: fixed` at -10000px in the แก้ไข view, and a printed page is always narrower than xl — so the max-xl: classes
    // apply in print too. The paper's print root is absolute (against the nearest positioned ancestor), so without this rule it lands 10000px off the
    // page and the page opens on แก้ไข, prints blank. The pane must be an ordinary box again in print, as the quotation's and the job sheet's are.
    const css = [...document.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n");
    const rule = css.match(/@media print\s*\{[^@]*#po-preview-pane\s*\{([^}]*)\}/);
    expect(rule, "a print rule for #po-preview-pane").not.toBeNull();
    for (const decl of ["position: static !important", "left: auto !important", "top: auto !important", "width: auto !important", "max-height: none !important", "overflow: visible !important"]) {
      expect(rule![1], decl).toContain(decl);
    }
  });
});

// ── A saved PO viewed alone sits in the centre ───────────────────────────────

describe("a saved PO viewed alone is centred", () => {
  it("its container is a centred column — items-center, and no items-start that would push the paper to the left", async () => {
    await viewedPo();
    const layout = screen.getByTestId("po-layout");
    const cls = tokens(layout);
    expect(cls).toContain("flex");
    expect(cls).toContain("flex-col");
    expect(cls).toContain("items-center");
    expect(cls).not.toContain("items-start");
    expect(cls).not.toContain("grid");
    expect(layout.contains(document.getElementById("po-paper-live"))).toBe(true);
  });

  it("while editing it is still the two-column grid with its items at the start", async () => {
    stubPoFetch();
    render(<PurchaseOrderPage />);
    await freshPo();
    const cls = tokens(screen.getByTestId("po-layout"));
    expect(cls).toContain("grid");
    expect(cls).toContain("items-start");
    expect(cls).not.toContain("items-center");
    expect(cls.join(" ")).toContain("xl:grid-cols-[380px_1fr]");
  });
});
