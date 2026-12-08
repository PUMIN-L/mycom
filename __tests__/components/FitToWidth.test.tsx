/**
 * FitToWidth fits an A4 sheet to its column. By default it only SHRINKS (the
 * quotation: a wide screen gets the sheet at its own size). The billing note
 * (owner, 2026-12-08: "ในเว็ปให้ขยายใบวางบิลให้ตัวใหญ่ขึ้นเพื่ออ่านง่ายๆหน่อย")
 * also lets it GROW to the column, up to `maxScale` — on screen only: the
 * paper's print stylesheet takes every scale off again.
 */
import { render, cleanup, act } from "@testing-library/react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import FitToWidth from "@/app/quotation/FitToWidth";

const sizes = { sheetW: 800, sheetH: 1000, columnW: 400 };
class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  constructor(private cb: ResizeObserverCallback) {
    MockResizeObserver.instances.push(this);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  fire() {
    this.cb([], this as unknown as ResizeObserver);
  }
}
const spies: { mockRestore: () => void }[] = [];
beforeEach(() => {
  MockResizeObserver.instances = [];
  sizes.sheetW = 800;
  sizes.sheetH = 1000;
  sizes.columnW = 400;
  spies.push(
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.id === "sheet" ? sizes.sheetW : 0;
    }),
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.id === "sheet" ? sizes.sheetH : 0;
    }),
    vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (this: Element) {
      return this.getAttribute("data-fit") === "probe" ? sizes.columnW : 0;
    }),
  );
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
});
afterEach(() => {
  cleanup();
  spies.splice(0).forEach((s) => s.mockRestore());
  vi.unstubAllGlobals();
});

const inner = () => document.querySelector<HTMLElement>('[data-fit="inner"]')!;
const outer = () => document.querySelector<HTMLElement>('[data-fit="outer"]')!;
const fit = (maxScale?: number) =>
  render(
    <FitToWidth maxScale={maxScale}>
      <div id="sheet">sheet</div>
    </FitToWidth>,
  );

describe("FitToWidth — the default: shrink only", () => {
  it("a narrow column shrinks the sheet; a wide one leaves it at its own size (nothing written)", () => {
    sizes.columnW = 400;
    fit();
    expect(inner().style.transform).toBe("scale(0.5)");
    expect(outer().style.width).toBe("400px");
    expect(outer().style.height).toBe("500px");
    sizes.columnW = 1200;
    act(() => MockResizeObserver.instances.forEach((i) => i.fire()));
    expect(inner().style.transform).toBe("");
    expect(outer().style.width).toBe("");
    expect(outer().style.height).toBe("");
  });
});

describe("FitToWidth — maxScale: it may also grow, up to that", () => {
  it("a column wider than the sheet grows it to the column", () => {
    sizes.columnW = 1000;
    fit(1.5);
    expect(inner().style.transform).toBe("scale(1.25)");
    expect(inner().style.transformOrigin).toBe("top left");
    expect(inner().style.width).toBe("800px");
    expect(outer().style.width).toBe("1000px");
    expect(outer().style.height).toBe("1250px");
  });

  it("never past maxScale, however wide the column", () => {
    sizes.columnW = 3000;
    fit(1.5);
    expect(inner().style.transform).toBe("scale(1.5)");
    expect(outer().style.width).toBe("1200px");
    expect(outer().style.height).toBe("1500px");
  });

  it("still shrinks on a narrow column (a phone)", () => {
    sizes.columnW = 400;
    fit(1.5);
    expect(inner().style.transform).toBe("scale(0.5)");
  });

  it("a column exactly the sheet's width writes nothing; and a column that narrows again takes the growth back", () => {
    sizes.columnW = 800;
    fit(1.5);
    expect(inner().style.transform).toBe("");
    sizes.columnW = 960;
    act(() => MockResizeObserver.instances.forEach((i) => i.fire()));
    expect(inner().style.transform).toBe("scale(1.2)");
    sizes.columnW = 800;
    act(() => MockResizeObserver.instances.forEach((i) => i.fire()));
    expect(inner().style.transform).toBe("");
    expect(outer().style.width).toBe("");
  });
});
