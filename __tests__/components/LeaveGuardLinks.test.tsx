/* eslint-disable @next/next/no-html-link-for-pages -- plain <a> on purpose: the hook must hold back any link of the site, not only next/link ones. */
/**
 * useLinkLeaveGuard — a click on a link of the site, anywhere on the page (the
 * site's own navbar too), is held back while the page has unsaved work.
 *
 * `useLeaveGuard` warns when the tab is closed or reloaded and offers
 * `guardedNavigate` to the page's own buttons; a plain link in a navbar knows
 * nothing about it. This hook is a capture-phase listener on the document that
 * hands the link's address to the page's guard instead of letting it navigate. It
 * acts on a plain left click on a link to the same site only. The browser's Back
 * button is not covered (no event the page can cancel).
 */
import { render, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";

import { useLinkLeaveGuard } from "@/app/components/LeaveGuard";

function Page({ dirty, onLeave }: { dirty: boolean; onLeave: (href: string) => void }) {
  useLinkLeaveGuard(dirty, onLeave);
  return (
    <div>
      <nav>
        <a href="/products">products</a>
        <a href="/products?page=2#top">with query and hash</a>
        <a href={`${window.location.origin}/about`}>absolute, same site</a>
        <a href="https://example.com/x">another site</a>
        <a href="/products" target="_blank">new tab</a>
        <a href="/products" target="_self">same tab</a>
        <a href="/file.pdf" download>download</a>
        <a href="mailto:a@b.co">mail</a>
        <a href="tel:0123456">phone</a>
        <a href="#section">anchor</a>
        <a href="/current?x=1#section">same page, with hash</a>
        <a href="/current?x=1">same page</a>
        <a href="/current">same path, other query</a>
        <a>no address</a>
        <a href="/products"><span>inside a link</span></a>
      </nav>
      <p>not a link</p>
    </div>
  );
}

/** Click like the browser would and say whether the PAGE cancelled the navigation:
 *  the test's own listener runs last (bubble phase) and cancels it afterwards, so
 *  jsdom never tries to navigate. */
function click(el: Element, init: MouseEventInit = {}): boolean {
  let cancelledByPage = false;
  const last = (e: Event) => {
    cancelledByPage = e.defaultPrevented;
    e.preventDefault();
  };
  document.addEventListener("click", last);
  fireEvent.click(el, { button: 0, ...init });
  document.removeEventListener("click", last);
  return cancelledByPage;
}

const link = (name: string | RegExp) => {
  const all = Array.from(document.querySelectorAll("a"));
  const found = all.find((a) => (typeof name === "string" ? a.textContent === name : name.test(a.textContent ?? "")));
  if (!found) throw new Error(`no link ${String(name)}`);
  return found;
};

let onLeave: Mock<(href: string) => void>;
beforeEach(() => {
  window.history.replaceState(null, "", "/current?x=1");
  onLeave = vi.fn<(href: string) => void>();
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("useLinkLeaveGuard — unsaved work", () => {
  it("a plain click on a link of the site is cancelled and handed to the guard", () => {
    render(<Page dirty onLeave={onLeave} />);
    expect(click(link("products"))).toBe(true);
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onLeave).toHaveBeenCalledWith("/products");
  });

  it("the address keeps its query and its hash", () => {
    render(<Page dirty onLeave={onLeave} />);
    click(link("with query and hash"));
    expect(onLeave).toHaveBeenCalledWith("/products?page=2#top");
  });

  it("an absolute address on the same site is handed over as a path", () => {
    render(<Page dirty onLeave={onLeave} />);
    expect(click(link("absolute, same site"))).toBe(true);
    expect(onLeave).toHaveBeenCalledWith("/about");
  });

  it("a click on something inside the link counts", () => {
    render(<Page dirty onLeave={onLeave} />);
    expect(click(link("inside a link").querySelector("span")!)).toBe(true);
    expect(onLeave).toHaveBeenCalledWith("/products");
  });

  it('target="_self" is the same tab: held back', () => {
    render(<Page dirty onLeave={onLeave} />);
    expect(click(link("same tab"))).toBe(true);
    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});

describe("useLinkLeaveGuard — what it leaves alone", () => {
  it("nothing unsaved: links work as ever", () => {
    render(<Page dirty={false} onLeave={onLeave} />);
    expect(click(link("products"))).toBe(false);
    expect(onLeave).not.toHaveBeenCalled();
  });

  it.each([
    ["another site", "another site"],
    ['target="_blank"', "new tab"],
    ["a download", "download"],
    ["a mailto link", "mail"],
    ["a phone link", "phone"],
    ["a link with no address", "no address"],
    ["an anchor on this page", "anchor"],
    ["this page with a hash", "same page, with hash"],
    ["this very page", "same page"],
  ])("%s", (_what, name) => {
    render(<Page dirty onLeave={onLeave} />);
    expect(click(link(name))).toBe(false);
    expect(onLeave).not.toHaveBeenCalled();
  });

  it("the same path with another query is another page: held back", () => {
    render(<Page dirty onLeave={onLeave} />);
    expect(click(link("same path, other query"))).toBe(true);
    expect(onLeave).toHaveBeenCalledWith("/current");
  });

  it.each([
    ["ctrl", { ctrlKey: true }],
    ["meta (⌘)", { metaKey: true }],
    ["shift", { shiftKey: true }],
    ["alt", { altKey: true }],
  ])("a click with %s held opens somewhere else and is left alone", (_name, init) => {
    render(<Page dirty onLeave={onLeave} />);
    expect(click(link("products"), init)).toBe(false);
    expect(onLeave).not.toHaveBeenCalled();
  });

  it("a click with another mouse button is left alone", () => {
    render(<Page dirty onLeave={onLeave} />);
    expect(click(link("products"), { button: 1 })).toBe(false);
    expect(onLeave).not.toHaveBeenCalled();
  });

  it("a click that is not on a link is none of its business", () => {
    render(<Page dirty onLeave={onLeave} />);
    expect(click(document.querySelector("p")!)).toBe(false);
    expect(onLeave).not.toHaveBeenCalled();
  });
});

describe("useLinkLeaveGuard — it follows the page", () => {
  it("held back while unsaved, free again once the page is clean", () => {
    const { rerender } = render(<Page dirty onLeave={onLeave} />);
    expect(click(link("products"))).toBe(true);
    rerender(<Page dirty={false} onLeave={onLeave} />);
    expect(click(link("products"))).toBe(false);
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it("the listener goes with the page", () => {
    const { unmount } = render(<Page dirty onLeave={onLeave} />);
    const a = document.createElement("a");
    a.setAttribute("href", "/products");
    document.body.appendChild(a);
    unmount();
    expect(click(a)).toBe(false);
    expect(onLeave).not.toHaveBeenCalled();
    a.remove();
  });

  it("always calls the latest callback", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Page dirty onLeave={first} />);
    rerender(<Page dirty onLeave={second} />);
    click(link("products"));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith("/products");
  });
});
