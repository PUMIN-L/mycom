/**
 * The REAL Quill, in jsdom: opening stored plain text makes the editor rewrite
 * it (a <p> around it, its spaces turned into &nbsp;), and that rewrite must
 * not arrive at the page as the admin's typing.
 */
import { render, waitFor, cleanup, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

import RichTextEditor from "@/app/components/RichTextEditor";

afterEach(() => cleanup());

describe("RichTextEditor with the real Quill", () => {
  it("stored plain text 'Scale 200 g' is reported with a source that is not user", async () => {
    const calls: Array<[string, unknown]> = [];
    const onChange = vi.fn((html: string, source?: string) => {
      calls.push([html, source]);
    });
    await act(async () => {
      render(<RichTextEditor value="Scale 200 g" onChange={onChange} />);
    });
    await waitFor(() => expect(document.querySelector(".ql-editor")).not.toBeNull(), { timeout: 10_000 });
    // Quill announces what it made of the stored text as soon as it mounts.
    await waitFor(() => expect(calls.length).toBeGreaterThan(0), { timeout: 10_000 });

    const [html, source] = calls[0];
    // It did rewrite the text, and said it was the editor's doing, not a key press.
    expect(html).toContain("<p>");
    expect(html).not.toBe("Scale 200 g");
    expect(["api", "silent"]).toContain(source);
    expect(calls.some(([, s]) => s === "user")).toBe(false);
  });
});
