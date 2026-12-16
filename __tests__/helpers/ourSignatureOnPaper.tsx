/**
 * What the five accounting papers (invoice, billing note, receipt, credit note, debit note) do with OUR side's signature picture and date
 * (the owner, 2026-12-16): the document's `signatureUrl` and `signDate` fill OUR block of the foot — the picture on OUR sign line, the date
 * on OUR วันที่ line — and the customer's block never gets either. A picture only when it is a signature address of ours (the document is
 * data and the paper goes to a customer), a date only when it is a real day. Nothing given: the paper is what it always was.
 *
 * Each paper's test file calls `describeOurSignature` once with how to draw ITS paper from those two fields — the same checks for all five.
 */
import type { ReactElement } from "react";
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";
import { cloudinaryResized } from "@/app/lib/cloudinaryUrl";

export const OUR_SIGNATURE = "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/seller1.png";

/** The two fields a paper's `doc` may carry (older answers lack them; a document with none has null). */
export interface OurSignatureFields {
  signatureUrl?: string | null;
  signDate?: string | null;
}

export function describeOurSignature(opts: {
  /** The paper's name, for the test names. */
  paper: string;
  /** Its `idPrefix`: "invoice", "billing", "receipt", "credit", "debit". */
  prefix: string;
  /** The words printed under OUR sign line, as the owner knows them (pinned here as a literal). */
  role: string;
  /** The paper's exported constant for them — what the page names the line by in its picker. */
  roleConstant: string;
  /** The paper with those fields on its document. */
  draw: (fields: OurSignatureFields) => ReactElement;
}) {
  const { prefix, role, roleConstant, draw } = opts;
  const foot = (copy: "original" | "duplicate") =>
    document.querySelector(`[data-testid="${prefix}-copy-${copy}"] [data-testid="${prefix}-signatures"]`) as HTMLElement;
  /** [the customer's sign box, the customer's date box, ours, ours] of a copy. */
  const boxes = (copy: "original" | "duplicate") => [...foot(copy).querySelectorAll<HTMLElement>(".bn-sig-box")];
  const markup = (fields: OurSignatureFields) => {
    cleanup();
    return render(draw(fields)).container.innerHTML.replace(/<style>[\s\S]*?<\/style>/g, "");
  };

  describe(`${opts.paper} — our side's signature picture and date`, () => {
    afterEach(cleanup);

    it(`the role under our line is the exported constant: "${role}"`, () => {
      expect(roleConstant).toBe(role);
      render(draw({}));
      expect(boxes("original")[2].querySelector("p")!.textContent).toBe(role);
    });

    it("a signature address and a real day: OUR block has the picture and the day as dd/mm/yyyy — on the original and the copy — and the customer's has neither", () => {
      render(draw({ signatureUrl: OUR_SIGNATURE, signDate: "2026-12-16" }));
      for (const copy of ["original", "duplicate"] as const) {
        const [customerSign, customerDate, oursSign, oursDate] = boxes(copy);
        const img = oursSign.querySelector<HTMLImageElement>("img[data-bn-signature]")!;
        expect(img, copy).not.toBeNull();
        expect(img.getAttribute("src")).toBe(cloudinaryResized(OUR_SIGNATURE, 480));
        expect(oursDate.querySelector(".bn-sig-when")!.textContent).toBe("16/12/2026");
        // Under the lines: still the role and วันที่.
        expect(oursSign.querySelector("p")!.textContent).toBe(role);
        expect(oursDate.querySelector("p")!.textContent).toBe("วันที่");
        expect(customerSign.querySelector("img")).toBeNull();
        expect(customerDate.querySelector(".bn-sig-when")).toBeNull();
        expect(customerSign.className).toBe("bn-sig-box");
        expect(customerDate.className).toBe("bn-sig-box");
      }
    });

    it("the day is written as the paper's own วันที่ row writes it (dd/mm/yyyy, Christian year) — the same day as that row's format", () => {
      render(draw({ signDate: "2027-01-05" }));
      expect(boxes("original")[3].querySelector(".bn-sig-when")!.textContent).toBe("05/01/2027");
    });

    it("a picture alone, or a date alone: each stands by itself", () => {
      render(draw({ signatureUrl: OUR_SIGNATURE }));
      let [, , oursSign, oursDate] = boxes("original");
      expect(oursSign.querySelector("img[data-bn-signature]")).not.toBeNull();
      expect(oursDate.querySelector(".bn-sig-when")).toBeNull();
      cleanup();
      render(draw({ signDate: "2026-12-16" }));
      [, , oursSign, oursDate] = boxes("original");
      expect(oursSign.querySelector("img")).toBeNull();
      expect(oursDate.querySelector(".bn-sig-when")!.textContent).toBe("16/12/2026");
    });

    it("an address that is not one of our signature pictures prints no picture — another host, another folder, another shape, a script, a data URL", () => {
      for (const bad of [
        "https://example.com/sig.png",
        "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/products/a.png",
        "http://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/seller1.png",
        "https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/signatures/seller1.svg",
        "javascript:alert(1)",
        "data:image/png;base64,AAAA",
        "   ",
        "",
      ]) {
        cleanup();
        render(draw({ signatureUrl: bad, signDate: "2026-12-16" }));
        expect(document.querySelector("img[data-bn-signature]"), bad).toBeNull();
        expect(boxes("original")[2].className, bad).toBe("bn-sig-box");
        // …and the date beside it is unaffected.
        expect(boxes("original")[3].querySelector(".bn-sig-when")!.textContent).toBe("16/12/2026");
      }
    });

    it("a date that is not a real day prints no date — a wrong month, a day that is not in the month, another shape, a timestamp, nothing", () => {
      for (const bad of ["2026-13-01", "2026-02-30", "16/12/2026", "2026-12-16T03:00:00.000Z", "2026-1-5", "ไม่ใช่วันที่", "", "  ", null, undefined]) {
        cleanup();
        render(draw({ signatureUrl: OUR_SIGNATURE, signDate: bad }));
        expect(document.querySelector(".bn-sig-when"), String(bad)).toBeNull();
        expect(boxes("original")[3].className, String(bad)).toBe("bn-sig-box");
        // …and the picture beside it is unaffected.
        expect(document.querySelector("img[data-bn-signature]"), String(bad)).not.toBeNull();
      }
    });

    it("neither (the fields absent, null or empty): the paper is exactly what it was — no new class, no attribute, no picture", () => {
      const plain = markup({});
      expect(markup({ signatureUrl: null, signDate: null })).toBe(plain);
      expect(markup({ signatureUrl: "", signDate: "" })).toBe(plain);
      expect(markup({ signatureUrl: "https://example.com/x.png", signDate: "nope" })).toBe(plain);
      for (const marker of ["bn-sig-signed", "bn-sig-over", "bn-sig-when", "data-bn-signature"]) expect(plain, marker).not.toContain(marker);
      expect(markup({ signatureUrl: OUR_SIGNATURE })).not.toBe(plain);
      expect(markup({ signDate: "2026-12-16" })).not.toBe(plain);
    });

    it("no name is printed: the paper holds no signer's name to print — only the picture and the day", () => {
      render(draw({ signatureUrl: OUR_SIGNATURE, signDate: "2026-12-16" }));
      const ours = boxes("original").slice(2);
      expect(ours.map((b) => b.textContent)).toEqual([role, "16/12/2026วันที่"]);
    });
  });
}
