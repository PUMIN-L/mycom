/**
 * EmailCodeConfirmDialog (Q6.2) — the window that asks for the 6-digit code emailed to the owner, alone:
 *  • opening it sends nothing — the code goes only when "ส่งรหัสไปที่อีเมล" is pressed;
 *  • after a code was sent: the masked email, the minutes, the code field, "ขอรหัสใหม่";
 *  • the confirm button waits for six digits; letters are dropped; the answer's error shows and empties the field;
 *  • busy: every button off, Escape and the backdrop do nothing; a thrown network error says so;
 *  • asked too soon (`retryAfterSeconds`): the wait counts down, and the asking button is off until it ends.
 */
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactNode } from "react";
import EmailCodeConfirmDialog from "@/app/accounting/EmailCodeConfirmDialog";

const SENT = { email: "a***@gmail.com", minutes: 10 };
const CONNECTION = "ส่งข้อมูลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่";
const INFO_LINE = "การลบเอกสารที่ออกแล้วต้องใช้รหัสยืนยัน 6 หลักที่ส่งไปทางอีเมลของเจ้าของ";

type Asked = { email: string; minutes: number } | { error: string; retryAfterSeconds?: number };

function setup(over: Partial<{
  danger: boolean;
  onRequestCode: () => Promise<Asked>;
  onSubmit: (code: string) => Promise<string | null>;
}> = {}) {
  const props = {
    title: "ลบ INV2026110001?",
    confirmText: "ลบเอกสาร",
    danger: true,
    onRequestCode: vi.fn(async (): Promise<Asked> => SENT),
    onSubmit: vi.fn<(code: string) => Promise<string | null>>(async () => null),
    onCancel: vi.fn(),
    onDone: vi.fn(),
    ...over,
  };
  const body: ReactNode = <p>เลขนี้จะขาดหายจากลำดับ</p>;
  render(<EmailCodeConfirmDialog {...props}>{body}</EmailCodeConfirmDialog>);
  return props;
}

const dialog = () => screen.getByRole("dialog", { name: "ลบ INV2026110001?" });
const sendButton = () => within(dialog()).getByRole("button", { name: "ส่งรหัสไปที่อีเมล" });
const codeInput = () => within(dialog()).getByLabelText("รหัส 6 หลักจากอีเมล") as HTMLInputElement;
const confirmButton = () => within(dialog()).getByRole("button", { name: "ลบเอกสาร" });
/** Press "ส่งรหัสไปที่อีเมล" and wait until the code field is there. */
async function ask() {
  fireEvent.click(sendButton());
  await screen.findByLabelText("รหัส 6 หลักจากอีเมล");
}
const type = (value: string) => fireEvent.change(codeInput(), { target: { value } });

/** A promise settled by hand — to look at the window while a request is in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("on open", () => {
  it("shows what is about to happen and the way to get the code — and asks for nothing", () => {
    const props = setup();
    expect(dialog()).toHaveAttribute("aria-modal", "true");
    expect(within(dialog()).getByText("เลขนี้จะขาดหายจากลำดับ")).toBeInTheDocument();
    expect(within(dialog()).getByText(INFO_LINE)).toBeInTheDocument();
    expect(sendButton()).toBeEnabled();
    expect(within(dialog()).getByRole("button", { name: "ยกเลิก" })).toBeEnabled();
    expect(props.onRequestCode).not.toHaveBeenCalled();
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("has no code field, no confirm button and no password field yet", () => {
    setup();
    expect(screen.queryByLabelText("รหัส 6 หลักจากอีเมล")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ลบเอกสาร" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ขอรหัสใหม่" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/รหัสผ่าน/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("closes through ยกเลิก, Escape and the backdrop — none of them asks for anything", () => {
    const props = setup();
    fireEvent.click(within(dialog()).getByRole("button", { name: "ยกเลิก" }));
    expect(props.onCancel).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(props.onCancel).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTestId("email-code-backdrop"));
    expect(props.onCancel).toHaveBeenCalledTimes(3);
    expect(props.onRequestCode).not.toHaveBeenCalled();
  });
});

describe("asking for the code", () => {
  it("asks once, then says where it went and for how long, and shows the field focused", async () => {
    const props = setup();
    await ask();
    expect(props.onRequestCode).toHaveBeenCalledTimes(1);
    expect(within(dialog()).getByText("ส่งรหัส 6 หลักไปที่ a***@gmail.com แล้ว ใช้ได้ 10 นาที")).toBeInTheDocument();
    expect(codeInput()).toHaveValue("");
    await waitFor(() => expect(codeInput()).toHaveFocus());
    expect(within(dialog()).getByRole("button", { name: "ขอรหัสใหม่" })).toBeEnabled();
    expect(within(dialog()).getByRole("button", { name: "ยกเลิก" })).toBeEnabled();
    expect(within(dialog()).queryByRole("button", { name: "ส่งรหัสไปที่อีเมล" })).not.toBeInTheDocument();
    // Still nothing deleted, nothing confirmed.
    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(props.onDone).not.toHaveBeenCalled();
  });

  it("the field is a one-time numeric code of at most six characters", async () => {
    setup();
    await ask();
    expect(codeInput()).toHaveAttribute("inputmode", "numeric");
    expect(codeInput()).toHaveAttribute("autocomplete", "one-time-code");
    expect(codeInput()).toHaveAttribute("maxlength", "6");
  });

  it("what was typed shows in the same words the server gave (another email, another lifetime)", async () => {
    setup({ onRequestCode: async () => ({ email: "o***@mycom.co.th", minutes: 15 }) });
    await ask();
    expect(within(dialog()).getByText("ส่งรหัส 6 หลักไปที่ o***@mycom.co.th แล้ว ใช้ได้ 15 นาที")).toBeInTheDocument();
  });

  it("a refused ask says why, shows no field, and keeps the button to try again", async () => {
    const answers: Asked[] = [{ error: "ขอรหัส OTP ถี่เกินไป กรุณารออีก 40 วินาที แล้วลองใหม่" }, SENT];
    const props = setup({ onRequestCode: vi.fn(async () => answers.shift()!) });
    fireEvent.click(sendButton());
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("ขอรหัส OTP ถี่เกินไป กรุณารออีก 40 วินาที แล้วลองใหม่");
    expect(screen.queryByLabelText("รหัส 6 หลักจากอีเมล")).not.toBeInTheDocument();
    expect(sendButton()).toBeEnabled();
    expect(props.onSubmit).not.toHaveBeenCalled();
    // Trying again works, and the old complaint is gone.
    await ask();
    expect(props.onRequestCode).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a network failure while asking says so and stays on the send button", async () => {
    const props = setup({ onRequestCode: vi.fn(async () => { throw new Error("offline"); }) });
    fireEvent.click(sendButton());
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(CONNECTION);
    expect(screen.queryByLabelText("รหัส 6 หลักจากอีเมล")).not.toBeInTheDocument();
    expect(sendButton()).toBeEnabled();
    expect(props.onRequestCode).toHaveBeenCalledTimes(1);
  });

  it("asks again with ขอรหัสใหม่ — a new field, and a green line that only the newest code counts", async () => {
    const props = setup();
    await ask();
    type("123456");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ขอรหัสใหม่" }));
    expect(await within(dialog()).findByText("ส่งรหัสใหม่แล้ว — ใช้รหัสล่าสุดเท่านั้น")).toBeInTheDocument();
    expect(props.onRequestCode).toHaveBeenCalledTimes(2);
    expect(codeInput()).toHaveValue("");
    await waitFor(() => expect(codeInput()).toHaveFocus());
    expect(within(dialog()).getByText("ส่งรหัสใหม่แล้ว — ใช้รหัสล่าสุดเท่านั้น").className).toContain("text-green-700");
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("a refused ขอรหัสใหม่ shows its error, keeps the field and what was typed", async () => {
    const answers: Asked[] = [SENT, { error: "ขอรหัส OTP ถี่เกินไป กรุณารออีก 30 วินาที แล้วลองใหม่" }];
    setup({ onRequestCode: vi.fn(async () => answers.shift()!) });
    await ask();
    type("123456");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ขอรหัสใหม่" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("ขอรหัส OTP ถี่เกินไป กรุณารออีก 30 วินาที แล้วลองใหม่");
    expect(codeInput()).toHaveValue("123456");
    expect(screen.queryByText("ส่งรหัสใหม่แล้ว — ใช้รหัสล่าสุดเท่านั้น")).not.toBeInTheDocument();
    expect(confirmButton()).toBeEnabled();
  });
});

describe("the code", () => {
  it("keeps the confirm button off until there are six digits, and drops what is not a digit", async () => {
    setup();
    await ask();
    expect(confirmButton()).toBeDisabled();
    type("12ab34");
    expect(codeInput()).toHaveValue("1234");
    expect(confirmButton()).toBeDisabled();
    type("12345");
    expect(confirmButton()).toBeDisabled();
    type("123456");
    expect(confirmButton()).toBeEnabled();
    type("1234567");
    expect(codeInput()).toHaveValue("123456");
    type("12 34-56");
    expect(codeInput()).toHaveValue("123456");
    expect(confirmButton()).toBeEnabled();
  });

  it("sends the six digits, and closes through onDone when the answer is null", async () => {
    const props = setup();
    await ask();
    type("123456");
    fireEvent.click(confirmButton());
    await waitFor(() => expect(props.onDone).toHaveBeenCalledTimes(1));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    expect(props.onSubmit).toHaveBeenCalledWith("123456");
    expect(props.onCancel).not.toHaveBeenCalled();
  });

  it("Enter in the field sends it too — but not before there are six digits", async () => {
    const props = setup();
    await ask();
    type("123");
    fireEvent.submit(codeInput().closest("form")!);
    expect(props.onSubmit).not.toHaveBeenCalled();
    type("123456");
    fireEvent.submit(codeInput().closest("form")!);
    await waitFor(() => expect(props.onDone).toHaveBeenCalledTimes(1));
    expect(props.onSubmit).toHaveBeenCalledWith("123456");
  });

  it("an error from the delete shows as an alert, empties the field and puts the cursor back in it", async () => {
    const props = setup({ onSubmit: vi.fn(async () => "รหัสไม่ถูกต้อง (ผิดได้อีก 4 ครั้ง)") });
    await ask();
    type("111111");
    fireEvent.click(confirmButton());
    const alert = await within(dialog()).findByRole("alert");
    expect(alert).toHaveTextContent("รหัสไม่ถูกต้อง (ผิดได้อีก 4 ครั้ง)");
    expect(alert.className).toContain("text-red-600");
    expect(codeInput()).toHaveValue("");
    await waitFor(() => expect(codeInput()).toHaveFocus());
    expect(codeInput()).toHaveAttribute("aria-invalid", "true");
    expect(confirmButton()).toBeDisabled();
    expect(props.onDone).not.toHaveBeenCalled();
    // The window stays on the code stage — the same code is not asked for again.
    expect(props.onRequestCode).toHaveBeenCalledTimes(1);
    expect(within(dialog()).getByRole("button", { name: "ขอรหัสใหม่" })).toBeEnabled();
  });

  it("the next try clears the old complaint, and works", async () => {
    const answers: (string | null)[] = ["รหัสไม่ถูกต้อง", null];
    const props = setup({ onSubmit: vi.fn(async () => answers.shift() ?? null) });
    await ask();
    type("111111");
    fireEvent.click(confirmButton());
    await within(dialog()).findByRole("alert");
    type("222222");
    fireEvent.click(confirmButton());
    await waitFor(() => expect(props.onDone).toHaveBeenCalledTimes(1));
    expect(props.onSubmit).toHaveBeenNthCalledWith(2, "222222");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a network failure while deleting says so and empties the field", async () => {
    const props = setup({ onSubmit: vi.fn(async () => { throw new Error("offline"); }) });
    await ask();
    type("123456");
    fireEvent.click(confirmButton());
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(CONNECTION);
    expect(codeInput()).toHaveValue("");
    await waitFor(() => expect(codeInput()).toHaveFocus());
    expect(props.onDone).not.toHaveBeenCalled();
  });

  it("the confirm button is red for a delete and blue when it is not dangerous", async () => {
    const { unmount } = render(
      <EmailCodeConfirmDialog title="ลบ INV?" confirmText="ลบเอกสาร" danger onRequestCode={async () => SENT} onSubmit={async () => null} onCancel={() => {}} onDone={() => {}} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
    expect((await screen.findByRole("button", { name: "ลบเอกสาร" })).className).toContain("bg-red-600");
    unmount();
    render(
      <EmailCodeConfirmDialog title="ทำรายการ?" confirmText="ยืนยัน" onRequestCode={async () => SENT} onSubmit={async () => null} onCancel={() => {}} onDone={() => {}} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "ส่งรหัสไปที่อีเมล" }));
    const confirm = await screen.findByRole("button", { name: "ยืนยัน" });
    expect(confirm.className).toContain("bg-sky-600");
    expect(confirm.className).not.toContain("bg-red-600");
  });
});

describe("busy", () => {
  it("while the code is being sent: the button says so, everything is off, Escape and the backdrop do nothing", async () => {
    const pending = deferred<Asked>();
    const props = setup({ onRequestCode: vi.fn(() => pending.promise) });
    fireEvent.click(sendButton());
    const sending = await within(dialog()).findByRole("button", { name: "กำลังส่งรหัส…" });
    expect(sending).toBeDisabled();
    expect(within(dialog()).getByRole("button", { name: "ยกเลิก" })).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("email-code-backdrop"));
    expect(props.onCancel).not.toHaveBeenCalled();
    // A second press while it is in flight sends nothing more.
    fireEvent.click(sending);
    expect(props.onRequestCode).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve(SENT);
    });
    await screen.findByLabelText("รหัส 6 หลักจากอีเมล");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(props.onCancel).toHaveBeenCalledTimes(1);
  });

  it("while a new code is being sent the same holds, on the ขอรหัสใหม่ button", async () => {
    const second = deferred<Asked>();
    const answers: Promise<Asked>[] = [Promise.resolve(SENT), second.promise];
    const props = setup({ onRequestCode: vi.fn(() => answers.shift()!) });
    await ask();
    type("123456");
    fireEvent.click(within(dialog()).getByRole("button", { name: "ขอรหัสใหม่" }));
    expect(await within(dialog()).findByRole("button", { name: "กำลังส่งรหัส…" })).toBeDisabled();
    expect(confirmButton()).toBeDisabled();
    expect(within(dialog()).getByRole("button", { name: "ยกเลิก" })).toBeDisabled();
    expect(codeInput()).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(props.onCancel).not.toHaveBeenCalled();
    await act(async () => {
      second.resolve(SENT);
    });
    await waitFor(() => expect(within(dialog()).getByRole("button", { name: "ขอรหัสใหม่" })).toBeEnabled());
  });

  it("while deleting: the confirm button says กำลังลบ…, every button is off, Escape and the backdrop do nothing", async () => {
    const pending = deferred<string | null>();
    const props = setup({ onSubmit: vi.fn(() => pending.promise) });
    await ask();
    type("123456");
    fireEvent.click(confirmButton());
    const deleting = await within(dialog()).findByRole("button", { name: "กำลังลบ…" });
    expect(deleting).toBeDisabled();
    expect(within(dialog()).getByRole("button", { name: "ขอรหัสใหม่" })).toBeDisabled();
    expect(within(dialog()).getByRole("button", { name: "ยกเลิก" })).toBeDisabled();
    expect(codeInput()).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("email-code-backdrop"));
    expect(props.onCancel).not.toHaveBeenCalled();
    // The form cannot be sent twice either.
    fireEvent.submit(codeInput().closest("form")!);
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve(null);
    });
    await waitFor(() => expect(props.onDone).toHaveBeenCalledTimes(1));
  });
});

describe("asked too soon — the countdown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const tooSoon = (retryAfterSeconds: number): Asked => ({ error: "ประโยคคงที่จากเซิร์ฟเวอร์", retryAfterSeconds });
  const line = (wait: string) => `ขอรหัส OTP ถี่เกินไป กรุณารออีก ${wait} แล้วลองใหม่`;
  /** The line that ticks: the one a screen reader does not read (the alert is the one it does). */
  const ticking = () => dialog().querySelector('p[aria-hidden="true"]');
  const button = (name: string) => within(dialog()).getByRole("button", { name });
  /** Let time pass (and promises settle) — waitFor and findBy do not work with these fake timers. */
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const press = async (el: HTMLElement) => {
    fireEvent.click(el);
    await pass(0);
  };
  const answering = (...answers: Asked[]) => vi.fn(async (): Promise<Asked> => answers.shift()!);

  it("counts 27, 26 … down to 0, then the button is as it was", async () => {
    setup({ onRequestCode: answering(tooSoon(27)) });
    await press(sendButton());
    for (let left = 27; left > 0; left--) {
      expect(ticking()).toHaveTextContent(line(`${left} วินาที`));
      expect(button(`ส่งรหัสได้ในอีก ${left} วินาที`)).toBeDisabled();
      await pass(1000);
    }
    expect(ticking()).toBeNull();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(sendButton()).toBeEnabled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("replaces the server's fixed sentence, and the alert does not change with the ticks", async () => {
    setup({ onRequestCode: answering(tooSoon(27)) });
    await press(sendButton());
    expect(ticking()!.className).toContain("text-red-600");
    expect(screen.queryByText("ประโยคคงที่จากเซิร์ฟเวอร์")).not.toBeInTheDocument();
    const alert = within(dialog()).getByRole("alert");
    await pass(5000);
    expect(within(dialog()).getByRole("alert")).toBe(alert);
    expect(alert).toHaveTextContent(line("27 วินาที"));
    expect(ticking()).toHaveTextContent(line("22 วินาที"));
  });

  it("asks nothing while waiting, by click or by Enter; after zero it asks again", async () => {
    const onRequestCode = answering(tooSoon(3), SENT);
    setup({ onRequestCode });
    await press(sendButton());
    await press(button("ส่งรหัสได้ในอีก 3 วินาที"));
    fireEvent.submit(dialog().querySelector("form")!);
    await pass(0);
    expect(onRequestCode).toHaveBeenCalledTimes(1);
    await pass(3000);
    await press(sendButton());
    expect(onRequestCode).toHaveBeenCalledTimes(2);
    expect(codeInput()).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(button("ขอรหัสใหม่")).toBeEnabled();
  });

  it("over a minute it counts in minutes and seconds", async () => {
    setup({ onRequestCode: answering(tooSoon(303)) });
    await press(sendButton());
    expect(ticking()).toHaveTextContent(line("5 นาที 03 วินาที"));
    await pass(4000);
    expect(button("ส่งรหัสได้ในอีก 4 นาที 59 วินาที")).toBeDisabled();
  });

  it("closes as usual while waiting", async () => {
    const props = setup({ onRequestCode: answering(tooSoon(27)) });
    await press(sendButton());
    fireEvent.click(button("ยกเลิก"));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("email-code-backdrop"));
    expect(props.onCancel).toHaveBeenCalledTimes(3);
  });

  it("at zero gives a lost focus back to the send button", async () => {
    setup({ onRequestCode: answering(tooSoon(3)) });
    await press(sendButton());
    button("ยกเลิก").focus();
    button("ยกเลิก").blur();
    expect(document.body).toHaveFocus();
    await pass(3000);
    expect(sendButton()).toHaveFocus();
  });

  it("at zero leaves a focus that is somewhere else", async () => {
    setup({ onRequestCode: answering(tooSoon(3)) });
    await press(sendButton());
    button("ยกเลิก").focus();
    await pass(3000);
    expect(button("ยกเลิก")).toHaveFocus();
  });

  it("on the code stage the code already sent is still typed and submitted while waiting", async () => {
    const props = setup({ onRequestCode: answering(SENT, tooSoon(30)), onSubmit: vi.fn(async () => "รหัสไม่ถูกต้อง") });
    await press(sendButton());
    await press(button("ขอรหัสใหม่"));
    expect(button("ขอรหัสใหม่ (30 วินาที)")).toBeDisabled();
    expect(codeInput()).toBeEnabled();
    expect(codeInput()).not.toHaveAttribute("aria-invalid");
    expect(codeInput()).not.toHaveAttribute("aria-describedby");
    type("123456");
    await press(confirmButton());
    expect(props.onSubmit).toHaveBeenCalledWith("123456");
    const alerts = within(dialog()).getAllByRole("alert").map((a) => a.textContent);
    expect(alerts).toEqual(expect.arrayContaining(["รหัสไม่ถูกต้อง", line("30 วินาที")]));
    expect(codeInput()).toHaveAttribute("aria-invalid", "true");
    expect(ticking()).toHaveTextContent(line("30 วินาที"));
  });

  it("on the code stage zero never takes the cursor out of the code field", async () => {
    setup({ onRequestCode: answering(SENT, tooSoon(3), SENT) });
    await press(sendButton());
    await press(button("ขอรหัสใหม่"));
    codeInput().focus();
    await pass(3000);
    expect(codeInput()).toHaveFocus();
    expect(ticking()).toBeNull();
    await press(button("ขอรหัสใหม่"));
    expect(within(dialog()).getByText("ส่งรหัสใหม่แล้ว — ใช้รหัสล่าสุดเท่านั้น")).toBeInTheDocument();
  });

  it("an error with no wait is as before", async () => {
    setup({ onRequestCode: answering({ error: "ส่งอีเมลไม่สำเร็จ" }) });
    await press(sendButton());
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("ส่งอีเมลไม่สำเร็จ");
    expect(ticking()).toBeNull();
    expect(sendButton()).toBeEnabled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
