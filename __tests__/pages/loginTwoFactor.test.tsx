/**
 * /login on a two-factor account: password, then the code from the app (or a
 * backup code). Rendered inside the real AuthProvider with the network
 * mocked, so the page and AuthContext are tested together — the server side
 * is __tests__/api/login-2fa.test.ts.
 */
import { render, screen, waitFor, fireEvent, cleanup, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { AuthProvider, useAuth } from "@/app/context/AuthContext";
import LoginPage from "@/app/login/page";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/login",
  useSearchParams: () => new URLSearchParams(),
}));

type Answer = { status: number; body: unknown };

/** What /api/auth/me answers. A signed-in browser's answer is the trap: once a
 *  login has set the user, the page asks it again and must not act on it. */
let meAnswer: unknown = { user: null };

/** /api/auth/login answers `login`; /api/auth/login/2fa answers each of
 *  `codes` in turn (the last one repeats). */
function mockNetwork(login: Answer, ...codes: Answer[]) {
  let codeCall = 0;
  const json = (a: Answer) => ({ ok: a.status < 400, status: a.status, json: async () => a.body });
  const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<unknown>>(async (input) => {
    const url = String(input);
    if (url === "/api/auth/me") return json({ status: 200, body: meAnswer });
    if (url === "/api/auth/login") return json(login);
    if (url === "/api/auth/login/2fa") return json(codes[Math.min(codeCall++, codes.length - 1)]);
    return json({ status: 200, body: {} });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const NEEDS_CODE: Answer = { status: 200, body: { twoFactorRequired: true } };

const bodyOf = (m: ReturnType<typeof mockNetwork>, url: string) =>
  m.mock.calls.filter(([u]) => String(u) === url).map(([, init]) => JSON.parse(String((init as RequestInit).body)));

async function renderAndSubmitPassword() {
  render(<AuthProvider><LoginPage /></AuthProvider>);
  fireEvent.change(await screen.findByPlaceholderText("admin"), { target: { value: "admin" } });
  fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "correct-horse" } });
  fireEvent.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));
}

afterEach(() => {
  window.history.replaceState({}, '', '/');
  meAnswer = { user: null };
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// proxy.ts sends a logged-out browser to /login?next=<the page>; once in, it
// goes back there — a sticker's QR scanned on a phone opens the piece.
describe("/login — back to the page it was sent away from", () => {
  it("password only: to ?next=", async () => {
    window.history.replaceState({}, "", "/login?next=%2Fstock%2Fitem%2Fabc");
    mockNetwork({ status: 200, body: { success: true, username: "admin" } });
    await renderAndSubmitPassword();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/item/abc"));
  });

  it("after the 2FA code: to ?next=", async () => {
    window.history.replaceState({}, "", "/login?next=%2Fassets%2Fitem%2Fxyz");
    mockNetwork(NEEDS_CODE, { status: 200, body: { success: true, username: "admin" } });
    await renderAndSubmitPassword();
    fireEvent.change(await screen.findByLabelText("รหัส 6 หลัก"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/assets/item/xyz"));
  });

  it("another site in ?next= is ignored", async () => {
    window.history.replaceState({}, "", "/login?next=%2F%2Fevil.example");
    mockNetwork({ status: 200, body: { success: true, username: "admin" } });
    await renderAndSubmitPassword();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/adminpanel"));
  });
});

describe("/login — two-factor", () => {
  it("an account without 2FA goes straight in, as before", async () => {
    mockNetwork({ status: 200, body: { success: true, username: "admin" } });
    await renderAndSubmitPassword();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/adminpanel"));
    expect(screen.queryByLabelText("รหัส 6 หลัก")).not.toBeInTheDocument();
  });

  it("after the password, asks for the code — and nothing else is logged in yet", async () => {
    mockNetwork(NEEDS_CODE);
    await renderAndSubmitPassword();
    expect(await screen.findByLabelText("รหัส 6 หลัก")).toBeInTheDocument();
    // The password form, and the password with it, is gone.
    expect(screen.queryByPlaceholderText("••••••••")).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("the right code logs in", async () => {
    const fetchMock = mockNetwork(NEEDS_CODE, { status: 200, body: { success: true, username: "admin" } });
    await renderAndSubmitPassword();
    fireEvent.change(await screen.findByLabelText("รหัส 6 หลัก"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/adminpanel"));
    expect(bodyOf(fetchMock, "/api/auth/login/2fa")).toEqual([{ code: "123456" }]);
  });

  it("a wrong code says so and stays on the code step", async () => {
    mockNetwork(NEEDS_CODE, { status: 401, body: { error: "รหัสไม่ถูกต้อง" } });
    await renderAndSubmitPassword();
    fireEvent.change(await screen.findByLabelText("รหัส 6 หลัก"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    expect(await screen.findByText("รหัสไม่ถูกต้อง")).toBeInTheDocument();
    expect(screen.getByLabelText("รหัส 6 หลัก")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("an expired half-login goes back to the password form, with the reason", async () => {
    mockNetwork(NEEDS_CODE, {
      status: 401,
      body: { error: "หมดเวลายืนยันรหัส กรุณาใส่ username และ password ใหม่อีกครั้ง", restart: true },
    });
    await renderAndSubmitPassword();
    fireEvent.change(await screen.findByLabelText("รหัส 6 หลัก"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    expect(await screen.findByText(/หมดเวลายืนยันรหัส/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("••••••••")).toBeInTheDocument();
  });

  it("'ใช้รหัสสำรองแทน' takes a backup code, then goes to the 2FA settings", async () => {
    const fetchMock = mockNetwork(NEEDS_CODE, {
      status: 200,
      body: { success: true, username: "admin", backupCodesRemaining: 9 },
    });
    await renderAndSubmitPassword();
    fireEvent.click(await screen.findByRole("button", { name: "ไม่มีมือถือ? ใช้รหัสสำรองแทน" }));
    const field = screen.getByLabelText("รหัสสำรอง");
    expect(field).toHaveAttribute("placeholder", "ABCD-EFGH");
    fireEvent.change(field, { target: { value: "ABCD-EFGH" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    // A spent backup code usually means a lost phone: straight to where the
    // remaining count and "new codes" are.
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings#two-factor"));
    expect(bodyOf(fetchMock, "/api/auth/login/2fa")).toEqual([{ code: "ABCD-EFGH" }]);
  });

  it("← กลับไปใส่รหัสผ่าน returns to the password form", async () => {
    mockNetwork(NEEDS_CODE);
    await renderAndSubmitPassword();
    fireEvent.click(await screen.findByRole("button", { name: "← กลับไปใส่รหัสผ่าน" }));
    expect(screen.getByPlaceholderText("••••••••")).toBeInTheDocument();
  });

  it("the code field is a one-time-code field the browser will not save", async () => {
    mockNetwork(NEEDS_CODE);
    await renderAndSubmitPassword();
    const field = await screen.findByLabelText("รหัส 6 หลัก");
    expect(field).toHaveAttribute("autocomplete", "one-time-code");
    expect(field).toHaveAttribute("inputmode", "numeric");
  });

  // The server takes either kind of code in either mode. A backup code pasted
  // into the 6-digit field without switching first used to be cut to 7
  // characters by maxLength — a wrong answer, counted toward the lockout.
  it("does not cut a backup code pasted into the 6-digit field", async () => {
    const fetchMock = mockNetwork(NEEDS_CODE, { status: 200, body: { success: true, username: "admin", backupCodesRemaining: 9 } });
    await renderAndSubmitPassword();
    const field = await screen.findByLabelText("รหัส 6 หลัก");
    expect(Number(field.getAttribute("maxlength"))).toBeGreaterThanOrEqual("ABCD-EFGH".length);
    fireEvent.change(field, { target: { value: "ABCD-EFGH" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    await waitFor(() => expect(bodyOf(fetchMock, "/api/auth/login/2fa")).toEqual([{ code: "ABCD-EFGH" }]));
  });
});

// What the rest of the app reads out of the context after a login.
function UserProbe() {
  const { user, refresh } = useAuth();
  return (
    <>
      <span data-testid="user">{user ? `${user.username}|${user.userId}` : "none"}</span>
      <button type="button" onClick={() => void refresh()}>probe-refresh</button>
    </>
  );
}

const meCalls = (m: ReturnType<typeof mockNetwork>) =>
  m.mock.calls.filter(([u]) => String(u) === "/api/auth/me").length;

/** Lets the page's own follow-up work (a re-check of the session, a redirect) run. */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

// setUser makes isLoggedIn true, and the page re-asks /api/auth/me for a
// session it finds already there (a stale-flag guard). That re-check must
// stay out of the way of a login this very page is finishing: after a backup
// code the handler goes to /settings#two-factor, and the re-check used to
// replace() that with /adminpanel when /api/auth/me confirmed the new session.
describe("/login — the page's own login is not second-guessed", () => {
  const signedIn = { user: { username: "admin", userId: "1" } };

  it("a backup code ends at /settings#two-factor, never replaced by the admin panel", async () => {
    meAnswer = signedIn;
    const fetchMock = mockNetwork(NEEDS_CODE, {
      status: 200,
      body: { success: true, username: "admin", userId: "1", backupCodesRemaining: 9 },
    });
    await renderAndSubmitPassword();
    fireEvent.click(await screen.findByRole("button", { name: "ไม่มีมือถือ? ใช้รหัสสำรองแทน" }));
    fireEvent.change(screen.getByLabelText("รหัสสำรอง"), { target: { value: "ABCD-EFGH" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings#two-factor"));
    await settle();
    expect(replace).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
    expect(meCalls(fetchMock)).toBe(0);
  });

  it("a password-only login goes to one place, once", async () => {
    meAnswer = signedIn;
    mockNetwork({ status: 200, body: { success: true, username: "admin", userId: "1" } });
    await renderAndSubmitPassword();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/adminpanel"));
    await settle();
    expect(replace).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("an authenticator code, with ?next=, goes there and nowhere else", async () => {
    window.history.replaceState({}, "", "/login?next=%2Fassets%2Fitem%2Fxyz");
    meAnswer = signedIn;
    mockNetwork(NEEDS_CODE, { status: 200, body: { success: true, username: "admin", userId: "1" } });
    await renderAndSubmitPassword();
    fireEvent.change(await screen.findByLabelText("รหัส 6 หลัก"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/assets/item/xyz"));
    await settle();
    expect(replace).not.toHaveBeenCalled();
  });

  it("a wrong code does not stop a later backup code from ending at /settings#two-factor", async () => {
    meAnswer = signedIn;
    mockNetwork(
      NEEDS_CODE,
      { status: 401, body: { error: "รหัสไม่ถูกต้อง" } },
      { status: 200, body: { success: true, username: "admin", userId: "1", backupCodesRemaining: 8 } }
    );
    await renderAndSubmitPassword();
    fireEvent.change(await screen.findByLabelText("รหัส 6 หลัก"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    expect(await screen.findByText("รหัสไม่ถูกต้อง")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("รหัส 6 หลัก"), { target: { value: "ABCD-EFGH" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings#two-factor"));
    await settle();
    expect(replace).not.toHaveBeenCalled();
  });

  it("a wrong password does not stop the next, right one from logging in", async () => {
    meAnswer = signedIn;
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<unknown>>();
    let loginCall = 0;
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
      if (url === "/api/auth/me") return json(200, meAnswer);
      if (url === "/api/auth/login") {
        return loginCall++ === 0
          ? json(401, { error: "username หรือ password ไม่ถูกต้อง" })
          : json(200, { success: true, username: "admin", userId: "1" });
      }
      return json(200, {});
    });
    vi.stubGlobal("fetch", fetchMock);
    await renderAndSubmitPassword();
    expect(await screen.findByText("username หรือ password ไม่ถูกต้อง")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/adminpanel"));
    await settle();
    expect(replace).not.toHaveBeenCalled();
  });

  // The guard is only for the page's own attempt: once an attempt has failed,
  // a session found some other way is still sent on, as it always was.
  it("after a failed attempt, a session found elsewhere is still sent on", async () => {
    mockNetwork({ status: 401, body: { error: "username หรือ password ไม่ถูกต้อง" } });
    render(<AuthProvider><LoginPage /><UserProbe /></AuthProvider>);
    fireEvent.change(await screen.findByPlaceholderText("admin"), { target: { value: "admin" } });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));
    expect(await screen.findByText("username หรือ password ไม่ถูกต้อง")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();

    meAnswer = { user: { username: "admin", userId: "1" } };
    fireEvent.click(screen.getByRole("button", { name: "probe-refresh" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/adminpanel"));
  });
});

// The user the context holds after a login is the one the server named — the
// header, the admin bell and the owner-only screens read userId from it.
describe("/login — the context's user carries the server's userId", () => {
  it("after a password login", async () => {
    mockNetwork({ status: 200, body: { success: true, username: "admin", userId: "u-42" } });
    render(<AuthProvider><LoginPage /><UserProbe /></AuthProvider>);
    fireEvent.change(await screen.findByPlaceholderText("admin"), { target: { value: "admin" } });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "correct-horse" } });
    fireEvent.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));
    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("admin|u-42"));
  });

  it("after a code login", async () => {
    mockNetwork(NEEDS_CODE, { status: 200, body: { success: true, username: "admin", userId: "u-42" } });
    render(<AuthProvider><LoginPage /><UserProbe /></AuthProvider>);
    fireEvent.change(await screen.findByPlaceholderText("admin"), { target: { value: "admin" } });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "correct-horse" } });
    fireEvent.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));
    fireEvent.change(await screen.findByLabelText("รหัส 6 หลัก"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยัน" }));
    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("admin|u-42"));
  });

  it("is empty only when the server named none", async () => {
    mockNetwork({ status: 200, body: { success: true, username: "admin" } });
    render(<AuthProvider><LoginPage /><UserProbe /></AuthProvider>);
    fireEvent.change(await screen.findByPlaceholderText("admin"), { target: { value: "admin" } });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "correct-horse" } });
    fireEvent.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));
    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("admin|"));
    expect(screen.getByTestId("user").textContent).toBe("admin|");
  });
});
