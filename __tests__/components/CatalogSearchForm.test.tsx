/**
 * The search box on the home page and on /products
 * (app/components/CatalogSearchForm.tsx). A plain GET form to /products?q=…, so
 * it works without JavaScript; next/form makes it a client-side navigation when
 * JavaScript is there. On /products it also searches by itself, half a second
 * after the last key, and at once on Enter or the button.
 */
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot, type Root } from "react-dom/client";
import type { ReactElement } from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import fs from "fs";
import path from "path";

let currentLang: "th" | "en" | "zh" = "th";
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: currentLang, setLang: vi.fn() }),
  useT: () => (o: Record<"th" | "en" | "zh", string> | undefined) => (o ? o[currentLang] || o.th : ""),
}));

import CatalogSearchForm from "@/app/components/CatalogSearchForm";
import { SEARCH_DELAY_MS } from "@/app/lib/catalogSearch";

afterEach(() => {
  cleanup();
  currentLang = "th";
});

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);
const form = (container: HTMLElement) => container.querySelector("form")!;

describe("CatalogSearchForm — works without JavaScript", () => {
  it("is a search form that goes to /products with the words as ?q=", () => {
    const { container } = render(<CatalogSearchForm />);
    const f = form(container);
    expect(f.getAttribute("action")).toBe("/products");
    expect(f.getAttribute("role")).toBe("search");
    // GET is a form's default: no method, so a native submit puts the input in the URL.
    expect((f.getAttribute("method") ?? "get").toLowerCase()).toBe("get");
    const input = screen.getByRole("searchbox");
    expect(input).toHaveAttribute("type", "search");
    expect(input).toHaveAttribute("name", "q");
    expect(f.contains(input)).toBe(true);
    const button = screen.getByRole("button", { name: "ค้นหา" });
    expect(button).toHaveAttribute("type", "submit");
    expect(f.contains(button)).toBe(true);
  });

  it("uses next/form and does not prefetch /products from every page it is on", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/CatalogSearchForm.tsx"), "utf8");
    expect(src).toMatch(/import Form from "next\/form"/);
    expect(src).toMatch(/action="\/products"/);
    expect(src).toMatch(/prefetch=\{false\}/);
  });
});

describe("CatalogSearchForm — the words", () => {
  it("has a real label, visually hidden, tied to the input", () => {
    render(<CatalogSearchForm />);
    const input = screen.getByRole("searchbox", { name: "ค้นหาสินค้า" });
    const label = screen.getByText("ค้นหาสินค้า", { selector: "label" });
    expect(label).toHaveAttribute("for", input.id);
    expect(input.id).not.toBe("");
    expect(classesOf(label)).toContain("sr-only");
  });

  it("has a placeholder and a button in the reader's language", () => {
    render(<CatalogSearchForm />);
    expect(screen.getByRole("searchbox")).toHaveAttribute("placeholder", "พิมพ์ชื่อเครื่อง รุ่น หรือแบรนด์");
    cleanup();

    currentLang = "en";
    render(<CatalogSearchForm />);
    expect(screen.getByRole("searchbox", { name: "Search products" })).toHaveAttribute("placeholder", "Machine, model or brand");
    expect(screen.getByRole("button", { name: "Search" })).toBeInTheDocument();
    cleanup();

    currentLang = "zh";
    render(<CatalogSearchForm />);
    expect(screen.getByRole("searchbox", { name: "搜索产品" })).toHaveAttribute("placeholder", "输入仪器名称、型号或品牌");
    expect(screen.getByRole("button", { name: "搜索" })).toBeInTheDocument();
  });

  it("shows the query it is given, and nothing when it is given none", () => {
    render(<CatalogSearchForm />);
    expect(screen.getByRole("searchbox")).toHaveValue("");
    cleanup();
    render(<CatalogSearchForm query="dls07" />);
    expect(screen.getByRole("searchbox")).toHaveValue("dls07");
  });

  it("two forms on a page get ids of their own", () => {
    render(
      <>
        <CatalogSearchForm />
        <CatalogSearchForm />
      </>
    );
    const [a, b] = screen.getAllByRole("searchbox");
    expect(a.id).not.toBe(b.id);
    expect(screen.getAllByText("ค้นหาสินค้า", { selector: "label" }).map((l) => l.getAttribute("for"))).toEqual([a.id, b.id]);
  });

  it("takes a className for where it sits, on the form itself", () => {
    const { container } = render(<CatalogSearchForm className="mt-8 w-full" />);
    expect(classesOf(form(container))).toEqual(expect.arrayContaining(["mt-8", "w-full"]));
  });
});

describe("CatalogSearchForm — the look and the touch targets", () => {
  it("the button says ค้นหา from 760px and is the magnifier under it, with a name either way", () => {
    render(<CatalogSearchForm />);
    const button = screen.getByRole("button", { name: "ค้นหา" });
    expect(button).toHaveAttribute("aria-label", "ค้นหา");
    const word = Array.from(button.querySelectorAll("span")).find((s) => s.textContent === "ค้นหา")!;
    expect(classesOf(word)).toEqual(expect.arrayContaining(["hidden", "min-[760px]:inline"]));
    const icon = button.querySelector("svg")!;
    expect(classesOf(icon)).toContain("min-[760px]:hidden");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    // a square 46px on a phone, a roomy pill from 760px
    expect(classesOf(button)).toEqual(expect.arrayContaining(["w-[46px]", "min-[760px]:w-auto"]));
  });

  it("the input is at least 16px (iOS zooms in on less) and every target at least 44px tall", () => {
    render(<CatalogSearchForm />);
    const input = screen.getByRole("searchbox");
    expect(classesOf(input)).toContain("text-base"); // 16px
    expect(classesOf(input).filter((c) => /^text-(xs|sm|\[1[0-5]px\])$/.test(c))).toEqual([]);
    expect(classesOf(input)).toContain("h-11"); // 44px
    expect(classesOf(screen.getByRole("button", { name: "ค้นหา" }))).toContain("h-11");
  });

  it("the whole box shows the orange focus ring, not just the input", () => {
    const { container } = render(<CatalogSearchForm />);
    expect(classesOf(form(container))).toEqual(
      expect.arrayContaining(["focus-within:outline-3", "focus-within:outline-[var(--brand-orange)]"])
    );
    expect(classesOf(screen.getByRole("searchbox"))).toContain("outline-none");
  });

  it("is round, on the tint ground, with an orange button and navy words on it", () => {
    const { container } = render(<CatalogSearchForm />);
    expect(classesOf(form(container))).toEqual(
      expect.arrayContaining(["rounded-full", "bg-[var(--brand-tint)]", "border-[var(--brand-line)]", "h-14"])
    );
    const button = screen.getByRole("button", { name: "ค้นหา" });
    expect(classesOf(button)).toEqual(
      expect.arrayContaining(["bg-[var(--brand-orange)]", "text-[var(--brand-navy)]", "hover:bg-[var(--brand-orange-hover)]", "rounded-full"])
    );
  });

  it("has the magnifier of the design at the left INSIDE the box, on every width", () => {
    const { container } = render(<CatalogSearchForm />);
    const f = form(container);
    const input = screen.getByRole("searchbox");
    const icon = Array.from(f.children).find((child) => child.tagName.toLowerCase() === "svg")!;
    expect(icon).toBeDefined();
    // a direct child of the form, before the input, with no breakpoint on it
    expect(icon.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon).toHaveAttribute("width", "22");
    expect(icon).toHaveAttribute("height", "22");
    expect(icon).toHaveAttribute("stroke-width", "2.2");
    expect(classesOf(icon)).toEqual(expect.arrayContaining(["shrink-0", "text-[var(--brand-text-soft)]", "mr-2.5"]));
    expect(classesOf(icon).filter((c) => /^(min-\[\d+px\]|sm|md|lg):/.test(c))).toEqual([]);
    expect(icon.querySelector("circle")).toHaveAttribute("cx", "11");
    expect(icon.querySelector("circle")).toHaveAttribute("cy", "11");
    expect(icon.querySelector("circle")).toHaveAttribute("r", "7");
    expect(icon.querySelector("path")).toHaveAttribute("d", "M20 20l-4-4");
  });

  it("the phone's button has the same drawing at 22px, written once", () => {
    render(<CatalogSearchForm />);
    const icon = screen.getByRole("button", { name: "ค้นหา" }).querySelector("svg")!;
    expect(icon).toHaveAttribute("width", "22");
    expect(icon).toHaveAttribute("height", "22");
    expect(icon).toHaveAttribute("stroke-width", "2.2");
    expect(icon.querySelector("circle")).toHaveAttribute("r", "7");
    expect(icon.querySelector("path")).toHaveAttribute("d", "M20 20l-4-4");
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/CatalogSearchForm.tsx"), "utf8");
    expect(src.match(/<circle/g)).toHaveLength(1);
    expect(src.match(/M20 20l-4-4/g)).toHaveLength(1);
  });

  it("the words are 17px from 760px (the input and the button), 16px on a phone", () => {
    render(<CatalogSearchForm />);
    for (const el of [screen.getByRole("searchbox"), screen.getByRole("button", { name: "ค้นหา" })]) {
      expect(classesOf(el)).toContain("min-[760px]:text-[17px]");
    }
    expect(classesOf(screen.getByRole("searchbox"))).toContain("text-base");
  });

  it("the input can shrink and takes all the room that is left, so the placeholder is not cut at 360px", () => {
    render(<CatalogSearchForm />);
    expect(classesOf(screen.getByRole("searchbox"))).toEqual(expect.arrayContaining(["min-w-0", "flex-1"]));
  });

  it("uses the colour variables, never the hex codes", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/CatalogSearchForm.tsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});

// While the page the search goes to is on its way (the home page), the button
// says so. It is not disabled: a second press must still work.
describe("CatalogSearchForm — busy (a page is on its way)", () => {
  it("not busy it is exactly as it was: ค้นหา, no aria-busy, the magnifier does not pulse", () => {
    const { rerender } = render(<CatalogSearchForm />);
    const button = screen.getByRole("button", { name: "ค้นหา" });
    expect(button).not.toHaveAttribute("aria-busy");
    expect(button.querySelector("svg")!.getAttribute("class")).not.toMatch(/animate-pulse/);
    expect(button).toHaveTextContent("ค้นหา");
    expect(button).not.toHaveTextContent("กำลังค้นหา");

    rerender(<CatalogSearchForm busy={false} />);
    expect(screen.getByRole("button", { name: "ค้นหา" })).not.toHaveAttribute("aria-busy");
  });

  it("busy the words and the aria-label say it is searching, and aria-busy is true", () => {
    render(<CatalogSearchForm busy />);
    const button = screen.getByRole("button", { name: "กำลังค้นหา…" });
    expect(button).toHaveAttribute("aria-label", "กำลังค้นหา…");
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent("กำลังค้นหา…");
    expect(screen.queryByRole("button", { name: "ค้นหา" })).toBeNull();
  });

  it("busy the phone's magnifier pulses (unless the person asked for less motion); the one inside the box does not", () => {
    const { container } = render(<CatalogSearchForm busy />);
    const button = screen.getByRole("button", { name: "กำลังค้นหา…" });
    expect(classesOf(button.querySelector("svg"))).toContain("motion-safe:animate-pulse");
    const inside = Array.from(form(container).children).find((child) => child.tagName.toLowerCase() === "svg")!;
    expect(classesOf(inside)).not.toContain("motion-safe:animate-pulse");
  });

  it("is said in each language", () => {
    currentLang = "en";
    render(<CatalogSearchForm busy />);
    expect(screen.getByRole("button", { name: "Searching…" })).toHaveAttribute("aria-busy", "true");
    cleanup();

    currentLang = "zh";
    render(<CatalogSearchForm busy />);
    expect(screen.getByRole("button", { name: "正在搜索…" })).toHaveAttribute("aria-busy", "true");
  });

  it("stays pressable: not disabled, and a press still submits", () => {
    const onSubmitSearch = vi.fn();
    render(<CatalogSearchForm busy onSubmitSearch={onSubmitSearch} />);
    const button = screen.getByRole("button", { name: "กำลังค้นหา…" });
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute("type", "submit");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "dls07" } });
    fireEvent.click(button);
    expect(onSubmitSearch).toHaveBeenCalledWith("dls07");
  });

  it("keeps its size classes, so the button does not jump to another shape", () => {
    render(<CatalogSearchForm busy />);
    expect(classesOf(screen.getByRole("button", { name: "กำลังค้นหา…" }))).toEqual(
      expect.arrayContaining(["h-11", "w-[46px]", "min-[760px]:w-auto", "bg-[var(--brand-orange)]", "text-[var(--brand-navy)]"])
    );
  });
});

// The browser draws a little X inside a search box once something is typed. The
// box searches by itself now, so the X has no job: it is hidden (the engine's
// own pseudo-element), and the input is still a type="search" one.
describe("CatalogSearchForm — no X inside the box", () => {
  it("hides the browser's own clear button, on a box that is still type=search", () => {
    render(<CatalogSearchForm />);
    const input = screen.getByRole("searchbox");
    expect(input).toHaveAttribute("type", "search");
    expect(classesOf(input)).toContain("[&::-webkit-search-cancel-button]:hidden");
  });

  // Chrome keeps what was typed in a field called q and offers it in a list of its
  // own, which takes the arrow keys and would cover the page's own list.
  it("is not offered the browser's own list of old entries", () => {
    render(<CatalogSearchForm />);
    expect(screen.getByRole("searchbox")).toHaveAttribute("autocomplete", "off");
    cleanup();
    render(<CatalogSearchForm query="ohaus" onSearch={vi.fn()} onSubmitSearch={vi.fn()} busy />);
    expect(screen.getByRole("searchbox")).toHaveAttribute("autocomplete", "off");
  });

  it("is the same box on the home page and on /products (one component)", () => {
    render(
      <>
        <CatalogSearchForm />
        <CatalogSearchForm query="ohaus" onSearch={vi.fn()} onSubmitSearch={vi.fn()} />
      </>
    );
    for (const input of screen.getAllByRole("searchbox")) {
      expect(classesOf(input)).toContain("[&::-webkit-search-cancel-button]:hidden");
    }
  });
});

// Searching while the person types. The box is uncontrolled (a ref, no value=):
// words typed before React has started must not be wiped, and the box is never
// rewritten under the fingers of somebody typing.
describe("CatalogSearchForm — searches by itself after the last key", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it("does nothing before the pause is over, and asks once after it", () => {
    const onSearch = vi.fn();
    render(<CatalogSearchForm onSearch={onSearch} />);
    type(screen.getByRole("searchbox"), "ohaus");

    wait(SEARCH_DELAY_MS - 1);
    expect(onSearch).not.toHaveBeenCalled();
    wait(1);
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith("ohaus");
    wait(SEARCH_DELAY_MS * 4);
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("every key starts the wait again", () => {
    const onSearch = vi.fn();
    render(<CatalogSearchForm onSearch={onSearch} />);
    const input = screen.getByRole("searchbox");
    type(input, "o");
    wait(300);
    type(input, "oh");
    wait(300);
    type(input, "oha");
    wait(SEARCH_DELAY_MS - 1);
    expect(onSearch).not.toHaveBeenCalled();
    wait(1);
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith("oha");
  });

  it("passes the words cleaned: spaces collapsed, wide letters plain", () => {
    const onSearch = vi.fn();
    render(<CatalogSearchForm onSearch={onSearch} />);
    type(screen.getByRole("searchbox"), "  ＯＨＡＵＳ \t  pr ");
    wait(SEARCH_DELAY_MS);
    expect(onSearch).toHaveBeenCalledWith("OHAUS pr");
  });

  it("never rewrites the box while somebody types: the spaces they typed stay", () => {
    const onSearch = vi.fn();
    render(<CatalogSearchForm onSearch={onSearch} />);
    const input = screen.getByRole("searchbox");
    type(input, "ohaus  ");
    wait(SEARCH_DELAY_MS);
    expect(onSearch).toHaveBeenCalledWith("ohaus");
    expect(input).toHaveValue("ohaus  ");
  });

  it("does not ask twice for the same words (a space at the end is not new words)", () => {
    const onSearch = vi.fn();
    render(<CatalogSearchForm onSearch={onSearch} />);
    const input = screen.getByRole("searchbox");
    type(input, "ohaus");
    wait(SEARCH_DELAY_MS);
    type(input, "ohaus ");
    wait(SEARCH_DELAY_MS);
    type(input, " ohaus");
    wait(SEARCH_DELAY_MS);
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("does not ask for the words the page is showing already (the query it starts with)", () => {
    const onSearch = vi.fn();
    render(<CatalogSearchForm query="ohaus" onSearch={onSearch} />);
    type(screen.getByRole("searchbox"), "ohaus ");
    wait(SEARCH_DELAY_MS);
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("does not ask when the person is back at the words asked for before the pause is over", () => {
    const onSearch = vi.fn();
    render(<CatalogSearchForm onSearch={onSearch} />);
    const input = screen.getByRole("searchbox");
    type(input, "ab");
    wait(200);
    type(input, "");
    wait(SEARCH_DELAY_MS * 2);
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("asks for nothing (\"\") when the box is cleared", () => {
    const onSearch = vi.fn();
    render(<CatalogSearchForm query="ohaus" onSearch={onSearch} />);
    type(screen.getByRole("searchbox"), "");
    wait(SEARCH_DELAY_MS);
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith("");
  });

  it("a box with only spaces in it asks for nothing too", () => {
    const onSearch = vi.fn();
    render(<CatalogSearchForm query="ohaus" onSearch={onSearch} />);
    type(screen.getByRole("searchbox"), "   ");
    wait(SEARCH_DELAY_MS);
    expect(onSearch).toHaveBeenCalledWith("");
  });

  it("does not hold back while a keyboard is composing a word (Android composes every Thai word)", () => {
    const onSearch = vi.fn();
    render(<CatalogSearchForm onSearch={onSearch} />);
    const input = screen.getByRole("searchbox");
    fireEvent.compositionStart(input);
    type(input, "เครื่องชั่ง");
    wait(SEARCH_DELAY_MS);
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith("เครื่องชั่ง");
  });

  it("without onSearch no timer is ever started, and nothing is prevented by the box", () => {
    const { container } = render(<CatalogSearchForm query="ohaus" />);
    const input = screen.getByRole("searchbox");
    type(input, "dls07");
    expect(vi.getTimerCount()).toBe(0);
    // Enter / the button: the form goes its own way (next/form), we do not stop it.
    expect(fireEvent.submit(form(container))).toBe(true);
    expect(input).toHaveValue("dls07");
  });
});

describe("CatalogSearchForm — Enter and the button search at once", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it("calls onSubmitSearch with the cleaned words, stops the page from navigating, and closes the keyboard", () => {
    const onSubmitSearch = vi.fn();
    const { container } = render(<CatalogSearchForm onSubmitSearch={onSubmitSearch} />);
    const input = screen.getByRole("searchbox");
    input.focus();
    expect(document.activeElement).toBe(input);
    type(input, "  ohaus   pr ");

    const notPrevented = fireEvent.submit(form(container));

    expect(notPrevented).toBe(false); // preventDefault was called: no /products?q= navigation
    expect(onSubmitSearch).toHaveBeenCalledTimes(1);
    expect(onSubmitSearch).toHaveBeenCalledWith("ohaus pr");
    expect(document.activeElement).not.toBe(input); // blurred: the phone's keyboard closes
  });

  it("the button does the same as Enter", () => {
    const onSubmitSearch = vi.fn();
    render(<CatalogSearchForm onSubmitSearch={onSubmitSearch} />);
    type(screen.getByRole("searchbox"), "dls07");
    fireEvent.click(screen.getByRole("button", { name: "ค้นหา" }));
    expect(onSubmitSearch).toHaveBeenCalledTimes(1);
    expect(onSubmitSearch).toHaveBeenCalledWith("dls07");
  });

  it("calls off the wait that was running, so the same words are not asked for twice", () => {
    const onSearch = vi.fn();
    const onSubmitSearch = vi.fn();
    const { container } = render(<CatalogSearchForm onSearch={onSearch} onSubmitSearch={onSubmitSearch} />);
    type(screen.getByRole("searchbox"), "ohaus");
    fireEvent.submit(form(container));
    expect(vi.getTimerCount()).toBe(0);
    wait(SEARCH_DELAY_MS * 2);
    expect(onSearch).not.toHaveBeenCalled();
    expect(onSubmitSearch).toHaveBeenCalledTimes(1);
  });

  it("always calls, even when the words are the ones asked for already", () => {
    const onSearch = vi.fn();
    const onSubmitSearch = vi.fn();
    const { container } = render(<CatalogSearchForm onSearch={onSearch} onSubmitSearch={onSubmitSearch} />);
    const input = screen.getByRole("searchbox");
    type(input, "ohaus");
    wait(SEARCH_DELAY_MS);
    expect(onSearch).toHaveBeenCalledTimes(1);

    fireEvent.submit(form(container));
    fireEvent.submit(form(container));
    expect(onSubmitSearch).toHaveBeenCalledTimes(2);
    expect(onSubmitSearch).toHaveBeenNthCalledWith(1, "ohaus");
    expect(onSubmitSearch).toHaveBeenNthCalledWith(2, "ohaus");
    // and what was submitted is now what was asked for: no search follows it
    wait(SEARCH_DELAY_MS * 2);
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("an empty box is submitted as \"\" (the way back to everything)", () => {
    const onSubmitSearch = vi.fn();
    const { container } = render(<CatalogSearchForm query="ohaus" onSubmitSearch={onSubmitSearch} />);
    type(screen.getByRole("searchbox"), "");
    fireEvent.submit(form(container));
    expect(onSubmitSearch).toHaveBeenCalledWith("");
  });

  it("without onSubmitSearch the form still goes to /products (next/form), but the wait is called off", () => {
    const onSearch = vi.fn();
    const { container } = render(<CatalogSearchForm onSearch={onSearch} />);
    type(screen.getByRole("searchbox"), "ohaus");
    const notPrevented = fireEvent.submit(form(container));
    expect(notPrevented).toBe(true); // nothing of ours stops it
    wait(SEARCH_DELAY_MS * 2);
    expect(onSearch).not.toHaveBeenCalled();
  });
});

describe("CatalogSearchForm — the query it is given", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it("a query that changes from outside (Back, a link) replaces the words and calls off a waiting search", () => {
    const onSearch = vi.fn();
    const { rerender } = render(<CatalogSearchForm query="ohaus" onSearch={onSearch} />);
    const input = screen.getByRole("searchbox");
    expect(input).toHaveValue("ohaus");
    type(input, "ohaus pr");

    rerender(<CatalogSearchForm query="torque" onSearch={onSearch} />);
    expect(input).toHaveValue("torque");
    wait(SEARCH_DELAY_MS * 2);
    expect(onSearch).not.toHaveBeenCalled();

    // "torque" is now what the page shows: the same words are no new search
    type(input, "torque ");
    wait(SEARCH_DELAY_MS);
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("the way back to everything empties the box", () => {
    const { rerender } = render(<CatalogSearchForm query="ohaus" onSearch={vi.fn()} />);
    rerender(<CatalogSearchForm query="" onSearch={vi.fn()} />);
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("a query that comes back as the words that were asked for leaves what was typed since alone", () => {
    const onSearch = vi.fn();
    const { rerender } = render(<CatalogSearchForm query="" onSearch={onSearch} />);
    const input = screen.getByRole("searchbox");
    type(input, "ab");
    wait(SEARCH_DELAY_MS);
    expect(onSearch).toHaveBeenLastCalledWith("ab");

    // the person goes on typing, and the page's answer to "ab" arrives meanwhile
    type(input, "abc");
    rerender(<CatalogSearchForm query="ab" onSearch={onSearch} />);
    expect(input).toHaveValue("abc");

    // and the search for "abc" is still on its way
    wait(SEARCH_DELAY_MS);
    expect(onSearch).toHaveBeenLastCalledWith("abc");
    expect(onSearch).toHaveBeenCalledTimes(2);
  });

  it("is the same element after the query changes, with its focus and its caret", () => {
    const onSearch = vi.fn();
    const { rerender } = render(<CatalogSearchForm query="" onSearch={onSearch} />);
    const input = screen.getByRole("searchbox") as HTMLInputElement;
    input.focus();
    type(input, "abc");
    input.setSelectionRange(1, 1);
    wait(SEARCH_DELAY_MS);

    rerender(<CatalogSearchForm query="abc" onSearch={onSearch} />);
    expect(screen.getByRole("searchbox")).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(1); // the caret did not jump to the end

    // even when the change comes from outside: the element and its focus stay
    rerender(<CatalogSearchForm query="other" onSearch={onSearch} />);
    expect(screen.getByRole("searchbox")).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input).toHaveValue("other");
  });

  it("is not made of a controlled input: no value= on it", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/CatalogSearchForm.tsx"), "utf8");
    expect(src).not.toMatch(/\bvalue=\{/);
  });
});

describe("CatalogSearchForm — words typed before React started", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  /** The server's HTML in a page, a person who types, and then React hydrating it. */
  function hydrateWithTyped(typed: string | null, element: () => ReactElement, serverQuery = "") {
    const container = document.createElement("div");
    container.innerHTML = renderToString(
      <CatalogSearchForm query={serverQuery} onSearch={() => {}} />
    );
    document.body.appendChild(container);
    const input = container.querySelector("input")!;
    if (typed !== null) input.value = typed;
    let root: Root | undefined;
    act(() => {
      root = hydrateRoot(container, element());
    });
    return {
      input,
      container,
      cleanUp: () => {
        act(() => root?.unmount());
        container.remove();
      },
    };
  }

  it("are searched for once the page is alive, and are not wiped by it", () => {
    const onSearch = vi.fn();
    const { input, container, cleanUp } = hydrateWithTyped("dls07", () => (
      <CatalogSearchForm query="" onSearch={onSearch} />
    ));
    try {
      expect(container.querySelector("input")).toBe(input);
      expect(input.value).toBe("dls07");
      wait(SEARCH_DELAY_MS - 1);
      expect(onSearch).not.toHaveBeenCalled();
      wait(1);
      expect(onSearch).toHaveBeenCalledTimes(1);
      expect(onSearch).toHaveBeenCalledWith("dls07");
    } finally {
      cleanUp();
    }
  });

  it("a search is not started for words that are the ones the page shows already", () => {
    const onSearch = vi.fn();
    const { input, cleanUp } = hydrateWithTyped(
      null,
      () => <CatalogSearchForm query="dls07" onSearch={onSearch} />,
      "dls07"
    );
    try {
      expect(input.value).toBe("dls07");
      expect(vi.getTimerCount()).toBe(0);
      wait(SEARCH_DELAY_MS * 2);
      expect(onSearch).not.toHaveBeenCalled();
    } finally {
      cleanUp();
    }
  });

  it("an empty box starts nothing", () => {
    const onSearch = vi.fn();
    const { cleanUp } = hydrateWithTyped(null, () => <CatalogSearchForm query="" onSearch={onSearch} />);
    try {
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      cleanUp();
    }
  });

  it("without onSearch nothing is started either", () => {
    const { input, cleanUp } = hydrateWithTyped("dls07", () => <CatalogSearchForm query="" />);
    try {
      expect(input.value).toBe("dls07");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      cleanUp();
    }
  });
});

describe("CatalogSearchForm — the callbacks and the end of its life", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it("a wait that is running calls the NEWEST onSearch, and a new function does not restart it", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<CatalogSearchForm onSearch={first} />);
    type(screen.getByRole("searchbox"), "ohaus");
    wait(300);

    // a parent that makes a new function on every render
    rerender(<CatalogSearchForm onSearch={second} />);
    expect(vi.getTimerCount()).toBe(1); // still the one wait
    wait(SEARCH_DELAY_MS - 300 - 1);
    expect(second).not.toHaveBeenCalled();
    wait(1); // 500 ms after the last key, not 500 after the new function
    expect(second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith("ohaus");
    expect(first).not.toHaveBeenCalled();
  });

  it("rerendering with new functions again and again does not cancel the wait", () => {
    const onSearch = vi.fn();
    const { rerender } = render(<CatalogSearchForm onSearch={() => onSearch("a")} />);
    type(screen.getByRole("searchbox"), "ohaus");
    for (let i = 0; i < 5; i++) {
      rerender(<CatalogSearchForm onSearch={() => onSearch(`render ${i}`)} />);
    }
    wait(SEARCH_DELAY_MS);
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith("render 4");
  });

  it("Enter calls the newest onSubmitSearch", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { container, rerender } = render(<CatalogSearchForm onSubmitSearch={first} />);
    rerender(<CatalogSearchForm onSubmitSearch={second} />);
    type(screen.getByRole("searchbox"), "abc");
    fireEvent.submit(form(container));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith("abc");
  });

  it("leaving the page calls off a wait that is running", () => {
    const onSearch = vi.fn();
    const { unmount } = render(<CatalogSearchForm onSearch={onSearch} />);
    type(screen.getByRole("searchbox"), "ohaus");
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    wait(SEARCH_DELAY_MS * 2);
    expect(onSearch).not.toHaveBeenCalled();
  });
});

// The page asks for the catalog's texts the first time somebody goes to the box
// (ProductCatalogBrowser → useCatalogIndex), so they are in by the time the
// first word is typed.
describe("CatalogSearchForm — the box gets the focus", () => {
  it("calls onFocus when the input gets the focus", () => {
    const onFocus = vi.fn();
    render(<CatalogSearchForm onFocus={onFocus} />);
    const input = screen.getByRole("searchbox");
    expect(onFocus).not.toHaveBeenCalled();
    input.focus();
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);
  });

  it("calls the newest onFocus", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<CatalogSearchForm onFocus={first} />);
    rerender(<CatalogSearchForm onFocus={second} />);
    fireEvent.focus(screen.getByRole("searchbox"));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("without onFocus the box is as it was (the home page gives none)", () => {
    render(<CatalogSearchForm />);
    expect(() => fireEvent.focus(screen.getByRole("searchbox"))).not.toThrow();
  });

  it("the button's focus is not the box's", () => {
    const onFocus = vi.fn();
    render(<CatalogSearchForm onFocus={onFocus} />);
    screen.getByRole("button", { name: "ค้นหา" }).focus();
    expect(onFocus).not.toHaveBeenCalled();
  });
});
