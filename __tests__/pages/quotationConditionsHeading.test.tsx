/**
 * The printed quotation's หมายเหตุ block appears only when a condition (or
 * the note) has something to print. The old sheet had a separate "เงื่อนไข"
 * heading that was unconditional, so a quotation whose conditions were all
 * removed (or left blank) went to the customer with a bare heading — as if
 * the terms had gone missing. On the quotation paper the conditions are bullets
 * under หมายเหตุ, and the whole block is left out when there is nothing to say.
 */
import { render, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/quotation",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));

import QuotationPage from "@/app/quotation/page";

const DOC_NO = "QT261017-1";

type Condition = { id: string; label: string; value: string };

/** Opens a saved quotation whose conditions are `conditions`. */
async function renderSaved(conditions: Condition[]) {
  const record = { id: "q1", docNo: DOC_NO, data: { docNo: DOC_NO, docDate: "2026-10-17", items: [], conditions } };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const body = String(input) === "/api/quotations/q1" ? record : [];
    return { ok: true, status: 200, json: async () => body };
  }));
  window.history.replaceState(null, "", "/quotation?id=q1&view=1");
  render(<QuotationPage />);
  await waitFor(() => expect(document.body.textContent).toContain(DOC_NO));
}

/** The paper's original (the hidden measuring copy and the duplicate would repeat every text). */
function original(): HTMLElement {
  const paper = document.querySelector<HTMLElement>('#quote-paper [data-testid="quotation-paper"]');
  if (!paper) throw new Error("no quotation paper rendered");
  return paper.querySelector<HTMLElement>('[data-testid="quotation-copy-original"]')!;
}

/** The หมายเหตุ block of the printed paper: its heading, or null when the block is left out. */
function noteHeading(): string | null {
  const note = original().querySelector(".bn-note");
  return note ? (note.querySelector("p")?.textContent?.trim() ?? "") : null;
}

/** The "• label: value" lines the paper prints for the conditions. */
function bullets(): string[] {
  const text = original().querySelector(".bn-note p.whitespace-pre-line")?.textContent ?? "";
  return text.split("\n").map((t) => t.trim()).filter((t) => t.startsWith("•"));
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("quotation printout — the conditions under หมายเหตุ", () => {
  it("leaves the whole block out when there are no conditions", async () => {
    await renderSaved([]);
    expect(noteHeading()).toBeNull();
    expect(original().textContent).not.toContain("เงื่อนไข");
  });

  it("leaves the whole block out when every condition is blank", async () => {
    await renderSaved([{ id: "c1", label: "", value: "" }, { id: "c2", label: "", value: "" }]);
    expect(noteHeading()).toBeNull();
    expect(bullets()).toEqual([]);
  });

  it("is shown with the conditions that have text, and only those", async () => {
    await renderSaved([
      { id: "c1", label: "เงื่อนไขชำระเงิน", value: "เครดิต 30 วัน" },
      { id: "c2", label: "", value: "" },
      { id: "c3", label: "", value: "ราคานี้ไม่รวมค่าติดตั้ง" },
    ]);
    expect(noteHeading()).toBe("หมายเหตุ");
    expect(bullets()).toEqual(["• เงื่อนไขชำระเงิน: เครดิต 30 วัน", "• ราคานี้ไม่รวมค่าติดตั้ง"]);
  });
});
