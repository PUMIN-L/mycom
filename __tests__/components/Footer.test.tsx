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
 */

import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Footer from "@/app/components/Footer";
import BackToTopButton from "@/app/components/BackToTopButton";
import { LINE_URL } from "@/app/lib/contact";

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
  PROPS = { ...BASE_PROPS, maintenanceOn: false };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The placeholder text Footer swaps in for a hidden contact block. */
const HIDDEN_TEXT = "ข้อมูลการติดต่อไม่พร้อมใช้งานในขณะนี้";

describe("Footer — maintenance-mode contact hiding is site-wide", () => {
  it.each(["/", "/contact", "/catalog", "/about", "/showcase/some-product-id"])(
    "hides phone/email/LINE on %s when maintenance mode is on",
    async (path) => {
      mockPathname = path;
      mockMaintenance(true);
      render(<Footer {...PROPS} />);

      await waitFor(() => expect(screen.getByText(HIDDEN_TEXT)).toBeInTheDocument());
      expect(screen.queryByText(PROPS.phone)).not.toBeInTheDocument();
      expect(screen.queryByText(PROPS.email)).not.toBeInTheDocument();
      // The LINE button is a bare icon with no visible text — assert via its
      // accessible name instead of scanning for a string in the DOM.
      expect(screen.queryByLabelText("LINE")).not.toBeInTheDocument();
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

    render(<Footer {...PROPS} />);

    expect(screen.getByText(HIDDEN_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(BASE_PROPS.phone)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("LINE")).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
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
      const { unmount } = render(<Footer {...PROPS} />);
      expect(screen.queryByText(HIDDEN_TEXT)).not.toBeInTheDocument();
      expect(screen.getByText(PROPS.phone)).toBeInTheDocument();
      unmount();
    }
  });
});

// The LINE icon in the Connect column used to be a bare app-scheme link, which
// does nothing at all on a desktop — the visitor clicked and got silence. It now
// behaves like the buttons on the home and contact pages.
describe("Footer — LINE button", () => {
  beforeEach(() => {
    PROPS = { ...BASE_PROPS, maintenanceOn: false };
    mockIsLoggedIn = false;
  });

  it("opens the QR modal on a desktop", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
    render(<Footer {...PROPS} />);

    fireEvent.click(screen.getByLabelText("LINE"));

    // The modal's own copy — asserting on it proves the shared component opened,
    // not just that some state flipped.
    expect(await screen.findByText(/สแกน QR Code/)).toBeInTheDocument();
  });

  it("goes straight to the LINE app on a phone, without opening the modal", () => {
    // On a phone the https lin.ee link opens the LINE app itself, so the QR
    // would be useless there.
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)" });
    const assign = vi.fn();
    vi.stubGlobal("location", { get href() { return ""; }, set href(v: string) { assign(v); } });

    render(<Footer {...PROPS} />);
    fireEvent.click(screen.getByLabelText("LINE"));

    expect(assign).toHaveBeenCalledWith(LINE_URL);
    expect(screen.queryByText(/สแกน QR Code/)).not.toBeInTheDocument();
  });

  it("lists the LINE Official Account in the contact column, with no personal LINE ID", () => {
    PROPS = { ...BASE_PROPS, maintenanceOn: false };
    render(<Footer {...PROPS} />);

    const link = screen.getByRole("link", { name: "LINE Official" });
    expect(link.getAttribute("href")).toBe(LINE_URL);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.queryByText(/@puminkmutnb/)).not.toBeInTheDocument();
  });

  it("offers neither button nor modal while maintenance mode is on", () => {
    // The modal is mounted unconditionally in Footer, so this checks the thing
    // that actually matters: with the button hidden there is no way to reach it,
    // and nothing renders on its own.
    PROPS = { ...BASE_PROPS, maintenanceOn: true };
    render(<Footer {...PROPS} />);

    expect(screen.queryByLabelText("LINE")).not.toBeInTheDocument();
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
});

// "Back to top" (owner, 2026-12-15: every page longer than one screen gets a button at its foot).
// A page with this footer would put the layout's button BELOW the dark area, so the footer carries
// its own, above the dark area on the page background, and marks itself so the layout's gives way.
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

  it("shows the button when the page is taller than the window — above the dark area, not inside it", () => {
    const { container } = render(<Footer {...PROPS} />);
    const button = screen.getByRole("button", { name: NAME });
    const footer = container.querySelector("footer")!;
    expect(footer.contains(button)).toBe(false);
    expect(footer.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    // Dark area unchanged.
    expect(footer.className).toContain("bg-[#2d2e38]");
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
});

describe("Footer — the way to the admin hub, for a logged-in admin only", () => {
  const hubLinks = () => screen.queryAllByRole("link").filter((a) => a.getAttribute("href") === "/lol");

  it("a logged-in admin gets a link to the hub, at /lol", () => {
    mockIsLoggedIn = true;
    render(<Footer {...PROPS} />);
    const links = hubLinks();
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent("Content");
  });

  it("a visitor gets none — the footer never names the hub, at any address", () => {
    mockIsLoggedIn = false;
    const { container } = render(<Footer {...PROPS} />);
    expect(hubLinks()).toHaveLength(0);
    expect(container.innerHTML).not.toContain("/lol");
    expect(container.innerHTML).not.toContain("adminpanel");
  });
});
