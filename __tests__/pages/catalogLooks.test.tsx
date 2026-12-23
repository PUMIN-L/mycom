/**
 * /catalog, step 1 of the redesign — the public list, made easy on the eye and
 * easy to use:
 *  - the heading and breadcrumb wear the brand look of /products (navy, no serif);
 *  - ONE centred column (max-w-5xl) holds the header and the list, and the cards
 *    are `li`s of a flex-wrap, justify-center `ul`, three to a row;
 *  - a portrait cover is shown WHOLE (object-contain on a 4/5 box), no longer
 *    cropped into a landscape one, and the hover-only glass pill is gone;
 *  - every card has a visible "เปิดดู" and "ดาวน์โหลด PDF", on a phone too, the
 *    title is a stretched link in the SAME tab, and no link sits in another;
 *  - a closing box (CatalogContact) asks the visitor for a price — hidden while
 *    maintenance mode is on and nobody is logged in, as the Footer is.
 */
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Children, type ReactElement, type ReactNode } from "react";

vi.mock("@/app/lib/documentStore", () => ({
  getAllDocuments: vi.fn(async () => []),
  isDocumentPublic: (d: { isPublished?: boolean }) => d.isPublished !== false,
}));
vi.mock("@/app/lib/session", () => ({ getSession: vi.fn(async () => null) }));
vi.mock("@/app/lib/companyInfo", () => ({
  getCompanyInfo: vi.fn(async () => ({ phone: "02-123-4567", email: "a@b.co", address: "x" })),
}));
vi.mock("@/app/lib/settingsStore", () => ({ isMaintenanceMode: vi.fn(async () => false) }));
vi.mock("@/app/components/Navbar", () => ({ default: () => null }));
vi.mock("@/app/components/Footer", () => ({ default: () => null }));

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh, back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/catalog",
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
}));
let mockAuth = { isLoggedIn: false, isLoading: false };
vi.mock("@/app/context/AuthContext", () => ({ useAuth: () => mockAuth }));
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));

import CatalogClient from "@/app/catalog/CatalogClient";
import CatalogContact from "@/app/catalog/CatalogContact";
import CatalogLayout from "@/app/catalog/layout";
import Loading from "@/app/catalog/loading";
import { documentDownloadUrl } from "@/app/lib/documentLinks";
import { getCompanyInfo } from "@/app/lib/companyInfo";
import { isMaintenanceMode } from "@/app/lib/settingsStore";
import { translations } from "@/app/i18n/translations";
import type { DocumentData } from "@/app/lib/types";

const COVER = "https://res.cloudinary.com/demo/image/upload/v1/cover.jpg";
const doc = (id: string, over: Partial<DocumentData> = {}): DocumentData => ({
  id,
  title: `แคตตาล็อก ${id}`,
  description: "",
  pdfUrl: `https://res.cloudinary.com/demo/raw/upload/v1/${id}.pdf`,
  coverUrl: COVER,
  createdAt: "2026-01-01T00:00:00.000Z",
  sortOrder: 0,
  ...over,
});
const DOCS = [doc("a", { description: "รายละเอียด a" }), doc("b"), doc("c"), doc("d")];
const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth = { isLoggedIn: false, isLoading: false };
});
afterEach(cleanup);

describe("/catalog — the header (the look of /products)", () => {
  it("the h1 is navy, in the /products size, with no serif and no grey", () => {
    render(<CatalogClient initialDocuments={DOCS} adminView={false} />);
    const h1 = screen.getByRole("heading", { level: 1, name: "แคตตาล็อกสินค้า" });
    const classes = classesOf(h1);
    expect(classes).toEqual(
      expect.arrayContaining(["text-[var(--brand-navy)]", "font-bold", "text-3xl", "md:text-5xl", "leading-tight"])
    );
    expect(classes).not.toContain("font-serif");
    expect(h1.getAttribute("class")).not.toContain("2d2e38");
    expect(classes).not.toContain("text-center");
  });

  it("has a Breadcrumb nav: หน้าแรก links to /, and the catalog is the current page", () => {
    render(<CatalogClient initialDocuments={DOCS} adminView={false} />);
    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    const home = Array.from(nav.querySelectorAll("a")).find((a) => a.textContent === "หน้าแรก");
    expect(home?.getAttribute("href")).toBe("/");
    const current = nav.querySelector('[aria-current="page"]');
    expect(current?.textContent).toBe("แคตตาล็อกสินค้า");
    // the current page is text, not a link
    expect(current?.closest("a")).toBeNull();
  });

  it("the header and the list sit in the same one centred column", () => {
    const { container } = render(<CatalogClient initialDocuments={DOCS} adminView={false} />);
    const column = container.querySelector(".section-wrapper > .max-w-5xl");
    expect(column).not.toBeNull();
    expect(classesOf(column)).toContain("mx-auto");
    expect(column!.contains(screen.getByRole("heading", { level: 1 }))).toBe(true);
    expect(column!.contains(container.querySelector("ul"))).toBe(true);
    expect(column!.contains(screen.getByRole("navigation", { name: "Breadcrumb" }))).toBe(true);
    // the intro is under the title, in the column
    expect(column!.textContent).toContain(translations.catalogPage.description.th);
  });
});

describe("/catalog — the list", () => {
  it("is a ul that wraps and centres, its cards li's three to a row", () => {
    const { container } = render(<CatalogClient initialDocuments={DOCS} adminView={false} />);
    const list = container.querySelector("ul")!;
    expect(classesOf(list)).toEqual(expect.arrayContaining(["flex", "flex-wrap", "justify-center", "gap-8"]));
    expect(list.children).toHaveLength(4);
    for (const card of Array.from(list.children)) {
      expect(card.tagName).toBe("LI");
      expect(classesOf(card)).toEqual(
        expect.arrayContaining(["w-full", "sm:w-[calc((100%-2rem)/2)]", "lg:w-[calc((100%-4rem)/3)]"])
      );
    }
  });

  it("an empty list still says so", () => {
    render(<CatalogClient initialDocuments={[]} adminView={false} />);
    expect(screen.getByText(translations.catalogPage.noCatalogs.th)).toBeTruthy();
  });

  it("each title is an h2 holding a link to the viewer, opening in the same tab", () => {
    render(<CatalogClient initialDocuments={DOCS} adminView={false} />);
    const h2s = screen.getAllByRole("heading", { level: 2 });
    expect(h2s).toHaveLength(4);
    h2s.forEach((h2, i) => {
      const link = h2.querySelector("a")!;
      expect(link.getAttribute("href")).toBe(`/document/${DOCS[i].id}`);
      expect(link.textContent).toBe(DOCS[i].title);
      expect(link.hasAttribute("target")).toBe(false);
      // stretched over the whole card: a press anywhere opens it
      expect(classesOf(link)).toEqual(expect.arrayContaining(["after:absolute", "after:inset-0"]));
    });
  });

  it("no link on the page opens a new tab", () => {
    const { container } = render(<CatalogClient initialDocuments={DOCS} adminView={false} />);
    expect(container.querySelectorAll('a[target="_blank"]')).toHaveLength(0);
  });

  it("shows the description when there is one", () => {
    render(<CatalogClient initialDocuments={DOCS} adminView={false} />);
    expect(screen.getAllByText("รายละเอียด a")).toHaveLength(1);
  });
});

describe("/catalog — the two buttons on every card", () => {
  it("เปิดดู opens the viewer: orange, navy words, at least 44px tall", () => {
    render(<CatalogClient initialDocuments={DOCS} adminView={false} />);
    for (const d of DOCS) {
      const open = screen.getByRole("link", { name: `เปิดดู ${d.title}` });
      expect(open.getAttribute("href")).toBe(`/document/${d.id}`);
      expect(open.hasAttribute("target")).toBe(false);
      expect(open.textContent).toBe("เปิดดู");
      expect(classesOf(open)).toEqual(
        expect.arrayContaining([
          "bg-[var(--brand-orange)]",
          "text-[var(--brand-navy)]",
          "hover:bg-[var(--brand-orange-hover)]",
          "min-h-11",
          "flex-1",
          "whitespace-nowrap",
        ])
      );
    }
  });

  it("ดาวน์โหลด PDF is the download link: nofollow, navy outline, with an icon hidden from readers", () => {
    render(<CatalogClient initialDocuments={DOCS} adminView={false} />);
    for (const d of DOCS) {
      const download = screen.getByRole("link", { name: `ดาวน์โหลด PDF ${d.title}` });
      expect(download.getAttribute("href")).toBe(documentDownloadUrl(d));
      expect(download.getAttribute("rel")).toContain("nofollow");
      expect(download.textContent).toBe("ดาวน์โหลด PDF");
      expect(classesOf(download)).toEqual(
        expect.arrayContaining(["border-2", "border-[var(--brand-navy)]", "text-[var(--brand-navy)]", "min-h-11", "flex-1", "whitespace-nowrap"])
      );
      expect(download.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it("the buttons sit above the stretched title link, in a row at the bottom of the card", () => {
    render(<CatalogClient initialDocuments={[doc("a")]} adminView={false} />);
    const row = screen.getByRole("link", { name: "เปิดดู แคตตาล็อก a" }).parentElement!;
    expect(classesOf(row)).toEqual(expect.arrayContaining(["relative", "z-10", "mt-auto", "flex", "gap-3"]));
    expect(row.contains(screen.getByRole("link", { name: "ดาวน์โหลด PDF แคตตาล็อก a" }))).toBe(true);
  });

  it("no link is inside another link, in the admin's view with the hide button too", () => {
    mockAuth = { isLoggedIn: true, isLoading: false };
    const hidden = [...DOCS, doc("h", { isPublished: false })];
    const { container } = render(<CatalogClient initialDocuments={hidden} adminView />);
    expect(container.querySelectorAll("a a")).toHaveLength(0);
    expect(container.querySelectorAll("a button, button a")).toHaveLength(0);
  });
});

describe("/catalog — the cover", () => {
  it("is shown whole: object-contain, never object-cover, in a 4/5 portrait box", () => {
    const { container } = render(<CatalogClient initialDocuments={[doc("a")]} adminView={false} />);
    const img = container.querySelector("img")!;
    const classes = classesOf(img);
    expect(classes).toContain("object-contain");
    expect(classes).not.toContain("object-cover");
    expect(classes).not.toContain("object-top");
    // the picture's own shadow follows its edges (a filter, since its box is bigger than the picture)
    expect(classes.some((c) => c.startsWith("drop-shadow-"))).toBe(true);
    const box = img.closest('[class*="aspect-[4/5]"]');
    expect(box).not.toBeNull();
    expect(box!.getAttribute("class")).not.toContain("aspect-[4/3]");
    // asked for at the size it is drawn, not as a full-width picture
    expect(img.getAttribute("sizes")).toBeTruthy();
    expect(img.getAttribute("sizes")).not.toBe("100vw");
  });

  it("a catalog without a cover shows the document icon, centred, in the same box", () => {
    const { container } = render(<CatalogClient initialDocuments={[doc("a", { coverUrl: "" })]} adminView={false} />);
    expect(container.querySelector("img")).toBeNull();
    const box = container.querySelector('[class*="aspect-[4/5]"]')!;
    expect(box.querySelector("svg")).not.toBeNull();
  });

  it("the hover-only glass pill is gone: nothing on the page appears only on hover", () => {
    const { container } = render(<CatalogClient initialDocuments={DOCS} adminView={false} />);
    expect(container.innerHTML).not.toContain("group-hover:opacity-100");
    expect(container.innerHTML).not.toContain("backdrop-blur");
  });
});

describe("/catalog — the admin's view", () => {
  const hiddenDocs = [doc("shown", { isPublished: true }), doc("hid", { isPublished: false })];

  it("the hide button is above the stretched link and outside every link", () => {
    mockAuth = { isLoggedIn: true, isLoading: false };
    render(<CatalogClient initialDocuments={hiddenDocs} adminView />);
    const button = screen.getByRole("button", { name: "ซ่อน" });
    expect(button.closest("a")).toBeNull();
    expect(classesOf(button)).toContain("z-20");
  });

  it("a hidden card keeps its dashed border, its muted cover and the badge", () => {
    mockAuth = { isLoggedIn: true, isLoading: false };
    const { container } = render(<CatalogClient initialDocuments={hiddenDocs} adminView />);
    const cards = Array.from(container.querySelectorAll("ul > li"));
    expect(classesOf(cards[0])).not.toContain("border-dashed");
    expect(classesOf(cards[1])).toEqual(expect.arrayContaining(["border-dashed", "border-gray-300"]));
    expect(classesOf(cards[0])).toContain("border-gray-200");
    const badge = screen.getByText("ซ่อนอยู่");
    expect(badge.closest("a")).toBeNull();
    expect(cards[1].contains(badge)).toBe(true);
    expect(classesOf(badge)).toContain("z-20");
    // the muted cover
    expect(cards[1].querySelector(".opacity-50.grayscale")).not.toBeNull();
    expect(cards[0].querySelector(".grayscale")).toBeNull();
    expect(screen.getByText(/ซ่อนอยู่ 1 รายการ/)).toBeTruthy();
  });

  it("a visitor's copy has neither the button nor the badge", () => {
    render(<CatalogClient initialDocuments={[doc("shown", { isPublished: true })]} adminView={false} />);
    expect(screen.queryByRole("button", { name: /ซ่อน|แสดง/ })).toBeNull();
    expect(screen.queryByText("ซ่อนอยู่")).toBeNull();
  });
});

describe("CatalogContact — the closing box", () => {
  it("asks for a price, with a quotation link and a LINE button", () => {
    render(<CatalogContact phone="02-123-4567" maintenanceOn={false} />);
    const section = screen.getByRole("region", { name: "ต้องการราคาหรือคำแนะนำ?" });
    expect(section.getAttribute("aria-labelledby")).toBe("catalog-contact-title");
    const h2 = screen.getByRole("heading", { level: 2, name: "ต้องการราคาหรือคำแนะนำ?" });
    expect(h2.id).toBe("catalog-contact-title");
    expect(classesOf(h2)).toContain("text-[var(--brand-navy)]");
    expect(screen.getByText(translations.catalogPage.contactText.th)).toBeTruthy();

    const quote = screen.getByRole("link", { name: "ขอใบเสนอราคา" });
    expect(quote.getAttribute("href")).toBe("/contact");
    expect(classesOf(quote)).toEqual(
      expect.arrayContaining(["bg-[var(--brand-orange)]", "text-[var(--brand-navy)]", "min-h-[52px]"])
    );
    const line = screen.getByRole("button", { name: "แชทผ่าน LINE" });
    expect(line.getAttribute("type")).toBe("button");
    expect(classesOf(line)).toEqual(expect.arrayContaining(["border-2", "border-[var(--brand-navy)]", "min-h-[52px]"]));
  });

  it("is a peach panel in the same centred column, after the list", () => {
    const { container } = render(<CatalogContact phone="02-123-4567" maintenanceOn={false} />);
    const section = container.querySelector("section")!;
    expect(classesOf(section.parentElement)).toContain("section-wrapper");
    expect(classesOf(section)).toEqual(expect.arrayContaining(["mx-auto", "max-w-5xl", "mt-16"]));
    const panel = container.querySelector('[class*="bg-[var(--brand-peach)]"]');
    expect(panel).not.toBeNull();
    expect(section.contains(panel)).toBe(true);
    expect(classesOf(panel)).toContain("rounded-2xl");
  });

  it("shows the phone as tel: links, after 'หรือโทร'", () => {
    render(<CatalogContact phone="02-123-4567" maintenanceOn={false} />);
    expect(screen.getByText(/หรือโทร/)).toBeTruthy();
    const call = screen.getByRole("link", { name: "02-123-4567" });
    expect(call.getAttribute("href")).toBe("tel:+6621234567");
  });

  it("a number never breaks inside itself: every tel: link is nowrap (a break may only fall between numbers)", () => {
    const { container } = render(<CatalogContact phone="02-123-4567, 081-234-5678" maintenanceOn={false} />);
    const links = Array.from(container.querySelectorAll('a[href^="tel:"]'));
    expect(links.map((a) => a.textContent)).toEqual(["02-123-4567", "081-234-5678"]);
    for (const link of links) expect(classesOf(link)).toContain("whitespace-nowrap");
  });

  it.each(["", "   "])("has no phone line at all when the phone is %j", (phone) => {
    render(<CatalogContact phone={phone} maintenanceOn={false} />);
    expect(screen.queryByText(/หรือโทร/)).toBeNull();
    expect(screen.queryByRole("link", { name: /^\d/ })).toBeNull();
    // the rest is still there
    expect(screen.getByRole("link", { name: "ขอใบเสนอราคา" })).toBeTruthy();
  });

  it("the LINE button opens the LINE pop-up on a computer", () => {
    render(<CatalogContact phone="" maintenanceOn={false} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "แชทผ่าน LINE" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("while maintenance mode is on, a visitor sees nothing — no phone, no LINE, no quotation", () => {
    const { container } = render(<CatalogContact phone="02-123-4567" maintenanceOn />);
    expect(container.innerHTML).toBe("");
  });

  it("while maintenance mode is on, a logged-in admin still sees it", () => {
    mockAuth = { isLoggedIn: true, isLoading: false };
    render(<CatalogContact phone="02-123-4567" maintenanceOn />);
    expect(screen.getByRole("heading", { level: 2, name: "ต้องการราคาหรือคำแนะนำ?" })).toBeTruthy();
  });
});

describe("catalog/layout.tsx — the closing box is part of the page", () => {
  it("puts CatalogContact after the children in <main>, with the phone and the maintenance flag it already read", async () => {
    vi.mocked(getCompanyInfo).mockResolvedValue({ phone: "02-123-4567", email: "a@b.co", address: "x" } as never);
    vi.mocked(isMaintenanceMode).mockResolvedValue(true);
    const kid = <div data-testid="kid" />;
    const layout = (await CatalogLayout({ children: kid })) as ReactElement<{ children: ReactNode }>;
    const main = Children.toArray(layout.props.children).find(
      (c) => (c as ReactElement).type === "main"
    ) as ReactElement<{ children: ReactNode }>;
    expect(main).toBeTruthy();
    const inside = Children.toArray(main.props.children) as ReactElement<{ phone?: string; maintenanceOn?: boolean }>[];
    const at = inside.findIndex((c) => c.type === CatalogContact);
    expect(at).toBeGreaterThan(0);
    expect(inside[0].props).toMatchObject({ "data-testid": "kid" });
    expect(inside[at].props.phone).toBe("02-123-4567");
    expect(inside[at].props.maintenanceOn).toBe(true);
  });
});

describe("catalog/loading.tsx — the skeleton mirrors the new layout", () => {
  it("has the same column, a left-aligned header and the same wrapping list of portrait cards", () => {
    const { container } = render(<Loading />);
    const column = container.querySelector(".section-wrapper > .max-w-5xl");
    expect(column).not.toBeNull();
    expect(classesOf(column)).toContain("mx-auto");
    // left-aligned, like the real header
    expect(container.querySelector(".text-center")).toBeNull();
    expect(container.querySelector(".mx-auto:not(.max-w-5xl)")).toBeNull();

    const list = container.querySelector("ul")!;
    expect(classesOf(list)).toEqual(expect.arrayContaining(["flex", "flex-wrap", "justify-center", "gap-8"]));
    expect(list.children).toHaveLength(3);
    for (const card of Array.from(list.children)) {
      expect(card.tagName).toBe("LI");
      expect(classesOf(card)).toEqual(
        expect.arrayContaining(["w-full", "sm:w-[calc((100%-2rem)/2)]", "lg:w-[calc((100%-4rem)/3)]"])
      );
    }
    expect(container.querySelectorAll('[class*="aspect-[4/5]"]')).toHaveLength(3);
    expect(container.innerHTML).not.toContain("aspect-[4/3]");
  });
});

describe("catalogPage — the new words are in all three languages", () => {
  it.each(["download", "contactTitle", "contactText", "orCall"] as const)("%s has th, en and zh", (key) => {
    const entry = translations.catalogPage[key];
    expect(entry.th.trim()).not.toBe("");
    expect(entry.en.trim()).not.toBe("");
    expect(entry.zh.trim()).not.toBe("");
  });

  it("says what the owner asked for in Thai", () => {
    expect(translations.catalogPage.download.th).toBe("ดาวน์โหลด PDF");
    expect(translations.catalogPage.contactTitle.th).toBe("ต้องการราคาหรือคำแนะนำ?");
    expect(translations.catalogPage.orCall.th).toBe("หรือโทร");
  });
});
