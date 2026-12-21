/**
 * /settings/quotation-logo — the library of quotation logos (the owner, 2026-12-16): the built-in PROFINLAB logo is
 * always the first card and cannot be renamed or deleted; one logo is the DEFAULT for a new quotation; the owner
 * uploads JPG / PNG / WebP / GIF — or an SVG, which the browser turns into a PNG first, because the server never takes
 * an SVG. A paper preview shows the previewed logo the way the quotation prints it.
 */
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import QuotationLogoPage from "@/app/settings/quotation-logo/page";
import { logoNameOf } from "@/app/settings/quotation-logo/logoUpload";
import { SESSION_EXPIRED_MESSAGE } from "@/app/lib/apiErrorMessage";
import { uploadFormData } from "@/app/lib/uploadClient";
import { svgFileToPng } from "@/app/lib/svgToPng";
import { PAPER_FONT_FACE_CSS } from "@/app/accounting/billing-notes/billingPaperStyle";
import { COMPANY } from "@/app/quotation/quoteCompany";
import {
  BUILTIN_LOGO_ID,
  BUILTIN_LOGO_NAME,
  BUILTIN_LOGO_URL,
  LOGO_PRINT_HEIGHT_PX,
  LOGO_PRINT_MAX_WIDTH_PX,
  MAX_LOGO_NAME_LENGTH,
  MAX_QUOTATION_LOGOS,
} from "@/app/lib/quotationLogo";

const replace = vi.fn();
let searchString = "";
let auth = { isLoggedIn: true, isLoading: false };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace, prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/settings/quotation-logo",
  useSearchParams: () => new URLSearchParams(searchString),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => auth,
}));
vi.mock("@/app/lib/uploadClient", () => ({ uploadFormData: vi.fn() }));
// Only the conversion is faked: isSvgFile (what decides to use it) stays real.
vi.mock("@/app/lib/svgToPng", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/lib/svgToPng")>()),
  svgFileToPng: vi.fn(),
}));

const CLD = "https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/logos";
const URL_ACME = `${CLD}/acme.png`;
const URL_BETA = `${CLD}/beta.jpg`;
const URL_NEW = `${CLD}/brand-new.png`;
const API = "/api/settings/quotation-logos";

interface Choice {
  id: string;
  url: string;
  name: string;
  builtin: boolean;
}
const BUILTIN: Choice = { id: BUILTIN_LOGO_ID, url: BUILTIN_LOGO_URL, name: BUILTIN_LOGO_NAME, builtin: true };
const ACME: Choice = { id: "a1", url: URL_ACME, name: "โลโก้ Acme", builtin: false };
const BETA: Choice = { id: "b1", url: URL_BETA, name: "โลโก้ Beta", builtin: false };

type Handler = (url: string, init?: RequestInit) => unknown;
let library: { logos: Choice[]; defaultId: string };
let override: Handler | null = null;
let nextId = 1;
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const answer = () => ({ logos: library.logos.map((l) => ({ ...l })), defaultId: library.defaultId });

/** A small stand-in for the four routes, keeping the library the way the real ones do. */
function installFetch() {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const custom = override?.(url, init);
    if (custom !== undefined) return custom;
    const method = init?.method ?? "GET";
    if (url === API) {
      if (method === "GET") return json(answer());
      if (method === "POST") {
        const body = JSON.parse(String(init!.body));
        const added: Choice = { id: `new-${nextId++}`, url: body.url, name: body.name || "โลโก้ใหม่", builtin: false };
        library = { ...library, logos: [...library.logos, added] };
        return json({ ...answer(), addedId: added.id }, 201);
      }
    }
    const m = /^\/api\/settings\/quotation-logos\/([^/]+)$/.exec(url);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (method === "PATCH") {
        const body = JSON.parse(String(init!.body));
        if (body.name !== undefined) {
          library = { ...library, logos: library.logos.map((l) => (l.id === id ? { ...l, name: body.name } : l)) };
        }
        if (body.isDefault) library = { ...library, defaultId: id };
        return json(answer());
      }
      if (method === "DELETE") {
        library = {
          logos: library.logos.filter((l) => l.id !== id),
          defaultId: library.defaultId === id ? BUILTIN_LOGO_ID : library.defaultId,
        };
        return json(answer());
      }
    }
    return json({ success: true });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
let fetchMock: ReturnType<typeof installFetch>;
const callsOf = (method: string, url?: string | RegExp) =>
  fetchMock.mock.calls.filter(
    ([u, i]) =>
      ((i as RequestInit | undefined)?.method ?? "GET") === method &&
      (url === undefined || (typeof url === "string" ? String(u) === url : url.test(String(u))))
  );
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));

// The grid.
const cards = () => screen.getAllByTestId("logo-card");
const nameOf = (card: HTMLElement) => within(card).getByTestId("logo-name").textContent;
const names = () => cards().map(nameOf);
const card = (name: string) => {
  const found = cards().find((c) => nameOf(c) === name);
  if (!found) throw new Error(`no card named ${name} in ${JSON.stringify(names())}`);
  return found;
};
const hasBadge = (c: HTMLElement) => within(c).queryByText("ค่าเริ่มต้น") !== null;
const badged = () => cards().filter(hasBadge).map(nameOf);
const previewButton = (c: HTMLElement) => within(c).getByRole("button", { name: /^ดูตัวอย่างบนใบเสนอราคา/ });
const makeDefaultButton = (name: string) => screen.queryByRole("button", { name: `ตั้งเป็นค่าเริ่มต้น ${name}` });
const renameButton = (name: string) => screen.queryByRole("button", { name: `เปลี่ยนชื่อ ${name}` });
const deleteButton = (name: string) => screen.queryByRole("button", { name: `ลบ ${name}` });
// The paper preview.
const paper = () => screen.getByRole("complementary", { name: "ตัวอย่างบนใบเสนอราคา" });
const paperLogo = () => within(paper()).getByTestId("paper-logo") as HTMLImageElement;
// The upload card.
const dropzone = () => screen.getByTestId("logo-dropzone");
const fileInput = () => screen.getByTestId("logo-file-input") as HTMLInputElement;
const chooseButton = () => screen.getByRole("button", { name: "เลือกไฟล์โลโก้" });
const file = (name: string, type: string) => new File([new Uint8Array([1, 2, 3, 4])], name, { type });
const pick = (f: File) => fireEvent.change(fileInput(), { target: { files: [f] } });
const UNSUPPORTED = "ไม่รองรับไฟล์ประเภทนี้ (รองรับ JPG, PNG, WebP, GIF และ SVG)";

async function loaded() {
  await screen.findAllByTestId("logo-card");
}

beforeEach(() => {
  library = { logos: [{ ...BUILTIN }, { ...ACME }, { ...BETA }], defaultId: BUILTIN_LOGO_ID };
  override = null;
  nextId = 1;
  searchString = "";
  auth = { isLoggedIn: true, isLoading: false };
  fetchMock = installFetch();
  vi.mocked(uploadFormData).mockResolvedValue(json({ url: URL_NEW }) as unknown as Response);
  vi.mocked(svgFileToPng).mockImplementation(async (f: File) => new File([new Uint8Array([9])], f.name.replace(/\.svg$/i, ".png"), { type: "image/png" }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.mocked(uploadFormData).mockReset();
  vi.mocked(svgFileToPng).mockReset();
});

describe("/settings/quotation-logo — the page", () => {
  it("shows the heading, the way back and the three lines of explanation", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    expect(screen.getByRole("heading", { level: 1, name: "โลโก้ใบเสนอราคา" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← ตั้งค่าระบบ" })).toHaveAttribute("href", "/settings");
    expect(screen.getByText(/โลโก้ที่ติดป้าย/)).toHaveTextContent("ค่าเริ่มต้น");
    expect(screen.getByText(/ใบเสนอราคาที่บันทึกแล้วยังใช้โลโก้เดิมของใบนั้น/)).toBeInTheDocument();
    expect(screen.getByText(/เปลี่ยนโลโก้เฉพาะใบได้ในหน้าใบเสนอราคา/)).toBeInTheDocument();
  });

  it("is at most max-w-5xl wide", async () => {
    const { container } = render(<QuotationLogoPage />);
    await loaded();
    expect(container.querySelector(".max-w-5xl")).not.toBeNull();
  });

  it("sends a logged-out visitor to /loginlol without loading anything", () => {
    auth = { isLoggedIn: false, isLoading: false };
    render(<QuotationLogoPage />);
    expect(replace).toHaveBeenCalledWith("/loginlol");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows only a spinner while the login is being checked", () => {
    auth = { isLoggedIn: false, isLoading: true };
    render(<QuotationLogoPage />);
    expect(replace).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });

  it("sends the visitor to /loginlol when the library says 401", async () => {
    override = (url) => (url === API ? json({ error: "Unauthorized" }, 401) : undefined);
    render(<QuotationLogoPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/loginlol"));
  });

  it("shows a note, blue, only when it was opened from the quotation (?from=quotation)", async () => {
    const NOTE = "เปิดมาจากใบเสนอราคา — ตั้งค่าเสร็จแล้วกลับไปที่แท็บใบเสนอราคาได้เลย รายการโลโก้ที่นั่นจะอัปเดตเอง";
    const { unmount } = render(<QuotationLogoPage />);
    await loaded();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    unmount();

    searchString = "from=quotation";
    render(<QuotationLogoPage />);
    await loaded();
    const note = screen.getByText(NOTE);
    expect(note.className).toMatch(/bg-blue-50/);
  });

  it("ignores any other value of ?from", async () => {
    searchString = "from=somewhere";
    render(<QuotationLogoPage />);
    await loaded();
    expect(screen.queryByText(/เปิดมาจากใบเสนอราคา/)).not.toBeInTheDocument();
  });
});

describe("/settings/quotation-logo — the library", () => {
  it("shows a loading state first, then the cards: the built-in logo first, then the uploaded ones in order", async () => {
    const pending = deferred<ReturnType<typeof json>>();
    override = (url) => (url === API ? pending.promise : undefined);
    render(<QuotationLogoPage />);
    expect(screen.getByTestId("logo-skeleton")).toBeInTheDocument();
    expect(screen.queryAllByTestId("logo-card")).toHaveLength(0);

    pending.resolve(json(answer()));
    await loaded();
    expect(screen.queryByTestId("logo-skeleton")).not.toBeInTheDocument();
    expect(names()).toEqual([BUILTIN_LOGO_NAME, "โลโก้ Acme", "โลโก้ Beta"]);
  });

  it("draws each logo's picture in its card", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    const img = within(card("โลโก้ Acme")).getByRole("img", { name: "โลโก้ Acme" });
    expect(img).toHaveAttribute("src", URL_ACME);
    expect(img.className).toMatch(/object-contain/);
    const builtinImg = within(card(BUILTIN_LOGO_NAME)).getByRole("img", { name: BUILTIN_LOGO_NAME });
    expect(builtinImg).toHaveAttribute("src", BUILTIN_LOGO_URL);
  });

  it("lays the grid out in 1, 2 and 3 columns", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    const grid = cards()[0].parentElement!;
    expect(grid.className).toMatch(/\bgrid-cols-1\b/);
    expect(grid.className).toMatch(/\bsm:grid-cols-2\b/);
    expect(grid.className).toMatch(/\blg:grid-cols-3\b/);
  });

  it("marks the default with a badge and an orange ring — the built-in at first", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    expect(badged()).toEqual([BUILTIN_LOGO_NAME]);
    expect(card(BUILTIN_LOGO_NAME).className).toMatch(/ring-orange/);
    expect(card("โลโก้ Acme").className).not.toMatch(/ring-orange/);
  });

  it("puts the badge in the card's top-right corner, over the picture box — not beside the name, which keeps the whole width", async () => {
    library = { ...library, defaultId: "a1" };
    render(<QuotationLogoPage />);
    await loaded();
    const acme = card("โลโก้ Acme");
    const badge = within(acme).getByText("ค่าเริ่มต้น");
    expect(acme.className).toMatch(/\brelative\b/);
    // A direct child of the card, drawn over its corner, and the pill is not a target for the click on the picture below.
    expect(badge.parentElement).toBe(acme);
    for (const token of ["absolute", "right-2", "top-2", "pointer-events-none", "bg-orange-500", "rounded-full"]) {
      expect(badge.className.split(/\s+/)).toContain(token);
    }
    // The name's row does not hold it.
    const name = within(acme).getByTestId("logo-name");
    expect(name.parentElement!.contains(badge)).toBe(false);
    expect(name.className.split(/\s+/)).not.toContain("justify-between");
  });

  it("keeps the badge while the default card's name is being edited", async () => {
    library = { ...library, defaultId: "a1" };
    render(<QuotationLogoPage />);
    await loaded();
    const acme = card("โลโก้ Acme");
    fireEvent.click(renameButton("โลโก้ Acme")!);
    expect(within(acme).getByText("ค่าเริ่มต้น")).toBeInTheDocument();
  });

  it("marks another logo when that one is the default", async () => {
    library = { ...library, defaultId: "b1" };
    render(<QuotationLogoPage />);
    await loaded();
    expect(badged()).toEqual(["โลโก้ Beta"]);
  });

  it("the built-in logo says it is the system's and has no rename or delete button", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    const builtin = card(BUILTIN_LOGO_NAME);
    expect(within(builtin).getByText("โลโก้เดิมของระบบ ลบไม่ได้")).toBeInTheDocument();
    expect(renameButton(BUILTIN_LOGO_NAME)).toBeNull();
    expect(deleteButton(BUILTIN_LOGO_NAME)).toBeNull();
    expect(within(builtin).queryByRole("button", { name: /เปลี่ยนชื่อ|^ลบ/ })).toBeNull();
    // Not the default's job to be made default again.
    expect(makeDefaultButton(BUILTIN_LOGO_NAME)).toBeNull();
  });

  it("an uploaded logo has all three buttons, the default one not 'make default'", async () => {
    library = { ...library, defaultId: "a1" };
    render(<QuotationLogoPage />);
    await loaded();
    expect(makeDefaultButton("โลโก้ Acme")).toBeNull();
    expect(renameButton("โลโก้ Acme")).toBeInTheDocument();
    expect(deleteButton("โลโก้ Acme")).toBeInTheDocument();
    expect(makeDefaultButton("โลโก้ Beta")).toBeInTheDocument();
    expect(makeDefaultButton(BUILTIN_LOGO_NAME)).toBeInTheDocument();
  });

  it("the built-in logo can be made the default again", async () => {
    library = { ...library, defaultId: "a1" };
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(makeDefaultButton(BUILTIN_LOGO_NAME)!);
    await waitFor(() => expect(badged()).toEqual([BUILTIN_LOGO_NAME]));
    expect(callsOf("PATCH", `${API}/${BUILTIN_LOGO_ID}`)).toHaveLength(1);
  });

  it("a failed load shows a red box with a retry, which loads again", async () => {
    let fail = true;
    override = (url) => (url === API && fail ? json({ error: "โหลดโลโก้ไม่สำเร็จ" }, 500) : undefined);
    render(<QuotationLogoPage />);
    const alert = await screen.findByRole("alert");
    expect(alert.className).toMatch(/bg-red-50/);
    expect(alert).toHaveTextContent(/โหลดโลโก้ไม่สำเร็จ/);
    expect(screen.queryAllByTestId("logo-card")).toHaveLength(0);

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "↻ โหลดอีกครั้ง" }));
    await loaded();
    expect(names()).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "↻ โหลดอีกครั้ง" })).not.toBeInTheDocument();
  });

  it("a load that cannot reach the server is a failed load too", async () => {
    let fail = true;
    override = (url) => {
      if (url === API && fail) throw new Error("network");
      return undefined;
    };
    render(<QuotationLogoPage />);
    expect(await screen.findByRole("button", { name: "↻ โหลดอีกครั้ง" })).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "↻ โหลดอีกครั้ง" }));
    await loaded();
  });

  it("an answer that is not a library is a failed load", async () => {
    override = (url) => (url === API ? json({ unexpected: true }) : undefined);
    render(<QuotationLogoPage />);
    expect(await screen.findByRole("button", { name: "↻ โหลดอีกครั้ง" })).toBeInTheDocument();
  });
});

describe("/settings/quotation-logo — make a logo the default", () => {
  it("PATCHes { isDefault: true } and moves the badge", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(makeDefaultButton("โลโก้ Beta")!);
    await waitFor(() => expect(badged()).toEqual(["โลโก้ Beta"]));
    const calls = callsOf("PATCH");
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toBe(`${API}/b1`);
    expect(bodyOf(calls[0])).toEqual({ isDefault: true });
    expect((calls[0][1] as RequestInit).headers).toEqual({ "Content-Type": "application/json" });
    // The button follows the badge.
    expect(makeDefaultButton("โลโก้ Beta")).toBeNull();
    expect(makeDefaultButton(BUILTIN_LOGO_NAME)).toBeInTheDocument();
    expect(await screen.findByText(/ตั้งเป็นโลโก้ค่าเริ่มต้นแล้ว/)).toBeInTheDocument();
  });

  it("disables that card's buttons while it runs, and only that card's", async () => {
    const pending = deferred<ReturnType<typeof json>>();
    override = (_url, init) => (init?.method === "PATCH" ? pending.promise : undefined);
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(makeDefaultButton("โลโก้ Beta")!);
    await waitFor(() => expect(makeDefaultButton("โลโก้ Beta")).toBeDisabled());
    expect(renameButton("โลโก้ Beta")).toBeDisabled();
    expect(deleteButton("โลโก้ Beta")).toBeDisabled();
    expect(makeDefaultButton("โลโก้ Acme")).toBeEnabled();
    expect(deleteButton("โลโก้ Acme")).toBeEnabled();

    library = { ...library, defaultId: "b1" };
    pending.resolve(json(answer()));
    await waitFor(() => expect(badged()).toEqual(["โลโก้ Beta"]));
    expect(renameButton("โลโก้ Beta")).toBeEnabled();
  });

  it("does not send the same request twice for a double click", async () => {
    const pending = deferred<ReturnType<typeof json>>();
    override = (_url, init) => (init?.method === "PATCH" ? pending.promise : undefined);
    render(<QuotationLogoPage />);
    await loaded();
    const button = makeDefaultButton("โลโก้ Beta")!;
    fireEvent.click(button);
    fireEvent.click(button);
    expect(callsOf("PATCH")).toHaveLength(1);
    pending.resolve(json(answer()));
    await waitFor(() => expect(renameButton("โลโก้ Beta")).toBeEnabled());
  });

  it("a failure shows the server's words in a toast and keeps the old state", async () => {
    override = (_url, init) => (init?.method === "PATCH" ? json({ error: "ไม่พบโลโก้นี้" }, 404) : undefined);
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(makeDefaultButton("โลโก้ Beta")!);
    expect(await screen.findByText(/ไม่พบโลโก้นี้/)).toBeInTheDocument();
    expect(badged()).toEqual([BUILTIN_LOGO_NAME]);
    expect(makeDefaultButton("โลโก้ Beta")).toBeEnabled();
  });

  it("a failure with no words from the server says it in Thai; a 401 says the session ended", async () => {
    override = (_url, init) =>
      init?.method === "PATCH" ? { ok: false, status: 500, json: async () => { throw new Error("not json"); } } : undefined;
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(makeDefaultButton("โลโก้ Beta")!);
    expect(await screen.findByText(/บันทึกโลโก้ไม่สำเร็จ/)).toBeInTheDocument();

    override = (_url, init) => (init?.method === "PATCH" ? json({ error: "Unauthorized" }, 401) : undefined);
    fireEvent.click(makeDefaultButton("โลโก้ Beta")!);
    expect(await screen.findByText(new RegExp(SESSION_EXPIRED_MESSAGE))).toBeInTheDocument();
    expect(screen.queryByText(/Unauthorized/)).not.toBeInTheDocument();
  });

  it("a request that cannot reach the server shows the Thai fallback", async () => {
    override = (_url, init) => {
      if (init?.method === "PATCH") throw new Error("network");
      return undefined;
    };
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(makeDefaultButton("โลโก้ Beta")!);
    expect(await screen.findByText(/บันทึกโลโก้ไม่สำเร็จ/)).toBeInTheDocument();
    expect(badged()).toEqual([BUILTIN_LOGO_NAME]);
  });
});

describe("/settings/quotation-logo — rename", () => {
  const nameInput = () => screen.getByRole("textbox", { name: "ชื่อโลโก้" }) as HTMLInputElement;

  it("opens an inline input with the name, Enter saves it (PATCH { name }, trimmed)", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(renameButton("โลโก้ Acme")!);
    expect(nameInput().value).toBe("โลโก้ Acme");
    expect(nameInput()).toHaveFocus();
    expect(nameInput().maxLength).toBe(MAX_LOGO_NAME_LENGTH);

    fireEvent.change(nameInput(), { target: { value: "  ใบเสนอราคา ใหม่  " } });
    fireEvent.keyDown(nameInput(), { key: "Enter" });
    await waitFor(() => expect(names()).toContain("ใบเสนอราคา ใหม่"));
    expect(screen.queryByRole("textbox", { name: "ชื่อโลโก้" })).not.toBeInTheDocument();
    const calls = callsOf("PATCH");
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toBe(`${API}/a1`);
    expect(bodyOf(calls[0])).toEqual({ name: "ใบเสนอราคา ใหม่" });
    expect(await screen.findByText(/เปลี่ยนชื่อโลโก้แล้ว/)).toBeInTheDocument();
  });

  it("the บันทึก button saves too", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    const acme = card("โลโก้ Acme");
    fireEvent.click(renameButton("โลโก้ Acme")!);
    fireEvent.change(nameInput(), { target: { value: "ชื่อใหม่" } });
    fireEvent.click(within(acme).getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(names()).toContain("ชื่อใหม่"));
    expect(callsOf("PATCH")).toHaveLength(1);
  });

  it("Escape cancels without a request and keeps the old name", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(renameButton("โลโก้ Acme")!);
    fireEvent.change(nameInput(), { target: { value: "ไม่เอา" } });
    fireEvent.keyDown(nameInput(), { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "ชื่อโลโก้" })).not.toBeInTheDocument();
    expect(names()).toContain("โลโก้ Acme");
    expect(callsOf("PATCH")).toHaveLength(0);
  });

  it("the ยกเลิก button cancels too", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    const acme = card("โลโก้ Acme");
    fireEvent.click(renameButton("โลโก้ Acme")!);
    fireEvent.change(nameInput(), { target: { value: "ไม่เอา" } });
    fireEvent.click(within(acme).getByRole("button", { name: "ยกเลิก" }));
    expect(names()).toContain("โลโก้ Acme");
    expect(callsOf("PATCH")).toHaveLength(0);
  });

  it("refuses an empty name before sending anything", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(renameButton("โลโก้ Acme")!);
    fireEvent.change(nameInput(), { target: { value: "   " } });
    fireEvent.keyDown(nameInput(), { key: "Enter" });
    expect(await screen.findByText("กรุณากรอกชื่อโลโก้")).toBeInTheDocument();
    expect(callsOf("PATCH")).toHaveLength(0);
    // Still editing.
    expect(nameInput()).toBeInTheDocument();
    // Typing again clears the complaint.
    fireEvent.change(nameInput(), { target: { value: "ก" } });
    expect(screen.queryByText("กรุณากรอกชื่อโลโก้")).not.toBeInTheDocument();
  });

  it("an unchanged name closes the input without a request", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(renameButton("โลโก้ Acme")!);
    fireEvent.change(nameInput(), { target: { value: "  โลโก้ Acme " } });
    fireEvent.keyDown(nameInput(), { key: "Enter" });
    expect(screen.queryByRole("textbox", { name: "ชื่อโลโก้" })).not.toBeInTheDocument();
    expect(callsOf("PATCH")).toHaveLength(0);
  });

  it("a refusal from the server keeps the input open with the typed name and shows a toast", async () => {
    override = (_url, init) => (init?.method === "PATCH" ? json({ error: "ชื่อโลโก้ยาวเกินไป" }, 400) : undefined);
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(renameButton("โลโก้ Acme")!);
    fireEvent.change(nameInput(), { target: { value: "ชื่อใหม่" } });
    fireEvent.keyDown(nameInput(), { key: "Enter" });
    expect(await screen.findByText(/ชื่อโลโก้ยาวเกินไป/)).toBeInTheDocument();
    expect(nameInput().value).toBe("ชื่อใหม่");
    // Open for another try, with the keyboard back in it; the old name is untouched in the library.
    await waitFor(() => expect(nameInput()).toBeEnabled());
    expect(nameInput()).toHaveFocus();
    fireEvent.keyDown(nameInput(), { key: "Escape" });
    expect(names()).toContain("โลโก้ Acme");
  });

  it("Enter in the input does not also click anything else (one request)", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(renameButton("โลโก้ Acme")!);
    fireEvent.change(nameInput(), { target: { value: "ครั้งเดียว" } });
    fireEvent.keyDown(nameInput(), { key: "Enter" });
    fireEvent.keyDown(nameInput(), { key: "Enter" });
    await waitFor(() => expect(names()).toContain("ครั้งเดียว"));
    expect(callsOf("PATCH")).toHaveLength(1);
  });
});

describe("/settings/quotation-logo — delete", () => {
  const TITLE = "ลบโลโก้นี้ออกจากคลัง?";
  const dialogText =
    "ใบเสนอราคาที่บันทึกด้วยโลโก้นี้แล้วยังพิมพ์ได้เหมือนเดิม ถ้าเป็นค่าเริ่มต้นอยู่ ใบเสนอราคาใหม่จะกลับไปใช้โลโก้เดิมของระบบ";

  it("asks first, in the dialog's words, and cancel sends nothing", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(deleteButton("โลโก้ Acme")!);
    expect(screen.getByText(TITLE)).toBeInTheDocument();
    expect(screen.getByText(dialogText)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(callsOf("DELETE")).toHaveLength(0);
    expect(names()).toContain("โลโก้ Acme");
  });

  it("DELETEs once confirmed, and the card is gone", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(deleteButton("โลโก้ Acme")!);
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(names()).not.toContain("โลโก้ Acme"));
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    const calls = callsOf("DELETE");
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toBe(`${API}/a1`);
    expect(names()).toEqual([BUILTIN_LOGO_NAME, "โลโก้ Beta"]);
    expect(await screen.findByText(/ลบโลโก้แล้ว/)).toBeInTheDocument();
  });

  it("deleting the default makes the built-in logo the default again (the server's answer)", async () => {
    library = { ...library, defaultId: "a1" };
    render(<QuotationLogoPage />);
    await loaded();
    expect(badged()).toEqual(["โลโก้ Acme"]);
    fireEvent.click(deleteButton("โลโก้ Acme")!);
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(badged()).toEqual([BUILTIN_LOGO_NAME]));
  });

  it("a failure shows the server's words in a toast, closes the dialog and keeps the card", async () => {
    override = (_url, init) => (init?.method === "DELETE" ? json({ error: "ลบโลโก้ไม่สำเร็จ ลองใหม่" }, 500) : undefined);
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(deleteButton("โลโก้ Acme")!);
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    expect(await screen.findByText(/ลบโลโก้ไม่สำเร็จ ลองใหม่/)).toBeInTheDocument();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(names()).toContain("โลโก้ Acme");
  });

  it("a 404 (already gone) loads the library again", async () => {
    override = (_url, init) => (init?.method === "DELETE" ? json({ error: "ไม่พบโลโก้นี้" }, 404) : undefined);
    render(<QuotationLogoPage />);
    await loaded();
    // Someone else deleted it meanwhile.
    library = { ...library, logos: library.logos.filter((l) => l.id !== "a1") };
    fireEvent.click(deleteButton("โลโก้ Acme")!);
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(names()).not.toContain("โลโก้ Acme"));
    expect(callsOf("GET", API).length).toBeGreaterThanOrEqual(2);
  });
});

describe("/settings/quotation-logo — the paper preview", () => {
  it("is an aside named 'ตัวอย่างบนใบเสนอราคา' with a caption", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    expect(paper().tagName).toBe("ASIDE");
    expect(within(paper()).getByText("ขนาดจริงเมื่อพิมพ์ใกล้เคียงกับตัวอย่างนี้")).toBeInTheDocument();
  });

  it("shows the default logo at first — the built-in, or another one that was made the default", async () => {
    const { unmount } = render(<QuotationLogoPage />);
    await loaded();
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
    unmount();

    library = { ...library, defaultId: "b1" };
    render(<QuotationLogoPage />);
    await loaded();
    expect(paperLogo()).toHaveAttribute("src", URL_BETA);
  });

  it("switches to the logo whose picture was clicked", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    expect(previewButton(card("โลโก้ Acme"))).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(previewButton(card("โลโก้ Acme")));
    expect(paperLogo()).toHaveAttribute("src", URL_ACME);
    expect(previewButton(card("โลโก้ Acme"))).toHaveAttribute("aria-pressed", "true");
    expect(previewButton(card(BUILTIN_LOGO_NAME))).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(previewButton(card("โลโก้ Beta")));
    expect(paperLogo()).toHaveAttribute("src", URL_BETA);
    expect(previewButton(card("โลโก้ Acme"))).toHaveAttribute("aria-pressed", "false");
  });

  it("follows the default until a picture is clicked", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(makeDefaultButton("โลโก้ Beta")!);
    await waitFor(() => expect(badged()).toEqual(["โลโก้ Beta"]));
    expect(paperLogo()).toHaveAttribute("src", URL_BETA);
  });

  it("goes back to the default when the previewed logo is deleted", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.click(previewButton(card("โลโก้ Acme")));
    expect(paperLogo()).toHaveAttribute("src", URL_ACME);
    fireEvent.click(deleteButton("โลโก้ Acme")!);
    fireEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(names()).not.toContain("โลโก้ Acme"));
    expect(paperLogo()).toHaveAttribute("src", BUILTIN_LOGO_URL);
  });

  it("prints the logo the way the quotation does: 59.1 px high, at most 280 px wide, kept at the left", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    const img = paperLogo();
    expect(LOGO_PRINT_HEIGHT_PX).toBe(59.1);
    expect(LOGO_PRINT_MAX_WIDTH_PX).toBe(280);
    expect(img.style.height).toBe("59.1px");
    expect(img.style.width).toBe("auto");
    expect(img.style.maxWidth).toBe("280px");
    expect(img.getAttribute("style")).toMatch(/object-fit:\s*contain/);
    expect(img.getAttribute("style")).toMatch(/object-position:\s*left center/);
  });

  it("is wide enough at lg for a logo at its widest (280 px) inside the sheet's border and padding — no sideways scrollbar", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    // Tailwind's widths: w-96 = 24 rem = 384 px. The sheet has a 1 px border and p-5 (20 px) on each side.
    expect(paper().className.split(/\s+/)).toContain("lg:w-96");
    const sheet = within(paper()).getByTestId("paper-sheet");
    expect(sheet.className.split(/\s+/)).toEqual(expect.arrayContaining(["border", "p-5"]));
    const content = 384 - 2 * (1 + 20);
    expect(content).toBe(342);
    expect(content).toBeGreaterThanOrEqual(LOGO_PRINT_MAX_WIDTH_PX);
  });

  it("puts our company's name and address under the logo, with the address's line break", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    expect(within(paper()).getByText(COMPANY.name)).toBeInTheDocument();
    const address = within(paper()).getByTestId("paper-address");
    expect(address.textContent).toBe(COMPANY.address);
    expect(address.textContent).toContain("\n");
    expect(address.style.whiteSpace).toBe("pre-line");
  });

  it("is set in the paper's font, size, line height and black", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    const sheet = within(paper()).getByTestId("paper-sheet");
    expect(sheet.style.fontFamily).toContain("CS ChatThai");
    expect(sheet.style.fontSize).toBe("15px");
    expect(sheet.style.lineHeight).toBe("1.165");
    expect(sheet.style.color).toMatch(/^(#000000|#000|rgb\(0, 0, 0\))$/);
    expect(sheet.className).toMatch(/\bbg-white\b/);
    // The paper's @font-face is on the page, the way the product-specs preview has it.
    const styles = Array.from(paper().querySelectorAll("style")).map((s) => s.textContent);
    expect(styles).toContain(PAPER_FONT_FACE_CSS);
  });
});

describe("/settings/quotation-logo — upload", () => {
  const ACCEPT =
    ".jpg,.jpeg,.png,.webp,.gif,.svg,image/jpeg,image/png,image/webp,image/gif,image/svg+xml";

  it("has a dashed drop zone, a button that opens a hidden file input, and a hint", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    expect(dropzone().className).toMatch(/border-dashed/);
    expect(fileInput().type).toBe("file");
    expect(fileInput().getAttribute("accept")).toBe(ACCEPT);
    expect(fileInput().className).toMatch(/\bhidden\b/);
    expect(
      within(dropzone()).getByText(
        "รองรับ JPG, PNG, WebP, GIF และ SVG — แนะนำพื้นโปร่งใส (ไฟล์ SVG จะแปลงเป็นรูป PNG ความละเอียดสูงก่อนอัปโหลด)"
      )
    ).toBeInTheDocument();
    const click = vi.spyOn(fileInput(), "click");
    fireEvent.click(chooseButton());
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("uploads a PNG with purpose 'logo', adds it with its name without the extension, and previews it", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("แบรนด์ ใหม่.png", "image/png"));

    await waitFor(() => expect(names()).toContain("แบรนด์ ใหม่"));
    expect(names()).toEqual([BUILTIN_LOGO_NAME, "โลโก้ Acme", "โลโก้ Beta", "แบรนด์ ใหม่"]);

    expect(uploadFormData).toHaveBeenCalledTimes(1);
    const formData = vi.mocked(uploadFormData).mock.calls[0][0];
    expect((formData.get("file") as File).name).toBe("แบรนด์ ใหม่.png");
    expect(formData.get("purpose")).toBe("logo");

    const posts = callsOf("POST", API);
    expect(posts).toHaveLength(1);
    expect(bodyOf(posts[0])).toEqual({ url: URL_NEW, name: "แบรนด์ ใหม่" });
    expect((posts[0][1] as RequestInit).headers).toEqual({ "Content-Type": "application/json" });

    // It does NOT become the default by itself; it is the one in the paper preview.
    expect(badged()).toEqual([BUILTIN_LOGO_NAME]);
    expect(previewButton(card("แบรนด์ ใหม่"))).toHaveAttribute("aria-pressed", "true");
    expect(paperLogo()).toHaveAttribute("src", URL_NEW);
    expect(await screen.findByText(/อัปโหลดโลโก้แล้ว/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // Emptied, so the same file can be chosen again.
    expect(fileInput().value).toBe("");
  });

  it("takes JPEG, WebP and GIF as they are", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    for (const [name, type] of [["a.jpg", "image/jpeg"], ["b.webp", "image/webp"], ["c.gif", "image/gif"]] as const) {
      vi.mocked(uploadFormData).mockClear();
      pick(file(name, type));
      await waitFor(() => expect(uploadFormData).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(fileInput()).toBeEnabled());
    }
    expect(svgFileToPng).not.toHaveBeenCalled();
    expect(callsOf("POST", API)).toHaveLength(3);
  });

  it("turns an SVG into a PNG first and uploads that — named after the original file", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("brand.svg", "image/svg+xml"));

    await waitFor(() => expect(names()).toContain("brand"));
    expect(svgFileToPng).toHaveBeenCalledTimes(1);
    expect(vi.mocked(svgFileToPng).mock.calls[0][0].name).toBe("brand.svg");
    const sent = vi.mocked(uploadFormData).mock.calls[0][0].get("file") as File;
    expect(sent.name).toBe("brand.png");
    expect(sent.type).toBe("image/png");
    expect(bodyOf(callsOf("POST", API)[0])).toEqual({ url: URL_NEW, name: "brand" });
  });

  it("knows an SVG with no type by its name", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("Logo.SVG", ""));
    await waitFor(() => expect(svgFileToPng).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(names()).toContain("Logo"));
  });

  it("shows why an SVG could not be converted and uploads nothing", async () => {
    vi.mocked(svgFileToPng).mockRejectedValue(new Error("ไฟล์ SVG ใหญ่เกิน 5 MB"));
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("huge.svg", "image/svg+xml"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("ไฟล์ SVG ใหญ่เกิน 5 MB");
    expect(alert.className).toMatch(/bg-red-50/);
    expect(uploadFormData).not.toHaveBeenCalled();
    expect(callsOf("POST", API)).toHaveLength(0);
    expect(names()).toHaveLength(3);
  });

  it("refuses another kind of file with an alert and uploads nothing", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("doc.pdf", "application/pdf"));
    expect(await screen.findByRole("alert")).toHaveTextContent(UNSUPPORTED);
    expect(uploadFormData).not.toHaveBeenCalled();
    expect(svgFileToPng).not.toHaveBeenCalled();
    expect(callsOf("POST", API)).toHaveLength(0);
  });

  it("refuses a file with no type that is not an SVG", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("mystery", ""));
    expect(await screen.findByRole("alert")).toHaveTextContent(UNSUPPORTED);
    expect(uploadFormData).not.toHaveBeenCalled();
  });

  it("clears the last complaint when the next file is fine", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("doc.pdf", "application/pdf"));
    await screen.findByRole("alert");
    pick(file("ok.png", "image/png"));
    await waitFor(() => expect(names()).toContain("ok"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("refuses an address that is not one of the logos folder's, and adds nothing", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(json({ url: "https://evil.example.com/logos/x.png" }) as unknown as Response);
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("x.png", "image/png"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "อัปโหลดโลโก้ไม่สำเร็จ: ที่อยู่ไฟล์ที่ได้กลับมาไม่ถูกต้อง"
    );
    expect(callsOf("POST", API)).toHaveLength(0);
  });

  it("refuses an address from another Cloudinary folder (a signature is not a logo)", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(
      json({ url: "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/x.png" }) as unknown as Response
    );
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("x.png", "image/png"));
    expect(await screen.findByRole("alert")).toHaveTextContent("ที่อยู่ไฟล์ที่ได้กลับมาไม่ถูกต้อง");
    expect(callsOf("POST", API)).toHaveLength(0);
  });

  it("a 401 from the upload says the session ended, not 'Unauthorized'", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(json({ error: "Unauthorized" }, 401) as unknown as Response);
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("x.png", "image/png"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(SESSION_EXPIRED_MESSAGE);
    expect(alert).not.toHaveTextContent("Unauthorized");
    expect(callsOf("POST", API)).toHaveLength(0);
  });

  it("shows the server's words when the upload is refused", async () => {
    vi.mocked(uploadFormData).mockResolvedValue(json({ error: "ไฟล์ขนาด 11.0 MB ใหญ่เกินไป" }, 413) as unknown as Response);
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("x.png", "image/png"));
    expect(await screen.findByRole("alert")).toHaveTextContent("อัปโหลดโลโก้ไม่สำเร็จ: ไฟล์ขนาด 11.0 MB ใหญ่เกินไป");
  });

  it("says it in Thai when the upload fails with no words, or cannot reach the server", async () => {
    vi.mocked(uploadFormData).mockResolvedValueOnce({ ok: false, status: 502, json: async () => { throw new Error("html"); } } as unknown as Response);
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("x.png", "image/png"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^อัปโหลดโลโก้ไม่สำเร็จ$/);

    vi.mocked(uploadFormData).mockRejectedValueOnce(new Error("network"));
    pick(file("y.png", "image/png"));
    await waitFor(() => expect(uploadFormData).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/^อัปโหลดโลโก้ไม่สำเร็จ$/));
  });

  it("shows the library's refusal (a full library, a 401) after a good upload", async () => {
    override = (url, init) =>
      url === API && init?.method === "POST"
        ? json({ error: "เก็บโลโก้ได้สูงสุด 20 รูป กรุณาลบรูปที่ไม่ใช้ก่อน" }, 400)
        : undefined;
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("x.png", "image/png"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "อัปโหลดโลโก้ไม่สำเร็จ: เก็บโลโก้ได้สูงสุด 20 รูป กรุณาลบรูปที่ไม่ใช้ก่อน"
    );
    expect(names()).toHaveLength(3);

    override = (url, init) => (url === API && init?.method === "POST" ? json({ error: "Unauthorized" }, 401) : undefined);
    pick(file("y.png", "image/png"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(SESSION_EXPIRED_MESSAGE));
  });

  it("says 'กำลังอัปโหลด…' and disables the button and the drop zone while it works", async () => {
    const pending = deferred<Response>();
    vi.mocked(uploadFormData).mockReturnValue(pending.promise);
    render(<QuotationLogoPage />);
    await loaded();
    pick(file("x.png", "image/png"));
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("กำลังอัปโหลด…");
    expect(chooseButton()).toBeDisabled();
    expect(fileInput()).toBeDisabled();

    // A second file dropped meanwhile is ignored.
    fireEvent.drop(dropzone(), { dataTransfer: { files: [file("z.png", "image/png")] } });
    expect(uploadFormData).toHaveBeenCalledTimes(1);

    pending.resolve(json({ url: URL_NEW }) as unknown as Response);
    await waitFor(() => expect(names()).toContain("x"));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(chooseButton()).toBeEnabled();
  });

  it("takes a file dropped on the drop zone — the first one", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.dragOver(dropzone(), { dataTransfer: { files: [], types: ["Files"] } });
    fireEvent.drop(dropzone(), {
      dataTransfer: { files: [file("dropped.png", "image/png"), file("second.png", "image/png")], types: ["Files"] },
    });
    await waitFor(() => expect(names()).toContain("dropped"));
    expect(uploadFormData).toHaveBeenCalledTimes(1);
  });

  it("a drop with no file does nothing", async () => {
    render(<QuotationLogoPage />);
    await loaded();
    fireEvent.drop(dropzone(), { dataTransfer: { files: [], types: [] } });
    expect(uploadFormData).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("is disabled with a note once the library holds 20 uploaded logos", async () => {
    library = {
      logos: [
        { ...BUILTIN },
        ...Array.from({ length: MAX_QUOTATION_LOGOS }, (_, i): Choice => ({
          id: `l${i}`,
          url: `${CLD}/l${i}.png`,
          name: `โลโก้ ${i + 1}`,
          builtin: false,
        })),
      ],
      defaultId: BUILTIN_LOGO_ID,
    };
    render(<QuotationLogoPage />);
    await loaded();
    expect(cards()).toHaveLength(21);
    expect(chooseButton()).toBeDisabled();
    expect(fileInput()).toBeDisabled();
    expect(
      within(dropzone()).getByText("เก็บโลโก้ได้สูงสุด 20 รูป — ลบรูปที่ไม่ใช้ก่อนจึงจะอัปโหลดเพิ่มได้")
    ).toBeInTheDocument();
    // A file dropped on it is not taken.
    fireEvent.drop(dropzone(), { dataTransfer: { files: [file("late.png", "image/png")] } });
    expect(uploadFormData).not.toHaveBeenCalled();
  });

  it("is still open with 19 uploaded logos (the built-in one does not count)", async () => {
    library = {
      logos: [
        { ...BUILTIN },
        ...Array.from({ length: MAX_QUOTATION_LOGOS - 1 }, (_, i): Choice => ({
          id: `l${i}`,
          url: `${CLD}/l${i}.png`,
          name: `โลโก้ ${i + 1}`,
          builtin: false,
        })),
      ],
      defaultId: BUILTIN_LOGO_ID,
    };
    render(<QuotationLogoPage />);
    await loaded();
    expect(chooseButton()).toBeEnabled();
    expect(screen.queryByText(/เก็บโลโก้ได้สูงสุด 20 รูป/)).not.toBeInTheDocument();
  });

  it("is not usable before the library has loaded (the count is not known yet)", async () => {
    const pending = deferred<ReturnType<typeof json>>();
    override = (url) => (url === API ? pending.promise : undefined);
    render(<QuotationLogoPage />);
    expect(chooseButton()).toBeDisabled();
    pending.resolve(json(answer()));
    await loaded();
    expect(chooseButton()).toBeEnabled();
  });
});

describe("logoNameOf — the name a logo gets from its file", () => {
  it("is the file name without its extension, trimmed", () => {
    expect(logoNameOf("my logo.png")).toBe("my logo");
    expect(logoNameOf("  spaced  .png")).toBe("spaced");
    expect(logoNameOf("acme.logo.v2.JPG")).toBe("acme.logo.v2");
    expect(logoNameOf("brand.svg")).toBe("brand");
    expect(logoNameOf("noextension")).toBe("noextension");
  });

  it("is cut to 100 characters, and not left with a space at the end by the cut", () => {
    expect(logoNameOf(`${"ก".repeat(150)}.png`)).toHaveLength(MAX_LOGO_NAME_LENGTH);
    expect(logoNameOf(`${"a".repeat(99)} b.png`)).toBe("a".repeat(99));
  });

  it("never cuts a pair of UTF-16 halves (an emoji) in two", () => {
    // 'a' + 60 emoji of two units each: the 100th unit is the first half of the 50th emoji.
    const cut = logoNameOf(`a${"😀".repeat(60)}.png`);
    expect(cut).toBe(`a${"😀".repeat(49)}`);
    expect(cut).not.toMatch(/[\uD800-\uDBFF]$/);
  });

  it("is empty when nothing is left (the server then names it 'โลโก้ใหม่')", () => {
    expect(logoNameOf(".png")).toBe("");
    expect(logoNameOf("   .png")).toBe("");
    expect(logoNameOf("")).toBe("");
  });
});
