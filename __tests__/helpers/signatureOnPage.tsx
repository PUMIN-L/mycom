/**
 * What each accounting document's PAGE does with the signature picker (the owner, 2026-12-16): right above the print button, under the
 * customer's tax id notice, naming the line by the paper's role — not on a cancelled document — and a save shows on the paper on screen at
 * once (the picture on OUR sign line, the date on OUR วันที่ line) without fetching the document again.
 *
 * Each page's test file calls `describeSignatureOnPage` once, saying how to open ITS page and how its answer holds the document; the checks
 * are the same for all five pages.
 */
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";

export const PAGE_SIG = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/somchai.png";
const PEOPLE = [
  { id: "s1", name: "สมชาย ใจดี", signatureUrl: PAGE_SIG },
  { id: "s2", name: "ไม่มีรูป", signatureUrl: null },
];
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

export interface SignaturePageOptions {
  /** For the test names. */
  name: string;
  /** The paper's `idPrefix`. */
  prefix: string;
  /** The words of OUR line, as the picker names it. */
  role: string;
  /** The document's own date, as the page's answer holds it. */
  issueDate: string;
  /** What the paper writes for it (dd/mm/yyyy). */
  issueDateText: string;
  /** The path the page loads the document from, and what answers it. */
  docPath: string;
  /** Where the picker saves — always the documents route; given only when the page loads its document from another (a billing note's own route). Default: `${docPath}/signature`. */
  patchPath?: string;
  /** The page's answer with these fields merged into the DOCUMENT (the page's own fixture does the rest). */
  answer: (change: Record<string, unknown>) => unknown;
  /** The fields that make the document cancelled. */
  voided: Record<string, unknown>;
  /** Install the page's fetch override (the file's own `override`). */
  use: (fn: (path: string, init?: RequestInit) => unknown) => void;
  /** The file's own fetch-call lookup. */
  calls: (path: string, method?: string) => unknown[][];
  /** Render the page and wait until its print button is there. */
  open: () => Promise<void>;
  /** A fresh render of the page (a second one in a test). Optional. */
  printButtonName?: string;
}

export function describeSignatureOnPage(o: SignaturePageOptions) {
  const patchPath = o.patchPath ?? `${o.docPath}/signature`;
  const printName = o.printButtonName ?? "พิมพ์ / บันทึก PDF";
  let server: Record<string, unknown>;
  let refuse: string | null;
  const serve = (change: Record<string, unknown> = {}) => {
    server = { signerId: null, signerName: null, signatureUrl: null, signDate: null, ...change };
    o.use((path, init) => {
      if (path === o.docPath && !init?.method) return json(o.answer(server));
      if (path === patchPath && init?.method === "PATCH") {
        if (refuse) return json({ error: refuse }, 409);
        const body = JSON.parse(String(init.body)) as { signerId: string | null; signDate: string | null };
        const who = PEOPLE.find((p) => p.id === body.signerId);
        server = { ...server, signerId: body.signerId, signerName: who?.name ?? null, signatureUrl: who?.signatureUrl ?? null, signDate: body.signDate };
        return json({ id: "x", ...server });
      }
      if (path === "/api/salespeople") return json(PEOPLE);
      return undefined;
    });
  };
  const picker = () => screen.getByTestId("paper-signature-picker");
  const printButton = () => screen.getByRole("button", { name: printName });
  const pickerReady = async () => {
    await waitFor(() => expect(picker()).toHaveAttribute("data-list", "ready"));
  };
  /** OUR two boxes on the original's foot: [sign box, date box]. */
  const ours = () => {
    const foot = document.querySelector(`[data-testid="${o.prefix}-copy-original"] [data-testid="${o.prefix}-signatures"]`) as HTMLElement;
    return [...foot.querySelectorAll<HTMLElement>(".bn-sig-box")].slice(2);
  };
  const choose = (id: string, label: string) => {
    fireEvent.click(document.getElementById(id)!);
    fireEvent.click(within(document.querySelector("[data-dropdown-panel]") as HTMLElement).getByText(label));
  };

  describe(`${o.name} — our side's signature picture and date`, () => {
    beforeEach(() => {
      refuse = null;
      serve();
    });

    it("the picker is right above the print button, in the same panel — named after the line of this paper", async () => {
      await o.open();
      expect(picker().nextElementSibling).toBe(printButton());
      expect(picker().parentElement).toBe(printButton().parentElement);
      expect(within(picker()).getByText(`ลายเซ็นช่อง “${o.role}”`)).toBeInTheDocument();
      expect(within(picker()).getByLabelText("ใส่วันที่")).not.toBeChecked();
    });

    it("a document with neither starts with neither: no picture and no date on the paper", async () => {
      await o.open();
      await pickerReady();
      expect(ours().map((b) => b.className)).toEqual(["bn-sig-box", "bn-sig-box"]);
      expect(document.querySelector("img[data-bn-signature]")).toBeNull();
    });

    it("a cancelled document has no picker (the server would refuse) — its print button stays", async () => {
      serve(o.voided);
      await o.open();
      expect(screen.queryByTestId("paper-signature-picker")).toBeNull();
      expect(printButton()).toBeInTheDocument();
    });

    it("what is saved on the document is shown: the signer's name on the dropdown, the date ticked — and printed on the paper from the first draw", async () => {
      serve({ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: PAGE_SIG, signDate: "2026-12-20" });
      await o.open();
      await pickerReady();
      expect(document.getElementById("paper-signer")).toHaveTextContent("สมชาย ใจดี");
      expect(document.getElementById("paper-sign-date-on")).toBeChecked();
      expect(document.getElementById("paper-sign-date")).toHaveValue("2026-12-20");
      const [sign, date] = ours();
      expect(sign.querySelector("img[data-bn-signature]")).not.toBeNull();
      expect(date.querySelector(".bn-sig-when")!.textContent).toBe("20/12/2026");
    });

    it("picking a person saves it at once — and the paper on screen shows the picture, without fetching the document again", async () => {
      await o.open();
      await pickerReady();
      const loads = o.calls(o.docPath).length;
      choose("paper-signer", "สมชาย ใจดี");
      await waitFor(() => expect(ours()[0].querySelector("img[data-bn-signature]")).not.toBeNull());
      expect(o.calls(patchPath, "PATCH")).toHaveLength(1);
      expect(JSON.parse(String((o.calls(patchPath, "PATCH")[0][1] as RequestInit).body))).toEqual({ signerId: "s1", signDate: null });
      expect(ours()[0].className).toBe("bn-sig-box bn-sig-signed");
      // On both copies of the one paper, and nothing else changed on the page.
      expect(document.querySelectorAll("img[data-bn-signature]")).toHaveLength(2);
      expect(o.calls(o.docPath)).toHaveLength(loads);
      expect(document.getElementById("paper-signer")).toHaveTextContent("สมชาย ใจดี");
    });

    it("ticking ใส่วันที่ starts at the document's own date, which the paper shows as dd/mm/yyyy; unticking takes it off the paper", async () => {
      await o.open();
      await pickerReady();
      fireEvent.click(document.getElementById("paper-sign-date-on")!);
      await waitFor(() => expect(ours()[1].querySelector(".bn-sig-when")).not.toBeNull());
      expect(JSON.parse(String((o.calls(patchPath, "PATCH")[0][1] as RequestInit).body))).toEqual({ signerId: null, signDate: o.issueDate });
      expect(ours()[1].querySelector(".bn-sig-when")!.textContent).toBe(o.issueDateText);
      expect(document.getElementById("paper-sign-date")).toHaveValue(o.issueDate);
      fireEvent.click(document.getElementById("paper-sign-date-on")!);
      await waitFor(() => expect(ours()[1].querySelector(".bn-sig-when")).toBeNull());
      expect(JSON.parse(String((o.calls(patchPath, "PATCH")[1][1] as RequestInit).body))).toEqual({ signerId: null, signDate: null });
    });

    it("a change of date is on the paper at once too, and keeps the signer", async () => {
      serve({ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: PAGE_SIG, signDate: o.issueDate });
      await o.open();
      await pickerReady();
      // A date is saved when its calendar closes — typed, then Tab (never while it is still being typed).
      const dateField = document.getElementById("paper-sign-date")!;
      fireEvent.focus(dateField);
      fireEvent.change(dateField, { target: { value: "2027-02-03" } });
      fireEvent.keyDown(dateField, { key: "Tab" });
      await waitFor(() => expect(ours()[1].querySelector(".bn-sig-when")!.textContent).toBe("03/02/2027"));
      expect(JSON.parse(String((o.calls(patchPath, "PATCH")[0][1] as RequestInit).body))).toEqual({ signerId: "s1", signDate: "2027-02-03" });
      expect(ours()[0].querySelector("img[data-bn-signature]")).not.toBeNull();
    });

    it("a refusal says why, and the paper stays as it was", async () => {
      refuse = "เอกสารนี้ยกเลิกแล้ว";
      await o.open();
      await pickerReady();
      choose("paper-signer", "สมชาย ใจดี");
      expect(await within(picker()).findByRole("alert")).toHaveTextContent("เอกสารนี้ยกเลิกแล้ว");
      expect(document.querySelector("img[data-bn-signature]")).toBeNull();
      expect(document.getElementById("paper-signer")).toHaveTextContent("ไม่ใส่ลายเซ็น (เซ็นมือ)");
    });

    it("the paper never prints a name — the picker's words are not on it", async () => {
      serve({ signerId: "s1", signerName: "สมชาย ใจดี", signatureUrl: PAGE_SIG, signDate: o.issueDate });
      await o.open();
      await pickerReady();
      const paper = screen.getByTestId(`${o.prefix}-paper`);
      expect(paper.textContent).not.toContain("สมชาย");
      expect(paper.textContent).not.toContain("ลายเซ็นช่อง");
    });
  });
}
