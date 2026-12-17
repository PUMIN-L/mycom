/**
 * `RequiredDialog` (app/components/RequiredDialog.tsx, step S.1) — the pop-up "กรอกข้อมูลให้ครบก่อน" a save, a print or a PDF meets while something
 * it cannot go without is missing. It is the purchase order's `PoRequiredDialog` made general: the same dialog, with the sentence above the list
 * (`intro`) given by the page. `PoRequiredDialog` is now a thin wrapper that gives the PO's sentence (its behaviour is guarded by the
 * purchase-order page tests, which pass unchanged); the service job page gives its own.
 */
import { render, screen, fireEvent, within, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import RequiredDialog from "@/app/components/RequiredDialog";
import PoRequiredDialog from "@/app/purchase-order/PoRequiredDialog";

afterEach(cleanup);

const PROBLEMS = [
  { key: "company", text: "ยังไม่ได้เลือกบริษัทลูกค้า", target: "customer" },
  { key: "machines", text: "ยังไม่ได้เลือกเครื่อง", target: "machines" },
];
const INTRO = "ก่อนบันทึก พิมพ์ หรือดาวน์โหลดใบงาน ต้องมี";

const dialog = () => screen.getByRole("alertdialog", { name: "กรอกข้อมูลให้ครบก่อน" });

describe("RequiredDialog", () => {
  it("is a real alert dialog: modal, titled กรอกข้อมูลให้ครบก่อน, described by its sentence and its list", () => {
    render(<RequiredDialog intro={INTRO} problems={PROBLEMS} onClose={vi.fn()} onGo={vi.fn()} />);
    expect(dialog()).toHaveAttribute("aria-modal", "true");
    const described = dialog().getAttribute("aria-describedby")!.split(" ");
    expect(described).toHaveLength(2);
    expect(described.map((id) => document.getElementById(id)?.textContent)).toEqual([INTRO, PROBLEMS.map((p) => p.text).join("")]);
  });

  it("says the sentence it was given, then lists each problem by its own text, in order", () => {
    render(<RequiredDialog intro={INTRO} problems={PROBLEMS} onClose={vi.fn()} onGo={vi.fn()} />);
    expect(within(dialog()).getByText(INTRO)).toBeInTheDocument();
    expect(within(dialog()).getAllByRole("listitem").map((li) => li.textContent)).toEqual(PROBLEMS.map((p) => p.text));
  });

  it("the sentence is the page's: another intro reads as given", () => {
    render(<RequiredDialog intro="อย่างอื่น ต้องมี" problems={PROBLEMS} onClose={vi.fn()} onGo={vi.fn()} />);
    expect(within(dialog()).getByText("อย่างอื่น ต้องมี")).toBeInTheDocument();
    expect(within(dialog()).queryByText(INTRO)).toBeNull();
  });

  it("the focus starts on ไปกรอก", () => {
    render(<RequiredDialog intro={INTRO} problems={PROBLEMS} onClose={vi.fn()} onGo={vi.fn()} />);
    expect(screen.getByRole("button", { name: "ไปกรอก" })).toHaveFocus();
  });

  it("ไปกรอก hands the FIRST problem to onGo; ปิด only closes — there is no go-on-anyway", () => {
    const onGo = vi.fn();
    const onClose = vi.fn();
    render(<RequiredDialog intro={INTRO} problems={PROBLEMS} onClose={onClose} onGo={onGo} />);
    expect(within(dialog()).getAllByRole("button").map((b) => b.textContent)).toEqual(["ปิด", "ไปกรอก"]);
    fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onGo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "ไปกรอก" }));
    expect(onGo).toHaveBeenCalledTimes(1);
    expect(onGo).toHaveBeenCalledWith(PROBLEMS[0]);
  });

  it("Esc closes it", () => {
    const onClose = vi.fn();
    render(<RequiredDialog intro={INTRO} problems={PROBLEMS} onClose={onClose} onGo={vi.fn()} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ไปกรอก with no problem goes nowhere", () => {
    const onGo = vi.fn();
    render(<RequiredDialog intro={INTRO} problems={[]} onClose={vi.fn()} onGo={onGo} />);
    fireEvent.click(screen.getByRole("button", { name: "ไปกรอก" }));
    expect(onGo).not.toHaveBeenCalled();
  });

  it("the focus goes back to where it was when the dialog closes", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = render(<RequiredDialog intro={INTRO} problems={PROBLEMS} onClose={vi.fn()} onGo={vi.fn()} />);
    expect(screen.getByRole("button", { name: "ไปกรอก" })).toHaveFocus();
    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });
});

describe("PoRequiredDialog — now a thin wrapper that gives the purchase order's sentence", () => {
  it("reads exactly as before: title, the PO's sentence, the list and the two buttons", () => {
    const onGo = vi.fn();
    render(<PoRequiredDialog problems={PROBLEMS} onClose={vi.fn()} onGo={onGo} />);
    expect(dialog()).toBeInTheDocument();
    expect(within(dialog()).getByText("ก่อนบันทึก พิมพ์ หรือดาวน์โหลดใบสั่งซื้อ ต้องมี")).toBeInTheDocument();
    expect(within(dialog()).getAllByRole("listitem").map((li) => li.textContent)).toEqual(PROBLEMS.map((p) => p.text));
    fireEvent.click(screen.getByRole("button", { name: "ไปกรอก" }));
    expect(onGo).toHaveBeenCalledWith(PROBLEMS[0]);
  });
});
