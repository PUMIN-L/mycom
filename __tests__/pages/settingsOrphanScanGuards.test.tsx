/**
 * /settings — "Cloudinary — รูปภาพที่ไม่ได้ใช้งาน": what the screen shows when
 * the server refuses the scan (not the live site, most files look unused, a row
 * of the database could not be read), and the files uploaded less than 7 days
 * ago that are not counted as unused.
 */
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import SettingsPage from "@/app/settings/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/settings",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));

const ORPHAN = (i: number) => ({
  publicId: `samples/mycom/unused-${i}`,
  secureUrl: `https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/unused-${i}.jpg`,
  format: "jpg",
  bytes: 2048,
  resourceType: "image",
  createdAt: "2026-01-01T00:00:00Z",
});

type Answer = { status: number; body?: unknown; jsonFails?: boolean };

/** The scan answers `scan`; everything else on the page answers an empty 200. */
function mockScan(scan: Answer | Answer[], deleteBody: unknown = {}) {
  const queue = Array.isArray(scan) ? [...scan] : [scan];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const reply = (status: number, body: unknown, jsonFails = false) => ({
      ok: status < 400,
      status,
      json: async () => {
        if (jsonFails) throw new SyntaxError("Unexpected token <");
        return body;
      },
    });
    if (url === "/api/cloudinary/orphans" && method === "GET") {
      const next = queue.length > 1 ? queue.shift()! : queue[0];
      return reply(next.status, next.body, next.jsonFails);
    }
    if (url === "/api/cloudinary/orphans/otp") return reply(200, { success: true });
    if (url === "/api/cloudinary/orphans" && method === "DELETE") return reply(200, deleteBody);
    return reply(200, {});
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const scanButton = () => screen.findByRole("button", { name: "🔍 สแกนหารูปที่ไม่ได้ใช้" });
const stat = (label: string) => screen.getByText(label).previousElementSibling!.textContent;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("/settings — a scan the server refuses", () => {
  const TOO_MANY =
    "พบว่ารูปส่วนใหญ่ไม่ได้ใช้งาน (300 จาก 426 ไฟล์) ซึ่งผิดปกติ ระบบจึงไม่ให้ลบ — ฐานข้อมูลอาจไม่ครบ อย่าลบไฟล์เองใน Cloudinary";

  it("shows the reason in an amber box under the button — and no counts, no list, no 'สะอาดดี'", async () => {
    mockScan({ status: 409, body: { error: TOO_MANY } });
    render(<SettingsPage />);
    const button = await scanButton();
    fireEvent.click(button);

    const box = await screen.findByTestId("orphan-scan-error");
    expect(box).toHaveAttribute("role", "alert");
    expect(box).toHaveTextContent(TOO_MANY);
    expect(box.className).toMatch(/amber/);
    // Under the button, in the same section.
    expect(button.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(screen.queryByText("ทั้งหมดใน Cloudinary")).not.toBeInTheDocument();
    expect(screen.queryByText("ไม่ได้ใช้งาน")).not.toBeInTheDocument();
    expect(screen.queryByText("Cloudinary สะอาดดี!")).not.toBeInTheDocument();
    expect(screen.queryByText("ไม่พบรูปภาพที่ไม่ได้ใช้งาน")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /ลบรูปที่เลือก/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/เลือกทั้งหมด/)).not.toBeInTheDocument();
  });

  it("the text is also said in the toast (the box is in addition, not instead)", async () => {
    mockScan({ status: 409, body: { error: TOO_MANY } });
    render(<SettingsPage />);
    fireEvent.click(await scanButton());
    await screen.findByTestId("orphan-scan-error");
    // The toast is "❌ <text>"; the box is the text alone.
    expect(await screen.findByText(`❌ ${TOO_MANY}`)).toBeInTheDocument();
  });

  it.each([
    [403, "ลบไฟล์บน Cloudinary ได้จากเว็บจริงเท่านั้น"],
    [409, "อ่านข้อมูลรูปบางรายการในฐานข้อมูลไม่ได้ (contents c1) ระบบจึงไม่ให้ลบรูป เพื่อความปลอดภัย"],
  ])("a %i answer's own words are shown", async (status, error) => {
    mockScan({ status, body: { error } });
    render(<SettingsPage />);
    fireEvent.click(await scanButton());
    expect(await screen.findByTestId("orphan-scan-error")).toHaveTextContent(error);
  });

  it("a 401 (session lapsed) is the toast as before, not the box", async () => {
    mockScan({ status: 401, body: { error: "Unauthorized" } });
    render(<SettingsPage />);
    fireEvent.click(await scanButton());
    expect(await screen.findByText(/สแกนไม่สำเร็จ กรุณาลองใหม่/)).toBeInTheDocument();
    expect(screen.queryByTestId("orphan-scan-error")).not.toBeInTheDocument();
    expect(screen.queryByText("Unauthorized")).not.toBeInTheDocument();
  });

  it.each<[string, Answer]>([
    ["a 500 with no `error` in the answer", { status: 500, body: {} }],
    ["a 500 whose body is not JSON", { status: 500, jsonFails: true }],
    ["a 502 with an empty `error`", { status: 502, body: { error: "" } }],
  ])("%s is the toast as before, not the box", async (_name, answer) => {
    mockScan(answer);
    render(<SettingsPage />);
    fireEvent.click(await scanButton());
    expect(await screen.findByText(/สแกนไม่สำเร็จ กรุณาลองใหม่/)).toBeInTheDocument();
    expect(screen.queryByTestId("orphan-scan-error")).not.toBeInTheDocument();
  });

  it("the next scan clears the box — and a good answer shows its counts as usual", async () => {
    mockScan([
      { status: 409, body: { error: TOO_MANY } },
      { status: 200, body: { total: 6, inUse: 5, recentCount: 0, orphanCount: 1, orphans: [ORPHAN(0)] } },
    ]);
    render(<SettingsPage />);
    fireEvent.click(await scanButton());
    await screen.findByTestId("orphan-scan-error");

    fireEvent.click(await scanButton());
    await waitFor(() => expect(screen.queryByTestId("orphan-scan-error")).not.toBeInTheDocument());
    expect(await screen.findByText("ทั้งหมดใน Cloudinary")).toBeInTheDocument();
    expect(stat("ทั้งหมดใน Cloudinary")).toBe("6");
  });
});

describe("/settings — files uploaded less than 7 days ago", () => {
  const RECENT_LINE = (n: number) => `อัปโหลดไม่ถึง 7 วัน: ${n} ไฟล์ (ยังไม่นับว่าไม่ได้ใช้)`;

  it("a small grey line under the counts when there are some", async () => {
    mockScan({ status: 200, body: { total: 10, inUse: 5, recentCount: 3, orphanCount: 2, orphans: [ORPHAN(0), ORPHAN(1)] } });
    render(<SettingsPage />);
    fireEvent.click(await scanButton());

    const line = await screen.findByText(RECENT_LINE(3));
    expect(line.className).toMatch(/gray/);
    expect(line.className).toMatch(/text-(xs|sm)/);
    // Under the counts.
    const counts = screen.getByText("ทั้งหมดใน Cloudinary");
    expect(counts.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(stat("ทั้งหมดใน Cloudinary")).toBe("10");
    expect(stat("ใช้งานอยู่")).toBe("5");
    expect(stat("ไม่ได้ใช้งาน")).toBe("2");
  });

  it.each([
    ["is 0", { recentCount: 0 }],
    ["is not in the answer", {}],
  ])("no line when the count %s", async (_name, extra) => {
    mockScan({ status: 200, body: { total: 6, inUse: 5, orphanCount: 1, orphans: [ORPHAN(0)], ...extra } });
    render(<SettingsPage />);
    fireEvent.click(await scanButton());
    await screen.findByText("ทั้งหมดใน Cloudinary");
    expect(screen.queryByText(/อัปโหลดไม่ถึง 7 วัน/)).not.toBeInTheDocument();
  });

  it("only recent files left: still 'clean', and the line says why some files are not counted", async () => {
    mockScan({ status: 200, body: { total: 6, inUse: 4, recentCount: 2, orphanCount: 0, orphans: [] } });
    render(<SettingsPage />);
    fireEvent.click(await scanButton());
    expect(await screen.findByText("Cloudinary สะอาดดี!")).toBeInTheDocument();
    expect(screen.getByText(RECENT_LINE(2))).toBeInTheDocument();
  });

  it("after a delete the counts keep adding up and the line stays", async () => {
    mockScan(
      { status: 200, body: { total: 10, inUse: 5, recentCount: 3, orphanCount: 2, orphans: [ORPHAN(0), ORPHAN(1)] } },
      { deleted: 1, skipped: 1, failed: 0, deletedIds: ["samples/mycom/unused-0"], skippedIds: ["samples/mycom/unused-1"] }
    );
    render(<SettingsPage />);
    fireEvent.click(await scanButton());
    fireEvent.click(await screen.findByLabelText(/เลือกทั้งหมด \(2 รูป/));
    fireEvent.click(await screen.findByRole("button", { name: /ลบรูปที่เลือก \(2\)/ }));
    fireEvent.click(await screen.findByRole("button", { name: "📧 ส่งรหัสยืนยันทางอีเมล" }));
    fireEvent.change(await screen.findByPlaceholderText("รหัสยืนยัน 6 หลัก"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /ยืนยันและลบ 2 รูป/ }));

    await waitFor(() => expect(stat("ทั้งหมดใน Cloudinary")).toBe("9"));
    expect(stat("ใช้งานอยู่")).toBe("6");
    expect(stat("ไม่ได้ใช้งาน")).toBe("0");
    expect(screen.getByText(RECENT_LINE(3))).toBeInTheDocument();
  });
});
