// @vitest-environment node
/**
 * Pasted text (from a supplier's site, a Word file) brings runs of empty
 * paragraphs, so the gaps between the lines of a content block were uneven. The
 * page shows a run of empty lines as ONE (collapseBlankLines, richTextDisplay.ts):
 * a display rule only — the stored text is not changed.
 *
 * A "blank line" is a top-level <p>, <div> or <h1>-<h6> with nothing in it that
 * shows: no text, only spaces / &nbsp; / zero-width characters, and no picture,
 * frame or video. Lists and <pre> are never touched; everything that is not a
 * blank line comes out byte for byte as it went in.
 */
import { describe, it, expect } from "vitest";
import { collapseBlankLines, richTextBlockHtml, richTextHtml } from "@/app/lib/richTextDisplay";

const NBSP = String.fromCharCode(0xa0);
const ZWSP = String.fromCharCode(0x200b);
const BOM = String.fromCharCode(0xfeff);

describe("collapseBlankLines — runs", () => {
  it("a run of two or more blank lines becomes one", () => {
    expect(collapseBlankLines("<p>A</p><p><br></p><p><br></p><p>B</p>")).toBe("<p>A</p><p><br></p><p>B</p>");
    expect(collapseBlankLines("<p>A</p><p><br></p><p><br></p><p><br></p><p><br></p><p>B</p>")).toBe(
      "<p>A</p><p><br></p><p>B</p>"
    );
  });

  it("a single blank line in the middle stays", () => {
    expect(collapseBlankLines("<p>A</p><p><br></p><p>B</p>")).toBe("<p>A</p><p><br></p><p>B</p>");
  });

  it("two separate runs are each reduced to one", () => {
    expect(collapseBlankLines("<p>A</p><p><br></p><p><br></p><p>B</p><p><br></p><p><br></p><p><br></p><p>C</p>")).toBe(
      "<p>A</p><p><br></p><p>B</p><p><br></p><p>C</p>"
    );
  });

  it("whitespace between the blank lines of a run does not break it", () => {
    expect(collapseBlankLines("<p>A</p>\n<p><br></p>\n  <p><br></p>\n<p>B</p>")).toBe("<p>A</p>\n<p><br></p>\n<p>B</p>");
  });

  it("keeps the FIRST blank line of the run, attributes and all", () => {
    expect(
      collapseBlankLines('<p>A</p><p class="ql-align-center"><br></p><p style="color: red;"><br></p><p>B</p>')
    ).toBe('<p>A</p><p class="ql-align-center"><br></p><p>B</p>');
  });

  it("blank lines at the very start and the very end of the block go, even a single one", () => {
    expect(collapseBlankLines("<p><br></p><p>A</p>")).toBe("<p>A</p>");
    expect(collapseBlankLines("<p>A</p><p><br></p>")).toBe("<p>A</p>");
    expect(collapseBlankLines("<p><br></p><p><br></p><p>A</p><p><br></p><p><br></p><p><br></p>")).toBe("<p>A</p>");
  });

  it("takes the whitespace beside a removed leading or trailing blank line with it", () => {
    expect(collapseBlankLines("<p><br></p>\n<p>A</p>\n<p><br></p>\n")).toBe("<p>A</p>");
  });

  it("a block that is nothing but blank lines is empty", () => {
    expect(collapseBlankLines("<p><br></p>")).toBe("");
    expect(collapseBlankLines("<p><br></p><p><br></p><p></p>")).toBe("");
  });

  it("is empty for nothing", () => {
    expect(collapseBlankLines(null)).toBe("");
    expect(collapseBlankLines(undefined)).toBe("");
    expect(collapseBlankLines("")).toBe("");
  });

  it("is idempotent", () => {
    const once = collapseBlankLines("<p><br></p><p>A</p><p><br></p><p><br></p><p>B</p><p><br></p>");
    expect(collapseBlankLines(once)).toBe(once);
  });
});

describe("collapseBlankLines — what counts as blank", () => {
  const run = (blank: string) => collapseBlankLines(`<p>A</p>${blank}${blank}<p>B</p>`);
  const once = (blank: string) => `<p>A</p>${blank}<p>B</p>`;

  it.each([
    ["an empty paragraph", "<p></p>"],
    ["a <br>", "<p><br></p>"],
    ["a self-closing <br/>", "<p><br/></p>"],
    ["a <br /> with a space", "<p><br /></p>"],
    ["upper-case tags", "<P><BR></P>"],
    ["spaces", "<p>   </p>"],
    ["&nbsp;", "<p>&nbsp;</p>"],
    ["several &nbsp; and spaces", "<p>&nbsp; &nbsp;&nbsp;</p>"],
    ["a numeric &#160;", "<p>&#160;</p>"],
    ["a hex &#xa0;", "<p>&#xA0;</p>"],
    ["a real U+00A0", `<p>${NBSP}${NBSP}</p>`],
    ["a zero-width space", `<p>${ZWSP}</p>`],
    ["a zero-width &#8203;", "<p>&#8203;</p>"],
    ["a byte-order mark (Quill's cursor)", `<p>${BOM}</p>`],
    ["empty spans around a <br>", "<p><span><br></span></p>"],
    ["nested formatting around nothing", "<p><strong><em><u><span> </span></u></em></strong></p>"],
    ["a coloured empty span", '<p><span style="color: rgb(230, 0, 0);"><br></span></p>'],
    ["a class and a style on the paragraph", '<p class="ql-align-center" style="color: red;"><br></p>'],
    ["a blank heading", "<h2><br></h2>"],
    ["a blank h3 with only &nbsp;", "<h3>&nbsp;</h3>"],
    ["a blank div", "<div><br></div>"],
    ["a div holding only blank paragraphs", "<div><p><br></p><p>&nbsp;</p></div>"],
  ])("%s", (_name, blank) => {
    expect(run(blank)).toBe(once(blank));
  });

  it("mixed kinds of blank line are one run", () => {
    expect(collapseBlankLines("<p>A</p><p></p><h2><br></h2><div>&nbsp;</div><p>   </p><p>B</p>")).toBe(
      "<p>A</p><p></p><p>B</p>"
    );
  });

  it.each([
    ["text", "<p>x</p>"],
    ["a letter beside spaces", "<p> x </p>"],
    ["a Thai word", "<p>ก</p>"],
    ["a digit", "<p>0</p>"],
    ["an entity that is a visible character", "<p>&amp;</p>"],
    ["text &amp;nbsp; (not a space)", "<p>&amp;nbsp;</p>"],
    ["a picture", '<p><img src="https://example.com/a.jpg"></p>'],
    ["a picture with an alt text only", '<p><img alt=" " src="x.jpg"/></p>'],
    ["a frame", '<p><iframe src="https://example.com"></iframe></p>'],
    ["a video", '<p><video src="a.mp4"></video></p>'],
    ["a picture inside a span", '<p><span><IMG src="a.jpg"></span></p>'],
    ["a heading with text", "<h2>หัวข้อ</h2>"],
    ["a list inside a div", "<div><ul><li><br></li></ul></div>"],
    ["a preformatted block inside a div", "<div><pre> </pre></div>"],
  ])("is NOT blank: %s", (_name, line) => {
    const html = `<p>A</p>${line}${line}<p>B</p>`;
    expect(collapseBlankLines(html)).toBe(html);
  });

  it("a picture-only paragraph in the middle of blank lines is kept, and the blank lines around it are reduced", () => {
    const pic = '<p><img src="https://example.com/a.jpg"></p>';
    expect(collapseBlankLines(`<p>A</p><p><br></p><p><br></p>${pic}<p><br></p><p><br></p><p>B</p>`)).toBe(
      `<p>A</p><p><br></p>${pic}<p><br></p><p>B</p>`
    );
  });
});

describe("collapseBlankLines — what it never touches", () => {
  it("returns HTML with no blank line byte for byte", () => {
    const html =
      '<h2 class="ql-align-center">Advantages</h2><p>Line&nbsp;one&nbsp;&nbsp;two</p>\n<p><strong>bold</strong> <a href="https://example.com" rel="noopener noreferrer" target="_blank">link</a></p>';
    expect(collapseBlankLines(html)).toBe(html);
  });

  it("keeps list items, even empty ones, and runs of them", () => {
    const html = "<ul><li>a</li><li><br></li><li><br></li><li>b</li></ul><ol><li><br></li><li><br></li></ol>";
    expect(collapseBlankLines(html)).toBe(html);
  });

  it("keeps whatever is inside a <pre>, blank lines included", () => {
    const html = "<pre>line 1\n\n\n\nline 2</pre>";
    expect(collapseBlankLines(html)).toBe(html);
    const inBetween = "<p>A</p><pre><p><br></p><p><br></p></pre><p>B</p>";
    expect(collapseBlankLines(inBetween)).toBe(inBetween);
  });

  it("does not look inside a blockquote or a list for blank lines", () => {
    const html = "<blockquote><p><br></p><p><br></p></blockquote><ul><li><p><br></p><p><br></p></li></ul>";
    expect(collapseBlankLines(html)).toBe(html);
  });

  it("does not collapse blank lines that are INSIDE a div that has text", () => {
    const html = "<div><p>A</p><p><br></p><p><br></p><p>B</p></div>";
    expect(collapseBlankLines(html)).toBe(html);
  });

  it("a list between two blank lines keeps them apart: they are not a run", () => {
    expect(collapseBlankLines("<p>A</p><p><br></p><ul><li>x</li></ul><p><br></p><p>B</p>")).toBe(
      "<p>A</p><p><br></p><ul><li>x</li></ul><p><br></p><p>B</p>"
    );
  });

  it("text that is not in a tag at the top level is content, and breaks a run", () => {
    expect(collapseBlankLines("<p><br></p>plain<p><br></p><p><br></p>x")).toBe("plain<p><br></p>x");
    expect(collapseBlankLines("<p>A</p><p><br></p>between<p><br></p><p>B</p>")).toBe(
      "<p>A</p><p><br></p>between<p><br></p><p>B</p>"
    );
  });

  it("a top-level <br> is content, not a blank line", () => {
    const html = "<p>A</p><br><p><br></p><p><br></p><p>B</p>";
    expect(collapseBlankLines(html)).toBe("<p>A</p><br><p><br></p><p>B</p>");
  });

  it("leaves a half-written tag alone instead of throwing", () => {
    const html = "<p>A</p><p><br></p><p><br></p><p>B";
    expect(() => collapseBlankLines(html)).not.toThrow();
    expect(collapseBlankLines(html)).toContain("<p>B");
  });

  it("a stray closing tag is kept and does not hide the blank lines after it", () => {
    expect(collapseBlankLines("</p><p>A</p><p><br></p><p><br></p><p>B</p>")).toBe("</p><p>A</p><p><br></p><p>B</p>");
  });

  it("keeps a nested div correctly paired", () => {
    const html = "<div><div><br></div></div><div><div><br></div></div><p>x</p>";
    // two blank divs (each holds only a blank div) at the start: both removed
    expect(collapseBlankLines(html)).toBe("<p>x</p>");
  });

  it("a comment at the top level is content", () => {
    const html = "<p>A</p><p><br></p><!-- note --><p><br></p><p>B</p>";
    expect(collapseBlankLines(html)).toBe(html);
  });
});

describe("richTextBlockHtml — the page's view of a text block", () => {
  it("applies the blank-line rule and then the usual display rules", () => {
    expect(richTextBlockHtml(`<p>A${NBSP}${NBSP}B</p><p><br></p><p><br></p><p><br></p><p>C</p>`)).toBe(
      "<p>A  B</p><p><br></p><p>C</p>"
    );
  });

  it("an empty <p></p> run ends as ONE visible empty line (richTextHtml gives it its <br>)", () => {
    expect(richTextBlockHtml("<p>A</p><p></p><p></p><p>B</p>")).toBe("<p>A</p><p><br></p><p>B</p>");
    expect(richTextBlockHtml("<p>A</p><p></p><p><br></p><p>B</p>")).toBe("<p>A</p><p><br></p><p>B</p>");
    expect(richTextBlockHtml("<p>A</p><p><br></p><p></p><p>B</p>")).toBe("<p>A</p><p><br></p><p>B</p>");
  });

  it("a run of &nbsp; lines (how Quill writes spaces) ends as one line of ordinary spaces", () => {
    expect(richTextBlockHtml("<p>A</p><p>&nbsp;</p><p>&nbsp;&nbsp;</p><p>B</p>")).toBe("<p>A</p><p> </p><p>B</p>");
  });

  it("gives the same result as richTextHtml when there is nothing to collapse", () => {
    const html = '<h3>Technical Parameter</h3><p>Model&nbsp;X</p><p><br></p><ul><li>a</li></ul>';
    expect(richTextBlockHtml(html)).toBe(richTextHtml(html));
  });

  it("drops the blank lines at both ends, and whitespace with them", () => {
    expect(richTextBlockHtml("\n<p></p>\n<p><br></p>\n<p>A</p>\n<p></p>\n")).toBe("<p>A</p>");
  });

  it("is empty for nothing, or for blank lines only", () => {
    expect(richTextBlockHtml(null)).toBe("");
    expect(richTextBlockHtml("")).toBe("");
    expect(richTextBlockHtml("<p><br></p><p><br></p>")).toBe("");
  });
});
