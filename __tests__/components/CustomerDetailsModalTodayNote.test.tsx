/** "+ เพิ่มบันทึกวันนี้": the note editor with today's call line ready at the end. */
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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
  note: ".• โทร (1/9/26) โทรติดคุณสมชาย",
};
const LINE = "• โทร (5/9/26) ";
const PREPARED = `${CUSTOMER.note}\n${LINE}`;

let fetchMock: ReturnType<typeof vi.fn>;
let showToast: (message: string, type: "success" | "error") => void;
const onClose = vi.fn();
const onSaved = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-05T05:00:00Z"));
  fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
  vi.stubGlobal("fetch", fetchMock);
  showToast = vi.fn();
  onClose.mockClear();
  onSaved.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderWindow(note: string = CUSTOMER.note) {
  return render(
    <CustomerDetailsModal customer={{ ...CUSTOMER, note }} onClose={onClose} onSaved={onSaved} showToast={showToast} />
  );
}
const addButton = () => screen.queryByRole("button", { name: "+ เพิ่มบันทึกวันนี้" });
const noteBox = () => screen.queryByRole("textbox", { name: "บันทึกลูกค้า" }) as HTMLTextAreaElement | null;
const press = () => fireEvent.click(addButton()!);
const type = (value: string) => fireEvent.change(noteBox()!, { target: { value } });
const asked = () => screen.queryByText(/ยังไม่ได้บันทึก/);
const esc = () => fireEvent.keyDown(document, { key: "Escape" });
const backdrop = () => screen.getByRole("heading", { name: "สมชาย ใจดี" }).closest(".fixed") as HTMLElement;
const savedNote = () => JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)).note;

describe("CustomerDetailsModal — + เพิ่มบันทึกวันนี้", () => {
  it("opens the editor with the line ready at the end, cursor after it, nothing saved", () => {
    renderWindow();
    expect(addButton()).toHaveAttribute("type", "button");
    press();
    expect(noteBox()!.value).toBe(PREPARED);
    expect(noteBox()!.selectionStart).toBe(PREPARED.length);
    expect(noteBox()!.selectionEnd).toBe(PREPARED.length);
    expect(document.activeElement).toBe(noteBox());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is hidden while editing, like แก้ไข", () => {
    renderWindow();
    fireEvent.click(screen.getByRole("button", { name: "✏️ แก้ไข" }));
    expect(addButton()).not.toBeInTheDocument();
    expect(noteBox()!.value).toBe(CUSTOMER.note);
  });

  it("on an empty note is just the line", () => {
    renderWindow("");
    press();
    expect(noteBox()!.value).toBe(LINE);
  });

  it("adds no blank line to a note that ends in a newline", () => {
    renderWindow("เดิม\n");
    press();
    expect(noteBox()!.value).toBe(`เดิม\n${LINE}`);
  });

  it("takes Bangkok's day just after midnight there", () => {
    vi.setSystemTime(new Date("2026-12-31T17:00:00Z"));
    renderWindow("");
    press();
    expect(noteBox()!.value).toBe("• โทร (1/1/27) ");
  });

  it.each([
    ["ยกเลิก", () => fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }))],
    ["Esc", esc],
  ])("leaves with %s without asking when nothing was typed", (_name, leave) => {
    renderWindow();
    press();
    leave();
    expect(asked()).not.toBeInTheDocument();
    expect(noteBox()).not.toBeInTheDocument();
    expect(addButton()).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ["the backdrop", () => fireEvent.click(backdrop())],
    ["✕", () => fireEvent.click(screen.getByRole("button", { name: "ปิด" }))],
  ])("closes with %s without asking when nothing was typed", (_name, leave) => {
    renderWindow();
    press();
    leave();
    expect(asked()).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("gives no reload warning for the untouched line, and does once typed after it", () => {
    renderWindow();
    press();
    const untouched = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(untouched);
    expect(untouched.defaultPrevented).toBe(false);
    type(`${PREPARED}คุยแล้ว`);
    const typed = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(typed);
    expect(typed.defaultPrevented).toBe(true);
  });

  it.each([
    ["บันทึก", () => fireEvent.click(screen.getByRole("button", { name: "บันทึก" }))],
    ["Ctrl + Enter", () => fireEvent.keyDown(noteBox()!, { key: "Enter", ctrlKey: true })],
  ])("%s on the untouched line only closes the editor, with no request", (_name, save) => {
    renderWindow();
    press();
    save();
    expect(noteBox()).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("asks once something is typed after the line, and saves the note with it", async () => {
    renderWindow();
    press();
    type(`${PREPARED}ลูกค้าขอเวลา`);
    esc();
    expect(asked()).toBeInTheDocument();
    esc();
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(savedNote()).toBe(`${PREPARED}ลูกค้าขอเวลา`);
  });

  it("asks for any other difference too: a change to the old text", () => {
    renderWindow();
    press();
    type(`แก้\n${LINE}`);
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(asked()).toBeInTheDocument();
  });

  it("แก้ไข afterwards compares with the stored note again", async () => {
    renderWindow();
    press();
    esc();
    fireEvent.click(screen.getByRole("button", { name: "✏️ แก้ไข" }));
    type(PREPARED);
    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(savedNote()).toBe(PREPARED);
  });

  it("over the ceiling shows the counter and refuses, like any other draft", () => {
    renderWindow("ก".repeat(19999));
    press();
    expect(screen.getByRole("alert")).toHaveTextContent("ตัดให้สั้นลงก่อนบันทึก");
    expect(screen.getByRole("button", { name: "บันทึก" })).toBeDisabled();
    fireEvent.keyDown(noteBox()!, { key: "Enter", ctrlKey: true });
    expect(showToast).toHaveBeenCalledWith("บันทึกลูกค้าต้องไม่เกิน 20,000 ตัวอักษร", "error");
    expect(noteBox()).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
