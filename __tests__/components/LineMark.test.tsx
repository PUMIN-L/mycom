/**
 * The LINE mark (app/components/LineMark.tsx): the speech bubble, and the green
 * square badge the home page's LINE button wears. Both are decoration — the
 * words beside them name the button.
 */
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";
import { LineMark, LineBadge } from "@/app/components/LineMark";

afterEach(cleanup);

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("LineMark", () => {
  it("is an svg with the speech-bubble path, hidden from screen readers, with the class it is given", () => {
    const { container } = render(<LineMark className="w-8 h-8 fill-current" />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("viewBox", "0 0 24 24");
    expect(classesOf(svg)).toEqual(expect.arrayContaining(["w-8", "h-8", "fill-current"]));
    expect(container.querySelectorAll("path")).toHaveLength(1);
    expect(container.querySelector("path")!.getAttribute("d")).toContain("M19.365 9.863");
  });
});

describe("LineBadge", () => {
  it("is a 28px green rounded square with the white LINE mark in it, hidden from screen readers", () => {
    const { container } = render(<LineBadge />);
    const badge = container.firstElementChild as HTMLElement;
    expect(badge).toHaveAttribute("aria-hidden", "true");
    expect(classesOf(badge)).toEqual(
      expect.arrayContaining(["inline-flex", "size-7", "shrink-0", "items-center", "justify-center", "rounded-[7px]", "bg-[#06C755]", "text-white"])
    );
    const svg = badge.querySelector("svg")!;
    expect(classesOf(svg)).toEqual(expect.arrayContaining(["size-[22px]", "fill-current"]));
    expect(svg.querySelector("path")!.getAttribute("d")).toContain("M19.365 9.863");
  });

  it("has no text: the words beside it name the button", () => {
    const { container } = render(<LineBadge />);
    expect(container.textContent).toBe("");
  });
});
