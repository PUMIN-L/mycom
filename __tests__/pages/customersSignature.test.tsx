/**
 * /customers — a salesperson's signature picture and the default quotation
 * approver (the owner, 2026-12-13, step 5.1):
 *
 *  - the salesperson form uploads a picture (a file, not a drawing pad) into
 *    its own Cloudinary folder, and can change or remove it — removing only
 *    clears the form: nothing is deleted from Cloudinary;
 *  - the salespeople tab has a "ผู้อนุมัติใบเสนอราคา (ค่าเริ่มต้น)" picker — one
 *    salesperson, or none — that saves the moment it is picked;
 *  - the list and the salesperson's window say who has a picture and who is
 *    the default.
 */
import { render, screen, fireEvent, within, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Customers from "@/app/customers/page";
import { SESSION_EXPIRED_MESSAGE } from "@/app/lib/apiErrorMessage";
import { uploadFormData } from "@/app/lib/uploadClient";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/customers",
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
vi.mock("@/app/customers/EquipmentTab", () => ({ default: () => <div /> }));
vi.mock("@/app/components/modals/CustomerCallScheduleSection", () => ({ default: () => <div /> }));
vi.mock("@/app/lib/xlsxExport", () => ({ downloadExcel: vi.fn(async () => {}) }));
vi.mock("@/app/lib/uploadClient", () => ({ uploadFormData: vi.fn() }));

const CLD = "https://res.cloudinary.com/demo/image/upload";
const SIG_SOMSRI = `${CLD}/v1700000001/samples/mycom/signatures/somsri.png`;
const SIG_MANA = `${CLD}/v1700000002/samples/mycom/signatures/mana.png`;
const SIG_NEW = `${CLD}/v1700000003/samples/mycom/signatures/new.png`;

const C = { addressNo: "", moo: "", soi: "", road: "", subDistrict: "", district: "", province: "", postalCode: "", phone: "", note: "" };
const companiesFixture = () => [{ ...C, id: "co1", name: "บริษัท ไทยแล็บ จำกัด" }];
const customersFixture = () => [
  { id: "c1", companyId: "co1", companyName: "บริษัท ไทยแล็บ จำกัด", name: "คุณสมชาย ใจดี", department: "QC", phone: "", email: "", note: "", createdAt: "2025-01-01T00:00:00.000Z", noteUpdatedAt: null },
];
// The list as the API sends it (newest first) is NOT ก→ฮ: the picker sorts.
const salespeopleFixture = () => [
  { id: "sp1", name: "คุณวิชัย", phone: "", email: "", note: "", signatureUrl: null },
  { id: "sp2", name: "คุณสมศรี", phone: "0812345678", email: "somsri@example.com", note: "", signatureUrl: SIG_SOMSRI },
  { id: "sp3", name: "คุณมานะ", phone: "", email: "", note: "", signatureUrl: SIG_MANA },
];

type Handler = (url: string, init?: RequestInit) => unknown;
let lists: { customers: unknown[]; companies: unknown[]; salespeople: unknown[] };
/** What the server has stored as the default approver. */
let approver: string | null;
let override: Handler | null = null;
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const APPROVER_URL = "/api/salespeople/default-approver";
let fetchMock: ReturnType<typeof installFetch>;
function installFetch() {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const custom = override?.(url, init);
    if (custom !== undefined) return custom;
    const method = init?.method ?? "GET";
    if (url === APPROVER_URL) {
      if (method === "PUT") {
        const { salespersonId } = JSON.parse(String(init!.body));
        approver = salespersonId || null;
        return json({ salespersonId: approver });
      }
      return json({ salespersonId: approver });
    }
    if (method === "GET") {
      if (url === "/api/customers") return json(lists.customers);
      if (url === "/api/companies") return json(lists.companies);
      if (url === "/api/salespeople") return json(lists.salespeople);
      if (url.endsWith("/links")) return json({});
      return json([]);
    }
    if (method === "POST") return json({ id: "new-1" });
    if (method === "DELETE") {
      // What the real routes do: the salesperson goes, and so does a default that named them.
      const id = decodeURIComponent(url.split("/")[3]);
      lists.salespeople = lists.salespeople.filter((s) => (s as { id: string }).id !== id);
      if (approver === id) approver = null;
    }
    return json({ success: true });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
const callsOf = (method: string, url?: string | RegExp) =>
  fetchMock.mock.calls.filter(
    ([u, i]) =>
      ((i as RequestInit | undefined)?.method ?? "GET") === method &&
      (url === undefined || (typeof url === "string" ? String(u) === url : url.test(String(u))))
  );
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));

const tab = (name: RegExp) => screen.getByRole("tab", { name });
const rowOf = (name: string) => screen.getByRole("row", { name: `ดูข้อมูล ${name}` });
const picker = () => screen.getByTestId("default-approver");
const trigger = () => screen.getByLabelText("ผู้อนุมัติใบเสนอราคา (ค่าเริ่มต้น)");
const SIGNATURE_LABEL = "รูปลายเซ็น (ใช้พิมพ์บนใบเสนอราคา)";
const HINT = "ไฟล์ JPG, PNG หรือ WebP — แนะนำ PNG พื้นโปร่งใส หรือเซ็นบนกระดาษขาวแล้วถ่ายรูป";
const signatureGroup = () => screen.getByRole("group", { name: SIGNATURE_LABEL });
const fileInput = () => screen.getByTestId("signature-file-input") as HTMLInputElement;
const submitButton = () => document.querySelector<HTMLButtonElement>('button[type="submit"][form="salesperson-form"]')!;
const pngFile = (name = "sig.png", type = "image/png") => new File([new Uint8Array([1, 2, 3, 4])], name, { type });
const pick = (file: File) => fireEvent.change(fileInput(), { target: { files: [file] } });

async function openSalespeopleTab() {
  render(<Customers />);
  await screen.findByText("คุณสมชาย ใจดี");
  fireEvent.click(tab(/^พนักงานขาย/));
  await screen.findByRole("row", { name: "ดูข้อมูล คุณสมศรี" });
}
async function openAddForm() {
  await openSalespeopleTab();
  fireEvent.click(screen.getByRole("button", { name: /เพิ่มพนักงานขาย/ }));
  return screen.getByRole("dialog", { name: "เพิ่มพนักงานขายใหม่" });
}
async function openEditForm(name: string) {
  await openSalespeopleTab();
  fireEvent.click(within(rowOf(name)).getByRole("button", { name: `แก้ไข ${name}` }));
  return screen.getByRole("dialog", { name: "แก้ไขข้อมูลพนักงานขาย" });
}
/** Opens the picker's list and answers the panel it is drawn in. */
function openList() {
  fireEvent.click(trigger());
  return document.querySelector<HTMLElement>("[data-dropdown-panel]")!;
}
const optionIn = (panel: HTMLElement, name: RegExp) => within(panel).getByRole("button", { name });

beforeEach(() => {
  lists = { customers: customersFixture(), companies: companiesFixture(), salespeople: salespeopleFixture() };
  approver = "sp2";
  override = null;
  fetchMock = installFetch();
  vi.mocked(uploadFormData).mockReset().mockResolvedValue(json({ url: SIG_NEW }) as unknown as Response);
  window.history.replaceState({}, "", "/customers");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("the salesperson form — a signature picture", () => {
  it("without one: a dashed box with อัปโหลดรูปลายเซ็น and the hint, after อีเมล and before หมายเหตุ", async () => {
    const dialog = await openAddForm();
    const group = signatureGroup();
    expect(within(group).getByRole("button", { name: "อัปโหลดรูปลายเซ็น" })).toBeInTheDocument();
    expect(within(group).getByText(HINT)).toBeInTheDocument();
    expect(within(group).queryByRole("img")).not.toBeInTheDocument();
    expect(within(group).queryByRole("button", { name: "เปลี่ยนรูป" })).not.toBeInTheDocument();
    expect(within(group).queryByRole("button", { name: "ลบรูป" })).not.toBeInTheDocument();

    const email = within(dialog).getByLabelText("อีเมล");
    const note = within(dialog).getByLabelText("หมายเหตุ");
    expect(email.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a hidden file input — JPEG, PNG, WebP, GIF — that the button opens; the buttons never submit the form", async () => {
    await openAddForm();
    const input = fileInput();
    expect(input).toHaveAttribute("type", "file");
    expect(input).toHaveAttribute("accept", "image/jpeg,image/png,image/webp,image/gif");
    expect(input).toHaveClass("hidden");
    const opened = vi.spyOn(input, "click");
    fireEvent.click(within(signatureGroup()).getByRole("button", { name: "อัปโหลดรูปลายเซ็น" }));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(within(signatureGroup()).getByRole("button", { name: "อัปโหลดรูปลายเซ็น" })).toHaveAttribute("type", "button");
    expect(callsOf("POST")).toHaveLength(0);
  });

  it("picking a PNG uploads it with file and purpose=signature, then shows it — with เปลี่ยนรูป and ลบรูป", async () => {
    await openAddForm();
    const file = pngFile();
    pick(file);
    const img = await within(signatureGroup()).findByRole("img");
    expect(img).toHaveAttribute("src", SIG_NEW);
    expect(img).toHaveAttribute("alt", "รูปลายเซ็น"); // the name is still empty

    expect(uploadFormData).toHaveBeenCalledTimes(1);
    const sent = vi.mocked(uploadFormData).mock.calls[0][0] as FormData;
    expect((sent.get("file") as File).name).toBe("sig.png");
    expect((sent.get("file") as File).type).toBe("image/png");
    expect(sent.get("purpose")).toBe("signature");
    expect(sent.get("isDocument")).toBeNull();

    const group = signatureGroup();
    expect(within(group).getByRole("button", { name: "เปลี่ยนรูป" })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "ลบรูป" })).toBeInTheDocument();
    expect(within(group).queryByRole("button", { name: "อัปโหลดรูปลายเซ็น" })).not.toBeInTheDocument();
    // Nothing is sent to /api/upload by hand: uploadFormData is the only way.
    expect(callsOf("POST", "/api/upload")).toHaveLength(0);
  });

  it("the picture's alt names the person once the name is typed", async () => {
    await openAddForm();
    fireEvent.change(screen.getByLabelText(/ชื่อ-นามสกุล/), { target: { value: "คุณใหม่" } });
    pick(pngFile());
    expect(await within(signatureGroup()).findByRole("img")).toHaveAttribute("alt", "ลายเซ็นของ คุณใหม่");
  });

  it("the same file can be picked again: the input is emptied after each pick", async () => {
    await openAddForm();
    const file = pngFile();
    pick(file);
    await within(signatureGroup()).findByRole("img");
    expect(fileInput().value).toBe("");
  });

  it.each([
    ["image/gif", "sig.gif"],
    ["image/jpeg", "sig.jpg"],
    ["image/webp", "sig.webp"],
  ])("a %s is accepted", async (type, name) => {
    await openAddForm();
    pick(pngFile(name, type));
    expect(await within(signatureGroup()).findByRole("img")).toHaveAttribute("src", SIG_NEW);
    expect(uploadFormData).toHaveBeenCalledTimes(1);
  });

  it("a PDF is refused before anything is uploaded, in the route's own words", async () => {
    await openAddForm();
    pick(pngFile("scan.pdf", "application/pdf"));
    const alert = await within(signatureGroup()).findByRole("alert");
    expect(alert).toHaveTextContent("ไม่รองรับไฟล์รูปประเภทนี้ (รองรับ JPEG, PNG, WebP, GIF)");
    expect(uploadFormData).not.toHaveBeenCalled();
    expect(within(signatureGroup()).queryByRole("img")).not.toBeInTheDocument();
    expect(within(signatureGroup()).getByRole("button", { name: "อัปโหลดรูปลายเซ็น" })).toBeInTheDocument();
  });

  it("the refusal goes away with the next picture that works", async () => {
    await openAddForm();
    pick(pngFile("scan.pdf", "application/pdf"));
    await within(signatureGroup()).findByRole("alert");
    pick(pngFile());
    await within(signatureGroup()).findByRole("img");
    expect(within(signatureGroup()).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("while it uploads: กำลังอัปโหลด… is shown, the form cannot be saved or closed, and the save is ignored", async () => {
    const upload = deferred<unknown>();
    vi.mocked(uploadFormData).mockReturnValue(upload.promise as Promise<Response>);
    const dialog = await openAddForm();
    fireEvent.change(screen.getByLabelText(/ชื่อ-นามสกุล/), { target: { value: "คุณใหม่" } });

    pick(pngFile());
    expect(await within(signatureGroup()).findByText("กำลังอัปโหลด…")).toBeInTheDocument();
    expect(within(signatureGroup()).queryByRole("button", { name: "อัปโหลดรูปลายเซ็น" })).not.toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "ยกเลิก" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "ปิด" })).toBeDisabled();

    // Enter in a field submits the form: the handler itself says no.
    fireEvent.submit(document.getElementById("salesperson-form")!);
    expect(callsOf("POST")).toHaveLength(0);
    // And a backdrop click or Esc does not close it.
    fireEvent.click(screen.getByTestId("salesperson-form-backdrop"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "เพิ่มพนักงานขายใหม่" })).toBeInTheDocument();
    expect(screen.queryByText("ยังไม่ได้บันทึก")).not.toBeInTheDocument();

    await act(async () => upload.resolve(json({ url: SIG_NEW })));
    expect(within(signatureGroup()).queryByText("กำลังอัปโหลด…")).not.toBeInTheDocument();
    expect(submitButton()).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "ยกเลิก" })).toBeEnabled();
  });

  it("saving sends signatureUrl with the rest of the form", async () => {
    await openAddForm();
    fireEvent.change(screen.getByLabelText(/ชื่อ-นามสกุล/), { target: { value: "คุณใหม่" } });
    pick(pngFile());
    await within(signatureGroup()).findByRole("img");
    fireEvent.click(submitButton());
    await screen.findByText(/บันทึกข้อมูลพนักงานขายสำเร็จ/);
    expect(bodyOf(callsOf("POST", "/api/salespeople")[0])).toEqual({
      name: "คุณใหม่",
      phone: "",
      email: "",
      note: "",
      signatureUrl: SIG_NEW,
    });
  });

  it("a new salesperson with no picture sends an empty signatureUrl", async () => {
    await openAddForm();
    fireEvent.change(screen.getByLabelText(/ชื่อ-นามสกุล/), { target: { value: "คุณใหม่" } });
    fireEvent.click(submitButton());
    await screen.findByText(/บันทึกข้อมูลพนักงานขายสำเร็จ/);
    expect(bodyOf(callsOf("POST", "/api/salespeople")[0]).signatureUrl).toBe("");
  });

  it("a failed upload says so with the server's words, and keeps the old picture and an unchanged form", async () => {
    const dialog = await openEditForm("คุณสมศรี");
    vi.mocked(uploadFormData).mockResolvedValue(json({ error: "อัปโหลดไป Cloudinary ไม่สำเร็จ: Invalid Signature" }, 502) as unknown as Response);
    pick(pngFile());
    const alert = await within(signatureGroup()).findByRole("alert");
    expect(alert).toHaveTextContent("อัปโหลดรูปลายเซ็นไม่สำเร็จ: อัปโหลดไป Cloudinary ไม่สำเร็จ: Invalid Signature");
    expect(within(signatureGroup()).getByRole("img")).toHaveAttribute("src", SIG_SOMSRI);
    expect(within(signatureGroup()).queryByText("กำลังอัปโหลด…")).not.toBeInTheDocument();
    expect(within(signatureGroup()).getByRole("button", { name: "เปลี่ยนรูป" })).toBeEnabled();
    // Nothing changed: ยกเลิก closes without asking.
    fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("dialog", { name: "แก้ไขข้อมูลพนักงานขาย" })).not.toBeInTheDocument();
  });

  it("an expired session reads as เซสชันหมดอายุ, not the English code the route answers with", async () => {
    await openEditForm("คุณสมศรี");
    vi.mocked(uploadFormData).mockResolvedValue(json({ error: "Unauthorized" }, 401) as unknown as Response);
    pick(pngFile());
    const alert = await within(signatureGroup()).findByRole("alert");
    expect(alert).toHaveTextContent(`อัปโหลดรูปลายเซ็นไม่สำเร็จ: ${SESSION_EXPIRED_MESSAGE}`);
    expect(alert).not.toHaveTextContent("Unauthorized");
  });

  it("a failure with no reason from the server, a network failure, and an address that is not a signature all say just that it failed", async () => {
    await openEditForm("คุณสมศรี");
    const failed = "อัปโหลดรูปลายเซ็นไม่สำเร็จ";
    const alertText = async () => (await within(signatureGroup()).findByRole("alert")).textContent;

    vi.mocked(uploadFormData).mockResolvedValue(json({}, 500) as unknown as Response);
    pick(pngFile());
    expect(await alertText()).toBe(failed);

    vi.mocked(uploadFormData).mockRejectedValue(new TypeError("Failed to fetch"));
    pick(pngFile());
    await waitFor(() => expect(within(signatureGroup()).getByRole("alert")).toHaveTextContent(failed));
    expect(await alertText()).toBe(failed);

    // Answered 200, but with an address the server would refuse at save time.
    vi.mocked(uploadFormData).mockResolvedValue(json({ url: "https://example.com/a.png" }) as unknown as Response);
    pick(pngFile());
    await waitFor(() => expect(within(signatureGroup()).getByRole("alert").textContent).toMatch(/^อัปโหลดรูปลายเซ็นไม่สำเร็จ/));
    expect(within(signatureGroup()).getByRole("img")).toHaveAttribute("src", SIG_SOMSRI);
  });
});

describe("the salesperson form — changing and removing the picture", () => {
  it("opening one that has a picture shows it, named for them, on a white box", async () => {
    await openEditForm("คุณสมศรี");
    const img = within(signatureGroup()).getByRole("img");
    expect(img).toHaveAttribute("src", SIG_SOMSRI);
    expect(img).toHaveAttribute("alt", "ลายเซ็นของ คุณสมศรี");
    expect(img.parentElement).toHaveClass("bg-white");
    expect(within(signatureGroup()).getByRole("button", { name: "เปลี่ยนรูป" })).toBeInTheDocument();
    expect(within(signatureGroup()).getByRole("button", { name: "ลบรูป" })).toBeInTheDocument();
    // Opening it is not an edit.
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("saving without touching the picture sends it as it was", async () => {
    await openEditForm("คุณสมศรี");
    fireEvent.change(screen.getByLabelText("เบอร์โทรศัพท์"), { target: { value: "0899999999" } });
    fireEvent.click(submitButton());
    await screen.findByText(/บันทึกข้อมูลพนักงานขายสำเร็จ/);
    expect(bodyOf(callsOf("PUT", "/api/salespeople/sp2")[0]).signatureUrl).toBe(SIG_SOMSRI);
  });

  it("เปลี่ยนรูป opens the picker; the new picture replaces the old one and saving sends it", async () => {
    await openEditForm("คุณสมศรี");
    const opened = vi.spyOn(fileInput(), "click");
    fireEvent.click(within(signatureGroup()).getByRole("button", { name: "เปลี่ยนรูป" }));
    expect(opened).toHaveBeenCalledTimes(1);

    pick(pngFile());
    await waitFor(() => expect(within(signatureGroup()).getByRole("img")).toHaveAttribute("src", SIG_NEW));
    fireEvent.click(submitButton());
    await screen.findByText(/บันทึกข้อมูลพนักงานขายสำเร็จ/);
    expect(bodyOf(callsOf("PUT", "/api/salespeople/sp2")[0]).signatureUrl).toBe(SIG_NEW);
    // The old file is not deleted from Cloudinary.
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith("/api/upload"))).toBe(false);
  });

  it("ลบรูป clears the picture and the form becomes dirty; saving sends signatureUrl \"\"; nothing is deleted from Cloudinary", async () => {
    await openEditForm("คุณสมศรี");
    fireEvent.click(within(signatureGroup()).getByRole("button", { name: "ลบรูป" }));
    expect(within(signatureGroup()).queryByRole("img")).not.toBeInTheDocument();
    expect(within(signatureGroup()).getByRole("button", { name: "อัปโหลดรูปลายเซ็น" })).toBeInTheDocument();
    expect(within(signatureGroup()).getByText(HINT)).toBeInTheDocument();

    // Dirty: leaving asks first.
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(screen.getByText("ยังไม่ได้บันทึก")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "กลับไปแก้ต่อ" }));

    fireEvent.click(submitButton());
    await screen.findByText(/บันทึกข้อมูลพนักงานขายสำเร็จ/);
    expect(bodyOf(callsOf("PUT", "/api/salespeople/sp2")[0]).signatureUrl).toBe("");
    // Never a delete: deleting is allowed on the live site only, and the
    // unused-picture scan cleans up later with its emailed code.
    expect(callsOf("DELETE")).toHaveLength(0);
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith("/api/upload"))).toBe(false);
  });

});

describe("the default approver picker", () => {
  it("is on the salespeople tab only, between the heading row and the search box, and asks for the default when shown", async () => {
    render(<Customers />);
    await screen.findByText("คุณสมชาย ใจดี");
    expect(screen.queryByTestId("default-approver")).not.toBeInTheDocument();
    expect(callsOf("GET", APPROVER_URL)).toHaveLength(0);

    fireEvent.click(tab(/^พนักงานขาย/));
    await screen.findByRole("row", { name: "ดูข้อมูล คุณสมศรี" });
    expect(callsOf("GET", APPROVER_URL)).toHaveLength(1);
    const heading = screen.getByRole("heading", { name: /พนักงานขายทั้งหมด/ });
    const search = screen.getByLabelText("ค้นหาพนักงานขาย");
    expect(heading.compareDocumentPosition(picker()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(picker().compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(picker()).toHaveClass("bg-white");
  });

  it("has a real label, the stored default picked, and the hint", async () => {
    await openSalespeopleTab();
    const label = within(picker()).getByText("ผู้อนุมัติใบเสนอราคา (ค่าเริ่มต้น)");
    expect(label.tagName).toBe("LABEL");
    expect(label).toHaveAttribute("for", trigger().id);
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
    expect(
      within(picker()).getByText('ใบเสนอราคาใบใหม่จะเลือกคนนี้ไว้ในช่อง "ผู้อนุมัติ" ให้ก่อน เปลี่ยนได้ในแต่ละใบ')
    ).toBeInTheDocument();
  });

  it("lists ไม่ตั้ง first, then everyone ก→ฮ, each saying whether they have a picture", async () => {
    await openSalespeopleTab();
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
    const panel = openList();
    const rows = within(panel).getAllByRole("button").map((b) => b.textContent);
    expect(rows).toEqual([
      "ไม่ตั้ง",
      "คุณมานะมีรูปลายเซ็น",
      "คุณวิชัยยังไม่มีรูปลายเซ็น — จะเว้นเส้นให้เซ็นมือ",
      "คุณสมศรีมีรูปลายเซ็น",
    ]);
  });

  it("with no default stored it shows ไม่ตั้ง", async () => {
    approver = null;
    await openSalespeopleTab();
    await waitFor(() => expect(trigger()).toHaveTextContent("ไม่ตั้ง"));
  });

  it("while it loads it does not claim ไม่ตั้ง, and the dropdown waits", async () => {
    const load = deferred<unknown>();
    override = (url, init) => (url === APPROVER_URL && (init?.method ?? "GET") === "GET" ? load.promise : undefined);
    await openSalespeopleTab();
    expect(trigger()).toBeDisabled();
    expect(trigger()).not.toHaveTextContent("ไม่ตั้ง");
    await act(async () => load.resolve(json({ salespersonId: "sp1" })));
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณวิชัย"));
    expect(trigger()).toBeEnabled();
  });

  it("picking someone PUTs { salespersonId } at once, toasts, and moves the pill", async () => {
    await openSalespeopleTab();
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
    fireEvent.click(optionIn(openList(), /^คุณวิชัย/));

    await screen.findByText(/ตั้ง คุณวิชัย เป็นผู้อนุมัติค่าเริ่มต้นแล้ว/);
    expect(callsOf("PUT", APPROVER_URL)).toHaveLength(1);
    expect(bodyOf(callsOf("PUT", APPROVER_URL)[0])).toEqual({ salespersonId: "sp1" });
    expect(approver).toBe("sp1");
    expect(trigger()).toHaveTextContent("คุณวิชัย");
    expect(within(rowOf("คุณวิชัย")).getByText("ผู้อนุมัติค่าเริ่มต้น")).toBeInTheDocument();
    expect(within(rowOf("คุณสมศรี")).queryByText("ผู้อนุมัติค่าเริ่มต้น")).not.toBeInTheDocument();
    // One at a time: exactly one pill on the page.
    expect(screen.getAllByText("ผู้อนุมัติค่าเริ่มต้น")).toHaveLength(1);
  });

  it("ไม่ตั้ง PUTs null, says so, and takes the pill away", async () => {
    await openSalespeopleTab();
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
    fireEvent.click(optionIn(openList(), /^ไม่ตั้ง/));

    await screen.findByText(/ยกเลิกผู้อนุมัติค่าเริ่มต้นแล้ว/);
    expect(bodyOf(callsOf("PUT", APPROVER_URL)[0])).toEqual({ salespersonId: null });
    expect(approver).toBeNull();
    expect(trigger()).toHaveTextContent("ไม่ตั้ง");
    expect(screen.queryByText("ผู้อนุมัติค่าเริ่มต้น")).not.toBeInTheDocument();
  });

  it("picking the one already chosen sends nothing", async () => {
    await openSalespeopleTab();
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
    fireEvent.click(optionIn(openList(), /^คุณสมศรี/));
    expect(callsOf("PUT", APPROVER_URL)).toHaveLength(0);
  });

  it("while saving, the dropdown sits in a disabled fieldset", async () => {
    const saved = deferred<unknown>();
    override = (url, init) => (url === APPROVER_URL && init?.method === "PUT" ? saved.promise : undefined);
    await openSalespeopleTab();
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
    expect(trigger().closest("fieldset")).not.toHaveAttribute("disabled");

    fireEvent.click(optionIn(openList(), /^คุณวิชัย/));
    await waitFor(() => expect(trigger().closest("fieldset")).toHaveAttribute("disabled"));
    expect(trigger()).toBeDisabled();

    await act(async () => saved.resolve(json({ salespersonId: "sp1" })));
    await waitFor(() => expect(trigger().closest("fieldset")).not.toHaveAttribute("disabled"));
    expect(trigger()).toBeEnabled();
  });

  it("a failed PUT toasts the server's words and the dropdown goes back to the old value", async () => {
    override = (url, init) => (url === APPROVER_URL && init?.method === "PUT" ? json({ error: "ไม่พบพนักงานขายคนนี้" }, 400) : undefined);
    await openSalespeopleTab();
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
    fireEvent.click(optionIn(openList(), /^คุณวิชัย/));

    await screen.findByText(/ไม่พบพนักงานขายคนนี้/);
    expect(trigger()).toHaveTextContent("คุณสมศรี");
    expect(within(rowOf("คุณสมศรี")).getByText("ผู้อนุมัติค่าเริ่มต้น")).toBeInTheDocument();
    expect(within(rowOf("คุณวิชัย")).queryByText("ผู้อนุมัติค่าเริ่มต้น")).not.toBeInTheDocument();
    expect(trigger()).toBeEnabled();
    expect(screen.queryByText(/ตั้ง คุณวิชัย เป็นผู้อนุมัติค่าเริ่มต้นแล้ว/)).not.toBeInTheDocument();
  });

  it("a failure with no reason, a network failure and an expired session each say something useful", async () => {
    await openSalespeopleTab();
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));

    override = (url, init) => (url === APPROVER_URL && init?.method === "PUT" ? json({}, 500) : undefined);
    fireEvent.click(optionIn(openList(), /^คุณวิชัย/));
    await screen.findByText(/บันทึกผู้อนุมัติไม่สำเร็จ/);
    await waitFor(() => expect(trigger()).toBeEnabled());
    expect(trigger()).toHaveTextContent("คุณสมศรี");

    override = (url, init) => {
      if (url === APPROVER_URL && init?.method === "PUT") throw new TypeError("Failed to fetch");
      return undefined;
    };
    fireEvent.click(optionIn(openList(), /^คุณมานะ/));
    await waitFor(() => expect(callsOf("PUT", APPROVER_URL)).toHaveLength(2));
    await waitFor(() => expect(trigger()).toBeEnabled());
    expect(trigger()).toHaveTextContent("คุณสมศรี");

    override = (url, init) => (url === APPROVER_URL && init?.method === "PUT" ? json({ error: "Unauthorized" }, 401) : undefined);
    fireEvent.click(optionIn(openList(), /^คุณมานะ/));
    await screen.findByText(new RegExp(SESSION_EXPIRED_MESSAGE));
    expect(trigger()).toHaveTextContent("คุณสมศรี");
  });

  it("a default that is not on the list is kept, named as unknown — once the list has LOADED and lacks it", async () => {
    approver = "sp-ghost";
    await openSalespeopleTab(); // waits for the list's rows: the list is loaded
    expect(screen.getByRole("row", { name: "ดูข้อมูล คุณสมศรี" })).toBeInTheDocument();
    await waitFor(() => expect(trigger()).toHaveTextContent("(ไม่พบในรายชื่อพนักงานขาย)"));
    expect(trigger()).toBeEnabled();
  });

  // A deep link to ?tab=salespeople opens this tab before the page's list has
  // answered, and the picker's own GET can come first: a REAL default must not
  // be shown as "unknown" meanwhile.
  describe("while the salespeople list has not loaded", () => {
    /** Opens the tab at once, the list's own request held back until `release`. */
    async function openWithListHeldBack() {
      const list = deferred<unknown>();
      override = (url, init) => (url === "/api/salespeople" && (init?.method ?? "GET") === "GET" ? list.promise : undefined);
      render(<Customers />);
      fireEvent.click(tab(/^พนักงานขาย/));
      // The picker's answer is in: approver is "sp2", who is not on a list that is still empty.
      await waitFor(() => expect(callsOf("GET", APPROVER_URL)).toHaveLength(1));
      await act(async () => {
        await Promise.resolve();
      });
      return { release: () => act(async () => list.resolve(json(lists.salespeople))) };
    }

    it("the default has loaded but the list has not: no \"ไม่พบ\", the dropdown is off and says กำลังโหลด…", async () => {
      const { release } = await openWithListHeldBack();
      expect(within(picker()).queryByText(/ไม่พบในรายชื่อพนักงานขาย/)).not.toBeInTheDocument();
      expect(trigger()).toBeDisabled();
      expect(trigger().closest("fieldset")).toHaveAttribute("disabled");
      expect(trigger()).toHaveTextContent("กำลังโหลด…");
      expect(trigger()).not.toHaveTextContent("ไม่ตั้ง");
      expect(within(picker()).queryByText("โหลดค่าผู้อนุมัติไม่สำเร็จ")).not.toBeInTheDocument();

      await release();
      await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
      expect(trigger()).toBeEnabled();
      expect(trigger().closest("fieldset")).not.toHaveAttribute("disabled");
      expect(within(picker()).queryByText(/ไม่พบในรายชื่อพนักงานขาย/)).not.toBeInTheDocument();
    });

    it("a default that is really gone is named as unknown only after the list has loaded without it", async () => {
      approver = "sp-ghost";
      const { release } = await openWithListHeldBack();
      expect(trigger()).not.toHaveTextContent("ไม่พบในรายชื่อพนักงานขาย");
      expect(trigger()).toBeDisabled();

      await release();
      await waitFor(() => expect(trigger()).toHaveTextContent("(ไม่พบในรายชื่อพนักงานขาย)"));
      expect(trigger()).toBeEnabled();
    });

    it("the list failed: the dropdown stays off with its placeholder, and claims neither ไม่ตั้ง nor ไม่พบ", async () => {
      override = (url, init) => (url === "/api/salespeople" && (init?.method ?? "GET") === "GET" ? json({ error: "x" }, 500) : undefined);
      approver = null; // even with no default stored, an unloaded list must not look like "ไม่ตั้ง" is chosen
      render(<Customers />);
      await screen.findByText("คุณสมชาย ใจดี"); // the other lists load; salespeople is an error
      fireEvent.click(tab(/^พนักงานขาย/));
      await waitFor(() => expect(callsOf("GET", APPROVER_URL)).toHaveLength(1));
      expect((await screen.findAllByText(/โหลดรายชื่อพนักงานขายไม่สำเร็จ/)).length).toBeGreaterThan(0); // the list says so on its tab

      expect(trigger()).toBeDisabled();
      expect(trigger().closest("fieldset")).toHaveAttribute("disabled");
      expect(trigger()).toHaveTextContent("—");
      expect(trigger()).not.toHaveTextContent("ไม่ตั้ง");
      expect(trigger()).not.toHaveTextContent("กำลังโหลด…");
      expect(within(picker()).queryByText(/ไม่พบในรายชื่อพนักงานขาย/)).not.toBeInTheDocument();
    });

    it("a reload of a list that has loaded (every save does one) never turns the dropdown off", async () => {
      await openSalespeopleTab();
      await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
      const reload = deferred<unknown>();
      override = (url, init) => (url === "/api/salespeople" && (init?.method ?? "GET") === "GET" ? reload.promise : undefined);
      // Saving a salesperson reloads the lists; the first load's rows stay on screen and the dropdown stays on.
      fireEvent.click(within(rowOf("คุณสมศรี")).getByRole("button", { name: "แก้ไข คุณสมศรี" }));
      fireEvent.change(screen.getByLabelText(/ชื่อ-นามสกุล/), { target: { value: "คุณสมศรี ใหม่" } });
      fireEvent.click(submitButton());
      await waitFor(() => expect(callsOf("PUT", /\/api\/salespeople\/sp2$/)).toHaveLength(1));
      expect(trigger()).toBeEnabled();
      expect(trigger()).toHaveTextContent("คุณสมศรี");
      await act(async () => reload.resolve(json(lists.salespeople)));
    });
  });

  it("a load that fails says so with ลองใหม่, and the dropdown is off until it works", async () => {
    let attempt = 0;
    override = (url, init) => {
      if (url !== APPROVER_URL || (init?.method ?? "GET") !== "GET") return undefined;
      attempt += 1;
      return attempt === 1 ? json({ error: "x" }, 500) : undefined;
    };
    await openSalespeopleTab();
    const message = await within(picker()).findByText("โหลดค่าผู้อนุมัติไม่สำเร็จ");
    expect(message).toBeInTheDocument();
    expect(trigger()).toBeDisabled();
    expect(trigger().closest("fieldset")).toHaveAttribute("disabled");

    fireEvent.click(within(picker()).getByRole("button", { name: "ลองใหม่" }));
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
    expect(within(picker()).queryByText("โหลดค่าผู้อนุมัติไม่สำเร็จ")).not.toBeInTheDocument();
    expect(trigger()).toBeEnabled();
    expect(callsOf("GET", APPROVER_URL)).toHaveLength(2);
  });

  it("a load that cannot reach the server is the same failure", async () => {
    override = (url, init) => {
      if (url === APPROVER_URL && (init?.method ?? "GET") === "GET") throw new TypeError("Failed to fetch");
      return undefined;
    };
    await openSalespeopleTab();
    expect(await within(picker()).findByText("โหลดค่าผู้อนุมัติไม่สำเร็จ")).toBeInTheDocument();
    expect(within(picker()).getByRole("button", { name: "ลองใหม่" })).toBeInTheDocument();
  });
});

describe("the list and the salesperson's window", () => {
  it("the list shows ผู้อนุมัติค่าเริ่มต้น on the default and มีรูปลายเซ็น on everyone with a picture — and nothing on the rest", async () => {
    await openSalespeopleTab();
    await waitFor(() => expect(within(rowOf("คุณสมศรี")).getByText("ผู้อนุมัติค่าเริ่มต้น")).toBeInTheDocument());
    const somsri = rowOf("คุณสมศรี");
    expect(within(somsri).getByText("ผู้อนุมัติค่าเริ่มต้น")).toBeInTheDocument();
    expect(within(somsri).getByText("มีรูปลายเซ็น")).toBeInTheDocument();
    const mana = rowOf("คุณมานะ");
    expect(within(mana).queryByText("ผู้อนุมัติค่าเริ่มต้น")).not.toBeInTheDocument();
    expect(within(mana).getByText("มีรูปลายเซ็น")).toBeInTheDocument();
    const wichai = rowOf("คุณวิชัย");
    expect(within(wichai).queryByText("ผู้อนุมัติค่าเริ่มต้น")).not.toBeInTheDocument();
    expect(within(wichai).queryByText("มีรูปลายเซ็น")).not.toBeInTheDocument();
    // The pills sit under the name, in the name's own cell — no column of their
    // own. (Five columns since /customers step 4: ชื่อ, บริษัทที่ดูแล, เบอร์โทร, อีเมล, จัดการ.)
    expect(screen.getAllByRole("columnheader")).toHaveLength(5);
    expect(within(somsri).getByText("คุณสมศรี").closest("td")).toContainElement(within(somsri).getByText("ผู้อนุมัติค่าเริ่มต้น"));
  });

  it("the window of someone with a picture shows it on white, and the default pill when they are the default", async () => {
    await openSalespeopleTab();
    await waitFor(() => expect(within(rowOf("คุณสมศรี")).getByText("ผู้อนุมัติค่าเริ่มต้น")).toBeInTheDocument());
    fireEvent.click(rowOf("คุณสมศรี"));
    const dialog = screen.getByRole("dialog", { name: "คุณสมศรี" });
    expect(within(dialog).getByText("ลายเซ็น")).toBeInTheDocument();
    const img = within(dialog).getByRole("img");
    expect(img).toHaveAttribute("src", SIG_SOMSRI);
    expect(img).toHaveAttribute("alt", "ลายเซ็นของ คุณสมศรี");
    expect(img.parentElement).toHaveClass("bg-white");
    expect(within(dialog).getByText("ผู้อนุมัติค่าเริ่มต้น")).toBeInTheDocument();
    expect(within(dialog).queryByText("ยังไม่มีรูปลายเซ็น")).not.toBeInTheDocument();
  });

  it("someone with a picture who is not the default: the picture, no pill", async () => {
    await openSalespeopleTab();
    await waitFor(() => expect(within(rowOf("คุณสมศรี")).getByText("ผู้อนุมัติค่าเริ่มต้น")).toBeInTheDocument());
    fireEvent.click(rowOf("คุณมานะ"));
    const dialog = screen.getByRole("dialog", { name: "คุณมานะ" });
    expect(within(dialog).getByRole("img")).toHaveAttribute("src", SIG_MANA);
    expect(within(dialog).queryByText("ผู้อนุมัติค่าเริ่มต้น")).not.toBeInTheDocument();
  });

  it("someone without one: ยังไม่มีรูปลายเซ็น, no picture", async () => {
    await openSalespeopleTab();
    fireEvent.click(rowOf("คุณวิชัย"));
    const dialog = screen.getByRole("dialog", { name: "คุณวิชัย" });
    expect(within(dialog).getByText("ลายเซ็น")).toBeInTheDocument();
    expect(within(dialog).getByText("ยังไม่มีรูปลายเซ็น")).toBeInTheDocument();
    expect(within(dialog).queryByRole("img")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("ผู้อนุมัติค่าเริ่มต้น")).not.toBeInTheDocument();
  });

  it("deleting the default salesperson removes the pill, and the picker says ไม่ตั้ง without asking again", async () => {
    await openSalespeopleTab();
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
    expect(callsOf("GET", APPROVER_URL)).toHaveLength(1);

    fireEvent.click(within(rowOf("คุณสมศรี")).getByRole("button", { name: "ลบ คุณสมศรี" }));
    const confirm = await within(screen.getByRole("alertdialog")).findByRole("button", { name: "ลบข้อมูล" });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await screen.findByText(/ลบพนักงานขายสำเร็จ/);

    expect(callsOf("DELETE", "/api/salespeople/sp2")).toHaveLength(1);
    expect(screen.queryByText("ผู้อนุมัติค่าเริ่มต้น")).not.toBeInTheDocument();
    expect(screen.queryByRole("row", { name: "ดูข้อมูล คุณสมศรี" })).not.toBeInTheDocument();
    expect(trigger()).toHaveTextContent("ไม่ตั้ง");
    expect(callsOf("GET", APPROVER_URL)).toHaveLength(1);
  });

  it("deleting somebody else leaves the default where it is", async () => {
    await openSalespeopleTab();
    await waitFor(() => expect(trigger()).toHaveTextContent("คุณสมศรี"));
    fireEvent.click(within(rowOf("คุณวิชัย")).getByRole("button", { name: "ลบ คุณวิชัย" }));
    const confirm = await within(screen.getByRole("alertdialog")).findByRole("button", { name: "ลบข้อมูล" });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await screen.findByText(/ลบพนักงานขายสำเร็จ/);

    expect(within(rowOf("คุณสมศรี")).getByText("ผู้อนุมัติค่าเริ่มต้น")).toBeInTheDocument();
    expect(trigger()).toHaveTextContent("คุณสมศรี");
  });
});
