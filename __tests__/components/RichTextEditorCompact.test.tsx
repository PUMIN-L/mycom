/**
 * RichTextEditor `compact` — the title editors of /showcase/[id] and /create-content
 * are a line or two of text, but the editing area was as tall as a content box (150px
 * minimum). `compact` brings the minimum height down to about 56px. It changes that
 * one class and nothing else; without it the markup is exactly what it has always been.
 */
import { render, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("next/dynamic", () => ({
  default: () => () => null,
}));

import RichTextEditor from "@/app/components/RichTextEditor";

afterEach(() => {
  cleanup();
});

const frame = (container: HTMLElement) => container.querySelector<HTMLElement>(".rich-text-editor")!;

/** The class string of the frame, exactly as it was before `compact` existed. */
const TODAY =
  "rich-text-editor rounded-lg overflow-hidden border border-gray-300 focus-within:border-orange-500 focus-within:ring-1 focus-within:ring-orange-500 transition-colors [&_.ql-toolbar]:border-none [&_.ql-toolbar]:border-b [&_.ql-toolbar]:border-gray-300 [&_.ql-toolbar]:bg-gray-50 [&_.ql-container]:border-none [&_.ql-editor]:min-h-[150px] [&_.ql-editor]:text-base";

describe("RichTextEditor compact", () => {
  it("without it the class string is exactly today's", () => {
    const { container } = render(<RichTextEditor value="" onChange={() => {}} />);
    expect(frame(container).className).toBe(TODAY);
  });

  it("with compact=false it is today's too", () => {
    const { container } = render(<RichTextEditor value="" onChange={() => {}} compact={false} />);
    expect(frame(container).className).toBe(TODAY);
  });

  it("compact: the minimum height of the editing area is 56px, not 150px", () => {
    const { container } = render(<RichTextEditor value="" onChange={() => {}} compact />);
    const cls = frame(container).className;
    expect(cls).toContain("[&_.ql-editor]:min-h-[56px]");
    expect(cls).not.toContain("min-h-[150px]");
  });

  it("compact changes only that one class", () => {
    const plain = render(<RichTextEditor value="" onChange={() => {}} />);
    const plainClass = frame(plain.container).className;
    cleanup();
    const compact = render(<RichTextEditor value="" onChange={() => {}} compact />);
    expect(frame(compact.container).className).toBe(plainClass.replace("min-h-[150px]", "min-h-[56px]"));
  });

  it("compact and contentTools go together without touching each other's class", () => {
    const { container } = render(<RichTextEditor value="" onChange={() => {}} compact contentTools />);
    const cls = frame(container).className;
    expect(cls).toContain("rich-text-editor--content");
    expect(cls).toContain("min-h-[56px]");
  });
});
