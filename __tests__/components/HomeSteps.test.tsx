/**
 * The home page's "four easy steps" (app/components/home/HomeSteps.tsx): a navy
 * panel with an ordered list. The big numbers are decoration (aria-hidden): the
 * <ol> already says the order.
 */
import { render, screen, cleanup, within } from "@testing-library/react";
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

import HomeSteps from "@/app/components/home/HomeSteps";
import { translations } from "@/app/i18n/translations";
import { CONTENT_WIDTH } from "@/app/components/home/homeStyles";

afterEach(() => {
  cleanup();
  currentLang = "th";
});

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

const STEPS_TH = [
  ["บอกงานที่ต้องทดสอบ", "วัสดุ มาตรฐาน หรือปัญหาที่เจอ"],
  ["รับคำแนะนำและใบเสนอราคา", "เราช่วยเลือกรุ่นที่ตรงกับงาน"],
  ["ติดตั้งและสอนการใช้งาน", "ทีมงานไปถึงที่ทั่วประเทศ"],
  ["ดูแลต่อเนื่อง", "ซ่อมบำรุงและสอบเทียบ หลังการขาย"],
];

describe("HomeSteps", () => {
  it("is a white section with a bottom padding only, the home width inside, and a navy panel", () => {
    const { container } = render(<HomeSteps />);
    const section = container.querySelector("section")!;
    const classes = classesOf(section);
    expect(classes).toEqual(expect.arrayContaining(["bg-white", "pb-14", "min-[760px]:pb-24"]));
    expect(classes.filter((c) => /^(py|pt)-/.test(c) || /^min-\[\d+px\]:(py|pt)-/.test(c))).toEqual([]);

    const wrapper = section.firstElementChild!;
    for (const c of CONTENT_WIDTH.split(" ")) expect(classesOf(wrapper)).toContain(c);

    const panel = wrapper.firstElementChild!;
    expect(classesOf(panel)).toEqual(
      expect.arrayContaining([
        "bg-[var(--brand-navy)]",
        "rounded-[14px]",
        "px-[22px]",
        "pt-9",
        "pb-[22px]",
        "min-[760px]:px-[52px]",
        "min-[760px]:pt-14",
        "min-[760px]:pb-[52px]",
      ])
    );
  });

  it("has the white h2 'เริ่มต้นง่าย 4 ขั้นตอน', 28px on a phone and 40px from 760px", () => {
    render(<HomeSteps />);
    const h2 = screen.getByRole("heading", { level: 2 });
    expect(h2).toHaveTextContent("เริ่มต้นง่าย 4 ขั้นตอน");
    expect(classesOf(h2)).toEqual(
      expect.arrayContaining(["text-[28px]", "min-[760px]:text-[40px]", "font-bold", "text-white"])
    );
  });

  it("is an ordered list of four steps, in order", () => {
    render(<HomeSteps />);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("OL");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    items.forEach((li, i) => {
      expect(within(li).getByRole("heading", { level: 3 })).toHaveTextContent(STEPS_TH[i][0]);
      expect(li).toHaveTextContent(STEPS_TH[i][1]);
    });
    // The words come from the table, in the same order.
    expect(translations.home.steps.map((s) => [s.title.th, s.text.th])).toEqual(STEPS_TH);
  });

  it("hides the big numbers from screen readers: the list says the order", () => {
    render(<HomeSteps />);
    const items = screen.getAllByRole("listitem");
    items.forEach((li, i) => {
      const hidden = li.querySelectorAll('[aria-hidden="true"]');
      expect(hidden).toHaveLength(1);
      expect(hidden[0].textContent).toBe(String(i + 1));
      expect(classesOf(hidden[0])).toEqual(
        expect.arrayContaining(["font-bold", "text-[var(--brand-orange-on-navy)]", "text-[34px]", "min-[760px]:text-[44px]"])
      );
    });
    // And the number is not in the heading or the text a reader hears.
    for (const h3 of screen.getAllByRole("heading", { level: 3 })) expect(h3.textContent).not.toMatch(/^\d/);
  });

  it("colours: heading white, text the quiet navy-ground colour, lines the navy line", () => {
    render(<HomeSteps />);
    const items = screen.getAllByRole("listitem");
    for (const li of items) {
      expect(classesOf(within(li).getByRole("heading", { level: 3 }))).toEqual(
        expect.arrayContaining(["text-white", "font-bold"])
      );
      const text = li.querySelector("p")!;
      expect(classesOf(text)).toContain("text-[var(--brand-on-navy-soft)]");
      expect(classesOf(li)).toContain("border-[var(--brand-navy-line)]");
    }
  });

  it("is one column on a phone, two from 760px (48px between), four from 1000px", () => {
    render(<HomeSteps />);
    expect(classesOf(screen.getByRole("list"))).toEqual(
      expect.arrayContaining(["grid", "grid-cols-1", "min-[760px]:grid-cols-2", "min-[760px]:gap-x-12", "min-[1000px]:grid-cols-4", "min-[1000px]:gap-x-0"])
    );
  });

  it("puts a line above each step on a phone and at 760px, and a line at the left of the 2nd to 4th from 1000px", () => {
    render(<HomeSteps />);
    const items = screen.getAllByRole("listitem");
    for (const li of items) {
      expect(classesOf(li)).toEqual(expect.arrayContaining(["border-t", "min-[1000px]:border-t-0", "min-[1000px]:border-l"]));
    }
    // the first has no line at its left and no left padding; the others have 28px
    expect(classesOf(items[0])).toEqual(expect.arrayContaining(["min-[1000px]:first:border-l-0", "min-[1000px]:first:pl-0"]));
    for (const li of items) expect(classesOf(li)).toContain("min-[1000px]:px-7");
  });

  it("is a row beside the words on a phone, the number above the words from 760px", () => {
    render(<HomeSteps />);
    const li = screen.getAllByRole("listitem")[0];
    expect(classesOf(li)).toEqual(expect.arrayContaining(["flex", "gap-[18px]", "min-[760px]:block"]));
    const number = li.querySelector('[aria-hidden="true"]')!;
    expect(classesOf(number)).toEqual(expect.arrayContaining(["min-w-[38px]", "min-[760px]:mb-3", "min-[1000px]:mb-[18px]"]));
  });

  it("shares the rows of the headings and the texts with a subgrid, not a fixed height", () => {
    const { container } = render(<HomeSteps />);
    const li = screen.getAllByRole("listitem")[0];
    expect(classesOf(li)).toEqual(
      expect.arrayContaining(["min-[1000px]:grid", "min-[1000px]:row-span-3", "min-[1000px]:grid-rows-subgrid", "min-[1000px]:gap-y-0"])
    );
    // the wrapper round the words disappears from 1000px, so the heading and the text are grid rows
    const wrapper = within(li).getByRole("heading", { level: 3 }).parentElement!;
    expect(classesOf(wrapper)).toContain("min-[1000px]:contents");
    expect(wrapper.querySelector("p")).not.toBeNull();
    expect(container.innerHTML).not.toMatch(/min-h-\[?\d/);
    expect(container.innerHTML).not.toMatch(/min-h-\[2\.7em\]/);
  });

  it("breaks the texts only between phrases: step 4 moves 'หลังการขาย' down whole, never 'หลัง / การขาย'", () => {
    render(<HomeSteps />);
    const texts = screen.getAllByRole("listitem").map((li) => li.querySelector("p")!);
    // every text is drawn as phrases (inline-block spans), cut at its spaces
    for (const p of texts) {
      const spans = Array.from(p.querySelectorAll("span"));
      expect(spans.length).toBeGreaterThan(0);
      for (const span of spans) expect(classesOf(span)).toContain("inline-block");
    }
    expect(Array.from(texts[3].querySelectorAll("span")).map((s) => s.textContent)).toEqual(["ซ่อมบำรุงและสอบเทียบ", "หลังการขาย"]);
    expect(Array.from(texts[0].querySelectorAll("span")).map((s) => s.textContent)).toEqual(["วัสดุ", "มาตรฐาน", "หรือปัญหาที่เจอ"]);
    // and the words themselves are unchanged
    texts.forEach((p, i) => expect(p.textContent).toBe(STEPS_TH[i][1]));
    // the parent keeps text-pretty
    for (const p of texts) expect(classesOf(p)).toContain("text-pretty");
  });

  it("keeps a Chinese text, which has no space at all, as ONE phrase that can wrap inside itself", () => {
    currentLang = "zh";
    render(<HomeSteps />);
    for (const li of screen.getAllByRole("listitem")) {
      const spans = li.querySelectorAll("p span");
      expect(spans).toHaveLength(1);
      expect(classesOf(spans[0])).toContain("inline-block");
      expect(classesOf(spans[0])).not.toContain("whitespace-nowrap");
    }
  });

  it("is in all three languages", () => {
    currentLang = "en";
    render(<HomeSteps />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Four easy steps to get started");
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Tell us what you test",
      "Get advice and a quotation",
      "Installation and training",
      "Continued care",
    ]);
    expect(screen.getAllByRole("listitem")[2]).toHaveTextContent("Our team comes to you, anywhere in Thailand");
    cleanup();
    currentLang = "zh";
    render(<HomeSteps />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("简单四步，轻松开始");
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "告诉我们您的测试需求",
      "获取建议与报价",
      "安装与培训",
      "持续服务",
    ]);
  });

  it("has no hex colour, no old wrapper class and no Clients in its source", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/home/HomeSteps.tsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/section-wrapper|Clients|15\+|500\+/);
    expect(src).toContain("CONTENT_WIDTH");
  });
});
