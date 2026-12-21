/**
 * The home page's last call (app/components/home/HomeLastCall.tsx): a peach
 * panel with a question, two buttons — "ขอใบเสนอราคา" (a link to /contact) and
 * "แชทผ่าน LINE" (the LINE pop-up on a computer, the LINE app on a phone, like
 * the hero's button) — and our own product photo, which is decoration.
 */
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

let currentLang: "th" | "en" | "zh" = "th";
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: currentLang, setLang: vi.fn() }),
  useT: () => (o: Record<"th" | "en" | "zh", string> | undefined) => {
    if (!o) return "";
    if (currentLang === "zh") return o.zh || o.en || o.th;
    if (currentLang === "en") return o.en || o.th;
    return o.th || o.en || o.zh;
  },
}));

import HomeLastCall from "@/app/components/home/HomeLastCall";
import { CONTENT_WIDTH } from "@/app/components/home/homeStyles";
import { LINE_OA_ID } from "@/app/lib/contact";

afterEach(() => {
  cleanup();
  currentLang = "th";
});

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("HomeLastCall — the words and the panel", () => {
  it("is a white section with a bottom padding only, the home width inside, and a peach panel", () => {
    const { container } = render(<HomeLastCall />);
    const section = container.querySelector("section")!;
    const classes = classesOf(section);
    expect(classes).toEqual(expect.arrayContaining(["bg-white", "pb-14", "min-[760px]:pb-24"]));
    expect(classes.filter((c) => /^(py|pt)-/.test(c) || /^min-\[\d+px\]:(py|pt)-/.test(c))).toEqual([]);

    const wrapper = section.firstElementChild!;
    for (const c of CONTENT_WIDTH.split(" ")) expect(classesOf(wrapper)).toContain(c);

    const panel = wrapper.firstElementChild!;
    expect(classesOf(panel)).toEqual(
      expect.arrayContaining(["bg-[var(--brand-peach)]", "rounded-[14px]", "overflow-hidden", "relative"])
    );
  });

  it("has the h2, and the text at most 520px wide", () => {
    render(<HomeLastCall />);
    const h2 = screen.getByRole("heading", { level: 2 });
    expect(h2).toHaveTextContent("ไม่แน่ใจว่าต้องใช้เครื่องไหน");
    expect(classesOf(h2)).toEqual(
      expect.arrayContaining(["text-[28px]", "min-[760px]:text-[40px]", "font-bold", "text-[var(--brand-navy)]", "text-balance"])
    );
    const text = screen.getByText("บอกวัสดุและสิ่งที่อยากรู้ผล ทีมงานช่วยแนะนำรุ่นและทำใบเสนอราคาให้");
    expect(classesOf(text)).toEqual(
      expect.arrayContaining(["text-[18px]", "text-[var(--brand-navy)]", "max-w-[520px]"])
    );
  });

  it("breaks the h2 in the right place on a narrow screen: two phrases with a <wbr /> between, and no zero-width mark on the page", () => {
    render(<HomeLastCall />);
    const h2 = screen.getByRole("heading", { level: 2 });
    const phrases = Array.from(h2.querySelectorAll("span"));
    expect(phrases.map((s) => s.textContent)).toEqual(["ไม่แน่ใจว่า", "ต้องใช้เครื่องไหน"]);
    for (const phrase of phrases) expect(classesOf(phrase)).toContain("inline-block");
    // the break is a <wbr /> between the two phrases (and no plain space there)
    expect(h2.querySelectorAll("wbr")).toHaveLength(1);
    expect(phrases[0].nextSibling).toBe(h2.querySelector("wbr"));
    expect(h2.querySelector("wbr")!.nextSibling).toBe(phrases[1]);
    // the h2 reads as one phrase, and the zero-width space of the words never reaches the page
    expect(h2.textContent).toBe("ไม่แน่ใจว่าต้องใช้เครื่องไหน");
    expect(h2.innerHTML).not.toContain("\u200b");
    expect(document.body.innerHTML).not.toContain("\u200b");
    expect(classesOf(h2)).toContain("text-balance");
  });

  it("is in all three languages", () => {
    currentLang = "en";
    render(<HomeLastCall />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Not sure which instrument you need?");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Not sure which instrument you need?");
    expect(
      screen.getByText("Tell us the material and what you want to find out. We will suggest a model and prepare a quotation.")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request a quotation" })).toHaveAttribute("href", "/contact");
    expect(screen.getByRole("button", { name: /Chat via LINE/ })).toBeInTheDocument();
    cleanup();
    currentLang = "zh";
    render(<HomeLastCall />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("不确定需要哪种仪器？");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("不确定需要哪种仪器？");
    expect(screen.getByRole("link", { name: "索取报价" })).toHaveAttribute("href", "/contact");
  });
});

describe("HomeLastCall — the two buttons", () => {
  it("the quotation button is a link to /contact: orange with navy words, darker orange on hover, 52px tall", () => {
    render(<HomeLastCall />);
    const link = screen.getByRole("link", { name: "ขอใบเสนอราคา" });
    expect(link).toHaveAttribute("href", "/contact");
    expect(classesOf(link)).toEqual(
      expect.arrayContaining([
        "bg-[var(--brand-orange)]",
        "text-[var(--brand-navy)]",
        "hover:bg-[var(--brand-orange-hover)]",
        "min-h-[52px]",
        "rounded-[10px]",
        "w-full",
        "min-[760px]:w-auto",
      ])
    );
    // the only link in the section
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("the LINE button is a button with a navy border and the green LINE mark (hidden from screen readers)", () => {
    render(<HomeLastCall />);
    const button = screen.getByRole("button", { name: "แชทผ่าน LINE" });
    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveAttribute("type", "button");
    expect(classesOf(button)).toEqual(
      expect.arrayContaining(["border-2", "border-[var(--brand-navy)]", "min-h-[52px]", "rounded-[10px]", "w-full", "min-[760px]:w-auto"])
    );
    const badge = button.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(badge).not.toBeNull();
    expect(classesOf(badge)).toEqual(expect.arrayContaining(["size-7", "rounded-[7px]", "bg-[#06C755]"]));
    expect(badge.querySelector("svg path")).not.toBeNull();
  });

  it("stacks the buttons on a phone and puts them side by side from 760px", () => {
    render(<HomeLastCall />);
    const row = screen.getByRole("link", { name: "ขอใบเสนอราคา" }).parentElement!;
    expect(classesOf(row)).toEqual(expect.arrayContaining(["flex", "flex-col", "min-[760px]:flex-row"]));
    expect(row).toContainElement(screen.getByRole("button", { name: "แชทผ่าน LINE" }));
  });

  it("does not show the LINE ID, and no pop-up is open, until the LINE button is pressed", () => {
    const { container } = render(<HomeLastCall />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.textContent).not.toContain(LINE_OA_ID);
    expect(document.body.textContent).not.toContain("598bhfvv");
    expect(container.innerHTML).not.toContain("598bhfvv");
  });

  it("opens the LINE pop-up on a computer when the LINE button is pressed", () => {
    render(<HomeLastCall />);
    fireEvent.click(screen.getByRole("button", { name: "แชทผ่าน LINE" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent("ติดต่อเราผ่าน LINE Official");
    // the pop-up is its own, not a copy: the QR and the ID come from it
    expect(screen.getByRole("img", { name: "LINE Official QR Code" })).toBeInTheDocument();
    // and it closes again
    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("HomeLastCall — the picture", () => {
  it("is our own product photo, decorative: an empty alt, so it is not read twice", () => {
    const { container } = render(<HomeLastCall />);
    const img = container.querySelector("img")!;
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute("alt", "");
    expect(decodeURIComponent(img.getAttribute("src") ?? "")).toContain("/images/home-last-call.webp");
    expect(img.getAttribute("width")).toBe("774");
    expect(img.getAttribute("height")).toBe("864");
    expect(img.getAttribute("sizes")).toBeTruthy();
    // a decorative picture has no role of its own
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    expect(container.querySelectorAll("img")).toHaveLength(1);
  });

  it("is in the second column from 760px, stands on the bottom edge and is cut there", () => {
    const { container } = render(<HomeLastCall />);
    const img = container.querySelector("img")!;
    const holder = img.parentElement!;
    expect(classesOf(holder)).toEqual(
      expect.arrayContaining([
        "absolute",
        "min-[760px]:bottom-0",
        "min-[760px]:w-[min(430px,88%)]",
        "min-[760px]:translate-y-[15%]",
        "min-[760px]:right-6",
        "min-[1000px]:right-14",
      ])
    );
    // the panel has the columns: 1.2fr / .8fr from 760px, 1.15fr / .85fr from 1000px, at least 440px tall
    const panel = container.querySelector("section > div > div")!;
    const panelClasses = classesOf(panel);
    expect(panelClasses).toEqual(
      expect.arrayContaining(["grid", "min-[760px]:min-h-[440px]", "min-[760px]:grid-cols-[1.2fr_.8fr]", "min-[1000px]:grid-cols-[1.15fr_.85fr]"])
    );
  });

  it("on a phone sits below the buttons in a 230px box, 250px wide, centred, its top at the top", () => {
    const { container } = render(<HomeLastCall />);
    const holder = container.querySelector("img")!.parentElement!;
    expect(classesOf(holder)).toEqual(
      expect.arrayContaining(["top-0", "left-1/2", "w-[250px]", "-translate-x-1/2", "min-[760px]:top-auto", "min-[760px]:left-auto", "min-[760px]:translate-x-0"])
    );
    const box = holder.parentElement!;
    expect(classesOf(box)).toEqual(expect.arrayContaining(["relative", "h-[230px]", "min-[760px]:h-auto"]));
    // the box comes after the words in the document, so on a phone it is below the buttons
    const button = screen.getByRole("button", { name: "แชทผ่าน LINE" });
    expect(button.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("on a phone starts 14px under the LINE button (mt-3.5, as the approved mockup has it), and from 760px with no gap", () => {
    const { container } = render(<HomeLastCall />);
    const box = container.querySelector("img")!.parentElement!.parentElement!;
    expect(classesOf(box)).toEqual(expect.arrayContaining(["mt-3.5", "min-[760px]:mt-0"]));
    expect(classesOf(box)).not.toContain("mt-2");
  });
});

describe("HomeLastCall — the source", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/home/HomeLastCall.tsx"), "utf8");

  it("uses the variables, never a hex code, and the home width", () => {
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/section-wrapper|Clients|15\+|500\+|598bhfvv|LINE_OA_ID/);
    expect(src).toContain("CONTENT_WIDTH");
  });

  it("opens the LINE contact the way the hero does: useLineContact and LineQrModal", () => {
    expect(src).toMatch(/useLineContact\(\)/);
    expect(src).toContain("<LineQrModal");
    expect(src).toContain("LineBadge");
  });

  it("draws its h2 with Phrases", () => {
    expect(src).toMatch(/<Phrases text=\{t\(translations\.home\.lastCallTitle\)\} \/>/);
  });

  it("says in a comment that maintenance mode needs nothing here", () => {
    expect(src).toMatch(/MaintenanceOverlay/);
  });
});
