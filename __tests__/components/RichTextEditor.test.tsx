/**
 * RichTextEditor tells a page WHO changed the text.
 *
 * When Quill opens stored HTML it may rewrite it (plain text gets a <p>, spaces
 * and &nbsp; are normalised) and says so with source "api". A page that guards
 * unsaved changes needs that word to tell a rewrite from an edit, so it is
 * handed on as the second argument of `onChange`.
 */
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

// react-quill-new stands in as a plain input that reports through Quill's own
// signature: onChange(html, delta, source, editor). next/dynamic is the real
// one, so the component is loaded the way the app loads it.
vi.mock("react-quill-new", () => ({
  default: (props: {
    value: string;
    onChange: (html: string, delta: unknown, source: string, editor: unknown) => void;
  }) => (
    <div>
      <input
        data-testid="quill"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value, {}, "user", {})}
      />
      <button data-testid="rewrite" onClick={() => props.onChange("<p>" + props.value + "</p>", {}, "api", {})}>
        rewrite
      </button>
    </div>
  ),
}));

import RichTextEditor from "@/app/components/RichTextEditor";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("RichTextEditor onChange", () => {
  it("hands the content and the source to the caller", async () => {
    const onChange = vi.fn();
    render(<RichTextEditor value="x" onChange={onChange} />);
    const input = await screen.findByTestId("quill");

    fireEvent.change(input, { target: { value: "xy" } });
    expect(onChange).toHaveBeenLastCalledWith("xy", "user");

    fireEvent.click(screen.getByTestId("rewrite"));
    expect(onChange).toHaveBeenLastCalledWith("<p>x</p>", "api");
  });

  it("does not pass the delta or the editor on", async () => {
    const onChange = vi.fn();
    render(<RichTextEditor value="x" onChange={onChange} />);
    fireEvent.change(await screen.findByTestId("quill"), { target: { value: "z" } });
    expect(onChange.mock.calls[0]).toHaveLength(2);
  });

  it("a state setter as onChange still works and React does not warn", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    function Page() {
      const [html, setHtml] = useState("start");
      return (
        <div>
          <RichTextEditor value={html} onChange={setHtml} />
          <span data-testid="out">{html}</span>
        </div>
      );
    }
    render(<Page />);
    fireEvent.change(await screen.findByTestId("quill"), { target: { value: "typed" } });
    expect(screen.getByTestId("out").textContent).toBe("typed");
    fireEvent.click(screen.getByTestId("rewrite"));
    expect(screen.getByTestId("out").textContent).toBe("<p>typed</p>");
    expect(errors).not.toHaveBeenCalled();
  });
});
