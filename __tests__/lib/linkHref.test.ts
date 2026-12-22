/**
 * What the link box of the content editors does with what the admin types.
 *
 * Quill saves the typed text as the link's href as it is, so "www.example.com"
 * became a RELATIVE link (the page's own address + "/www.example.com") and a
 * click went nowhere. normalizeLinkHref puts the missing scheme in front, and only
 * where it is plain that one is missing; linkBoxPrefill decides what the box
 * starts with when the link button is pressed (Quill started with the selected
 * TEXT, whatever it was, and saving it unchanged made a relative link too).
 */
import { describe, it, expect } from "vitest";

import { normalizeLinkHref, linkBoxPrefill } from "@/app/lib/linkHref";

describe("normalizeLinkHref — a web address without its scheme gets https://", () => {
  it.each([
    ["www.example.com", "https://www.example.com"],
    ["www.example.co.th", "https://www.example.co.th"],
    ["example.com", "https://example.com"],
    ["example.co.th", "https://example.co.th"],
    ["shop.my-store.com", "https://shop.my-store.com"],
    ["example.com/path/to?x=1#top", "https://example.com/path/to?x=1#top"],
    ["example.com?x=1", "https://example.com?x=1"],
    ["example.com#top", "https://example.com#top"],
    ["example.com:8080", "https://example.com:8080"],
    ["example.com:8080/a/b", "https://example.com:8080/a/b"],
    ["www.example.com:3000/x", "https://www.example.com:3000/x"],
    // "www." at the start is enough, even with no known ending after it
    ["www.example", "https://www.example"],
    ["www.profinlab.co.th/showcase/abc", "https://www.profinlab.co.th/showcase/abc"],
    // the last label is 2–24 letters
    ["example.photography", "https://example.photography"],
  ])("%s → %s", (typed, href) => {
    expect(normalizeLinkHref(typed)).toBe(href);
  });

  it("works in upper case too, and writes the scheme in lower case", () => {
    expect(normalizeLinkHref("WWW.EXAMPLE.COM")).toBe("https://WWW.EXAMPLE.COM");
    expect(normalizeLinkHref("Example.Co.Th/Path")).toBe("https://Example.Co.Th/Path");
  });

  it("trims what was typed (a pasted address often has a space or a new line after it)", () => {
    expect(normalizeLinkHref("  www.example.com \n")).toBe("https://www.example.com");
    expect(normalizeLinkHref("  https://example.com/a  ")).toBe("https://example.com/a");
    expect(normalizeLinkHref("   ")).toBe("");
  });
});

describe("normalizeLinkHref — an email address gets mailto:", () => {
  it.each([
    ["name@example.com", "mailto:name@example.com"],
    ["first.last+tag@mail.example.co.th", "mailto:first.last+tag@mail.example.co.th"],
    ["NAME@EXAMPLE.COM", "mailto:NAME@EXAMPLE.COM"],
  ])("%s → %s", (typed, href) => {
    expect(normalizeLinkHref(typed)).toBe(href);
  });

  it("is left alone when it already has mailto:", () => {
    expect(normalizeLinkHref("mailto:name@example.com")).toBe("mailto:name@example.com");
  });
});

describe("normalizeLinkHref — everything else comes out as typed (only trimmed)", () => {
  it.each([
    // anything with a scheme
    ["https://example.com"],
    ["http://example.com/a"],
    ["HTTPS://x"],
    ["HTTP://EXAMPLE.COM"],
    ["tel:+6621234567"],
    ["sms:0812345678"],
    ["ftp://files.example.com"],
    // not a web address that can be told for sure, the sanitizer decides about these
    ["javascript:alert(1)"],
    ["JaVaScRiPt:alert(1)"],
    ["data:text/html,www.example.com"],
    ["vbscript:msgbox(1)"],
    // a link inside the site, or in the page
    ["/showcase/abc"],
    ["//cdn.example.com/x"],
    ["#section"],
    ["?page=2"],
    ["./relative"],
    ["../up"],
    [".hidden"],
    // text with a space in it is not an address
    ["see www.example.com"],
    ["example.com and more"],
    // Thai text, a word, a number
    ["ติดต่อเรา"],
    ["ตัวอย่าง.com"],
    ["เว็บไซต์ example.com"],
    ["hello"],
    ["12345"],
    ["3.14"],
    ["v1.2"],
    // no ending after the last dot, a one-letter ending, a number as the ending
    ["example."],
    ["example.c"],
    ["example.123"],
    ["localhost:3000"],
    // a hyphen may not start or end a label
    ["-bad.example.com"],
    ["bad-.example.com"],
    // a port is digits, and at most five
    ["example.com:abc"],
    ["example.com:123456"],
    ["a@b"],
    ["@example.com"],
    [""],
  ])("%j", (typed) => {
    expect(normalizeLinkHref(typed)).toBe(typed.trim());
  });

  it("is a function of its input alone: the same answer twice, and normalising a result changes nothing", () => {
    for (const typed of ["www.example.com", "name@example.com", "https://x.com", "ติดต่อเรา", "example.co.th/a"]) {
      const once = normalizeLinkHref(typed);
      expect(normalizeLinkHref(once)).toBe(once);
      expect(normalizeLinkHref(typed)).toBe(once);
    }
  });
});

describe("linkBoxPrefill — what the link box starts with", () => {
  it("is empty for plain text (it used to hold the selected words)", () => {
    expect(linkBoxPrefill("บล็อกแรก ข้อความ")).toBe("");
    expect(linkBoxPrefill("click here")).toBe("");
    expect(linkBoxPrefill("ติดต่อเรา")).toBe("");
    expect(linkBoxPrefill("12345")).toBe("");
    expect(linkBoxPrefill("")).toBe("");
    expect(linkBoxPrefill("   ")).toBe("");
  });

  it("is the selected text itself when that is a web address", () => {
    expect(linkBoxPrefill("https://example.com/a")).toBe("https://example.com/a");
    expect(linkBoxPrefill("http://example.com")).toBe("http://example.com");
    expect(linkBoxPrefill("HTTPS://EXAMPLE.COM")).toBe("HTTPS://EXAMPLE.COM");
    expect(linkBoxPrefill("www.example.com")).toBe("www.example.com");
    expect(linkBoxPrefill("example.co.th/x")).toBe("example.co.th/x");
    expect(linkBoxPrefill("  https://example.com \n")).toBe("https://example.com");
  });

  it("has mailto: in front of a bare email address, as Quill's own handler did, and leaves an existing one", () => {
    expect(linkBoxPrefill("name@example.com")).toBe("mailto:name@example.com");
    expect(linkBoxPrefill("mailto:name@example.com")).toBe("mailto:name@example.com");
  });

  it("is empty for text that only looks a little like one", () => {
    expect(linkBoxPrefill("see www.example.com")).toBe("");
    expect(linkBoxPrefill("tel:+6621234567")).toBe("");
    expect(linkBoxPrefill("javascript:alert(1)")).toBe("");
    expect(linkBoxPrefill("/showcase/abc")).toBe("");
    expect(linkBoxPrefill("v1.2")).toBe("");
  });
});
