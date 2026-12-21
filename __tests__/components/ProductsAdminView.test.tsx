/**
 * /products around the public catalog (app/components/ProductsAdminView.tsx).
 *
 * The admin's product tools (hide / publish, reorder, rename and delete a
 * category, open a product to edit) live on /products, which stays a plain,
 * cacheable page for visitors: this wrapper returns the catalog and nothing
 * else until the login check says an admin is there, and only then loads the
 * manager. The catalog it was given is the server's copy from when the page was
 * opened, so switching to it asks the router for a fresh one (router.refresh).
 */
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";

let loggedIn = false;
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: loggedIn }),
}));
// The shared setup's router has no refresh(); one router object, as in Next.
const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() },
  // The address's query string, as the page was opened with it: "q=dls07".
  search: "",
  useSearchParams: vi.fn(),
}));
nav.useSearchParams.mockImplementation(() => new URLSearchParams(nav.search));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/products",
  useSearchParams: () => nav.useSearchParams(),
}));
// The manager has its own tests: here it is a marker that shows what it was given.
vi.mock("@/app/components/ProductManager", () => ({
  default: ({ contentIdByProduct }: { contentIdByProduct: Record<string, string> }) => (
    <div data-testid="manager" data-map={JSON.stringify(contentIdByProduct)}>
      manager
    </div>
  ),
}));

import ProductsAdminView from "@/app/components/ProductsAdminView";

const MAP = { p1: "c-1" };

/** Stands in for ProductCatalogView: a root div and the page's own h1. */
function Catalog() {
  return (
    <div data-testid="catalog" className="pt-32 pb-24">
      <h1>สินค้าทั้งหมด</h1>
    </div>
  );
}

const view = () => (
  <ProductsAdminView contentIdByProduct={MAP}>
    <Catalog />
  </ProductsAdminView>
);

const headings = () => screen.queryAllByRole("heading", { level: 1 });
const pressed = (name: string) =>
  screen.getByRole("button", { name }).getAttribute("aria-pressed");

beforeEach(() => {
  loggedIn = false;
  nav.search = "";
  nav.useSearchParams.mockClear();
  nav.router.refresh.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ProductsAdminView — a visitor", () => {
  it("gets the catalog and nothing else: no wrapper element, no tools, no request", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { container } = render(view());

    // Not one element of its own round the children (and none beside them).
    expect(container.innerHTML).toBe(
      '<div data-testid="catalog" class="pt-32 pb-24"><h1>สินค้าทั้งหมด</h1></div>',
    );
    expect(screen.queryByText("จัดการสินค้า")).toBeNull();
    expect(screen.queryByText("หน้าที่ลูกค้าเห็น")).toBeNull();
    expect(screen.queryByTestId("manager")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(headings()).toHaveLength(1);
  });

  it("is also what an admin's browser gets until the login check has answered", () => {
    // isLoggedIn is false on the server render and on the first paint.
    loggedIn = false;
    const { container } = render(view());
    expect(container.firstElementChild).toBe(screen.getByTestId("catalog"));
  });
});

describe("ProductsAdminView — an admin", () => {
  beforeEach(() => {
    loggedIn = true;
  });

  it("opens on the manager, with the way back to the admin pages and the one h1", async () => {
    render(view());

    const [h1] = headings();
    expect(headings()).toHaveLength(1);
    expect(h1).toHaveTextContent("จัดการสินค้า");
    expect(screen.getByRole("link", { name: "กลับหน้าระบบจัดการ" })).toHaveAttribute("href", "/lol");
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/dashboard");

    // The manager is a separate chunk: it arrives a moment after the page.
    const manager = await screen.findByTestId("manager");
    expect(JSON.parse(manager.getAttribute("data-map")!)).toEqual(MAP);
    expect(screen.queryByTestId("catalog")).toBeNull();
    expect(pressed("จัดการสินค้า")).toBe("true");
    expect(pressed("หน้าที่ลูกค้าเห็น")).toBe("false");
  });

  it("switches to what the customer sees, and back — one h1 on screen each time", async () => {
    render(view());
    await screen.findByTestId("manager");

    fireEvent.click(screen.getByRole("button", { name: "หน้าที่ลูกค้าเห็น" }));
    expect(screen.getByTestId("catalog")).toBeInTheDocument();
    expect(screen.queryByTestId("manager")).toBeNull();
    expect(pressed("หน้าที่ลูกค้าเห็น")).toBe("true");
    expect(pressed("จัดการสินค้า")).toBe("false");
    // The catalog brings its own h1, so ours is gone: not two on the page.
    expect(headings()).toHaveLength(1);
    expect(headings()[0]).toHaveTextContent("สินค้าทั้งหมด");
    // The way back to the admin pages stays on both views.
    expect(screen.getByRole("link", { name: "กลับหน้าระบบจัดการ" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "จัดการสินค้า" }));
    expect(await screen.findByTestId("manager")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog")).toBeNull();
    expect(headings()).toHaveLength(1);
    expect(headings()[0]).toHaveTextContent("จัดการสินค้า");
    expect(pressed("จัดการสินค้า")).toBe("true");
  });

  it("does not leave a second menu-bar gap above the catalog it shows", async () => {
    render(view());
    await screen.findByTestId("manager");
    fireEvent.click(screen.getByRole("button", { name: "หน้าที่ลูกค้าเห็น" }));

    // The top area already clears the fixed menu bar (pt-32); the catalog's own
    // pt-32 is turned down by the box round it, so the space is not doubled.
    const box = screen.getByTestId("catalog").parentElement!;
    expect(box.className).toContain("[&>div]:pt-4");
    const top = screen.getByRole("link", { name: "Dashboard" }).closest("div.pt-32");
    expect(top).not.toBeNull();
    // The switch has room under it (pt-4 above the catalog adds to this pb-6).
    expect(top!.className).toContain("pb-6");
  });

  it("leaves room under the switch on the manager too, so it does not sit on the list's edge", async () => {
    render(view());
    await screen.findByTestId("manager");
    expect(screen.getByRole("link", { name: "Dashboard" }).closest("div.pt-32")!.className).toContain("pb-6");
  });

  it("a login check that settles AFTER the first paint brings the manager then", async () => {
    loggedIn = false;
    const { container, rerender } = render(view());
    expect(container.firstElementChild).toBe(screen.getByTestId("catalog"));
    expect(screen.queryByText("หน้าที่ลูกค้าเห็น")).toBeNull();

    loggedIn = true;
    await act(async () => {
      rerender(view());
    });
    expect(await screen.findByTestId("manager")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog")).toBeNull();
    expect(headings()).toHaveLength(1);
    expect(headings()[0]).toHaveTextContent("จัดการสินค้า");
  });

  it("logging out puts the plain catalog back", async () => {
    const { container, rerender } = render(view());
    await screen.findByTestId("manager");

    loggedIn = false;
    rerender(view());
    expect(screen.queryByTestId("manager")).toBeNull();
    expect(screen.queryByText("หน้าที่ลูกค้าเห็น")).toBeNull();
    expect(container.firstElementChild).toBe(screen.getByTestId("catalog"));
  });
});

// The catalog is the server's copy from when the page was opened. Hiding or
// deleting a product in the manager does not refresh it, so the switch to what
// the customer sees asks the router for a fresh copy — and only that switch.
describe("ProductsAdminView — the customer's view is a fresh copy", () => {
  const toPublic = () => fireEvent.click(screen.getByRole("button", { name: "หน้าที่ลูกค้าเห็น" }));
  const toManage = () => fireEvent.click(screen.getByRole("button", { name: "จัดการสินค้า" }));

  it("refreshes the page once on the switch to the customer's view", async () => {
    loggedIn = true;
    render(view());
    await screen.findByTestId("manager");
    expect(nav.router.refresh).not.toHaveBeenCalled(); // opening it asks for nothing

    toPublic();
    expect(nav.router.refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("catalog")).toBeInTheDocument();
  });

  it("does not refresh again when the same button is pressed on the view it already shows", async () => {
    loggedIn = true;
    render(view());
    await screen.findByTestId("manager");

    toPublic();
    toPublic();
    toPublic();
    expect(nav.router.refresh).toHaveBeenCalledTimes(1);

    // The manager's own button, pressed while on the manager, is no switch either.
    toManage();
    await screen.findByTestId("manager");
    toManage();
    expect(nav.router.refresh).toHaveBeenCalledTimes(1);
  });

  it("does not refresh on the way back to the manager", async () => {
    loggedIn = true;
    render(view());
    await screen.findByTestId("manager");
    toPublic();
    nav.router.refresh.mockClear();

    toManage();
    expect(await screen.findByTestId("manager")).toBeInTheDocument();
    expect(nav.router.refresh).not.toHaveBeenCalled();
  });

  it("refreshes again on each new switch to the customer's view", async () => {
    loggedIn = true;
    render(view());
    await screen.findByTestId("manager");
    toPublic();
    toManage();
    await screen.findByTestId("manager");
    toPublic();
    expect(nav.router.refresh).toHaveBeenCalledTimes(2);
  });

  it("a visitor never refreshes anything, and an admin's login settling is no switch", async () => {
    const { rerender } = render(view());
    expect(nav.router.refresh).not.toHaveBeenCalled();

    loggedIn = true;
    await act(async () => {
      rerender(view());
    });
    await screen.findByTestId("manager");
    expect(nav.router.refresh).not.toHaveBeenCalled();
  });
});

// The home page's search box sends everybody to /products?q=…, an admin too. An
// admin who comes that way wants the results, not the tools: the view is what they
// picked, else the customer's view when the address has a real query, else the
// manager. The address is read only where an admin is — never in the page's
// prerender, and never for a visitor.
describe("ProductsAdminView — arriving with a search", () => {
  const toPublic = () => fireEvent.click(screen.getByRole("button", { name: "หน้าที่ลูกค้าเห็น" }));
  const toManage = () => fireEvent.click(screen.getByRole("button", { name: "จัดการสินค้า" }));

  it("an admin with ?q= lands on the results (the customer's view), not on the tools", async () => {
    loggedIn = true;
    nav.search = "q=dls07";
    render(view());

    expect(screen.getByTestId("catalog")).toBeInTheDocument();
    expect(screen.queryByTestId("manager")).toBeNull();
    expect(pressed("หน้าที่ลูกค้าเห็น")).toBe("true");
    expect(pressed("จัดการสินค้า")).toBe("false");
    expect(headings()).toHaveLength(1); // the catalog's own h1 only
    expect(headings()[0]).toHaveTextContent("สินค้าทั้งหมด");
    // the way back to the admin pages is there either way
    expect(screen.getByRole("link", { name: "กลับหน้าระบบจัดการ" })).toBeInTheDocument();
    // landing on it is no switch: nothing to refresh
    expect(nav.router.refresh).not.toHaveBeenCalled();
  });

  it("can still go to the tools, and back, and the refresh is still only manage → public", async () => {
    loggedIn = true;
    nav.search = "q=dls07";
    render(view());

    toManage();
    expect(await screen.findByTestId("manager")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog")).toBeNull();
    expect(headings()).toHaveLength(1);
    expect(headings()[0]).toHaveTextContent("จัดการสินค้า");
    expect(nav.router.refresh).not.toHaveBeenCalled(); // public → manage never refreshes

    toPublic();
    expect(screen.getByTestId("catalog")).toBeInTheDocument();
    expect(nav.router.refresh).toHaveBeenCalledTimes(1);
  });

  it("pressing the customer's view while already on it is no switch", () => {
    loggedIn = true;
    nav.search = "q=dls07";
    render(view());
    toPublic();
    toPublic();
    expect(nav.router.refresh).not.toHaveBeenCalled();
  });

  it("what the admin picked beats the address: after the tools are picked, the query does not pull them back", async () => {
    loggedIn = true;
    nav.search = "q=dls07";
    const { rerender } = render(view());
    toManage();
    await screen.findByTestId("manager");

    nav.search = "q=other";
    rerender(view());
    expect(screen.getByTestId("manager")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog")).toBeNull();
  });

  it.each([["no query at all", ""], ["an empty q", "q="], ["a blank q", "q=%20%20"], ["another parameter only", "utm_source=line"]])(
    "%s lands on the tools, as before",
    async (_label, search) => {
      loggedIn = true;
      nav.search = search;
      render(view());
      expect(await screen.findByTestId("manager")).toBeInTheDocument();
      expect(screen.queryByTestId("catalog")).toBeNull();
      expect(pressed("จัดการสินค้า")).toBe("true");
      expect(headings()[0]).toHaveTextContent("จัดการสินค้า");
    },
  );

  it("a q with only punctuation is a query, not a blank: the results page says nothing matched", () => {
    loggedIn = true;
    nav.search = "q=---";
    render(view());
    expect(screen.getByTestId("catalog")).toBeInTheDocument();
  });

  it("a visitor with ?q= gets the catalog and nothing else, and the address is not even read for them", () => {
    nav.search = "q=dls07";
    const { container } = render(view());
    expect(container.innerHTML).toBe(
      '<div data-testid="catalog" class="pt-32 pb-24"><h1>สินค้าทั้งหมด</h1></div>',
    );
    expect(nav.useSearchParams).not.toHaveBeenCalled();
  });

  it("an admin whose login check settles after the first paint lands on the results too", async () => {
    loggedIn = false;
    nav.search = "q=dls07";
    const { rerender } = render(view());
    expect(nav.useSearchParams).not.toHaveBeenCalled();

    loggedIn = true;
    await act(async () => {
      rerender(view());
    });
    expect(screen.getByTestId("catalog")).toBeInTheDocument();
    expect(screen.queryByTestId("manager")).toBeNull();
    expect(pressed("หน้าที่ลูกค้าเห็น")).toBe("true");
  });

  it("reads the address only in a part that renders for a logged-in admin, inside its own Suspense", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/ProductsAdminView.tsx"), "utf8");
    expect(src).toMatch(/<Suspense/);
    expect(src.match(/useSearchParams\(\)/g)).toHaveLength(1);
    // the exported component, which a visitor renders, is not the one that reads it
    const exported = src.slice(src.indexOf("export default function ProductsAdminView"));
    const visitorPath = exported.slice(0, exported.indexOf("return <>{children}</>"));
    expect(visitorPath.length).toBeGreaterThan(0);
    expect(visitorPath).not.toMatch(/useSearchParams/);
  });
});

// The search box on the results searches while the person types, so the address
// can lose its ?q= while the admin is still on the results (they cleared the box
// to type something else). That must not throw them to the tools: once the
// address has had a real query while they are here, the customer's view is where
// they start from, until they pick a view themselves.
describe("ProductsAdminView — typing on the results", () => {
  const toPublic = () => fireEvent.click(screen.getByRole("button", { name: "หน้าที่ลูกค้าเห็น" }));
  const toManage = () => fireEvent.click(screen.getByRole("button", { name: "จัดการสินค้า" }));

  it("an admin who arrived with ?q= and then clears the box stays on the customer's view, with no refresh", () => {
    loggedIn = true;
    nav.search = "q=dls07";
    const { rerender } = render(view());
    expect(screen.getByTestId("catalog")).toBeInTheDocument();

    nav.search = ""; // the box was cleared: the address has no query now
    rerender(view());
    expect(screen.getByTestId("catalog")).toBeInTheDocument();
    expect(screen.queryByTestId("manager")).toBeNull();
    expect(pressed("หน้าที่ลูกค้าเห็น")).toBe("true");
    expect(pressed("จัดการสินค้า")).toBe("false");
    expect(headings()).toHaveLength(1);
    expect(headings()[0]).toHaveTextContent("สินค้าทั้งหมด");
    expect(nav.router.refresh).not.toHaveBeenCalled();

    // and typing again, and clearing again, changes nothing about the view
    nav.search = "q=other";
    rerender(view());
    nav.search = "";
    rerender(view());
    expect(screen.getByTestId("catalog")).toBeInTheDocument();
    expect(screen.queryByTestId("manager")).toBeNull();
    expect(nav.router.refresh).not.toHaveBeenCalled();
  });

  it("they can still pick the tools afterwards, and the refresh is still only tools -> customer's view", async () => {
    loggedIn = true;
    nav.search = "q=dls07";
    const { rerender } = render(view());
    nav.search = "";
    rerender(view());

    toManage();
    expect(await screen.findByTestId("manager")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog")).toBeNull();
    expect(nav.router.refresh).not.toHaveBeenCalled();

    // what they picked beats the address, as before: a query does not pull them back
    nav.search = "q=again";
    rerender(view());
    expect(screen.getByTestId("manager")).toBeInTheDocument();

    toPublic();
    expect(screen.getByTestId("catalog")).toBeInTheDocument();
    expect(nav.router.refresh).toHaveBeenCalledTimes(1);
  });

  it("an admin on the tools with no query starts there, and stays there while there is none", async () => {
    loggedIn = true;
    nav.search = "";
    const { rerender } = render(view());
    expect(await screen.findByTestId("manager")).toBeInTheDocument();

    rerender(view());
    expect(screen.getByTestId("manager")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog")).toBeNull();
    expect(pressed("จัดการสินค้า")).toBe("true");
  });

  it("a query that appears later brings the customer's view, as it always did", async () => {
    loggedIn = true;
    nav.search = "";
    const { rerender } = render(view());
    expect(await screen.findByTestId("manager")).toBeInTheDocument();

    nav.search = "q=dls07";
    rerender(view());
    expect(screen.getByTestId("catalog")).toBeInTheDocument();
    expect(screen.queryByTestId("manager")).toBeNull();
    expect(pressed("หน้าที่ลูกค้าเห็น")).toBe("true");
  });

  it("and keeps it when that query goes away again", async () => {
    loggedIn = true;
    nav.search = "";
    const { rerender } = render(view());
    await screen.findByTestId("manager");
    nav.search = "q=dls07";
    rerender(view());
    nav.search = "";
    rerender(view());
    expect(screen.getByTestId("catalog")).toBeInTheDocument();
    expect(screen.queryByTestId("manager")).toBeNull();
  });

  it("a blank q is no query: it does not set the latch", async () => {
    loggedIn = true;
    nav.search = "q=%20%20";
    const { rerender } = render(view());
    expect(await screen.findByTestId("manager")).toBeInTheDocument();
    nav.search = "";
    rerender(view());
    expect(screen.getByTestId("manager")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog")).toBeNull();
  });
});

// globals.css has an UNLAYERED `.section-wrapper { padding: 0 1.5rem }`, which beats
// every Tailwind py-* / pt-* / pb-* utility (they are in a layer) on the same
// element: the padding is silently lost. The vertical space goes on an outer
// div, and `section-wrapper` stays alone on the inner one.
describe("section-wrapper never carries vertical padding", () => {
  const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "../../app/components", file), "utf8");

  it.each(["ProductsAdminView.tsx", "ProductManager.tsx"])("%s: no element has section-wrapper and a p / py / pt / pb class", (file) => {
    const wrappers = [...read(file).matchAll(/className="([^"]*)"/g)]
      .map((m) => m[1])
      .filter((classes) => /(^|\s)section-wrapper(\s|$)/.test(classes));
    expect(wrappers.length).toBeGreaterThan(0); // the check can find what it guards
    for (const classes of wrappers) {
      expect(classes, classes).not.toMatch(/(^|\s)(?:[a-z-]+:)?p[ytblrxse]?-/);
    }
  });

  it("the rendered top area keeps section-wrapper on its own inner div", () => {
    loggedIn = true;
    const { container } = render(view());
    const wrapper = container.querySelector(".section-wrapper")!;
    expect(wrapper).not.toBeNull();
    expect(wrapper.className).toBe("section-wrapper");
  });
});

describe("the manager is loaded on demand", () => {
  it("ProductsAdminView imports it with next/dynamic and ssr: false, never statically", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../app/components/ProductsAdminView.tsx"), "utf8");
    expect(src).toMatch(/dynamic\(\(\) => import\("\.\/ProductManager"\), \{/);
    expect(src).toMatch(/ssr: false/);
    expect(src).not.toMatch(/^import .* from "\.\/ProductManager"/m);
    // Nor the product list or its editor: a visitor of /products never needs them.
    expect(src).not.toMatch(/^import .* from "\.\/(Products|RichTextEditor)"/m);
  });
});
