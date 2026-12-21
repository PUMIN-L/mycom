/**
 * The public /contact page (redesigned 2026-12-17): a header with the product
 * photos, the contact channels (the LINE Official Account first), the company
 * card and the form.
 *
 * Owner's rules this pins: LINE is the Official Account only (no PERSONAL LINE ID;
 * the Official Account's own ID, LINE_OA_ID, is shown in its card); the
 * business hours, legal name and tax id are shown; the photos come from the
 * products; and NO MAP — this is a service-area business, customers never come
 * to the premises. The form's behaviour is unchanged, so its tests live next to
 * its honeypot test (ContactFormHoneypot.test.tsx), which still passes as it was.
 */
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

const state = vi.hoisted(() => ({ lang: "th" as "th" | "en" | "zh" }));
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: state.lang, setLang: vi.fn() }),
  useT: () => (o: Record<string, string> | undefined) => o?.[state.lang] ?? o?.th ?? "",
}));

import Contact from "@/app/components/Contact";
import { LINE_URL, LINE_OA_ID, LINE_QR_IMAGE } from "@/app/lib/contact";
import { translations } from "@/app/i18n/translations";
import { formatTaxId } from "@/app/lib/thaiTaxId";
import type { ContactProductPhoto } from "@/app/lib/contactShowcase";

afterEach(() => {
  cleanup();
  state.lang = "th";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const HOURS_TH = "จันทร์–ศุกร์ 08.30–17.00 น.";
const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

const PHOTOS: ContactProductPhoto[] = Array.from({ length: 6 }, (_, i) => ({
  id: `p${i + 1}`,
  image: `https://res.cloudinary.com/demo/image/upload/v1/p${i + 1}.jpg`,
  // Alternate the two kinds of address a product has: its content page, or the gateway.
  href: i % 2 === 0 ? `/showcase/content-${i + 1}` : `/showcase/product/p${i + 1}`,
  title_th: `เครื่องทดสอบ ${i + 1}`,
  title_en: `Tester ${i + 1}`,
  title_zh: `测试仪 ${i + 1}`,
}));

const props = {
  email: "sales@profinlab.co.th",
  phone: "02-123-4567, 081-234-5678",
  address: "93 ซอยงามวงศ์วาน 6 นนทบุรี",
};

function renderContact(over: Partial<React.ComponentProps<typeof Contact>> = {}) {
  return render(<Contact {...props} photos={PHOTOS} {...over} />);
}

describe("Contact page — the header", () => {
  it("is one <section id=contact> with exactly one <h1>, the page title", () => {
    const { container } = renderContact();
    expect(container.firstElementChild?.tagName).toBe("SECTION");
    expect(container.firstElementChild?.id).toBe("contact");
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent(translations.contact.title.th);
  });

  it("no longer carries the hard-coded English heading", () => {
    const { container } = renderContact();
    expect(container.textContent).not.toContain("Get in Touch");
    const source = fs.readFileSync(path.resolve(__dirname, "../../app/components/Contact.tsx"), "utf8");
    expect(source).not.toContain("Get in Touch");
  });

  it("says it serves customers on site nationwide, and when it is open", () => {
    renderContact();
    expect(screen.getAllByText("ให้บริการถึงที่ทั่วประเทศ").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(HOURS_TH).length).toBeGreaterThanOrEqual(1);
  });
});

describe("Contact page — LINE Official Account", () => {
  it("has an add-friend link that opens the Official Account in a new tab", () => {
    renderContact();
    const add = screen.getByRole("link", { name: "เพิ่มเพื่อน LINE Official" });
    expect(add.getAttribute("href")).toBe(LINE_URL);
    expect(add).toHaveAttribute("target", "_blank");
    expect(add.getAttribute("rel")).toContain("noopener");
  });

  it("shows the owner's QR image as it is, with the scan hint", () => {
    renderContact();
    const qr = screen.getByRole("img", { name: "LINE Official QR Code" });
    expect(qr.getAttribute("src")).toContain(LINE_QR_IMAGE);
    expect(qr.getAttribute("src")).not.toContain("/_next/image");
    expect(screen.getByText("สแกน QR Code ด้วยแอป LINE")).toBeInTheDocument();
  });

  it("is marked as the recommended channel", () => {
    renderContact();
    expect(screen.getByText("แนะนำ")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "LINE Official" })).toBeInTheDocument();
  });

  describe("the Official Account's own LINE ID", () => {
    const lineCard = () => screen.getByRole("heading", { name: "LINE Official" }).closest(".rounded-3xl") as HTMLElement;

    it("is shown in the LINE card as 'LINE ID:' and the ID, in its own select-all span", () => {
      renderContact();
      expect(LINE_OA_ID).toBe("@598bhfvv");
      const label = within(lineCard()).getByText("LINE ID:");
      const id = within(lineCard()).getByText(LINE_OA_ID);
      expect(label).toContainElement(id);
      expect(id.tagName).toBe("SPAN");
      expect(classesOf(id)).toEqual(
        expect.arrayContaining(["select-all", "font-bold", "whitespace-nowrap", "text-[var(--brand-navy)]"])
      );
      expect(classesOf(label)).toEqual(expect.arrayContaining(["text-base", "text-[var(--text-muted)]"]));
    });

    it("sits in the text column under the card's paragraph, NOT in the QR box that a phone hides", () => {
      renderContact();
      const label = within(lineCard()).getByText("LINE ID:");
      // A phone cannot scan its own screen: it is where the ID helps most, so it must not be in `hidden sm:block`.
      expect(label.closest(".hidden")).toBeNull();
      const qrBox = screen.getByRole("img", { name: "LINE Official QR Code" }).closest(".hidden") as HTMLElement;
      expect(qrBox).not.toContainElement(label);

      const paragraph = screen.getByText(translations.contact.lineText.th);
      expect(classesOf(paragraph)).toContain("leading-relaxed");
      const column = paragraph.parentElement as HTMLElement;
      expect(classesOf(column)).toEqual(expect.arrayContaining(["flex-1", "min-w-0"]));
      expect(column).toContainElement(label);
      expect(classesOf(label)).toContain("mt-3");
      // The ID line comes right after the paragraph, and the QR box is the column's sibling.
      expect(paragraph.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(column.nextElementSibling).toBe(qrBox);
    });

    it.each(["en", "zh"] as const)("reads 'LINE ID:' in %s too", (lang) => {
      state.lang = lang;
      renderContact();
      expect(within(lineCard()).getByText("LINE ID:")).toBeInTheDocument();
      expect(within(lineCard()).getByText(LINE_OA_ID)).toBeInTheDocument();
    });

    it("adds no copy button and no second link", () => {
      renderContact();
      expect(within(lineCard()).queryByRole("button")).toBeNull();
      expect(within(lineCard()).getAllByRole("link")).toHaveLength(1);
    });
  });

  it("has no personal LINE ID anywhere, and no QR modal to open", () => {
    const { container } = renderContact();
    expect(container.innerHTML).not.toMatch(/puminkmutnb|@puminkmutnb|line:\/\/|line\.me\/ti\/p/);
    expect(screen.queryByRole("button", { name: "LINE Official" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the page does not use the QR modal or its hook (they stay for the Hero and Footer)", () => {
    const source = fs.readFileSync(path.resolve(__dirname, "../../app/components/Contact.tsx"), "utf8");
    expect(source).not.toContain("LineQrModal");
    expect(source).not.toContain("useLineContact");
    // One QR image only: nextConfigImages.test.ts checks it is unoptimized.
    expect(source.split("src={LINE_QR_IMAGE}")).toHaveLength(2);
  });
});

describe("Contact page — phone and email", () => {
  it("links each phone number with tel:", () => {
    renderContact();
    expect(screen.getByRole("link", { name: "02-123-4567" })).toHaveAttribute("href", "tel:+6621234567");
    expect(screen.getByRole("link", { name: "081-234-5678" })).toHaveAttribute("href", "tel:+66812345678");
    expect(screen.getByRole("heading", { name: "โทรศัพท์" })).toBeInTheDocument();
  });

  it("leaves the phone card out when the phone is blank", () => {
    const { container } = renderContact({ phone: "" });
    expect(container.querySelector('a[href^="tel:"]')).toBeNull();
    expect(screen.queryByRole("heading", { name: "โทรศัพท์" })).toBeNull();
    // The other cards are still there.
    expect(screen.getByRole("heading", { name: "อีเมล" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "เพิ่มเพื่อน LINE Official" })).toBeInTheDocument();
  });

  it("also leaves it out when the phone is only spaces", () => {
    const { container } = renderContact({ phone: "   " });
    expect(container.querySelector('a[href^="tel:"]')).toBeNull();
    expect(screen.queryByRole("heading", { name: "โทรศัพท์" })).toBeNull();
  });

  it("links the email with mailto: and lets a long address wrap", () => {
    renderContact();
    const mail = screen.getByRole("link", { name: props.email });
    expect(mail).toHaveAttribute("href", `mailto:${props.email}`);
    expect(classesOf(mail)).toContain("break-all");
    expect(screen.getByText("ส่งรายละเอียดหรือไฟล์แนบได้ทางอีเมล")).toBeInTheDocument();
  });
});

describe("Contact page — the company card", () => {
  it("shows the legal name, the formatted tax id, the address and the hours", () => {
    const { container } = renderContact();
    const list = container.querySelector("dl")!;
    expect(list).not.toBeNull();
    const card = within(list as HTMLElement);
    expect(card.getByText("บริษัท โปรฟิน แล็บสเกล จำกัด")).toBeInTheDocument();
    expect(card.getByText(formatTaxId("0125569024424"))).toBeInTheDocument();
    expect(formatTaxId("0125569024424")).toBe("0-1255-69024-42-4");
    expect(card.getByText(props.address)).toBeInTheDocument();
    expect(card.getByText(HOURS_TH)).toBeInTheDocument();
    expect(card.getByText("ที่อยู่")).toBeInTheDocument();
  });

  it("leaves the address row out when there is no address", () => {
    const { container } = renderContact({ address: "" });
    expect(within(container.querySelector("dl") as HTMLElement).queryByText("ที่อยู่")).toBeNull();
    // Nothing else is lost.
    expect(screen.getByText("บริษัท โปรฟิน แล็บสเกล จำกัด")).toBeInTheDocument();
  });

  it("says in the card that it serves customers at their own site", () => {
    renderContact();
    expect(
      screen.getByText("จัดส่ง ติดตั้ง สอนการใช้งาน และซ่อมบำรุงถึงสถานที่ของลูกค้าทั่วประเทศ")
    ).toBeInTheDocument();
  });

  it("has no map and no way to 'come here': customers are visited, not the other way round", () => {
    const { container } = renderContact();
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector('a[href*="google.com/maps"], a[href*="maps.google"], a[href*="goo.gl/maps"]')).toBeNull();
    expect(container.textContent).not.toMatch(/แผนที่|Google Maps|visit us|เยี่ยมชม/i);
  });
});

describe("Contact page — the product photos", () => {
  it("shows six photos, each a link to its product with the product's name", () => {
    renderContact();
    for (const p of PHOTOS) {
      const link = screen.getByRole("link", { name: p.title_th });
      expect(link.getAttribute("href")).toBe(p.href);
      expect(link.getAttribute("title")).toBe(p.title_th);
      expect(link.querySelector("img")).not.toBeNull();
    }
  });

  it("keeps the first row on a phone and hides the second row until sm", () => {
    renderContact();
    PHOTOS.forEach((p, i) => {
      const classes = classesOf(screen.getByRole("link", { name: p.title_th }));
      if (i < 3) {
        expect(classes).toContain("block");
        expect(classes).not.toContain("hidden");
      } else {
        expect(classes).toEqual(expect.arrayContaining(["hidden", "sm:block"]));
        expect(classes).not.toContain("block");
      }
    });
  });

  it("sits every photo in the same white rounded frame, the picture contained", () => {
    renderContact();
    for (const p of PHOTOS) {
      const link = screen.getByRole("link", { name: p.title_th });
      expect(classesOf(link)).toEqual(
        expect.arrayContaining(["aspect-square", "overflow-hidden", "rounded-2xl", "border", "bg-white"])
      );
      expect(classesOf(link.querySelector("img"))).toContain("object-contain");
    }
  });

  it("staggers only the middle column, from lg, and never moves on hover", () => {
    renderContact();
    PHOTOS.forEach((p, i) => {
      const classes = classesOf(screen.getByRole("link", { name: p.title_th }));
      if (i % 3 === 1) expect(classes).toContain("lg:translate-y-6");
      else expect(classes.some((c) => c.includes("translate"))).toBe(false);
      expect(classes.some((c) => c.startsWith("hover:") && /translate|-mt-/.test(c))).toBe(false);
    });
  });

  it("links on to the whole catalogue", () => {
    renderContact();
    expect(screen.getByRole("link", { name: /ดูสินค้าทั้งหมด/ })).toHaveAttribute("href", "/products");
    expect(screen.getByText("ตัวอย่างเครื่องมือที่เราจำหน่ายและให้บริการ")).toBeInTheDocument();
  });

  // The caption stands on the header band, --brand-tint since the orange change:
  // --text-muted (#717171) is 4.49:1 there, just under 4.5, the soft text 5.8.
  it("the caption under the photos is the soft text colour, size as before", () => {
    renderContact();
    const caption = classesOf(screen.getByText("ตัวอย่างเครื่องมือที่เราจำหน่ายและให้บริการ"));
    expect(caption).toEqual(expect.arrayContaining(["text-sm", "text-[var(--brand-text-soft)]"]));
    expect(caption).not.toContain("text-[var(--text-muted)]");
  });

  it("shows three photos when only three are given, and the rest of the page is whole", () => {
    renderContact({ photos: PHOTOS.slice(0, 3) });
    expect(screen.getAllByRole("link").filter((a) => /^\/showcase\//.test(a.getAttribute("href") ?? ""))).toHaveLength(3);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("shows no photo, no caption and no catalogue link when there are none", () => {
    const { container } = renderContact({ photos: [] });
    expect(container.querySelector('a[href^="/showcase"]')).toBeNull();
    expect(container.querySelector('a[href="/products"]')).toBeNull();
    expect(screen.queryByText("ตัวอย่างเครื่องมือที่เราจำหน่ายและให้บริการ")).toBeNull();
    // The rest of the header and the page are all there.
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "เพิ่มเพื่อน LINE Official" })).toBeInTheDocument();
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("works with no photos prop at all (the page before the catalog was read)", () => {
    const { container } = render(<Contact {...props} />);
    expect(container.querySelector('a[href^="/showcase"]')).toBeNull();
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("is named in the visitor's language, falling back to Thai for a missing translation", () => {
    state.lang = "en";
    const withGap = PHOTOS.map((p, i) => (i === 0 ? { ...p, title_en: "" } : p));
    renderContact({ photos: withGap });
    expect(screen.getByRole("link", { name: "Tester 2" })).toHaveAttribute("href", PHOTOS[1].href);
    expect(screen.getByRole("link", { name: "เครื่องทดสอบ 1" })).toHaveAttribute("href", PHOTOS[0].href);

    cleanup();
    state.lang = "zh";
    renderContact();
    expect(screen.getByRole("link", { name: "测试仪 3" })).toHaveAttribute("href", PHOTOS[2].href);
  });

  it("uses SkeletonImage, never next/image directly", () => {
    const source = fs.readFileSync(path.resolve(__dirname, "../../app/components/ContactProductPhotos.tsx"), "utf8");
    expect(source).toContain("SkeletonImage");
    expect(source).not.toMatch(/from ["']next\/image["']/);
  });
});

describe("Contact page — the form's fields", () => {
  const FIELDS: [string, string][] = [
    ["ชื่อ-นามสกุล", "contact-name"],
    ["อีเมล", "contact-email"],
    ["เบอร์โทร", "contact-phone"],
    ["หัวข้อ", "contact-subject"],
    ["ข้อความ", "contact-message"],
  ];

  it.each(FIELDS)("the visible label %s is tied to its field %s", (label, id) => {
    renderContact();
    const field = screen.getByLabelText(label);
    expect(field.id).toBe(id);
    expect(field).toBeRequired();
  });

  it("keeps each field's type", () => {
    renderContact();
    expect(screen.getByLabelText("ชื่อ-นามสกุล")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("อีเมล")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("เบอร์โทร")).toHaveAttribute("type", "tel");
    expect(screen.getByLabelText("หัวข้อ")).toHaveAttribute("type", "text");
    const message = screen.getByLabelText("ข้อความ");
    expect(message.tagName).toBe("TEXTAREA");
    expect(message).toHaveAttribute("rows", "5");
    expect(classesOf(message)).toContain("resize-none");
  });

  it("lays them out name | email, phone | subject, message — in that DOM order", () => {
    const { container } = renderContact();
    const ids = Array.from(container.querySelectorAll("form [id^='contact-']")).map((el) => el.id);
    expect(ids).toEqual(["contact-name", "contact-email", "contact-phone", "contact-subject", "contact-message"]);
  });

  it("gives no visible field a name, so only the spam trap has one", () => {
    const { container } = renderContact();
    const named = Array.from(container.querySelectorAll("form [name]"));
    expect(named).toHaveLength(1);
    expect(named[0].closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("has the form heading and hint, and ONE submit button", () => {
    const { container } = renderContact();
    expect(screen.getByRole("heading", { name: "ส่งข้อความถึงเรา" })).toBeInTheDocument();
    expect(screen.getByText("กรอกข้อมูลด้านล่าง แล้วเราจะติดต่อกลับในเวลาทำการ")).toBeInTheDocument();
    expect(container.querySelectorAll('button[type="submit"]')).toHaveLength(1);
  });

  it("the form sits directly in its white card", () => {
    const { container } = renderContact();
    const card = container.querySelector("form")!.parentElement!;
    expect(classesOf(card)).toEqual(expect.arrayContaining(["rounded-3xl", "bg-white", "p-6", "sm:p-10"]));
  });
});

// The gold of this page became the home page's orange (2026-12-21). Colours
// only: a line, two round grounds and one hover, every size and shape as before.
describe("Contact page — the orange", () => {
  it("the 2px line under the title is a fill, so it is the bright orange", () => {
    const { container } = renderContact();
    const line = container.querySelector("h1")!.nextElementSibling!;
    expect(classesOf(line)).toEqual(expect.arrayContaining(["w-20", "h-[2px]", "mb-6", "bg-[var(--brand-orange)]"]));
    expect(classesOf(line)).not.toContain("bg-[var(--accent)]");
  });

  it("the round ground behind the phone and the email icon is the peach, the icon keeps the accent text colour", () => {
    const { container } = renderContact();
    const grounds = Array.from(container.querySelectorAll("div.h-12.w-12.rounded-full"));
    expect(grounds).toHaveLength(2); // phone and email (LINE's is a rounded square, in LINE's green)
    for (const ground of grounds) {
      expect(classesOf(ground)).toEqual(
        expect.arrayContaining(["inline-flex", "items-center", "justify-center", "bg-[var(--brand-peach)]", "text-[var(--accent)]"])
      );
      expect(classesOf(ground)).not.toContain("bg-[var(--accent)]/10");
    }
  });

  it("the submit button turns orange with navy words on hover, and holds its look while it is sending", () => {
    const { container } = renderContact();
    const button = classesOf(container.querySelector('button[type="submit"]'));
    expect(button).toEqual(
      expect.arrayContaining([
        "bg-[var(--brand-navy)]",
        "text-white",
        "hover:bg-[var(--brand-orange)]",
        "hover:text-[var(--brand-navy)]",
        "w-full",
        "rounded-xl",
        "py-4",
        "font-bold",
        "transition-colors",
      ])
    );
    expect(button).not.toContain("hover:bg-[var(--accent)]");
    // disabled (while sending): still half-faded navy, no flash of orange on hover
    expect(button).toEqual(
      expect.arrayContaining(["disabled:opacity-50", "disabled:hover:bg-[var(--brand-navy)]", "disabled:hover:text-white"])
    );
  });
});

describe("Contact page — no negative margins", () => {
  it("nothing under the section pulls itself up over what is above it", () => {
    const { container } = renderContact();
    const section = container.querySelector("section#contact")!;
    const offenders = [section, ...Array.from(section.querySelectorAll("*"))]
      .filter((el) => classesOf(el).some((c) => /(^|:)-mt-|mt-\[-/.test(c)))
      .map((el) => el.getAttribute("class"));
    expect(offenders).toEqual([]);
  });
});

// `.section-wrapper { padding: 0 1.5rem }` in app/globals.css is UNLAYERED CSS, and
// Tailwind v4's utilities live in `@layer utilities` — an unlayered rule beats a
// layered one whatever its specificity. So a padding utility on the same element as
// `section-wrapper` (py-12, md:py-16, pb-20 …) silently does nothing: the cards then
// touched the header band and the page ended right under the form. The vertical
// padding goes on an OUTER div, with `section-wrapper` alone on the inner one.
describe("Contact page — section-wrapper carries no padding utility of its own", () => {
  it("no element under the section has section-wrapper together with a p-, px-, py-, pt-, pb-, pl- or pr- class", () => {
    const { container } = renderContact();
    const wrappers = Array.from(container.querySelectorAll("section#contact .section-wrapper"));
    // Three bands: the header, the channels, the company and form. A guard that finds none passes for the wrong reason.
    expect(wrappers).toHaveLength(3);
    const offenders = wrappers
      .filter((el) => classesOf(el).some((c) => /^(?:[a-z]+:)?p[xytblr]?-/.test(c)))
      .map((el) => el.getAttribute("class"));
    expect(offenders).toEqual([]);
  });

  it("the channels and the company/form bands are spaced by an outer div", () => {
    const { container } = renderContact();
    const section = container.querySelector("section#contact")!;
    const [header, channels, company] = Array.from(section.children);
    expect(classesOf(header)).toEqual(expect.arrayContaining(["py-12", "md:py-20"]));
    expect(classesOf(channels)).toEqual(expect.arrayContaining(["py-12", "md:py-16"]));
    expect(classesOf(company)).toEqual(expect.arrayContaining(["pb-20", "md:pb-28"]));
    for (const band of [header, channels, company]) {
      expect(classesOf(band)).not.toContain("section-wrapper");
      expect(classesOf(band.firstElementChild)).toContain("section-wrapper");
    }
  });
});

// The channel row is four columns from lg: LINE (the QR beside its text) takes two,
// the phone and the email one each. In three equal columns the LINE text was squeezed
// into ~150px beside the QR and the other two cards stretched tall and empty.
describe("Contact page — the channel row", () => {
  const cardOf = (name: string) => screen.getByRole("heading", { name }).closest(".rounded-3xl") as HTMLElement;

  it("is four columns from lg", () => {
    renderContact();
    const grid = cardOf("LINE Official").parentElement!;
    expect(classesOf(grid)).toEqual(expect.arrayContaining(["grid", "gap-6", "lg:grid-cols-4"]));
    expect(classesOf(grid)).not.toContain("lg:grid-cols-3");
  });

  it("gives LINE two columns, and the phone and the email one each", () => {
    renderContact();
    expect(classesOf(cardOf("LINE Official"))).toContain("lg:col-span-2");
    expect(classesOf(cardOf("โทรศัพท์")).some((c) => c.includes("col-span"))).toBe(false);
    expect(classesOf(cardOf("อีเมล")).some((c) => c.includes("col-span"))).toBe(false);
  });

  it("with no phone, the email takes the two columns, so the row stays full", () => {
    renderContact({ phone: "" });
    expect(classesOf(cardOf("LINE Official"))).toContain("lg:col-span-2");
    expect(classesOf(cardOf("อีเมล"))).toContain("lg:col-span-2");
    expect(screen.queryByRole("heading", { name: "โทรศัพท์" })).toBeNull();
  });

  it("keeps the phone layout: the QR hidden below sm, the button full width", () => {
    renderContact();
    const qr = screen.getByRole("img", { name: "LINE Official QR Code" });
    expect(classesOf(qr.closest(".hidden"))).toEqual(expect.arrayContaining(["hidden", "sm:block"]));
    expect(classesOf(screen.getByRole("link", { name: "เพิ่มเพื่อน LINE Official" }))).toEqual(
      expect.arrayContaining(["flex", "w-full"])
    );
  });
});

// The form itself did not change — these pin its behaviour through the new DOM.
describe("Contact page — sending the form", () => {
  function fill() {
    fireEvent.change(screen.getByLabelText("ชื่อ-นามสกุล"), { target: { value: "สมชาย ใจดี" } });
    fireEvent.change(screen.getByLabelText("อีเมล"), { target: { value: "somchai@example.com" } });
    fireEvent.change(screen.getByLabelText("เบอร์โทร"), { target: { value: "0812345678" } });
    fireEvent.change(screen.getByLabelText("หัวข้อ"), { target: { value: "สอบถามราคา" } });
    fireEvent.change(screen.getByLabelText("ข้อความ"), { target: { value: "ขอใบเสนอราคา" } });
  }
  const send = () => screen.getByRole("button", { name: /^(ส่งข้อความ|กำลังส่ง\.\.\.|ส่งข้อความเรียบร้อยแล้ว!)$/ });

  it("shows the three texts on the button: send, sending, sent — and clears the form", async () => {
    let finish!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => (finish = resolve))));
    renderContact();
    fill();
    expect(send()).toHaveTextContent("ส่งข้อความ");
    expect(send()).not.toBeDisabled();

    fireEvent.click(send());
    await waitFor(() => expect(send()).toHaveTextContent("กำลังส่ง..."));
    expect(send()).toBeDisabled();

    await act(async () => finish(new Response(JSON.stringify({ success: true }), { status: 200 })));
    await waitFor(() => expect(send()).toHaveTextContent("ส่งข้อความเรียบร้อยแล้ว!"));
    expect(screen.getByLabelText("ชื่อ-นามสกุล")).toHaveValue("");
    expect(screen.getByLabelText("ข้อความ")).toHaveValue("");
  });

  // The reset timer is read off setTimeout rather than waited for: waitFor and fake timers do not mix.
  it("goes back to 'send' three seconds after it was sent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 })));
    const timeouts = vi.spyOn(globalThis, "setTimeout");
    renderContact();
    fill();
    fireEvent.click(send());
    await waitFor(() => expect(send()).toHaveTextContent("ส่งข้อความเรียบร้อยแล้ว!"));

    const reset = timeouts.mock.calls.find(([, ms]) => ms === 3000);
    expect(reset, "a 3000 ms reset timer").toBeDefined();
    act(() => (reset![0] as () => void)());
    expect(send()).toHaveTextContent("ส่งข้อความ");
    expect(send()).not.toHaveTextContent("เรียบร้อย");
    timeouts.mockRestore();
  });

  it("goes back to 'send' five seconds after an error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const timeouts = vi.spyOn(globalThis, "setTimeout");
    renderContact();
    fill();
    fireEvent.click(send());
    await screen.findByRole("alert");

    const reset = timeouts.mock.calls.find(([, ms]) => ms === 5000);
    expect(reset, "a 5000 ms reset timer").toBeDefined();
    act(() => (reset![0] as () => void)());
    expect(screen.queryByRole("alert")).toBeNull();
    timeouts.mockRestore();
  });

  it.each([
    ["too many requests (429)", () => new Response("{}", { status: 429 }), "ส่งข้อความบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่"],
    ["mail not set up (503)", () => new Response("{}", { status: 503 }), "ระบบส่งอีเมลยังไม่พร้อมใช้งาน กรุณาติดต่อผ่าน LINE"],
    [
      "a bad phone number",
      () => new Response(JSON.stringify({ error: "invalid_phone" }), { status: 400 }),
      "รูปแบบเบอร์โทรไม่ถูกต้อง (ต้องเป็นตัวเลข 9-10 หลัก)",
    ],
    ["any other failure", () => new Response("oops", { status: 500 }), "ส่งข้อความไม่สำเร็จ กรุณาลองใหม่"],
  ])("tells the visitor in words when it fails: %s", async (_name, response, message) => {
    vi.stubGlobal("fetch", vi.fn(async () => response()));
    renderContact();
    fill();
    fireEvent.click(send());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
  });

  it("tells the visitor when the network is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("offline");
    }));
    renderContact();
    fill();
    fireEvent.click(send());
    expect(await screen.findByRole("alert")).toHaveTextContent("ส่งข้อความไม่สำเร็จ กรุณาลองใหม่");
  });

  it("posts the same body to /api/contact as before", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    renderContact();
    fill();
    fireEvent.click(send());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/contact");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      name: "สมชาย ใจดี",
      email: "somchai@example.com",
      phone: "0812345678",
      subject: "สอบถามราคา",
      message: "ขอใบเสนอราคา",
      website: "",
    });
  });
});

describe("Contact page — in English and Chinese", () => {
  it("speaks English: the LINE button, the hours and the form", () => {
    state.lang = "en";
    renderContact();
    expect(screen.getByRole("link", { name: "Add us on LINE" })).toHaveAttribute("href", LINE_URL);
    expect(screen.getAllByText("Mon–Fri, 08:30–17:00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("heading", { name: "Send us a message" })).toBeInTheDocument();
    expect(screen.getByLabelText("Full Name")).toBeInTheDocument();
  });

  it("speaks Chinese", () => {
    state.lang = "zh";
    renderContact();
    expect(screen.getByRole("link", { name: "添加 LINE 好友" })).toHaveAttribute("href", LINE_URL);
    expect(screen.getAllByText("周一至周五 08:30–17:00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("heading", { name: "给我们留言" })).toBeInTheDocument();
  });
});

// Every visible string has all three languages — a missing one would show as a blank.
describe("the contact translations", () => {
  const NEW_KEYS = [
    "trustNationwide",
    "hoursLabel",
    "hoursValue",
    "lineRecommended",
    "lineText",
    "lineScan",
    "lineAddFriend",
    "emailHint",
    "companyTitle",
    "legalNameLabel",
    "taxIdLabel",
    "nationwideText",
    "formTitle",
    "formHint",
    "photosCaption",
    "photosAll",
  ];
  const block = translations.contact as unknown as Record<string, { th: string; en: string; zh: string }>;

  it.each(NEW_KEYS)("%s has Thai, English and Chinese", (key) => {
    expect(block[key], `${key} is missing`).toBeDefined();
    for (const lang of ["th", "en", "zh"] as const) {
      expect(block[key][lang].trim(), `${key}.${lang}`).not.toBe("");
    }
  });

  it("states the business hours exactly as the owner gave them", () => {
    expect(block.hoursValue.th).toBe("จันทร์–ศุกร์ 08.30–17.00 น.");
  });

  it("never names the old LINE ID", () => {
    expect(JSON.stringify(translations.contact)).not.toMatch(/puminkmutnb/);
  });
});
