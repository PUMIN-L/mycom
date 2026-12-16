/**
 * The picker on an accounting document's page, right above its print button (the owner, 2026-12-16): which salesperson's signature
 * PICTURE stands on OUR sign line, and — ticked — the date on OUR วันที่ line. Every change is saved at once (a date: when its calendar closes)
 * (PATCH /api/accounting/documents/{id}/signature, the whole wanted state), the controls are disabled while it is saved, and a refusal says why
 * and leaves the old state on screen. Only people with a picture can be picked — no name is ever printed.
 *
 * The pure helpers the papers and the pages share (`ourSignatureOf`, `signatureFieldsOf`) are guarded at the bottom.
 */
import { useState } from "react";
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import PaperSignaturePicker from "@/app/accounting/PaperSignaturePicker";
import { ourSignatureOf, signatureFieldsOf, type PaperSignatureFields } from "@/app/accounting/paperSignature";
import { bangkokDateString } from "@/app/lib/dateFormat";

const SIG1 = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/somchai.png";
const SIG2 = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/kanokwan.png";
const NONE = "ไม่ใส่ลายเซ็น (เซ็นมือ)";
const STORED_NOTE = "ลายเซ็นที่บันทึกไว้ — ไม่อยู่ในรายชื่อแล้ว";
const NOBODY = "ยังไม่มีพนักงานขายที่มีรูปลายเซ็น";
const PATH = "/api/accounting/documents/d1/signature";

/** In no particular order: two with a picture of ours, one without, one whose "picture" is not a signature address of ours. */
const PEOPLE = [
  { id: "s1", name: "สมชาย ใจดี", signatureUrl: SIG1 },
  { id: "s3", name: "ไม่มีรูป", signatureUrl: null },
  { id: "s2", name: "กนกวรรณ ขายเก่ง", signatureUrl: SIG2 },
  { id: "s4", name: "รูปปลอม", signatureUrl: "https://example.com/x.png" },
];

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let people: unknown;
let peopleFails: "http" | "network" | null;
let refuse: { status: number; error: string } | null;
let hold: Promise<void> | null;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (path: string, method = "GET") =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u), "http://localhost").pathname === path && ((i as RequestInit | undefined)?.method ?? "GET") === method);
const sent = () => calls(PATH, "PATCH").map(([, i]) => JSON.parse(String((i as RequestInit).body)));

beforeEach(() => {
  people = PEOPLE;
  peopleFails = null;
  refuse = null;
  hold = null;
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/salespeople") {
      if (peopleFails === "network") throw new TypeError("offline");
      if (peopleFails === "http") return json({ error: "พัง" }, 500);
      return json(people);
    }
    if (url.pathname === PATH && init?.method === "PATCH") {
      if (hold) await hold;
      if (refuse) return json({ error: refuse.error }, refuse.status);
      const body = JSON.parse(String(init.body)) as { signerId: string | null; signDate: string | null };
      const who = PEOPLE.find((p) => p.id === body.signerId);
      return json({ id: "d1", docNo: "INV1", signerId: body.signerId, signerName: who?.name ?? null, signatureUrl: who?.signatureUrl ?? null, signDate: body.signDate });
    }
    return json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Saved = Partial<PaperSignatureFields>;
const onSaved = vi.fn();
/** The picker as a page holds it: what was saved comes back in as the props. */
function Harness({ role = "ผู้อนุมัติ", issueDate = "2026-12-08", saved = {} }: { role?: string; issueDate?: string; saved?: Saved }) {
  const [now, setNow] = useState<Saved>(saved);
  return (
    <PaperSignaturePicker
      documentId="d1"
      role={role}
      issueDate={issueDate}
      signerId={now.signerId}
      signerName={now.signerName}
      signDate={now.signDate}
      onSaved={(fields) => {
        onSaved(fields);
        setNow(fields);
      }}
    />
  );
}
beforeEach(() => onSaved.mockReset());

const trigger = () => document.getElementById("paper-signer") as HTMLButtonElement;
const tick = () => document.getElementById("paper-sign-date-on") as HTMLInputElement;
const dateInput = () => document.getElementById("paper-sign-date") as HTMLInputElement | null;
const fieldset = () => document.querySelector('[data-testid="paper-signature-picker"] fieldset') as HTMLFieldSetElement;
const openList = () => {
  fireEvent.click(trigger());
  return document.querySelector("[data-dropdown-panel]") as HTMLElement;
};
/** The rows of the open list, each as [label, sub-line]. */
const rows = () => [...openList().querySelectorAll("button")].map((b) => [...b.querySelectorAll("span")].map((s) => s.textContent ?? ""));
const labels = () => rows().map((r) => r[0]);
const choose = (label: string) => {
  fireEvent.click(within(openList()).getByText(label));
};
/**
 * Type a date into the date field the way a person does: focus it (the calendar opens), then one character at a time — each prefix is a change event,
 * and some of them (2026-12-1 …) already parse as a real day. Returns the input.
 */
const typeDate = (text: string) => {
  const input = dateInput()!;
  fireEvent.focus(input);
  for (let i = 1; i <= text.length; i++) fireEvent.change(input, { target: { value: text.slice(0, i) } });
  return input;
};
/** Leave the field with Tab: the calendar closes. */
const leaveField = (input: HTMLElement) => fireEvent.keyDown(input, { key: "Tab" });
/** The calendar is open, with the day cells of the month the field shows. */
const calendarDay = (dd: string) => document.querySelector(`.react-datepicker__day--${dd}:not(.react-datepicker__day--outside-month)`) as HTMLElement | null;
/** The picker has asked for the salespeople and the answer has been taken in (it says so on its root: loading → ready, or failed). */
const ready = async () => {
  await waitFor(() => expect(calls("/api/salespeople").length).toBeGreaterThanOrEqual(1));
  await waitFor(() => expect(screen.getByTestId("paper-signature-picker")).toHaveAttribute("data-list", expect.stringMatching(/^(ready|failed)$/)));
};

describe("PaperSignaturePicker — what it shows", () => {
  it("is named after the line it fills — ลายเซ็นช่อง “{role}” — and the label points at the dropdown", async () => {
    render(<Harness role="ผู้รับเงิน" />);
    await ready();
    const label = screen.getByText("ลายเซ็นช่อง “ผู้รับเงิน”");
    expect(label.tagName).toBe("LABEL");
    expect(label).toHaveAttribute("for", "paper-signer");
    expect(trigger()).toBeInTheDocument();
    expect(screen.getByLabelText("ลายเซ็นช่อง “ผู้รับเงิน”")).toBe(trigger());
  });

  it("asks for the salespeople once, and lists ไม่ใส่ลายเซ็น (เซ็นมือ) first, then ONLY people with a picture of ours — ก to ฮ", async () => {
    render(<Harness />);
    await ready();
    expect(calls("/api/salespeople")).toHaveLength(1);
    expect(trigger()).toHaveTextContent(NONE);
    expect(labels()).toEqual([NONE, "กนกวรรณ ขายเก่ง", "สมชาย ใจดี"]);
    // None of the others — no picture, or a picture that is not a signature address of ours.
    expect(screen.queryByText("ไม่มีรูป")).toBeNull();
    expect(screen.queryByText("รูปปลอม")).toBeNull();
  });

  it("is a SearchableDropdown (never a native select): a short list has no search box, a long one (more than 6 rows) has", async () => {
    const { container } = render(<Harness />);
    await ready();
    expect(container.querySelector("select")).toBeNull();
    openList();
    expect(screen.queryByPlaceholderText("ค้นหา...")).toBeNull();
    fireEvent.click(trigger()); // closes it
    cleanup();
    people = Array.from({ length: 7 }, (_, i) => ({ id: `p${i}`, name: `พนักงาน ${i + 1}`, signatureUrl: SIG1 }));
    render(<Harness />);
    await ready();
    openList();
    expect(screen.getByPlaceholderText("ค้นหา...")).toBeInTheDocument();
  });

  it("the saved signer is on the list: shown by name, no extra row", async () => {
    render(<Harness saved={{ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: SIG1 }} />);
    await ready();
    expect(trigger()).toHaveTextContent("สมชาย ใจดี");
    expect(labels()).toEqual([NONE, "กนกวรรณ ขายเก่ง", "สมชาย ใจดี"]);
  });

  it("a saved signer who can no longer be picked (deleted, or the picture removed) stays as ONE row, by the name saved, with its own note — so it is not lost", async () => {
    render(<Harness saved={{ signerId: "gone", signerName: "คุณที่ลาออก", signatureUrl: SIG1 }} />);
    await ready();
    expect(trigger()).toHaveTextContent("คุณที่ลาออก");
    expect(rows()).toEqual([[NONE], ["คุณที่ลาออก", STORED_NOTE], ["กนกวรรณ ขายเก่ง"], ["สมชาย ใจดี"]]);
    // A signer with no name saved shows —.
    cleanup();
    render(<Harness saved={{ signerId: "gone", signerName: null }} />);
    await ready();
    expect(rows()[1]).toEqual(["—", STORED_NOTE]);
  });

  it("a saved signer whose picture was removed since (a person on the list, now without a picture) is the same stored row", async () => {
    render(<Harness saved={{ signerId: "s3", signerName: "ไม่มีรูป" }} />);
    await ready();
    expect(trigger()).toHaveTextContent("ไม่มีรูป");
    expect(rows()[1]).toEqual(["ไม่มีรูป", STORED_NOTE]);
  });

  it("nobody has a picture: a grey hint says where to add one, with a link to the salespeople tab — and the dropdown still offers ไม่ใส่ลายเซ็น", async () => {
    people = [{ id: "s3", name: "ไม่มีรูป", signatureUrl: null }];
    render(<Harness />);
    const hint = await screen.findByTestId("paper-signature-nobody");
    expect(hint).toHaveTextContent(`${NOBODY} — เพิ่มรูปได้ที่หน้า ลูกค้า › พนักงานขาย`);
    expect(hint.className).toContain("text-gray-500");
    expect(within(hint).getByRole("link", { name: "ลูกค้า › พนักงานขาย" })).toHaveAttribute("href", "/customers?tab=salespeople");
    expect(labels()).toEqual([NONE]);
  });

  it("an empty list says the same; a list with someone who has a picture does not; and nothing is said before the list has arrived", async () => {
    people = [];
    render(<Harness />);
    expect(screen.queryByTestId("paper-signature-nobody")).toBeNull(); // not yet — an empty list still on its way says nothing about anybody
    expect(await screen.findByTestId("paper-signature-nobody")).toBeInTheDocument();
    cleanup();
    people = PEOPLE;
    render(<Harness />);
    await ready();
    expect(screen.queryByTestId("paper-signature-nobody")).toBeNull();
  });

  it("the list cannot be loaded (an error answer, or the network): a small grey line says so, NOT 'nobody has a picture' — and the dropdown still works with what it has", async () => {
    for (const how of ["http", "network"] as const) {
      cleanup();
      peopleFails = how;
      render(<Harness saved={{ signerId: "gone", signerName: "คุณที่ลาออก" }} />);
      const line = await screen.findByTestId("paper-signature-load-failed");
      expect(line).toHaveTextContent("โหลดรายชื่อพนักงานขายไม่สำเร็จ");
      expect(line.className).toContain("text-gray-500");
      expect(screen.queryByTestId("paper-signature-nobody")).toBeNull();
      expect(trigger()).toHaveTextContent("คุณที่ลาออก");
      // The list was NOT obtained, so nothing is known about this person: their row is there by the name saved, WITHOUT the note that says they are gone.
      expect(rows()).toEqual([[NONE], ["คุณที่ลาออก"]]);
      expect(document.body.textContent).not.toContain(STORED_NOTE);
    }
  });

  it("a list that is not a list (garbage) counts as not loaded", async () => {
    people = { oops: true };
    render(<Harness />);
    expect(await screen.findByTestId("paper-signature-load-failed")).toBeInTheDocument();
  });

  it("one grey line explains what prints where — and that no name is printed", async () => {
    render(<Harness role="ผู้วางบิล" />);
    await ready();
    const note = screen.getByTestId("paper-signature-note");
    expect(note.className).toContain("text-gray-500");
    expect(note).toHaveTextContent("รูปลายเซ็นพิมพ์บนเส้น “ผู้วางบิล” · วันที่พิมพ์บนเส้น “วันที่” ข้างกัน — ไม่พิมพ์ชื่อ");
  });

  it("a document with no date: ใส่วันที่ is unticked and there is no date field; with a date: ticked, and the date shows", async () => {
    render(<Harness />);
    await ready();
    expect(tick()).not.toBeChecked();
    expect(screen.getByLabelText("ใส่วันที่")).toBe(tick());
    expect(dateInput()).toBeNull();
    cleanup();
    render(<Harness saved={{ signDate: "2026-12-20" }} />);
    await ready();
    expect(tick()).toBeChecked();
    expect(dateInput()).toHaveValue("2026-12-20");
  });
});

describe("PaperSignaturePicker — every change is saved at once, the whole state", () => {
  it("picking a person sends { signerId, signDate } — the date as it stands (none) — and hands the saved document's fields to onSaved", async () => {
    render(<Harness />);
    await ready();
    choose("สมชาย ใจดี");
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: "s1", signDate: null }]);
    const [url, init] = calls(PATH, "PATCH")[0] as [string, RequestInit];
    expect(url).toBe(PATH);
    expect(init.method).toBe("PATCH");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(onSaved).toHaveBeenCalledWith({ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: SIG1, signDate: null });
    // What was saved is what shows.
    expect(trigger()).toHaveTextContent("สมชาย ใจดี");
  });

  it("the document id is put in the address safely", async () => {
    render(<PaperSignaturePicker documentId="a/b c" role="ผู้อนุมัติ" issueDate="2026-12-08" onSaved={onSaved} />);
    await ready();
    choose("สมชาย ใจดี");
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u) === "/api/accounting/documents/a%2Fb%20c/signature")).toBe(true));
  });

  it("ไม่ใส่ลายเซ็น (เซ็นมือ) sends signerId null — and keeps the date as it stands", async () => {
    render(<Harness saved={{ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: SIG1, signDate: "2026-12-20" }} />);
    await ready();
    choose(NONE);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: null, signDate: "2026-12-20" }]);
    expect(onSaved).toHaveBeenCalledWith({ signerId: null, signerName: null, signatureUrl: null, signDate: "2026-12-20" });
    expect(trigger()).toHaveTextContent(NONE);
  });

  it("choosing 'none' when none is chosen sends nothing", async () => {
    render(<Harness />);
    await ready();
    choose(NONE);
    await Promise.resolve();
    expect(sent()).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("picking the person who is already there is sent anyway — the server takes their NEW picture if it changed, and does nothing when it did not", async () => {
    render(<Harness saved={{ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: SIG1 }} />);
    await ready();
    choose("สมชาย ใจดี");
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: "s1", signDate: null }]);
  });

  it("choosing the stored row (a signer who can no longer be picked) again changes nothing: nothing is sent", async () => {
    render(<Harness saved={{ signerId: "gone", signerName: "คุณที่ลาออก", signDate: "2026-12-20" }} />);
    await ready();
    choose("คุณที่ลาออก");
    await Promise.resolve();
    expect(sent()).toEqual([]);
    expect(trigger()).toHaveTextContent("คุณที่ลาออก");
    // …and the date alone can still be changed, the stored signer sent back as it is.
    leaveField(typeDate("2026-12-22"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: "gone", signDate: "2026-12-22" }]);
  });

  it("ticking ใส่วันที่ saves the DOCUMENT'S OWN date — the signer as it stands — and the date field appears with it", async () => {
    render(<Harness issueDate="2026-12-08" saved={{ signerId: "s2", signerName: "กนกวรรณ ขายเก่ง", signatureUrl: SIG2 }} />);
    await ready();
    fireEvent.click(tick());
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: "s2", signDate: "2026-12-08" }]);
    expect(tick()).toBeChecked();
    expect(dateInput()).toHaveValue("2026-12-08");
  });

  it("ticking with no signer picked still saves the date alone", async () => {
    render(<Harness issueDate="2026-11-30" />);
    await ready();
    fireEvent.click(tick());
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: null, signDate: "2026-11-30" }]);
  });

  it("a document date that is not a real day cannot be sent as the date: today's (Bangkok) day stands in", async () => {
    render(<Harness issueDate="" />);
    await ready();
    fireEvent.click(tick());
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: null, signDate: bangkokDateString(new Date()) }]);
  });

  it("another day, typed, saves it when the field is left — the signer as it stands", async () => {
    render(<Harness saved={{ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: SIG1, signDate: "2026-12-08" }} />);
    await ready();
    leaveField(typeDate("2026-12-25"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: "s1", signDate: "2026-12-25" }]);
    expect(dateInput()).toHaveValue("2026-12-25");
  });

  it("unticking saves signDate null — the signer as it stands — and the date field goes", async () => {
    render(<Harness saved={{ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: SIG1, signDate: "2026-12-08" }} />);
    await ready();
    fireEvent.click(tick());
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: "s1", signDate: null }]);
    expect(tick()).not.toBeChecked();
    expect(dateInput()).toBeNull();
  });

  it("a run of changes: each one carries everything the earlier ones saved", async () => {
    render(<Harness issueDate="2026-12-08" />);
    await ready();
    choose("กนกวรรณ ขายเก่ง");
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    fireEvent.click(tick());
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
    leaveField(typeDate("2026-12-31"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(3));
    choose("สมชาย ใจดี");
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(4));
    expect(sent()).toEqual([
      { signerId: "s2", signDate: null },
      { signerId: "s2", signDate: "2026-12-08" },
      { signerId: "s2", signDate: "2026-12-31" },
      { signerId: "s1", signDate: "2026-12-31" },
    ]);
  });

  it("an older answer with no signature fields (undefined props) is the same as none", async () => {
    render(<PaperSignaturePicker documentId="d1" role="ผู้อนุมัติ" issueDate="2026-12-08" onSaved={onSaved} />);
    await ready();
    expect(trigger()).toHaveTextContent(NONE);
    expect(tick()).not.toBeChecked();
  });
});

describe("PaperSignaturePicker — while it saves, and when it is refused", () => {
  it("the controls are in a <fieldset disabled> while a save is on its way — the dropdown, the tick and the date — and free again after", async () => {
    let release!: () => void;
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    render(<Harness saved={{ signDate: "2026-12-08" }} />);
    await ready();
    expect(fieldset().disabled).toBe(false);
    choose("สมชาย ใจดี");
    await waitFor(() => expect(fieldset().disabled).toBe(true));
    expect(trigger()).toBeDisabled();
    expect(tick()).toBeDisabled();
    expect(dateInput()).toBeDisabled();
    expect(onSaved).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(fieldset().disabled).toBe(false);
    expect(trigger()).toBeEnabled();
    expect(tick()).toBeEnabled();
  });

  it("a refusal: a red alert with the server's own words, the OLD state still shown, onSaved not called, the controls free again", async () => {
    refuse = { status: 409, error: "เอกสารนี้ยกเลิกแล้ว" };
    render(<Harness saved={{ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: SIG1, signDate: "2026-12-08" }} />);
    await ready();
    choose("กนกวรรณ ขายเก่ง");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("เอกสารนี้ยกเลิกแล้ว");
    expect(alert.className).toContain("text-red-600");
    expect(onSaved).not.toHaveBeenCalled();
    expect(trigger()).toHaveTextContent("สมชาย ใจดี");
    expect(tick()).toBeChecked();
    expect(dateInput()).toHaveValue("2026-12-08");
    expect(fieldset().disabled).toBe(false);
    // The tick fails the same way and leaves the tick where it was.
    fireEvent.click(tick());
    await waitFor(() => expect(sent()).toHaveLength(2));
    await waitFor(() => expect(fieldset().disabled).toBe(false));
    expect(tick()).toBeChecked();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("the next success clears the alert", async () => {
    refuse = { status: 400, error: "ไม่พบพนักงานขายคนนี้" };
    render(<Harness />);
    await ready();
    choose("สมชาย ใจดี");
    expect(await screen.findByRole("alert")).toHaveTextContent("ไม่พบพนักงานขายคนนี้");
    refuse = null;
    choose("สมชาย ใจดี");
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("an answer with no message says it in general words; a dropped network says to check the connection; an expired session says so", async () => {
    refuse = { status: 500, error: "" };
    render(<Harness />);
    await ready();
    choose("สมชาย ใจดี");
    expect(await screen.findByRole("alert")).toHaveTextContent("บันทึกลายเซ็นไม่สำเร็จ");
    // The network drops.
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError("offline");
    });
    refuse = null;
    choose("สมชาย ใจดี");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("บันทึกลายเซ็นไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่"));
    // 401.
    refuse = { status: 401, error: "Unauthorized" };
    choose("สมชาย ใจดี");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("เซสชันหมดอายุ"));
    expect(onSaved).not.toHaveBeenCalled();
  });
});

// The shared DatePicker (react-datepicker, "yyyy-MM-dd") calls its onChange on EVERY prefix that parses, so typing 2026-12-15 would have saved
// 2026-12-01 as soon as "2026-12-1" was there — one history line each, and the fieldset switched the input off under the typist's hands.
// So onChange only keeps a draft; the save is made when the calendar CLOSES (a click on a day closes it; typing: Tab, Enter, a click outside).
describe("PaperSignaturePicker — the date field saves when its calendar closes, never while a date is being typed", () => {
  const SAVED = { signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: SIG1, signDate: "2026-12-08" };

  it("typing a date a character at a time makes NO request — and the field stays editable — until it is left; then exactly ONE, with the whole date", async () => {
    render(<Harness saved={SAVED} />);
    await ready();
    const input = typeDate("2026-12-15");
    // "2026-12-1" (the 1st) already parsed as a real day on the way — nothing was sent for it, nor for any other prefix.
    await Promise.resolve();
    expect(sent()).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
    expect(fieldset().disabled).toBe(false);
    expect(input).toHaveValue("2026-12-15");
    leaveField(input);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: "s1", signDate: "2026-12-15" }]);
    expect(onSaved).toHaveBeenCalledWith({ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: SIG1, signDate: "2026-12-15" });
    expect(dateInput()).toHaveValue("2026-12-15");
  });

  it("Enter leaves the field too: one request, the whole date", async () => {
    render(<Harness saved={SAVED} />);
    await ready();
    const input = typeDate("2026-12-16");
    expect(sent()).toEqual([]);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: "s1", signDate: "2026-12-16" }]);
  });

  it("a click outside the open calendar leaves the field: one request, the whole date", async () => {
    render(<Harness saved={SAVED} />);
    await ready();
    typeDate("2026-12-17");
    expect(sent()).toEqual([]);
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: "s1", signDate: "2026-12-17" }]);
  });

  it("picking a day in the calendar saves it once — the click closes the calendar", async () => {
    render(<Harness saved={SAVED} />);
    await ready();
    fireEvent.focus(dateInput()!); // the calendar opens, on December 2026
    const day = calendarDay("025");
    expect(day).not.toBeNull();
    fireEvent.click(day!);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([{ signerId: "s1", signDate: "2026-12-25" }]);
    expect(dateInput()).toHaveValue("2026-12-25");
  });

  it("leaving with the same day saves nothing: not when nothing was typed, not when the same day was typed again, not when the saved day is clicked", async () => {
    render(<Harness saved={SAVED} />);
    await ready();
    const input = dateInput()!;
    fireEvent.focus(input);
    leaveField(input);
    leaveField(typeDate("2026-12-08"));
    fireEvent.focus(input);
    const same = calendarDay("008");
    if (same) fireEvent.click(same);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent()).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("an unparseable draft saves nothing, and the field is back on the saved day — also after the text was cleared", async () => {
    render(<Harness saved={SAVED} />);
    await ready();
    const input = typeDate("2026-13-45");
    leaveField(input);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent()).toEqual([]);
    await waitFor(() => expect(dateInput()).toHaveValue("2026-12-08"));
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "" } });
    leaveField(input);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent()).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
    await waitFor(() => expect(dateInput()).toHaveValue("2026-12-08"));
  });

  it("a refusal shows the server's words and the field goes back to the saved day (the draft is not kept)", async () => {
    refuse = { status: 409, error: "เอกสารนี้ยกเลิกแล้ว" };
    render(<Harness saved={SAVED} />);
    await ready();
    leaveField(typeDate("2026-12-15"));
    expect(await screen.findByRole("alert")).toHaveTextContent("เอกสารนี้ยกเลิกแล้ว");
    expect(sent()).toEqual([{ signerId: "s1", signDate: "2026-12-15" }]);
    expect(onSaved).not.toHaveBeenCalled();
    await waitFor(() => expect(dateInput()).toHaveValue("2026-12-08"));
  });

  it("a draft typed against one saved day is dropped when the saved day (or the document) changes — it is never saved on the new one", async () => {
    const { rerender } = render(<PaperSignaturePicker documentId="d1" role="ผู้อนุมัติ" issueDate="2026-12-08" signDate="2026-12-08" onSaved={onSaved} />);
    await ready();
    const input = typeDate("2026-12-15");
    rerender(<PaperSignaturePicker documentId="d2" role="ผู้อนุมัติ" issueDate="2026-12-08" signDate="2026-12-30" onSaved={onSaved} />);
    leaveField(input);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent()).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe("the helpers the papers and the pages share", () => {
  it("ourSignatureOf: the picture only when it is a signature address of ours, the date only when it is a real day, written dd/mm/yyyy — keys left out when there is nothing", () => {
    expect(ourSignatureOf({ signatureUrl: SIG1, signDate: "2026-12-16" })).toEqual({ imageUrl: SIG1, dateText: "16/12/2026" });
    expect(ourSignatureOf({ signatureUrl: SIG1 })).toEqual({ imageUrl: SIG1 });
    expect(ourSignatureOf({ signDate: "2027-01-05" })).toEqual({ dateText: "05/01/2027" });
    expect(Object.keys(ourSignatureOf({ signatureUrl: "https://example.com/x.png", signDate: "16/12/2026" }))).toEqual([]);
    expect(Object.keys(ourSignatureOf({ signatureUrl: null, signDate: null }))).toEqual([]);
    expect(Object.keys(ourSignatureOf({}))).toEqual([]);
    expect(ourSignatureOf({ signDate: "2026-02-30" })).toEqual({});
    // Not strings at all (a doc is data from the server).
    expect(ourSignatureOf({ signatureUrl: 5 as unknown as string, signDate: 20261216 as unknown as string })).toEqual({});
  });

  it("signatureFieldsOf: the four fields of a saved document, null for what is missing or not text", () => {
    expect(signatureFieldsOf({ id: "d1", signerId: "s1", signerName: "สมชาย", signatureUrl: SIG1, signDate: "2026-12-16", docNo: "X" })).toEqual({
      signerId: "s1",
      signerName: "สมชาย",
      signatureUrl: SIG1,
      signDate: "2026-12-16",
    });
    const none = { signerId: null, signerName: null, signatureUrl: null, signDate: null };
    expect(signatureFieldsOf({})).toEqual(none);
    expect(signatureFieldsOf(null)).toEqual(none);
    expect(signatureFieldsOf("nope")).toEqual(none);
    expect(signatureFieldsOf({ signerId: "", signerName: 5, signatureUrl: {}, signDate: false })).toEqual(none);
  });
});
