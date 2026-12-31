/**
 * /settings — the contact email, company profile and maintenance codes asked too soon: each button counts its OWN
 * wait down (the server counts them separately), and an ordinary failure is the toast as before.
 */
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import SettingsPage from "@/app/settings/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/settings",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ user: { username: "admin" }, isLoggedIn: true, isLoading: false }),
}));

const EMAIL_OTP = "/api/settings/contact-email/otp";
const COMPANY_OTP = "/api/settings/company-profile/otp";
const MAINTENANCE_OTP = "/api/settings/maintenance/otp";
const EMAIL_BUTTON = "💾 บันทึกการตั้งค่า";
const COMPANY_BUTTON = "💾 บันทึกข้อมูลบริษัท";
const MAINTENANCE_BUTTON = "⚠️ เปิดโหมดปรับปรุง (ซ่อนเว็บไซต์จากผู้ใช้ทั่วไป)";
const line = (seconds: number) => `ขอรหัส OTP ถี่เกินไป กรุณารออีก ${seconds} วินาที แล้วลองใหม่`;

type Reply = { status: number; body?: unknown; retryAfter?: number };
const soon = (retryAfter: number): Reply => ({ status: 429, retryAfter, body: { error: "ประโยคคงที่" } });

/** The page, loaded, on fake timers; `otp` says what each code route answers (default: sent). */
async function page(otp: Record<string, Reply> = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const answer: Reply =
      otp[url] ??
      (url === "/api/settings/contact-email"
        ? { status: 200, body: { email: "new@mycom.co.th" } }
        : url === "/api/settings/company-profile"
          ? { status: 200, body: { phone: "0620000000", addressDisplay: "ที่อยู่" } }
          : url === "/api/settings/maintenance" && !init?.method
            ? { status: 200, body: { enabled: false } }
            : { status: 200, body: {} });
    const headers = new Headers(answer.retryAfter ? { "Retry-After": String(answer.retryAfter) } : {});
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.body, headers };
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<SettingsPage />);
  const edit = await screen.findByRole("button", { name: "✏️ แก้ไข" });
  await waitFor(() => expect(edit).toBeEnabled());
  fireEvent.click(edit);
  await screen.findByRole("button", { name: MAINTENANCE_BUTTON });
  await waitFor(() => expect(screen.getByRole("button", { name: EMAIL_BUTTON })).toBeEnabled());
  vi.useFakeTimers();
  return { asks: (url: string) => fetchMock.mock.calls.filter(([u]) => String(u) === url).length };
}
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const button = (name: string) => screen.getByRole("button", { name });
const press = async (name: string) => {
  fireEvent.click(button(name));
  await pass(0);
};
const lines = () => [...document.querySelectorAll('p[aria-hidden="true"].tabular-nums')].map((p) => p.textContent);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([
  ["contact email", EMAIL_OTP, EMAIL_BUTTON],
  ["company profile", COMPANY_OTP, COMPANY_BUTTON],
  ["maintenance mode", MAINTENANCE_OTP, MAINTENANCE_BUTTON],
])("/settings %s code", (_flow, url, name) => {
  it("asked too soon: ticks, asks nothing meanwhile, comes back; the other two buttons stay free", async () => {
    const { asks } = await page({ [url]: soon(3) });
    await press(name);
    expect(lines()).toEqual([line(3)]);
    expect(screen.queryByText("ประโยคคงที่")).not.toBeInTheDocument();
    await press("ส่งรหัสได้ในอีก 3 วินาที");
    const form = button("ส่งรหัสได้ในอีก 3 วินาที").closest("form");
    if (form) fireEvent.submit(form);
    for (const other of [EMAIL_BUTTON, COMPANY_BUTTON, MAINTENANCE_BUTTON].filter((b) => b !== name)) {
      expect(button(other)).toBeEnabled();
    }
    await pass(1000);
    expect(button("ส่งรหัสได้ในอีก 2 วินาที")).toBeDisabled();
    expect(asks(url)).toBe(1);
    await pass(2000);
    expect(lines()).toEqual([]);
    expect(button(name)).toBeEnabled();
  });

  it("a failure with no wait is the toast, as before", async () => {
    await page({ [url]: { status: 502, body: { error: "ส่งอีเมลไม่สำเร็จ" } } });
    await press(name);
    expect(screen.getByText(/ส่งอีเมลไม่สำเร็จ/)).toBeInTheDocument();
    expect(lines()).toEqual([]);
    expect(button(name)).toBeEnabled();
  });
});
