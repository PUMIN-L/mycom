/**
 * Contact-info hiding during maintenance mode is deliberately SITE-WIDE —
 * every page Footer is mounted on (/, /contact, /catalog, /about,
 * /showcase/[id]), not just the two paths `MaintenanceOverlay` full-screen
 * blocks. `/catalog` etc. stay browsable on purpose, but every route to
 * actually reach the company (phone, LINE) disappears from them too.
 *
 * (An earlier version of this fix scoped the hiding to match the overlay's
 * blocked paths, on the assumption that a page left open should stay fully
 * open. The owner corrected that: the intent is the opposite.)
 *
 * The look (home page plan, step 4): a white footer with a thin line on top and
 * four columns — the brand, the menu, the three service pages, the contact —
 * in the site's new width, instead of the old dark area.
 */

import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import Footer from "@/app/components/Footer";
import BackToTopButton from "@/app/components/BackToTopButton";
import { CONTENT_WIDTH } from "@/app/components/home/homeStyles";
import { LINE_URL } from "@/app/lib/contact";
import { SERVICE_PAGES, servicePath } from "@/app/lib/servicePages";
import { translations } from "@/app/i18n/translations";

let mockPathname = "/";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));

let mockIsLoggedIn = false;
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: mockIsLoggedIn, user: null, logout: vi.fn() }),
}));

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

const BASE_PROPS = { email: "sales@profinlab.co.th", phone: "02-000-0000", address: "บางกอก" };
let PROPS = { ...BASE_PROPS, maintenanceOn: false };

// The flag is a server-rendered prop now, not a client fetch.
function mockMaintenance(enabled: boolean) {
  PROPS = { ...BASE_PROPS, maintenanceOn: enabled };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ enabled }) })
  );
}

beforeEach(() => {
  mockPathname = "/";
  mockIsLoggedIn = false;
  currentLang = "th";
  PROPS = { ...BASE_PROPS, maintenanceOn: false };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The placeholder text Footer swaps in for a hidden contact block. */
const HIDDEN_TEXT = "ข้อมูลการติดต่อไม่พร้อมใช้งานในขณะนี้";
/** What the LINE link says (translations.hero.ctaLine, in Thai). */
const LINE_NAME = "แชทผ่าน LINE";

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);
const lineLink = () => screen.queryByRole("link", { name: LINE_NAME });
/** The title of a column: the paragraph with exactly this text that is not inside a link. */
const titleOf = (text: string) =>
  Array.from(document.querySelectorAll("footer p")).find((p) => p.textContent === text && !p.closest("a")) as HTMLElement;
/** The block of the contact column, found from its title. */
const contactBlock = () => titleOf("ติดต่อเรา").parentElement as HTMLElement;

describe("Footer — maintenance-mode contact hiding is site-wide", () => {
  it.each(["/", "/contact", "/catalog", "/about", "/showcase/some-product-id"])(
    "hides phone/email/LINE/address on %s when maintenance mode is on",
    async (path) => {
      mockPathname = path;
      mockMaintenance(true);
      const { container } = render(<Footer {...PROPS} />);

      await waitFor(() => expect(screen.getByText(HIDDEN_TEXT)).toBeInTheDocument());
      expect(screen.queryByText(PROPS.phone)).not.toBeInTheDocument();
      expect(screen.queryByText(PROPS.email)).not.toBeInTheDocument();
      // The LINE link is a link by its words; the e-mail and the numbers are mailto: and tel: links.
      expect(lineLink()).not.toBeInTheDocument();
      expect(container.querySelector(`a[href="${LINE_URL}"]`)).toBeNull();
      expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
      expect(container.querySelector('a[href^="tel:"]')).toBeNull();
      expect(container.textContent).not.toContain(PROPS.address);
    }
  );

  it("hides the contact block on first paint, with no network call at all", () => {
    // Footer used to fetch the flag on mount, starting from "not in maintenance"
    // — so the phone number and LINE id were painted on every page and then
    // removed. Nothing here is awaited on purpose: the hidden state must be true
    // of the very first render, and a re-added fetch would fail this.
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    PROPS = { ...BASE_PROPS, maintenanceOn: true };

    const { container } = render(<Footer {...PROPS} />);

    expect(screen.getByText(HIDDEN_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(BASE_PROPS.phone)).not.toBeInTheDocument();
    expect(lineLink()).not.toBeInTheDocument();
    expect(container.querySelector('a[href^="mailto:"], a[href^="tel:"]')).toBeNull();
    expect(container.textContent).not.toContain(BASE_PROPS.address);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("puts the placeholder in the contact column, in place of all four details, and leaves the other columns alone", () => {
    PROPS = { ...BASE_PROPS, maintenanceOn: true };
    render(<Footer {...PROPS} />);

    expect(within(contactBlock()).getByText(HIDDEN_TEXT)).toBeInTheDocument();
    expect(within(contactBlock()).queryAllByRole("link")).toHaveLength(0);
    // the menu and the three services are not contact details: they stay
    expect(screen.getByRole("link", { name: "สินค้า" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ซ่อมบำรุงและสอบเทียบ" })).toBeInTheDocument();
  });

  it("shows contact info on / when maintenance mode is off", async () => {
    mockPathname = "/";
    mockMaintenance(false);
    render(<Footer {...PROPS} />);
    expect(screen.queryByText(HIDDEN_TEXT)).not.toBeInTheDocument();
    expect(screen.getByText(PROPS.phone)).toBeInTheDocument();
  });

  it("shows contact info on /catalog when maintenance mode is off", async () => {
    mockPathname = "/catalog";
    mockMaintenance(false);
    render(<Footer {...PROPS} />);
    expect(screen.queryByText(HIDDEN_TEXT)).not.toBeInTheDocument();
    expect(screen.getByText(PROPS.phone)).toBeInTheDocument();
  });

  it("shows contact info to a logged-in admin on every page, even while maintenance is on", async () => {
    mockIsLoggedIn = true;
    mockMaintenance(true);

    for (const path of ["/", "/catalog", "/about"]) {
      mockPathname = path;
      const { unmount, container } = render(<Footer {...PROPS} />);
      expect(screen.queryByText(HIDDEN_TEXT)).not.toBeInTheDocument();
      expect(screen.getByText(PROPS.phone)).toBeInTheDocument();
      expect(lineLink()).toBeInTheDocument();
      expect(container.querySelector('a[href^="mailto:"]')).not.toBeNull();
      expect(container.textContent).toContain(PROPS.address);
      unmount();
    }
  });
});

// The LINE icon in the Connect column used to be a bare app-scheme link, which
// does nothing at all on a desktop — the visitor clicked and got silence. It then
// behaved like the buttons on the home and contact pages; now the icon button and
// the "LINE Official" link are ONE link, "แชทผ่าน LINE", that does both.
describe("Footer — LINE link", () => {
  beforeEach(() => {
    PROPS = { ...BASE_PROPS, maintenanceOn: false };
    mockIsLoggedIn = false;
  });

  it("opens the QR modal on a desktop, and the link does not also go to its address", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
    render(<Footer {...PROPS} />);

    // fireEvent returns false when the click's default action (following the href) was cancelled.
    const followed = fireEvent.click(lineLink()!);
    expect(followed).toBe(false);

    // The modal's own copy — asserting on it proves the shared component opened,
    // not just that some state flipped.
    expect(await screen.findByText(/สแกน QR Code/)).toBeInTheDocument();
  });

  it("goes straight to the LINE app on a phone, without opening the modal", () => {
    // On a phone the https lin.ee link opens the LINE app itself, so the QR
    // would be useless there.
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)" });
    const assign = vi.fn();
    // A real-looking address: next/image (development) resolves the logo against window.location.href.
    vi.stubGlobal("location", { get href() { return "http://localhost/"; }, set href(v: string) { assign(v); } });

    render(<Footer {...PROPS} />);
    const followed = fireEvent.click(lineLink()!);

    expect(followed).toBe(false);
    expect(assign).toHaveBeenCalledWith(LINE_URL);
    expect(screen.queryByText(/สแกน QR Code/)).not.toBeInTheDocument();
  });

  it("is ONE link to the LINE Official Account that still works without JavaScript, with no personal LINE ID", () => {
    const { container } = render(<Footer {...PROPS} />);

    const links = Array.from(container.querySelectorAll("a")).filter((a) => a.getAttribute("href") === LINE_URL);
    expect(links).toHaveLength(1);
    const link = links[0];
    expect(link).toBe(lineLink());
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.getAttribute("rel")).toContain("noreferrer");
    expect(screen.queryByText(/@puminkmutnb/)).not.toBeInTheDocument();
    // the LINE ID is written by the pop-up only
    expect(container.textContent).not.toContain("@598bhfvv");
    // the old icon button and the old "LINE Official" words are gone
    expect(screen.queryByRole("button", { name: /LINE/ })).not.toBeInTheDocument();
    expect(screen.queryByText("LINE Official")).not.toBeInTheDocument();
  });

  it("wears the green LINE badge (a decoration) and is a 44px-tall link in the contact column", () => {
    render(<Footer {...PROPS} />);
    const link = lineLink()!;
    expect(contactBlock().contains(link)).toBe(true);
    const badge = link.querySelector('[aria-hidden="true"]');
    expect(badge).not.toBeNull();
    expect(classesOf(badge)).toEqual(expect.arrayContaining(["size-7", "rounded-[7px]"]));
    expect(classesOf(link)).toEqual(expect.arrayContaining(["flex", "min-h-11", "items-center"]));
  });

  it("offers neither link nor modal while maintenance mode is on", () => {
    // The modal is mounted unconditionally in Footer, so this checks the thing
    // that actually matters: with the link hidden there is no way to reach it,
    // and nothing renders on its own.
    PROPS = { ...BASE_PROPS, maintenanceOn: true };
    render(<Footer {...PROPS} />);

    expect(lineLink()).not.toBeInTheDocument();
    expect(screen.queryByText(/สแกน QR Code/)).not.toBeInTheDocument();
  });
});

describe("Footer — quick links", () => {
  it("links 'สินค้า' to the full catalog page, not the home grid", () => {
    // /products is what puts every product one click from any page; the
    // home page (/#products) shows only the categories and a few products.
    PROPS = { ...BASE_PROPS, maintenanceOn: false };
    render(<Footer {...PROPS} />);
    expect(screen.getByRole("link", { name: "สินค้า" }).getAttribute("href")).toBe("/products");
  });

  it("links 'บริการ' to the home page's services, from any page", () => {
    render(<Footer {...PROPS} />);
    expect(screen.getByRole("link", { name: "บริการ" }).getAttribute("href")).toBe("/#services");
  });

  it("the menu is the five pages, in this order — with no 'หน้าแรก': the logo is the way home", () => {
    render(<Footer {...PROPS} />);
    const nav = screen.getByRole("navigation", { name: "เมนู" });
    const items = within(nav).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["บริการ", "สินค้า", "แคตตาล็อก", "เกี่ยวกับเรา", "ติดต่อเรา"]);
    expect(within(nav).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/#services",
      "/products",
      "/catalog",
      "/about",
      "/contact",
    ]);
    expect(screen.queryByText("หน้าแรก")).not.toBeInTheDocument();
  });
});

describe("Footer — the three service pages (new: the footer had no link to them)", () => {
  const NAMES = ["จำหน่ายเครื่องมือทดสอบ", "ซ่อมบำรุงและสอบเทียบ", "ออกแบบและสร้างห้องแล็บ"];

  it("links each of the three service pages, in a navigation of their own, in the home page's order", () => {
    render(<Footer {...PROPS} />);
    const nav = screen.getByRole("navigation", { name: "บริการ" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(NAMES);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(SERVICE_PAGES.map((s) => servicePath(s.slug)));
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/services/equipment-sales",
      "/services/calibration-repair",
      "/services/lab-design-construction",
    ]);
  });

  it("lets a phone cut each Thai name in the one place the design cuts it — never inside a word", () => {
    const { container } = render(<Footer {...PROPS} />);
    const nav = container.querySelector('nav[aria-label="บริการ"]')!;
    const parts = Array.from(nav.querySelectorAll("a")).map((a) =>
      Array.from(a.querySelectorAll("span.inline-block")).map((s) => s.textContent)
    );
    expect(parts).toEqual([
      ["จำหน่าย", "เครื่องมือทดสอบ"],
      ["ซ่อมบำรุง", "และสอบเทียบ"],
      ["ออกแบบและ", "สร้างห้องแล็บ"],
    ]);
    // the phrases sit in ONE span inside the (flex) link — straight in it, each phrase would be a flex item of its own
    for (const a of Array.from(nav.querySelectorAll("a"))) expect(a.children).toHaveLength(1);
    // the cut is a <wbr>; no zero-width character reaches the page, so the name reads and copies as it was
    expect(nav.querySelectorAll("wbr")).toHaveLength(3);
    expect(nav.textContent).not.toContain("\u200b");
  });

  it("keeps the cuts in step with the names: each Thai title still starts with its cut", () => {
    const heads = ["จำหน่าย", "ซ่อมบำรุง", "ออกแบบและ"];
    translations.services.items.forEach((item, i) => expect(item.title.th.startsWith(heads[i])).toBe(true));
  });

  it("cuts a name that needs two lines into two even ones (text-balance), as the design does", () => {
    render(<Footer {...PROPS} />);
    const links = within(screen.getByRole("navigation", { name: "บริการ" })).getAllByRole("link");
    for (const a of links) expect(classesOf(a)).toContain("text-balance");
  });

  it("every one of the three is still there while maintenance mode is on (they are not contact details)", () => {
    PROPS = { ...BASE_PROPS, maintenanceOn: true };
    render(<Footer {...PROPS} />);
    for (const name of NAMES) expect(screen.getByRole("link", { name })).toBeInTheDocument();
  });
});

describe("Footer — the brand: the logo is the link home", () => {
  it("is ONE link to /, with the penguin logo (decoration) beside the company's names", () => {
    const { container } = render(<Footer {...PROPS} />);
    const homeLinks = Array.from(container.querySelectorAll("a")).filter((a) => a.getAttribute("href") === "/");
    expect(homeLinks).toHaveLength(1);
    const link = homeLinks[0];

    const img = link.querySelector("img")!;
    expect(img).not.toBeNull();
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("src")).toContain("profin-logo-3");
    expect(img).toHaveAttribute("width", "300");
    expect(img).toHaveAttribute("height", "548");
    // 44px tall, 40px on a phone, the width follows
    expect(classesOf(img)).toEqual(expect.arrayContaining(["h-10", "min-[760px]:h-11", "w-auto"]));

    expect(link).toHaveTextContent("PROFIN LAB SCALE");
    expect(link).toHaveTextContent("โปรฟิน แล็บสเกล");
    expect(classesOf(link)).toEqual(expect.arrayContaining(["flex", "min-h-11", "items-center", "gap-3"]));
  });

  it("writes the name 17px bold with wide letters, and the Thai name 14px and soft", () => {
    render(<Footer {...PROPS} />);
    const name = screen.getByText("PROFIN LAB SCALE");
    expect(classesOf(name)).toEqual(
      expect.arrayContaining(["text-[17px]", "font-bold", "tracking-[.06em]", "text-[var(--brand-navy)]"])
    );
    const thai = screen.getByText("โปรฟิน แล็บสเกล");
    expect(classesOf(thai)).toEqual(expect.arrayContaining(["text-[14px]", "text-[var(--brand-text-soft)]"]));
  });

  it("has no 'PF' square, no 'Premium Testing Equipments', no description paragraph, no 'Connect' column", () => {
    const { container } = render(<Footer {...PROPS} />);
    expect(screen.queryByText("PF")).not.toBeInTheDocument();
    expect(container.textContent).not.toContain("PF");
    expect(container.textContent).not.toMatch(/Premium Testing Equipments/i);
    expect(container.textContent).not.toContain("ผู้เชี่ยวชาญด้านเครื่องมือทดสอบ");
    expect(container.textContent).not.toContain("Connect");
    // the company's name is in the copyright line only (the logo carries the short names)
    expect(screen.queryByText("บริษัท โปรฟิน แล็บสเกล จำกัด")).not.toBeInTheDocument();
  });
});

describe("Footer — the contact column", () => {
  it("lists the numbers as tel: links, the e-mail as a mailto: link that can wrap, the address, then LINE", () => {
    PROPS = { ...BASE_PROPS, phone: "02-123-4567, 081-234-5678", maintenanceOn: false };
    render(<Footer {...PROPS} />);
    const block = contactBlock();

    expect(within(block).getByRole("link", { name: "02-123-4567" })).toHaveAttribute("href", "tel:+6621234567");
    expect(within(block).getByRole("link", { name: "081-234-5678" })).toHaveAttribute("href", "tel:+66812345678");

    const mail = within(block).getByRole("link", { name: PROPS.email });
    expect(mail).toHaveAttribute("href", `mailto:${PROPS.email}`);
    // a long address must wrap on a phone, not run off the screen
    expect(classesOf(mail)).toEqual(expect.arrayContaining(["break-all", "min-h-11"]));

    expect(within(block).getByText(PROPS.address)).toBeInTheDocument();

    // the order down the column: phone, e-mail, address, LINE
    const order = [
      within(block).getByRole("link", { name: "02-123-4567" }),
      mail,
      within(block).getByText(PROPS.address),
      lineLink()!,
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("draws the address in phrases, so a phone breaks it between its parts (\"ถนนงามวงศ์วาน\" / \"ตำบลบางเขน\"), never inside one", () => {
    const address = "เลขที่ 93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน ตำบลบางเขน";
    render(<Footer {...BASE_PROPS} address={address} maintenanceOn={false} />);
    const paragraph = Array.from(contactBlock().querySelectorAll("p")).find((p) => p.textContent === address)!;
    expect(paragraph).toBeTruthy();
    const parts = Array.from(paragraph.querySelectorAll("span.inline-block")).map((s) => s.textContent);
    expect(parts).toEqual(["เลขที่", "93", "ซอยงามวงศ์วาน", "6", "แยก", "19", "ถนนงามวงศ์วาน", "ตำบลบางเขน"]);
  });

  it("draws every phone number as a 44px-tall link too, so a thumb can hit it", () => {
    PROPS = { ...BASE_PROPS, phone: "02-123-4567, 081-234-5678", maintenanceOn: false };
    render(<Footer {...PROPS} />);
    for (const name of ["02-123-4567", "081-234-5678"]) {
      expect(classesOf(screen.getByRole("link", { name }))).toEqual(expect.arrayContaining(["min-h-11"]));
    }
  });

  it.each([
    ["phone", { phone: "" }],
    ["phone (only spaces)", { phone: "   " }],
    ["e-mail", { email: "" }],
    ["e-mail (only spaces)", { email: "  " }],
    ["address", { address: "" }],
    ["address (only spaces)", { address: "  " }],
  ])("draws no line at all for an empty %s", (_label, blank) => {
    const props = { ...BASE_PROPS, ...blank, maintenanceOn: false };
    const { container } = render(<Footer {...props} />);
    const block = contactBlock();

    // no empty row left behind: every element in the column that is not the badge says something
    const empty = Array.from(block.querySelectorAll("p, li, a, div, span")).filter(
      (el) => el.textContent!.trim() === "" && el.getAttribute("aria-hidden") !== "true" && !el.closest('[aria-hidden="true"]')
    );
    expect(empty).toEqual([]);

    if ("phone" in blank) expect(container.querySelector('a[href^="tel:"]')).toBeNull();
    else expect(container.querySelector('a[href^="tel:"]')).not.toBeNull();
    if ("email" in blank) expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    else expect(container.querySelector('a[href^="mailto:"]')).not.toBeNull();
    if ("address" in blank) expect(block.textContent).not.toContain(BASE_PROPS.address);
    else expect(block.textContent).toContain(BASE_PROPS.address);
    // and the LINE link is not one of the three: it stays
    expect(lineLink()).toBeInTheDocument();
  });

  it("with all three empty, the column still has its title and the LINE link (and the placeholder is NOT shown)", () => {
    const { container } = render(<Footer email="" phone="" address="" maintenanceOn={false} />);
    expect(screen.queryByText(HIDDEN_TEXT)).not.toBeInTheDocument();
    expect(container.querySelector('a[href^="tel:"], a[href^="mailto:"]')).toBeNull();
    expect(titleOf("ติดต่อเรา")).toBeInTheDocument();
    expect(lineLink()).toBeInTheDocument();
  });
});

describe("Footer — the look: white ground, a line on top, the new width, four columns", () => {
  it("is white with a 1px line of the site's colour on top — nothing of the old dark area", () => {
    const { container } = render(<Footer {...PROPS} />);
    const footer = container.querySelector("footer")!;
    expect(classesOf(footer)).toEqual(expect.arrayContaining(["bg-white", "border-t", "border-[var(--brand-line)]"]));
    expect(footer.className).not.toContain("bg-[#2d2e38]");
    expect(footer.className).not.toContain("text-white");
    expect(footer.className).not.toMatch(/\bpt-24\b|\bpb-12\b/);
  });

  it("keeps the site's new width, with 56px above and 28px below", () => {
    // CONTENT_WIDTH (components/home/homeStyles.ts) is the width of the new pages; the old footer used section-wrapper.
    const { container } = render(<Footer {...PROPS} />);
    const wrapper = container.querySelector("footer")!.firstElementChild!;
    for (const c of CONTENT_WIDTH.split(" ")) expect(classesOf(wrapper)).toContain(c);
    expect(classesOf(wrapper)).toEqual(expect.arrayContaining(["pt-14", "pb-7"]));
    expect(classesOf(wrapper)).not.toContain("section-wrapper");
  });

  it("is four columns from 1000px (1.3fr 1fr 1.2fr 1.3fr, 40px apart) and two below; brand and contact take both on a phone", () => {
    const { container } = render(<Footer {...PROPS} />);
    const grid = container.querySelector("footer")!.firstElementChild!.firstElementChild!;
    expect(classesOf(grid)).toEqual(
      expect.arrayContaining([
        "grid",
        "grid-cols-2",
        "gap-x-5",
        "gap-y-2",
        "min-[760px]:gap-x-10",
        "min-[760px]:gap-y-7",
        "min-[1000px]:grid-cols-[1.3fr_1fr_1.2fr_1.3fr]",
        "min-[1000px]:gap-10",
      ])
    );
    // the four columns, in this order: brand, menu, services, contact
    expect(grid.children).toHaveLength(4);
    const [brand, menu, services, contact] = Array.from(grid.children);
    expect(brand.querySelector('a[href="/"]')).not.toBeNull();
    expect(menu.tagName).toBe("NAV");
    expect(services.tagName).toBe("NAV");
    expect(contact.contains(titleOf("ติดต่อเรา"))).toBe(true);

    for (const wide of [brand, contact]) {
      expect(classesOf(wide)).toEqual(expect.arrayContaining(["col-span-2", "min-[760px]:col-span-1"]));
    }
    for (const narrow of [menu, services]) expect(classesOf(narrow)).not.toContain("col-span-2");
    // every column may shrink: a long e-mail must not push the grid wider than the screen
    for (const col of [brand, menu, services, contact]) expect(classesOf(col)).toContain("min-w-0");
  });

  it("has two navigations, each with its own name and a list inside", () => {
    render(<Footer {...PROPS} />);
    const navs = screen.getAllByRole("navigation");
    expect(navs).toHaveLength(2);
    for (const nav of navs) {
      expect(nav.getAttribute("aria-label")).toBeTruthy();
      expect(within(nav).getByRole("list")).toBeInTheDocument();
    }
    expect(navs.map((n) => n.getAttribute("aria-label"))).toEqual(["เมนู", "บริการ"]);
  });

  it("titles the columns 17px bold navy, in plain words: no capitals, no wide letter-spacing", () => {
    render(<Footer {...PROPS} />);
    for (const title of ["เมนู", "บริการ", "ติดต่อเรา"]) {
      const el = titleOf(title);
      expect(el, title).toBeTruthy();
      expect(classesOf(el)).toEqual(expect.arrayContaining(["text-[17px]", "font-bold", "text-[var(--brand-navy)]"]));
      expect(el.className).not.toMatch(/uppercase|tracking-/);
    }
  });

  it("draws every link 17px navy, at least 44px tall, orange on hover, with a visible focus ring", () => {
    const { container } = render(<Footer {...PROPS} />);
    const links = Array.from(container.querySelectorAll("footer a")).filter((a) => a.getAttribute("href") !== "/");
    // 5 menu + 3 services + phone + e-mail + LINE
    expect(links.length).toBeGreaterThanOrEqual(11);
    for (const a of links) {
      const label = `${a.getAttribute("href")} (${a.textContent})`;
      expect(classesOf(a), label).toEqual(
        expect.arrayContaining([
          "min-h-11",
          "text-[17px]",
          "text-[var(--brand-navy)]",
          "hover:text-[var(--brand-orange-text)]",
          "focus-visible:outline-3",
          "focus-visible:outline-offset-2",
          "focus-visible:outline-[var(--brand-orange)]",
        ])
      );
    }
    // the brand link has its ring too
    const brand = container.querySelector('footer a[href="/"]')!;
    expect(classesOf(brand)).toEqual(expect.arrayContaining(["focus-visible:outline-3", "focus-visible:outline-[var(--brand-orange)]"]));
  });

  it("ends with a line and the copyright, 15px navy", () => {
    render(<Footer {...PROPS} />);
    const copyright = screen.getByText("© 2026 บริษัท โปรฟิน แล็บสเกล จำกัด");
    expect(classesOf(copyright)).toEqual(expect.arrayContaining(["text-[15px]", "text-[var(--brand-navy)]"]));
    expect(copyright.className).not.toMatch(/uppercase|tracking-/);
    const bar = copyright.parentElement!;
    expect(classesOf(bar)).toEqual(expect.arrayContaining(["border-t", "border-[var(--brand-line)]"]));
    // the bar is under the columns
    const grid = bar.parentElement!.firstElementChild!;
    expect(grid.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("Footer — the three languages", () => {
  const ENGLISH_PROPS = { email: "sales@profinlab.co.th", phone: "02-000-0000", address: "93 Soi Ngamwongwan 6, Nonthaburi 11000" };

  it("has the copyright in Thai, English and Chinese", () => {
    const expected = {
      th: "© 2026 บริษัท โปรฟิน แล็บสเกล จำกัด",
      en: "© 2026 Profin Lab Scale Co., Ltd.",
      zh: "© 2026 Profin Lab Scale Co., Ltd.",
    } as const;
    for (const lang of ["th", "en", "zh"] as const) {
      currentLang = lang;
      const { unmount } = render(<Footer {...ENGLISH_PROPS} maintenanceOn={false} />);
      expect(screen.getByText(expected[lang]), lang).toBeInTheDocument();
      unmount();
    }
    expect(translations.footer.copyright).toEqual(expected);
  });

  it("has the title of the menu column in the three languages", () => {
    expect(translations.footer.menu).toEqual({ th: "เมนู", en: "Menu", zh: "菜单" });
  });

  it("in English shows no Thai at all, except the company's Thai name under the logo", () => {
    currentLang = "en";
    const { container } = render(<Footer {...ENGLISH_PROPS} maintenanceOn={false} />);
    const footer = container.querySelector("footer")!;

    expect(footer).toHaveTextContent("โปรฟิน แล็บสเกล");
    const withoutThaiName = footer.textContent!.replace("โปรฟิน แล็บสเกล", "");
    expect(withoutThaiName).not.toMatch(/[\u0E00-\u0E7F]/);

    // and the English words are the right ones
    expect(screen.getByRole("navigation", { name: "Menu" })).toBeInTheDocument();
    const services = screen.getByRole("navigation", { name: "Services" });
    expect(within(services).getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Equipment Sales",
      "Service & Calibration",
      "Lab Design & Construction",
    ]);
    for (const name of ["Services", "Products", "Catalog", "About Us", "Contact"]) {
      expect(within(screen.getByRole("navigation", { name: "Menu" })).getByRole("link", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: "Chat via LINE" })).toHaveAttribute("href", LINE_URL);
  });

  it("in Chinese names the columns and the services in Chinese", () => {
    currentLang = "zh";
    render(<Footer {...ENGLISH_PROPS} maintenanceOn={false} />);
    expect(screen.getByRole("navigation", { name: "菜单" })).toBeInTheDocument();
    const services = screen.getByRole("navigation", { name: "服务" });
    expect(within(services).getAllByRole("link").map((a) => a.textContent)).toEqual([
      "设备销售",
      "维修与校准",
      "实验室设计与建设",
    ]);
  });
});

// "Back to top" (owner, 2026-12-15: every page longer than one screen gets a button at its foot).
// A page with this footer would put the layout's button BELOW the footer, so the footer carries
// its own, above it on the page background, and marks itself so the layout's gives way.
describe("Footer — back to top", () => {
  const size = { scrollHeight: 3000, innerHeight: 800 };
  const realInnerHeight = Object.getOwnPropertyDescriptor(window, "innerHeight")!;
  const NAME = "กลับขึ้นด้านบน";

  beforeEach(() => {
    size.scrollHeight = 3000;
    size.innerHeight = 800;
    Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, get: () => size.scrollHeight });
    Object.defineProperty(window, "innerHeight", { configurable: true, get: () => size.innerHeight });
  });

  afterEach(() => {
    delete (document.documentElement as unknown as { scrollHeight?: number }).scrollHeight;
    Object.defineProperty(window, "innerHeight", realInnerHeight);
  });

  it("marks its <footer> data-site-footer — what the layout's own button looks for", () => {
    const { container } = render(<Footer {...PROPS} />);
    expect(container.querySelector("footer")).toHaveAttribute("data-site-footer");
  });

  it("shows the button when the page is taller than the window — above the footer, not inside it", () => {
    const { container } = render(<Footer {...PROPS} />);
    const button = screen.getByRole("button", { name: NAME });
    const footer = container.querySelector("footer")!;
    expect(footer.contains(button)).toBe(false);
    expect(footer.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    // White ground and the line on top (the old dark area is gone).
    expect(footer.className).toContain("bg-white");
    expect(footer.className).toContain("border-t");
    expect(footer.className).not.toContain("bg-[#2d2e38]");
  });

  it("shows no button when the page fits in one screen", () => {
    size.scrollHeight = 700;
    render(<Footer {...PROPS} />);
    expect(screen.queryByRole("button", { name: NAME })).not.toBeInTheDocument();
  });

  it("is the only button on the page: the layout's copy stands down beside it", () => {
    render(
      <>
        <Footer {...PROPS} />
        <BackToTopButton yieldToSiteFooter />
      </>
    );
    expect(screen.getAllByRole("button", { name: NAME })).toHaveLength(1);
  });

  it("shows the button during maintenance mode too (it is not contact information)", () => {
    PROPS = { ...BASE_PROPS, maintenanceOn: true };
    render(<Footer {...PROPS} />);
    expect(screen.getByRole("button", { name: NAME })).toBeInTheDocument();
  });

  it("has the button's words in the visitor's language: Thai, English and Chinese", () => {
    const expected = { th: NAME, en: "Back to top", zh: "返回顶部" } as const;
    for (const lang of ["th", "en", "zh"] as const) {
      currentLang = lang;
      const { unmount } = render(<Footer {...PROPS} />);
      expect(screen.getByRole("button", { name: expected[lang] }), lang).toBeInTheDocument();
      unmount();
    }
    expect(translations.footer.backToTop).toEqual(expected);
  });

  it("in English the layout's copy beside the footer still stands down, and the only button reads in English", () => {
    currentLang = "en";
    render(
      <>
        <Footer {...PROPS} />
        <BackToTopButton yieldToSiteFooter />
      </>
    );
    expect(screen.getAllByRole("button", { name: /top|ด้านบน/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Back to top" })).toBeInTheDocument();
  });
});

describe("Footer — the way to the admin hub, for a logged-in admin only", () => {
  const hubLinks = () => screen.queryAllByRole("link").filter((a) => a.getAttribute("href") === "/lol");

  it("a logged-in admin gets a link to the hub, at /lol, as the last link of the menu", () => {
    mockIsLoggedIn = true;
    render(<Footer {...PROPS} />);
    const links = hubLinks();
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent("Content");
    const menuLinks = within(screen.getByRole("navigation", { name: "เมนู" })).getAllByRole("link");
    expect(menuLinks[menuLinks.length - 1]).toBe(links[0]);
    expect(menuLinks).toHaveLength(6);
  });

  it("a visitor gets none — the footer never names the hub, at any address", () => {
    mockIsLoggedIn = false;
    const { container } = render(<Footer {...PROPS} />);
    expect(hubLinks()).toHaveLength(0);
    expect(container.innerHTML).not.toContain("/lol");
    expect(container.innerHTML).not.toContain("adminpanel");
  });
});

describe("Footer — the source and the words it reads", () => {
  const root = path.resolve(__dirname, "../..");
  const src = fs.readFileSync(path.join(root, "app/components/Footer.tsx"), "utf8");

  it("uses the site's colour variables, never a hex code", () => {
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/\bwhite\/\d|text-white|bg-black/);
    expect(src).toContain("CONTENT_WIDTH");
  });

  it("is built from the shared pieces: LineBadge, the three services from serviceByIcon + servicePath, next/image", () => {
    expect(src).toContain("LineBadge");
    expect(src).toContain("serviceByIcon");
    expect(src).toContain("servicePath");
    expect(src).toContain("translations.services.items");
    expect(src).toContain('from "next/image"');
    expect(src).toContain("/images/profin-logo-3.png");
    expect(src).toContain("useLineContact");
    expect(src).toContain("<LineQrModal");
    expect(src).toContain("PhoneText");
  });

  it("no longer carries the old look: no 'PF' square, no 'Admin Login' block, no hand-drawn LINE icon, no 'Connect' column", () => {
    expect(src).not.toMatch(/Admin Login|Premium Testing|section-wrapper|var\(--accent\)|Connect/);
    expect(src).not.toMatch(/<button/);
    expect(src).not.toContain("M19.365 9.863"); // LINE's long path is in LineMark.tsx only
  });

  it("does not import the admin buttons (the hub link is written out, so nobody downloads them)", () => {
    expect(src).not.toMatch(/from\s+["'][^"']*AdminHomeButton["']/);
  });

  it("reads only footer words that exist: menu, copyright and backToTop; description, quickLinks, contactInfo are gone", () => {
    expect(Object.keys(translations.footer).sort()).toEqual(["backToTop", "copyright", "menu"]);
    expect(src).not.toMatch(/footer\.(description|quickLinks|contactInfo)/);
  });

  it("globals.css no longer has the footer's dark colour", () => {
    const css = fs.readFileSync(path.join(root, "app/globals.css"), "utf8");
    expect(css).not.toContain("--footer-bg");
    expect(css).not.toContain("--color-footer");
  });
});
