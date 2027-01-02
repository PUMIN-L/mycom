# Architecture

A guide for anyone — human or AI — about to change this codebase. Read this
first, then read [`AGENTS.md`](./AGENTS.md).

---

## ⚠️ Read before writing any Next.js code

This project runs **Next.js 16** (App Router) with **React 19**. Per
[`AGENTS.md`](./AGENTS.md), the framework has breaking changes vs. older
versions you may "remember". **Before writing framework-touching code, read the
relevant guide under [`node_modules/next/dist/docs/`](./node_modules/next/dist/docs/)**
(e.g. `01-app/01-getting-started/15-route-handlers.md`). A few things that bite:

- Route Handler `params` is a **Promise**: `const { id } = await params`.
- `cookies()` / `headers()` are **async**: `await cookies()`.
- `GET` Route Handlers are **not cached** by default.

---

## What this is

A trilingual (TH / EN / ZH) marketing + product-catalog site for **Profin Lab
Scale**, with a lightweight admin mode (login → manage products, rich "showcase"
content, PDF documents, a real contact-email inbox, and a **quotation builder**
that exports PDFs). Stack:

| Concern        | Tech |
| -------------- | ---- |
| Framework      | Next.js 16 App Router, React 19, TypeScript |
| Styling        | Tailwind CSS v4 |
| Database       | MySQL-compatible (TiDB Cloud — port 4000, TLS) via `mysql2` |
| Auth           | JWT session cookie signed with `jose`, passwords hashed with `bcryptjs` |
| Image hosting  | Cloudinary (product images + PDF documents) |
| Rich-text sanitize | `sanitize-html` (pure JS — **never** jsdom/DOMPurify server-side, see §5) |
| Email          | `nodemailer` over SMTP (contact form + recipient-change notices) |
| Client PDF     | `jspdf` + `html2canvas-pro` (quotation export, client-only) |
| i18n           | Custom React context (no library) |
| Tests          | Vitest + `@testing-library/react`, v8 coverage, pre-push gate |
| Hosting        | Vercel (region `sin1`) + Vercel Cron |

---

## Directory map

```
app/
├── layout.tsx            Root layout + <head> metadata. Wraps app in
│                         LanguageProvider → AuthProvider → NavProvider.
├── page.tsx              Home: Hero, then the categories + search box + recommended
│                         products (components/home/*, streamed through Suspense;
│                         ISR, revalidate = 60), then Services (components/
│                         Services.tsx: a picture and three rows, each ONE link to
│                         its /services page), the four steps (HomeSteps), the
│                         brand logos (HomeBrands) and the last call (HomeLastCall).
├── globals.css           Tailwind + CSS variables (--accent = the dark orange for
│                         text, --bg-*, the --brand-* colours of the home page and
│                         the search) + the site-wide Thai @font-face "CS ChatThai
│                         Site" (see "Page weight").
├── robots.ts / sitemap.ts   SEO route handlers (use lib/site.ts).
├── products/ services/  Public catalog + service pages (§14).
│
├── api/                  ── Route Handlers (the backend) ──
│   ├── auth/             login (+ login/2fa) · logout · me · 2fa/  (session lifecycle, §10)
│   ├── products/         CRUD products + nested categories/ (+ reorder)
│   ├── contents/         CRUD showcase content + by-product/ lookup
│   ├── documents/        CRUD PDF documents + proxy/ (inline PDF streaming)
│   ├── quotations/       save/list/delete quotes + docnos/ ledger + cleanup/ cron
│   ├── settings/         contact-email/ (get/change the contact inbox address)
│   ├── contact/          public contact form (stores lead + emails) + messages/ inbox
│   ├── revisions/        edit history list + [id]/restore/ (product/content/document/customer)
│   ├── upload/           Cloudinary upload + delete/
│   ├── catalog-search/   The search's file: the catalog + the text of each product's pages (public, force-static, revalidate = 60)
│   └── health/           DB reachability probe (public, force-dynamic)
│
├── lib/                  ── Server/shared logic. NO React here. ──
│   ├── types.ts          ⭐ SINGLE SOURCE OF TRUTH for data models.
│   ├── db.ts             Pool + schema-version bootstrap/seed + retrying query().
│   ├── productStore.ts   Product/category queries (re-exports types).
│   ├── contentStore.ts   Showcase-content queries (re-exports types); getContentImageIndex (image sitemap) and getContentTextIndex (the search's texts) are the cached JSON_EXTRACT reads.
│   ├── documentStore.ts  PDF-document queries.
│   ├── documentLinks.ts  documentPdfUrl() / documentDownloadUrl() — the two /api/documents/proxy links to a catalog's PDF (`name` = the title; the download copy adds `download=1`), written once for /catalog's cards and /document/[id].
│   ├── quotationStore.ts Quotations + docNo ledger + image-safe delete/purge.
│   ├── quotationTotals.ts ⭐ Money math (subtotal/discount/VAT) — shared by UI + list.
│   ├── quotationNumber.ts docNo running-number helpers (DOCNO_START=22, nextDocNo).
│   ├── settingsStore.ts  Key/value settings (contact_email).
│   ├── contactMessageStore.ts  Persisted contact-form leads (admin inbox).
│   ├── revisionStore.ts  Edit-history snapshots for product/content/document/customer.
│   ├── inventoryStore.ts Asset register + stock (groups, pieces, timelines) — §8d.
│   ├── session.ts        JWT encrypt/decrypt + cookie helpers (server-only).
│   ├── apiHelpers.ts     ⭐ withRoute / requireAuth / jsonError / ApiError + CSRF guard.
│   ├── cloudinaryHelper.ts  upload / delete / collect-image-urls / pdf-cover.
│   ├── cloudinaryDeleteGuard.ts  cloudinaryDeletesAllowed() — only VERCEL_ENV=production deletes (§7).
│   ├── orphanScan.ts     scanOrphans() — the unused-picture scan + its guards (§7).
│   ├── sanitizeHtml.ts   ⭐ sanitizeRichText — pure-JS HTML sanitizer (see §5).
│   ├── mailer.ts         SMTP send (contact + recipient-change), isMailConfigured.
│   ├── localize.ts       Pick `field_<lang>` with fallback.
│   ├── pagination.ts     pageList() — first-3…last-3 page window.
│   ├── contact.ts        LINE Official link + QR image + email + the company's legal name & tax id (shared by Contact + product pages).
│   ├── contactShowcase.ts  pickContactPhotos() — which product photos decorate /contact (public, best sellers first, 6 / 3 / 0).
│   ├── getProductsData.ts   React.cache'd parallel fetch for the home page, /products and the JSON-LD.
│   ├── brands.ts         BRANDS (kept by hand) + splitBrand() — the brand off the start of a title — + MISSPELLINGS (OHUAS → OHAUS, in the data until the titles are corrected) and correctBrandSpelling().
│   ├── brandLogos.ts     BRAND_LOGOS — brand → its logo file (public/images/brands/) and the size it is shown at; the trademark rule and how to add one (see "Public read", point 8).
│   ├── homeCatalog.ts    homeCategories(), homeRecommended(), closingCellSpan() — the home page's plain-text categories and recommended cards.
│   ├── catalogSearch.ts  cleanQuery() + searchCatalog() + searchableText() — the /products?q= search, run in the browser over the catalog the page holds (reads MISSPELLINGS as the right spelling) and, when given `texts`, over what each product's pages say.
│   ├── catalogIndex.ts   catalogIndex() — what /api/catalog-search returns: the sections, the content map and `texts` (public products only; pure).
│   └── site.ts           SITE_URL/NAME/etc. for metadata, robots, sitemap.
│
├── hooks/               useLineContact (the LINE button's decision), useCatalogIndex (the search's copy of the product pages' text: one per page load, module level; used by `/products` and by the home page's search box).
├── context/             Client React contexts: AuthContext, NavContext.
├── i18n/                LanguageContext + translations.ts (the string table).
├── components/          Shared client UI (see "Shared UI" below).
│   └── contentBlocks/   The blocks of a content page: ContentBlockList, GalleryViewer, galleryEdits, PictureDescriptionField, pictureAlt, AddBlockBar, BlockInserter, BlockStartPanel, newBlocks, deleteBlockQuestion, blockShownToVisitor, SpecTableBlock, specTable, ContentProductBadge, EditorPreviewBanner, previewLabels (§11, "The content editors save in one place").
├── about/ catalog/ contact/   Public pages.
├── create-product/ edit-product/ create-content/   Admin product/content pages.
├── document/            PDF document viewer/manager page.
├── quotation/           Admin quotation builder (client-side PDF export);
│                        saved/ is the list of saved quotations (§8).
├── purchase-order/      Admin purchase-order builder (§8i); saved/ is the list
│                        of saved purchase orders (§8i, step P.4).
├── product-specs/       Spec texts per product, picked in the quotation builder
│                        to fill a line's detail. Master–detail (2026-12-16):
│                        products on the left, the selected one's specs on
│                        the right; pure logic (product list/search/tabs/
│                        highlight/copy name/checks) in specHelpers.ts.
├── settings/            Admin settings (change contact-email recipient).
│   └── quotation-logo/  The quotation logo library page (upload, default, rename,
│                        delete, paper preview) — see "The quotation logo library".
├── assets/ stock/       Asset register + stock (admin, phone-friendly) — §8d.
├── lol/                 The admin hub — the menu of admin tools (was /adminpanel; §10, "Two addresses moved").
├── loginlol/            Admin login page (its address is LOGIN_PATH, lib/loginPath.ts; /login redirects here).
└── showcase/            Public content browsing + admin in-place editing.

proxy.ts                 Next 16's `proxy` convention (formerly middleware.ts —
                         deprecated): admin pages in `config.matcher` redirect to
                         /loginlol?next=<that page> (LOGIN_PATH) without a validly
                         SIGNED session cookie (§10); after the login, /loginlol goes
                         back to `next` when it is a page of this site
                         (`lib/loginDestination.ts` — never another site), else
                         /lol, the admin hub. A valid session on the hub's old
                         address /adminpanel is moved on to /lol (§10). That is what
                         makes a sticker's QR, scanned on a logged-out phone, open
                         the piece (§8d).
instrumentation.ts       Next 16 server error hook (onRequestError) — structured
                         error logging; wire Sentry here (see §Observability).
__tests__/               Vitest suites (unit tests for lib/* + api/*). See §Testing.
.githooks/pre-push       Runs the test suite before every push (see §Testing).
scratch/                 One-off maintenance scripts (NOT part of the app).
```

---

## How a request flows

### Public read (e.g. the home page)
1. `page.tsx` (Server Component) does not fetch the products at all. Its catalog
   part is `<HomeCatalog>` (`components/home/HomeCatalog.tsx`, an async Server
   Component) inside its own `<Suspense fallback={<HomeCatalogSkeleton />}>`, so
   the page streams and only that area shows a skeleton while loading. The home
   page reads no session and no search params: it stays ISR (`revalidate = 60`).
2. `<HomeCatalog>` awaits `getProductsData` (wrapped in `React.cache`: categories
   + products in parallel from the stores, which query the DB pool from `db.ts`)
   and hands **plain text** to two Client Components: `<HomeCategories>` (the
   category sheet — one link per category with the picture of its first product
   that has one — the search box with its list of products (`HomeSearch`; the heading
   line says how many products, not how many brands), and a navy "all products" cell; on a phone only
   the first 8 categories show until a button opens the rest, but every link is
   in the HTML) and `<HomeRecommended>` (the best-seller-ranked products, by rank,
   8 at most; with no ranked product, the first 8 in catalog order). The
   brand / name / sub line of a card are cut on the server (`lib/homeCatalog.ts`,
   `lib/brands.ts`), and the content map becomes each card's `href` — raw
   rich-text products never reach the browser (see "Page weight"). 13 of the 14
   OHAUS products are spelled "OHUAS" in the data: `brands.ts` keeps a small
   table of such misspellings (`MISSPELLINGS`), so the card shows the brand
   "OHAUS" and the search finds either spelling; the titles themselves are never
   changed or shown corrected. Delete the row when the titles are fixed by hand.
3. The search box is `HomeSearch` (`components/home/HomeSearch.tsx`): the form
   `CatalogSearchForm` (a `next/form` to `/products?q=…`; without JavaScript it is
   only that form) and, under it, a short list of products. Type, stop for 0.5 s
   (`SEARCH_DELAY_MS`), and up to 5 products appear, each a link to its page, with a
   link to all the results under them; Enter or the button go to `/products?q=…`
   through the router inside a transition, so the button says it is searching until
   that page has arrived. Only a person who is in the box gets the list (see §14), and
   it is scrolled into sight when it opens below the edge. The home page stays ISR all the same: the box reads no
   session and no search params, and nothing of the catalog is in its HTML (the copy
   the list is searched in comes from `useCatalogIndex`, asked for when the box gets
   the focus or a search starts — see "The crawlable catalog" in §14). On `/products`
   the same form searches while somebody types too, but there the page changes its
   own address.
4. The old long product list (`<Products>`) is **not on the home page any more**.
   It is the admin's list on `/products` only (`ProductManager` → `<Products>`).
   The admin's product tools (hide / publish, reorder, rename / delete a
   category, edit, delete) live there — see "The crawlable catalog" in §14.
5. The category pictures and the recommended cards are delivered trimmed:
   `SkeletonImage` has a `trim` prop, which makes the Cloudinary loader
   (`cloudinaryTrimmedLoader`) put `e_trim/` in front of the resize, so a
   machine fills its box whatever the white margins of its photo were.
6. The home page's colours are CSS variables in `:root` of `globals.css`
   (`--brand-orange`, `-orange-hover`, `-orange-text`, `-orange-on-navy`,
   `--brand-tint`, `-tint-strong`, `--brand-line`, `--brand-text`,
   `--brand-text-soft`, beside `--brand-navy`; and, for the four steps and the
   last call, `--brand-navy-line` (lines on navy), `--brand-on-navy-soft` (quieter
   text on navy) and `--brand-peach` (the last call's ground)); the components
   — `Services` too — use the variables, never hex codes. The width is one
   constant, `CONTENT_WIDTH` (`components/home/homeStyles.ts`) — not
   `.section-wrapper`, whose unlayered padding beats Tailwind's on the same element.
   **The other public pages are orange too (2026-12-21; the old gold is gone).**
   `--accent` is now `--brand-orange-text`: the accent AS TEXT on a light ground
   (links, small headings, hover words; 4.5:1), `--accent-light` is
   `--brand-orange-on-navy` (the accent on navy) and `--accent-dark` (`#8f3700`) is
   the hover of `--accent`. A FILLED button or a line or a dot is never made from
   `--accent`: it is `--brand-orange` (a button with NAVY words and
   `hover:bg-[var(--brand-orange-hover)]`), because white on `--brand-orange` is
   only 2.98:1 (a test fails on `text-white` together with an orange fill); a
   round ground behind an icon or a number is `--brand-peach`. On the home page
   the menu is white over the big photo, where the dark orange cannot be read, so
   its two hover words use `--brand-orange-on-navy`.
   `opengraph-image.tsx`, `manifest.ts` and `global-error.tsx` cannot read a
   variable and carry the hex codes of the same colours. `/dashboard` is orange
   and navy now too (round 2, step 1: its gold is gone) — the gold test has no
   exception left. The test is `__tests__/lib/brandColours.test.ts`.
7. **After the catalog, four more sections** — Client Components that read only
   `translations` (no data, so the page stays ISR). `Services`
   (`components/Services.tsx`; `id="services"` and `scroll-mt-20 md:scroll-mt-24`
   stay, the menu links to `/#services`): a picture and three ROWS, each ONE
   `<Link>` to `/services/{slug}` holding the heading, the description and the
   "ดูรายละเอียดบริการ" line, with a decorative arrow (`aria-hidden`) — never a link
   inside a link, never an arrow character in the words. `HomeSteps`: a navy panel
   with an `<ol>` of four steps; the big numbers are `aria-hidden` (the list says
   the order); from 1000px the four headings share one grid row and the four texts
   another through a **subgrid** (`grid-rows-subgrid`, `row-span-3`, the wrapper
   round the words `contents`), not a fixed min-height, whatever the language.
   `HomeBrands`: one equal cell per brand, in the order of `BRANDS`, no link, no
   carousel, **no number of brands** (the owner had it removed — a test fails on a
   number before "แบรนด์" / "brands" / "品牌"). `HomeLastCall`: a peach panel, a link
   to `/contact` and a LINE button that works as the hero's does
   (`useLineContact` + `LineQrModal`: the pop-up on a computer, the LINE app on a
   phone; only the pop-up writes the LINE ID), and our own product photo
   (`public/images/home-last-call.webp`, `alt=""`) standing on the panel's bottom
   edge. Maintenance mode needs nothing special there: `MaintenanceOverlay` covers
   the whole page. The words are `translations.services` and `translations.home`
   (`stepsTitle`, `steps`, `brandsTitle`, `lastCallTitle`, `lastCallText`,
   `askQuotation`).
   **Where a narrow screen may break a Thai line** is told by the text:
   `components/home/Phrases.tsx` (`<Phrases text={…} />`) cuts it at spaces and at
   the zero-width space (`\u200b`, always the escape — only
   `home.lastCallTitle.th` has one today) into `inline-block` phrases, with a plain
   space or a `<wbr />` between, so a phrase moves down whole but a phrase longer
   than the line (Chinese has no spaces) still wraps inside itself. The mark never
   reaches the page. It draws the Services h2, the last call's h2 and each step's
   text; a no-wrap span would run off a 360px screen.
8. **The brand logos** — `lib/brandLogos.ts` (`BRAND_LOGOS`: brand → file + the size
   it is SHOWN at) and `public/images/brands/`. A logo is a **trademark**: shown as
   the file is, never recoloured, cropped or redrawn, and `unoptimized` (the files
   are small and already sized; an SVG is not resized anyway). Each file came from
   the brand's own website on 2026-12-21 (the sites are in the file's top
   comment). A brand without a row is shown as its name: OHAUS and COMETECH (only a
   version for a dark ground was found), 3NH, NEXTECH, MI-TECH, Shounuo, Yuanyao.
   **To add a logo:** put the file (svg or webp, trimmed, under 30 KB) in
   `public/images/brands/`, add its row with the size (at most 44px tall and 164px
   wide, the file's own proportions, about the same area as the others);
   `brandLogos.test.ts` fails for a file without a row or a row without a file, for
   the wrong proportions, and for an SVG with a script, an event handler or an
   outside link. **Never take a logo from nextech.co.th (a till-system company) or
   mi-tech.co.jp (water treatment):** same names, other companies.
9. **The footer** — `components/Footer.tsx`, on every public page (a Client
   Component; the parent server component passes `email`, `phone`, `address` and
   `maintenanceOn`). It is **white, with a 1px `--brand-line` line on top** (it used to
   be a dark area), in `CONTENT_WIDTH`, 56px above and 28px below; the colours are
   the variables, never hex codes. Four columns from 1000px (`1.3fr 1fr 1.2fr
   1.3fr`, 40px apart), two below that; on a phone the brand and the contact take a
   full row each. **Brand:** the penguin logo (`/images/profin-logo-3.png`, `alt=""`,
   44px tall, 40px on a phone) and the two names make ONE link to `/` — there is no
   "หน้าแรก" in the menu. **Menu:** a `<nav aria-label>` with a list — บริการ
   (`/#services`), สินค้า (`/products`), แคตตาล็อก, เกี่ยวกับเรา, ติดต่อเรา, and "Content"
   (`/lol`) for a logged-in admin only (written out, not imported from
   `AdminHomeButton`). **Services:** a second `<nav aria-label>`, the three
   `/services/{slug}` pages built from `translations.services.items` +
   `serviceByIcon` + `servicePath` — new, the footer had no link to them. A Thai name is
   drawn as two phrases (`SERVICE_NAME_CUTS` in the file, `Phrases`) so a phone cuts it
   where the design does and never inside "เครื่องมือ" or "สอบเทียบ"; a test fails if a
   title is reworded so that its cut no longer matches. **Contact:** the numbers as
   `tel:` links (`PhoneText`), the e-mail as a `mailto:` link (`break-all`, so a long one
   wraps on a phone), the address (drawn with `Phrases`), then **LINE as ONE link** —
   `LineBadge` + "แชทผ่าน LINE" (`translations.hero.ctaLine`), `href={LINE_URL}`,
   `target="_blank"`, and an `onClick` that stops the link and opens the QR pop-up on a
   computer or the LINE app on a phone (`useLineContact`); without JavaScript the link
   still goes to the Official Account. It replaces the old icon button plus the "LINE
   Official" link. The LINE ID is written by the pop-up only. **A blank phone, e-mail or
   address draws no line at all.** While maintenance mode is on, a visitor who is not
   logged in sees "ข้อมูลการติดต่อไม่พร้อมใช้งานในขณะนี้" in place of ALL the contact
   details (phone, e-mail, address, LINE), on every page the footer is on — the menu
   and the three services stay. Every link is 17px navy, at least 44px tall,
   `--brand-orange-text` on hover, with a visible focus ring. The words:
   `translations.footer` is `menu` and `copyright` only; the titles of the other two
   columns are `nav.services` and `nav.contact`. `globals.css` no longer has
   `--footer-bg` / `--color-footer`. Tests: `__tests__/components/Footer.test.tsx`.

**Page weight — what not to undo:**
- **Props into a Client Component are serialized into every page.** Structural
  typing lets a full DB row satisfy a narrow prop type, and every extra field
  then ships to every visitor. `/showcase/[id]` passed full product rows
  (three-language descriptions, images, flags) where `ShowcaseClient` reads
  only id, category and titles — ~55 KB of JSON per view, the bulk of the page.
  `page.tsx` now projects to `ShowcaseClient`'s exported `ProductItem` /
  `ProductCategory` with annotated `.map((p): ProductItem => …)` callbacks, so
  an extra field is a compile error (`__tests__/pages/showcasePayload.test.tsx`).
- **`IBM_Plex_Sans_Thai` is `preload: false` in `app/layout.tsx`.** At five
  weights × two subsets, preloading made it 10 of the 12 font files every page
  fetched at high priority; do not turn the preload back on. No rule reaches it
  today (next two bullets), so it loads nothing — it is kept, with all five
  weights (a missing one is faked by the browser), for the day `--font-thai` is
  switched on.
- **The next/font variables are dead: English text is drawn in the system font,
  not in Inter or Cormorant.** `:root` in `globals.css` redefines `--font-sans`,
  `--font-serif` and `--font-thai` as themselves (`--font-sans: var(--font-sans)`,
  a cycle), and that sheet loads after next/font's classes at the same
  specificity, so on `<html>` all three are invalid. One invalid `var()` voids a
  whole `font-family` declaration, so every stack that named them fell back to
  inheriting (proved in headless Chrome on the live CSS, 2026-12-16; Inter and
  Cormorant are even preloaded, for nothing). Never put these three in a stack
  that has to work. Switching them on restyles every English letter on the site
  — a visible redesign, the owner decides: rename the three `variable:` names in
  `layout.tsx`, delete the three `:root` lines, put the new variable in front of
  `--font-latin-stack`. The papers' stacks (`var(--font-thai, system-ui)`) count
  on `--font-thai` being invalid.
- **Thai letters on every page are CS ChatThai, the papers' font — Thai only
  (owner, 2026-12-16).** `globals.css` has two `@font-face` rules (400, 700)
  under the family **"CS ChatThai Site"**, `unicode-range: U+0E00-0E7F`,
  `font-display: swap`. It is the FIRST family of every site stack — `body`,
  `h1`–`h6`, the `font-sans` / `font-serif` / `font-thai` utilities (`@theme
  inline`) and the maintenance overlay's inline style — each followed by
  `var(--font-latin-stack)`, the system stack the pages already computed to, so
  English letters and digits do not change (measured: same widths before and
  after). Why it is built so: a **separate family name**, because a paper page
  also carries the papers' full-range "CS ChatThai" (`PAPER_FONT_FACE_CSS`) and
  under one name that rule would pull the page's English and digits in too; the
  **same two `src` URLs** as the papers, so one cached copy of each file serves
  both (`next/font/local` would copy them to `/_next/static/media` and a paper
  page would download them twice); a **Thai-only range**, so a Latin-only page
  never fetches the file; the Regular file **preloaded** from `layout.tsx`
  (`preload()` from `react-dom`, `crossOrigin: "anonymous"` — a font request is
  CORS-mode), Bold not. **Both rules carry `size-adjust: 135%`**: CS ChatThai
  draws Thai about 1.37 times smaller than the system Thai fonts (Leelawadee UI,
  Tahoma) at the same font-size — one Thai string measured 276.75 px in the
  system font and 201.05 px in CS ChatThai in headless Chrome — so 135% keeps
  Thai as large as it was and level with the Latin beside it. Line heights do
  not move (the site's `line-height` is a number, 1.5 from Tailwind's preflight),
  so no ascent/descent overrides. It is on the Site family only: the papers'
  "CS ChatThai" must have none (a test pins it), or the printed documents would
  change. Left alone: the papers, `app/tools/pdf-editor` (Sarabun
  is the font of text written INTO the PDF), `opengraph-image.tsx`,
  `global-error.tsx`, `InventoryLabelsPage.tsx` (printed labels), the e-mails'
  inline fonts, and the monospace stack (`font-mono`, `code`, `pre`: serials and
  codes). `__tests__/lib/siteThaiFont.test.ts` pins all of it, compiled CSS
  included. The credit (CC BY 4.0) is `public/fonts/cs-chatthai/CREDITS.txt`.
- **The text of the product pages is not on `/products`.** The search finds a word that is
  only on a product's own page (`/showcase/{id}`) — "ASTM" or "USB" are on many
  product pages and in no title — but that text (about 130 KB, ~32 KB compressed) is NOT in the page's props or its
  HTML. `useCatalogIndex` fetches it from `GET /api/catalog-search` the first time the
  search box gets the focus or the page has `?q=…`, once per page load; the page and its
  HTML are the same as before. Do not move it into `ProductCatalogBrowser`'s props.

### Mutations (admin)
Client components call the `/api/**` Route Handlers with `fetch`. Handlers
validate, check auth (`requireAuth()`), pass the same-origin CSRF guard, call a
store function, and return JSON.

---

## Conventions — follow these when adding code

### 1. Data types live in `lib/types.ts` — only there
`ProductData`, `ProductCategory`, `ContentData`, `ContentBlock`, `DocumentData`
are defined once in [`app/lib/types.ts`](./app/lib/types.ts). The stores
re-export them, so server code can keep importing from `./productStore` /
`./contentStore`. Client components should `import type { ... } from "../lib/types"`.

> `types.ts` must stay **dependency-free** (no `mysql2`, `cloudinary`,
> `next/headers`). It is imported by both server and client.

**Adding a field to a product?** Touch these together: `types.ts` (the type),
`db.ts` (column + seed **and bump `SCHEMA_VERSION`**, see §Database),
`productStore.ts` (`rowToProduct`, INSERT, UPDATE), the create/edit forms, and
`localize` usage if it's a translated `field_xx`.

### 2. Route Handlers use the `apiHelpers` toolkit
Defined in [`app/lib/apiHelpers.ts`](./app/lib/apiHelpers.ts). The pattern:

```ts
export const POST = withRoute("เพิ่มสินค้าไม่สำเร็จ", async (req: NextRequest) => {
  await requireAuth();                       // throws ApiError(401) if logged out
  const data = await req.json();
  return NextResponse.json(await addProduct(data), { status: 201 });
});
```

- `withRoute(fallbackMessage, handler)` — wraps the handler so any thrown error
  becomes JSON. `ApiError` → its own status (not logged); anything else → 500
  with `{ error: fallbackMessage, details }` (logged via `console.error`).
- **`req.json()` inside a wrapped handler refuses an unusable body:** not JSON,
  empty, or JSON `null` → `ApiError(400, INVALID_JSON_BODY_MESSAGE)` instead of
  a crash in the handler reported (and logged) as a 500. Objects, arrays and
  other values pass through, so each route still checks its own fields; a
  route that writes `req.json().catch(…)` keeps its own fallback. It works by
  redefining `json` on the request object, which Next's request Proxy (a
  `get` trap only) passes through; a request that refused it would keep its
  plain `json()`.
- **Error messages are Thai** — they reach Thai admins as written (the 4xx
  texts, and `fallbackMessage`, which is what a 500 says in production).
  `__tests__/apiErrorLanguage.test.ts` scans `app/api` + `app/lib` and fails on
  an English-only message; the few allowed (codes a client matches on, such as
  `Unauthorized` and `invalid_phone`, the CSRF refusals, internal errors that
  never reach a screen) are listed there.
- **CSRF / same-origin guard:** `withRoute` rejects any state-changing request
  (`POST/PUT/PATCH/DELETE`) whose `Origin` host ≠ the request host with **403**.
  Requests with no `Origin` header (server-to-server, curl) pass. Tests that hit
  a mutating handler must set matching `origin` + `host` headers.
- **A static route passes no request to `withRoute`.** `withRoute` reads
  `req.method` (the guard above) and `req.json` before its own `try`. For a
  `force-static` / `revalidate` route Next hands the handler a Proxy around the
  request, not the request, and on the newer Node that Vercel runs, reading
  anything through that proxy throws `Cannot read private member #state…` — the
  prerender fails, and so does the whole deployment (it did, twice, on
  `/api/catalog-search`; an older Node on a PC does not show it). So a static
  route writes `const answer = withRoute(…)` and
  `export function GET() { return answer(); }`: no request is read or passed on.
  `__tests__/lib/staticRoutes.test.ts` fails on a static route that does
  otherwise. Every other route is dynamic and gets the real request.
- `requireAuth()` — one-line auth gate; returns the session or throws `ApiError(401)`.
- `jsonError(message, status, details?)` — the standard `{ error, details? }` shape.
- For *expected* non-200s (404 / 400 validation) you may either
  `return NextResponse.json(..., { status })` directly or `throw new ApiError(...)`.
- **A positive money amount from a body goes through `parsePositiveMoney`**
  ([`app/lib/moneyAmount.ts`](./app/lib/moneyAmount.ts)), and the route
  stores the `amount` it returns. It rounds to the satang **first** and checks
  after. Checking `> 0` first let 0.004 through, and the DECIMAL(12,2) column
  then held ฿0.00 (a zero-baht payment, cost or monthly bill). It also refuses
  anything above 9,999,999,999.99 (the column's ceiling), and anything that is
  not a number or a PLAIN decimal string ("1500", "1500.00", ".5"). Number()
  alone would read "0x10" as 16, "0b101" as 5 and "1e3" as 1000.
  Used by recurring
  expenses and sale costs. `syncCostItems` applies the
  same rounding itself (`toSatang`). `toSatang`, not quotationTotals'
  `round2`, whose relative epsilon is a whole satang at the ceiling.

The wrapped handler keeps the native `(request, context)` signature, so dynamic
`params` typing still works. **Don't** go back to per-handler `try/catch` +
manual auth checks — that's the duplication this replaced.

### 3. Which routes require auth
| Public                                          | Auth required (admin) | Other |
| ----------------------------------------------- | --------------------- | ----- |
| `GET /api/products`, `/api/products/[id]`       | `POST/PUT/DELETE` products | |
| `GET /api/products/categories`                  | `POST` + `[id]` `DELETE/PUT` + `reorder` categories | |
| `GET /api/contents/[id]` (& `?all`), `by-product` | `POST` + `[id]` `PUT/DELETE` contents | |
| `GET /api/documents`, `documents/proxy`         | `POST` + `[id]` `PUT/DELETE` documents | |
| `GET /api/auth/me`, `POST /api/auth/login`/`logout` | `POST /api/upload`, `DELETE /api/upload/delete` | |
| `POST /api/auth/login/2fa` (needs the 5-min pending cookie, §10) | `GET /api/auth/2fa`, `POST /api/auth/2fa/{setup,enable,disable,backup-codes}` — the last three also re-ask the password (+ a code once on) | |
| `POST /api/auth/forgot-password` + `/otp` (emailed code to the fixed address, + a 2FA code once on, §10) | `POST /api/auth/password` + `/otp` — the current password, an emailed code (+ a 2FA code once on) | |
| `POST /api/contact` (sends email)               | all `/api/quotations/**` (GET/POST/[id]/docnos) | `cleanup` = **cron** (`CRON_SECRET`) |
| `GET /api/health`                               | `GET`/`PUT /api/settings/contact-email` | |
| `GET /api/catalog-search` (static, `revalidate = 60`; no session read) | — | |
| —                                               | all `/api/admin/**`, incl. `POST`/`GET /api/admin/sales` + `[id]/items` and `GET /api/admin/equipments/serial-check` (§8a), plus the task board's `/api/admin/tasks/**` + `/api/admin/task-topics/**` (§8c), and the asset register / stock's `/api/admin/inventory/[kind]/**` (§8d), and the missing-image scan's `/api/admin/missing-images` + `/check` (§7) | |
| —                                               | `GET`/`PUT /api/salespeople/default-approver` — the salesperson a NEW quotation names as ผู้อนุมัติ until it is changed (§5c) | |
| —                                               | `GET /api/{customers,companies,salespeople}/[id]/links` — what still points at a record, for /customers' delete dialog (§5c) | |

A public read returns only what a visitor may see: `GET /api/products/[id]`
drops `supplierIds` (which suppliers a product comes from) unless the caller is
logged in — only the admin edit form and the showcase's admin-only suppliers
modal read it. The way in is `POST /api/products`: it passes the form's
`supplierIds` on to `addProduct` (only a list; non-empty strings, each once, in
the order picked — a duplicate would break `product_suppliers`' primary key),
which writes them in the same transaction as the product. A supplier deleted
meanwhile fails the INSERT on `fk_ps_supplier`; the route answers 400 "ผู้ขายที่เลือกไว้ถูกลบไปแล้ว กรุณาเลือกผู้ขายใหม่" —
only when the driver's message names `product_suppliers` / `fk_ps_supplier`
(`products.categoryId` has a foreign key too, and that failure stays a 500).

> History note: content + upload mutations were originally **unauthenticated**
> (only the client UI was gated). They now call `requireAuth()` server-side. Keep
> any new mutation route behind `requireAuth()` **and** the same-origin guard
> (you get the latter for free by using `withRoute`).

### 4. Localized fields
DB rows store one column per language (`title_th`, `title_en`, `title_zh`). Read
them with [`localize(record, "title", lang)`](./app/lib/localize.ts) — fallback
order is requested → en → th (and th → en → zh). Do **not** re-implement the
`if (lang === ...)` ladder inline.

### 5. Rich-text sanitization — pure JS only ⚠️
User-authored HTML (showcase blocks, product descriptions) is sanitized
server-side with [`sanitizeRichText`](./app/lib/sanitizeHtml.ts), which uses
**`sanitize-html`** (pure JS). Sanitization happens on **write** in the stores.

- **Every rich-text write path sanitizes** — products (create/update), contents
  (blocks + title, create/update/restore) and categories (create AND rename:
  `updateCategory` stored the request verbatim until it was found in a
  security review, while the product sidebar renders these names as HTML).
- **⚠️ Limit rich text by its TEXT and refuse it when over — never cut it.**
  Product titles, category names and content titles allow 255 characters of
  text, descriptions 10,000, counted with `stripHtml` exactly as the forms
  count them ([`cleanRichText`](./app/lib/richTextLimits.ts) → a 400 that
  names the field). The stores used to save `sanitizeRichText(x).substring(0,
  255)` — a cut by length of HTML. Formatting is HTML (a bold, large title
  carries ~60 characters of tags, each coloured word ~40), so a 203-character
  title the form accepted was stored as `…</span></stro`. Server-rendered,
  that half-written tag pulled the rest of the page into the `<h1>` in bold,
  and the end of the title was lost silently. The columns hold the whole HTML
  since v46 (TEXT for titles and names, MEDIUMTEXT for descriptions; the
  bootstrap also mended the values the cut had broken). `RichTextLimit.html`
  is only a ceiling the database can always hold. For descriptions that is
  200,000 characters, because a whole product row (and its revision snapshot)
  must stay well under TiDB's 6 MB entry limit, not the 16 MB of MEDIUMTEXT.
- **After saving, render the server's copy, never your own editor output.**
  quill 2.0.3 (the latest) has an open advisory on its HTML export, so HTML
  from the editor is untrusted until the server has sanitized it. The category
  rename (`Products.tsx` — the admin's copy of it is `/products`, through
  `ProductManager`) shows the names the PUT returns; the showcase
  editor's one save (`handleSaveEdit`) takes the PUT's content row as its
  baseline. A reply without them keeps the previous value rather than fall
  back to the local HTML (and asks the server for the page again).
- `xlsx` comes from SheetJS's own CDN
  (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, pinned by sha512 in
  the lockfile) — npm's `xlsx` stopped at 0.18.5, which has a prototype-pollution
  and a ReDoS advisory. Upgrade by changing that URL. Its ESM build no longer
  loads Node's `fs` by itself; the app only calls `writeFile` in the browser
  (download), where that does not matter.

**Showing rich text the way the editor showed it** ([`lib/richTextDisplay.ts`](./app/lib/richTextDisplay.ts)
+ the `rich-text` class in `globals.css`). Quill's editing area is
`white-space: pre-wrap` with no paragraph margins, and it styles its own
`ql-size-*` / `ql-align-*` classes; react-quill-new's getSemanticHTML even
writes every space as `&nbsp;`. A page rendering that HTML plainly collapsed
runs of spaces (once the nbsp became ordinary spaces so lines could wrap),
added gaps between lines, dropped sizes and alignment, or — where paragraphs
were laid out inline — ran every line into one. So:

- A full display (a content block, a content title) is
  `className="rich-text"` + `richTextHtml(html)`.
- A compact one (a product card, a category in a list, a chip) is
  `richTextInline(html)` inside `rich-text`: paragraphs become `<br>` so a
  `line-clamp` still works, list items "• " / "1. " lines; alignment is lost
  with the paragraphs, so `richTextAlign(html)` gives the container the one
  every line shares.
- A text-only place (the catalog cards, related products — kept as text for
  page weight) is `htmlToTextLines(html)` with `whitespace-pre-wrap`. A
  `<title>`, meta description or JSON-LD still wants one line: `htmlToText`.
  A label, alt text, search or length check on a rich field is `stripHtml`,
  which removes the tags AND decodes entities (it used to leave "&amp;" in
  product pickers, the home cards' English line and product names on
  quotations). Never put any of these text results back into HTML; a
  plain-text fallback in an HTML slot goes through `escapeHtmlText`.
- Whitespace that is the whole content of a line ("<p>  </p>") is kept, and a
  paragraph with nothing in it gets a `<br>`: the editor shows both as lines.
- The editor (`RichTextEditor`, wrapper class `rich-text-editor`) gets the
  site's font and line height 1.6 from unlayered rules in `globals.css`:
  `quill.snow.css` is unlayered, so a Tailwind utility cannot override it.
  Its toolbar — size, bold/italic/underline/strike, text and background
  colour, alignment, lists, clear — is pinned by
  `__tests__/components/RichTextEditorToolbar.test.tsx`.
  `onChange(html, source?)` hands on Quill's own source (`"user"` | `"api"` |
  `"silent"`): opening stored HTML makes Quill rewrite it (a `<p>` around plain
  text, spaces to `&nbsp;`) and announce it as `"api"`, so a page with an
  unsaved-changes guard can tell a rewrite from typing. A caller that passes a
  state setter is unaffected (React ignores a second argument that is not a
  function). The real Quill mounts in jsdom
  (`__tests__/components/RichTextEditorRealQuill.test.tsx`).

**What a visitor sees of a content block, and the content editors' extras** (step 2 of the
content-editor job, 2026-12). The text of a `text` / `text-image` block on `/showcase/[id]`
is shown as `rich-text content-body` from `richTextBlockHtml(block.content)`. Nothing else
uses either: the title, the product badge and product text stay `rich-text` +
`richTextHtml`.
- **Headings and links** — `.content-body h1…h6` and `a` (`globals.css`, straight after
  the `@layer components` block of `.rich-text`): h1 / h2 about 1.5rem (1.375rem under
  640px), h3 1.25rem, h4 1.125rem, h5 / h6 1rem; bold (h4–h6 semibold), gray-900,
  line-height 1.35, room above and a little below, no top margin on the first child.
  Links are the accent colour (`var(--accent)`), underlined, with a `:focus-visible`
  ring. **Unlayered on purpose**: `.rich-text h2 { margin: 0 }` is inside
  `@layer components`, and an unlayered rule beats a layered one whatever its
  specificity (Tailwind's preflight heading reset, in `@layer base`, loses the same
  way). Every selector starts with `.content-body`. Test: `contentBodyCss`.
- **Runs of empty lines show as one** — `collapseBlankLines(html)`
  (`lib/richTextDisplay.ts`). A "blank line" is a top-level `<p>`, `<div>` or
  `<h1>`–`<h6>` that shows nothing: only spaces, `&nbsp;` / U+00A0 and zero-width
  characters, `<br>` and empty formatting tags — no `<img>` / `<iframe>` / `<video>`, list or
  `<pre>` inside. A run of two or more (whitespace between them allowed) becomes the
  FIRST of them, as written; blank lines at the very start and end go; everything else
  comes out byte for byte, and a list item or a `<pre>` is never touched. Quill's HTML
  writes an empty line as `<p></p>`, which `richTextHtml` turns into `<p><br></p>` — so
  `richTextBlockHtml` collapses FIRST and runs `richTextHtml` after. **Display only: the
  stored text is not changed.** Tests: `collapseBlankLines`, `ShowcaseClientTextRendering`.
- **Less room under the title** — header `pt-8 sm:pt-12 pb-3 sm:pb-4`, blocks container
  `pt-3 sm:pt-4 pb-6 sm:pb-10` (while editing it stays `py-6 sm:py-10`, as before: the banner
  must not touch the title editor, and the edit page has no `pb-` — the save bar's room
  comes through `<html>`), plus the first block's `py-2`: 32px on a phone, 40px from `sm` up (it was
  64 / 96). Side paddings and `COLUMN_PX` are unchanged. The header's row is a flex column with
  `gap-4` on a phone, so a SECOND child there costs 16px even when it is empty: the
  admin's buttons' area (`flex items-center gap-2`) is therefore rendered only when
  `isLoggedIn` (a visitor's gap was 48px while it was an empty `<div>`); for an admin it is
  there as before, empty while editing.
- **`RichTextEditor contentTools`** — only the text editors of a block on
  `/showcase/[id]` (edit mode) and `/create-content` pass it; the title editors and the
  product editors do not, and their toolbar is exactly what it was. It adds a heading
  picker (`[{ header: [false, 2, 3] }]`: ข้อความ / หัวข้อ = H2 / หัวข้อย่อย = H3, no H1 —
  the page has its own) as the FIRST control, a `link` button before `clean`, and the
  class `rich-text-editor--content` (headings bold inside the editor too). The toolbar
  config stays memoised (on `contentTools`). The server keeps what these write:
  `h1`–`h6`, `a[href]` with http / https / mailto / tel, and `rel="noopener noreferrer"`
  forced on a link with a target (`sanitizeHtml` test).
- **The link box opens EMPTY, and a typed address gets its scheme** (`lib/linkHref.ts`).
  Quill's own handler copied the selected TEXT into the box, so "save" without typing made
  `href="บล็อกแรก ข้อความ"`, a link to a page that does not exist. With `contentTools` the
  toolbar is `{ container, handlers: { link } }` (without it the plain list it always
  was): `openLinkBox` makes the same calls as Quill's snow handler (pressed on a link:
  `format('link', false)`; nothing selected: nothing happens; Ctrl+K calls the same
  handler) but fills the box only when the selected text is itself a web or email
  address (`linkBoxPrefill`: `https://…` and `www.…` as they are, a bare email with
  `mailto:` in front). The empty box's placeholder is `https://www.example.com`, not Quill's
  own `https://quilljs.com`: `openLinkBox` sets the input's `data-link` before calling
  `tooltip.edit`, which copies `data-link` into the placeholder. What is typed goes through `normalizeLinkHref`: an email gets
  `mailto:`, `www.…` or a host ending like a real one (`example.co.th`, optional
  `:port`/path/query/fragment) gets `https://`; anything with a scheme, a leading `/ # ? .`,
  a space, Thai words or no dot is left as typed. It is applied in ONE place: when the editor
  module loads (inside the `dynamic` loader, before any editor is built) a subclass of Quill's
  Link format whose `static sanitize` normalises first is registered over `formats/link`
  (`Quill.register(…, true)`), because Link.create and Link.format both send the href
  through `sanitize` — typed, pasted or read from stored text. That is global to every editor
  on the page, which is fine: a stored or pasted link is already absolute and the rule leaves
  those alone (the product editors have no link button). A box saved empty changes nothing
  (Quill's formatText with `''` makes no wrap and no change). A box of only spaces is not
  caught: it saves a link with an empty href (as before). Tests: `linkHref`,
  `RichTextEditorLinkRealQuill`.
- **The box stays inside the editor's frame** (`bounds`). The frame is
  `overflow-hidden`, and Quill kept the link box only inside `document.body`, so on the first
  line of a text its left 29px were cut off ("ใส่ลิงก์:" read "ลิงก์:"; on the last line the
  bottom would be cut the same way). Every editor passes
  `bounds={'[data-rte-bounds="<useId()>"]'}` and puts that attribute on its own wrapper;
  Quill resolves the string with `document.querySelector` as it builds the editor, and then
  `Tooltip.position` shifts the box sideways to stay in and flips it above the line
  (`ql-flip`) at the bottom. The string must be STABLE: `bounds` is one of react-quill-new's
  dirty props (a change rebuilds the editor), which is why it is an id selector and not an
  element held in state.
- **A paste is cleaned BEFORE it goes into the text** (`contentTools` only) — in the
  same `dynamic()` loader that registers the link rule (once), a subclass of Quill's clipboard
  module is registered over `modules/clipboard` (`registerPasteRule`): `onPaste` sets a
  `pasting` flag around `super.onPaste` (reset in `finally`), and `convert` returns
  `super.convert(…)` run through `collapseBlankLineOps` (`lib/richTextDisplay.ts`) ONLY
  while that flag is on AND the editor's modules say `clipboard: { collapseBlankLines: true }`
  (what `contentTools` adds; without it the modules hold the toolbar and nothing else).
  Quill's own `onPaste` calls `convert`, inserts the result with source `"user"` and puts
  the caret at its end, so the text that was already there is not touched, Quill places
  the caret itself, the page gets ONE `"user"` change and one undo takes the whole paste
  away. `convert` is also what react-quill uses to load the stored `value` (and what
  `dangerouslyPasteHTML` uses): the flag keeps those as they are, so stored text is shown
  as stored. `collapseBlankLineOps(ops)` works on the plain ops (`{ insert, attributes }`),
  so it is testable without Quill: it cuts them into lines at each `"\n"` (one string
  insert can hold several), a line is blank when it holds only spaces, U+00A0 or zero-width
  characters (the same character class as `collapseBlankLines`) and no embed, and its
  newline has no `list` / `code-block` / `blockquote` (a `header` or `align` alone does
  not stop it). A run of blank lines becomes the FIRST of them, blank lines at the start and
  the end of the pasted part go, then a trailing unformatted `"\n"` is dropped (as Quill's own
  `convert` does) so the caret lands right after the last pasted text; a last line with no
  newline stays; every other op is as it was. Blank lines that were in the block BEFORE
  the paste are left alone (the page shows a run as one anyway). Typing Enter twice is not
  a paste and still gives two empty lines. (The first design cleaned the whole block after
  the paste through the controlled `value` and put the caret back by hand, counting the
  text left after it — blank lines have no text, so the caret landed in the next
  paragraph. Do not go back to it.) Tests: `collapseBlankLineOps` (the ops), `RichTextEditorContentTools`
  (the modules), `RichTextEditorPasteRealQuill` (the real Quill, a real `paste` event: end of
  text, middle of a line then typing, an empty line, over a selection, plain text, one
  change, one undo, stored text untouched).
- **Quill's words in Thai** — its snow theme writes the picker labels and the link
  tooltip with CSS `content:` ("Normal", "Heading 2", "Small", "Enter link:", "Save"…).
  `globals.css` overrides them under `.rich-text-editor .ql-snow` (heading picker ข้อความ /
  หัวข้อ / หัวข้อย่อย, size picker เล็ก / ปกติ / ใหญ่ / ใหญ่มาก, tooltip ใส่ลิงก์: / ลิงก์: /
  แก้ไข / บันทึก / ลบลิงก์; the heading picker is 7rem wide). **Outside every `@layer`**:
  `quill.snow.css` is imported unlayered, so a layered rule would lose to it whatever
  its specificity. The tooltip's two states are told apart by `.ql-editing`, not by
  `data-mode` (Quill leaves `data-mode="link"` on after the first edit). Every product
  editor gets the Thai size labels too: it is the same picker. `contentBodyCss` also checks
  that the Quill selectors being overridden still exist in `quill.snow.css`.

**Plain text is stored as typed (schema v44).** Every other text column — names,
addresses, notes, references, line-item names (the list is `PLAIN_TEXT_COLUMNS`
in `db.ts`) — is written through `sanitizePlainText`, which removes REAL tags
and then decodes sanitize-html's `&amp;` `&lt;` `&gt;` back, so "A&B" is stored
as `A&B`, not `A&amp;B` (which then showed literally everywhere React printed
it). The v44 migration decoded the rows written before, column by column with
its progress in a `settings` row.

"Real tag" is one rule, in [`lib/htmlTags.ts`](./app/lib/htmlTags.ts): a `<`
followed by a known HTML element name, a boundary and a closing `>`, that is
also closed later (`<b>…</b>`), carries an attribute, or is an element that
embeds or runs something (`<img>`, `<script>`, `<br>` …); an unclosed one of
those last kinds, or with an attribute, counts too. Every other `<` is handed
to sanitize-html as `&lt;` and kept — an HTML parser alone takes any `<` + a
letter for a tag and drops the text after it, so "PS<B-200" used to be saved
as "PS". Consequences:

- **Never render a plain-text value as HTML** (`dangerouslySetInnerHTML`): `<`
  is real text — "x < y > z", "<5 กก.", "PS<B-200>", "Size <M>". Print it as
  a React text node.
- **Never run a tag regex (`stripHtml`, `/<[^>]*>/`) or DOMParser over plain
  text.** Both cut those values ("PS<B-200>" parses as an element) —
  `stripHtml`'s `/<[^>]*>?/` even cuts from a lone `<` to the end. Where the
  cut value also fills an edit form (/expenses did), saving writes the cut
  text back.
- A value that may be EITHER — an equipment's or sale line's `productName` can
  be the catalog's rich title, a sale-derived expense row carries a rich
  category name — is shown with `displayText()` (`lib/stripHtml.ts`): a value
  holding a real tag (the same `containsHtmlTag` rule) → `htmlToText`, plain
  text → as typed. (The word change's "may differ from the preview" warning
  under the new-word box uses that rule too — `replacementNeedsWarning` in
  `lib/noteChange.ts`, §5a.)
- Rich-text columns (product title/description, content title/blocks, category
  names) are untouched: they are HTML, and still stored with entities.

> **Never** reach for `jsdom`, `isomorphic-dompurify`, or DOMPurify+linkedom on
> the server. `jsdom` fails to load on Vercel's serverless runtime
> (`ERR_REQUIRE_ESM`) and 500s the whole site; DOMPurify+linkedom silently
> returns the input **unsanitized** when the fake DOM lacks features. Both were
> tried and reverted. The same rule applies to any new server dependency with
> native/ESM-loader quirks (see `mailer.ts`'s note).

### 5a. Customer note search, and a guided word change with undo
`GET /api/customers/note-search` (`app/lib/customerNoteSearchStore.ts`,
matcher/regex-safety rules in `app/lib/noteSearch.ts`, screen
`app/components/CustomerNoteSearchPanel.tsx`) — the "ค้นหาในบันทึก" block on
`/customers`, separate from the existing name/company filter on that page,
which this feature does not touch. From the results, "เปลี่ยนคำนี้…" changes the
word in the customers the admin ticks (`POST /api/customers/note-replace`) and
"เลิกทำ" puts it back (`POST /api/customers/note-replace/undo`).

- **Two beats (owner, 2026-12-04).** (1) SEARCH is read-only: it lists the
  customers whose `note` contains the word, with the text around each hit — only
  GETs. (2) CHANGE starts only from the outlined orange button "เปลี่ยนคำนี้…"
  beside the count (never red; no replace box before it is pressed). A bar
  "เปลี่ยน “เวอร์” เป็น [ … ]" opens; every row gets a checkbox (ticked unless the
  admin unticks it — a row with nothing to change is disabled and says
  "ไม่มีจุดต้องเปลี่ยน") and a LIVE PREVIEW inside its own text (old word struck
  through in red, new word in green, first 2 places + "…และอีก n จุด"); "เปลี่ยน N
  ราย" asks one line ("เปลี่ยน “x” เป็น “y” ใน N ราย (M จุด)") in `ConfirmDialog`
  and POSTs the ticked rows. Afterwards a strip ("✓ เปลี่ยนแล้ว N ราย [เลิกทำ]",
  `NoteChangeStrip.tsx`) names every refused customer with its reason; the list
  is searched again and the page re-reads its customer list (`onNotesChanged` →
  `fetchData`, or the customer window would open — and its form would save — the
  OLD note). The new word may not be EMPTY (deleting a word is done by hand in
  the customer window, one customer at a time) nor equal to the term
  (`validateReplacement(replacement, term, {matchCase, useRegex})`, one function
  for the screen and the route; the route also refuses a word the sanitiser
  empties, e.g. `<b></b>`).
- **The preview and the write are ONE computation.** `planReplace(note, matcher,
  replacement)` in `noteSearch.ts` returns `{ next, changed, skipped,
  occurrences }`; the browser (through `previewNoteChange` in
  `app/lib/noteChange.ts`, which never throws — a spent time budget becomes a
  Thai message in the bar and the button is disabled) and `replaceInNotes` both
  call it, `applyReplace` is now `planReplace(...).next`. **Skip rule:** Thai has
  no spaces, so "เวอร์" matches INSIDE "เวอร์เนีย", and a blind replace would
  write "เวอร์เนียเนีย". An occurrence is skipped when it is already part of the
  new word: for every position k where the TERM occurs inside the REPLACEMENT,
  the note holds the whole replacement starting at `start - k` (letter case
  folded per UTF-16 unit only when the matcher folds it). A customer whose every
  occurrence is skipped is `unchanged` (no UPDATE, no revision); the row says
  "(ข้าม n จุดที่เป็น “…” อยู่แล้ว)".
- **Undo — `undoNoteReplace` in the store, `POST /api/customers/note-replace/undo`.**
  Each `replaced` result of a change carries `revisionId` (the snapshot written
  just before the UPDATE — `saveRevision` now RETURNS its id) and `note` (the
  note as written). The strip sends `{ items: [{ customerId, revisionId,
  expectedNote }] }` (cap 100, a refusal never a trim). One `withTransaction`,
  one grouped `FOR UPDATE` read of the customers, one grouped read of the
  snapshots (`getRevisions`, one query); per customer: not found → refused; the
  current note is not `expectedNote` (someone edited it after the change) →
  `stale`, NAMED in the strip and NOT overwritten; the snapshot must be that
  customer's own `customer` snapshot holding a `note` key, and differ from the
  current note, else `bad_revision`; then a snapshot of the current row (the
  undo is itself undoable) and `UPDATE … SET note=?, noteUpdatedAt=? WHERE id=?
  AND note=?`. The old note is written back verbatim (it is the very string that
  was in the column; sanitising it would alter what undo means). Answer
  `{ restoredCount, refusedCount, results[] }`, a 400 with the same shape when
  every customer was refused. The strip stays until ✕ or another change, so the
  undo is available while the admin looks at the list; a snapshot trimmed away by
  `REVISION_KEEP` (§9a) shows as `bad_revision` with a pointer to the customer's
  history.
- **The results follow a note edited from them.** The page holds a counter
  (`noteSearchVersion`) and passes it to the panel as `refreshKey`; it is
  bumped when the customer window saves a note, when the customer form saves,
  and when a customer is deleted. The panel's debounce effect lists `refreshKey`
  (and its own `searchTick`, bumped after a change or an undo) as a dependency,
  so a bump searches the box's term again: the snippet updates, or the row drops
  off once the word is gone. An empty box sends nothing, a search still in
  flight is aborted (it describes the pre-save note), and nothing in the panel
  changes `refreshKey`, so there is no loop. It works in change mode too: the
  preview is recomputed from the fresh rows, the typed word and the unticked
  rows stay, and a search with another term — or no rows — closes the change
  (`ChangeDraft.forTerm`).
- **The server write path.** `POST /api/customers/note-replace`
  (`replaceInNotes` in the store, `planReplace` / `validateReplacement` in
  `noteSearch.ts`) is what "เปลี่ยน N ราย" calls; the notes below about writing,
  `expectedNote` and the refusal codes describe it. A 400 whose body is a report
  (every customer refused) is rendered as a report, not as a bare error.
  Revisions written by a change are listed and restored like any other customer
  snapshot (§9a).
- **What the replace and undo paths may write: exactly `customers.note` (with
  its `noteUpdatedAt` stamp, §5b), plus a `revisions` row.** Nothing there ever
  touches `companyId`, `name`, `department`, `phone` or `email` —
  `__tests__/lib/customerNoteSearchStore.test.ts` asserts that from the SQL
  actually issued, not from a comment, precisely because a bulk path is the one
  place a scope-creeping write is most dangerous.
- **The matcher is a value, not a raw term.** The only way to get a
  `NoteMatcher` is `buildMatcher()` in `noteSearch.ts`, which refuses an empty
  term, a broken pattern, and — the one that actually matters — any pattern
  that can match the empty string (a term-less "match" would replace between
  every character). Refusal codes for search are
  `NOTE_SEARCH_REFUSAL_CODES`; the store takes a `NoteMatcher`, never a string,
  so there is no code path from a dangerous pattern to an `UPDATE`.
- **Snippets are rendered as plain text — no `dangerouslySetInnerHTML`
  anywhere in this feature.** A customer note is a years-long hand-typed call
  log and may contain `<`, `>`, or anything else that reads as a tag.
- **Optimistic concurrency, not a lock.** Each search row's `note` doubles as
  the value shown and the concurrency token: the client echoes it back as
  `expectedNote` on replace, and the store refuses (`"stale"` in
  `NOTE_REPLACE_REFUSAL_CODES`) if the stored value has moved on since the
  search ran — no `SELECT ... FOR UPDATE` held across a request. Other refusal
  codes: `not_found` (customer deleted since the search), `too_long` (result
  would pass `CUSTOMER_NOTE_MAX_LENGTH`, 20,000 — refused, never cut), and
  `unsafe_match` (should be unreachable, since `buildMatcher` already refuses
  these — it exists to fail loudly rather than write something odd).
- No schema change — `customers.note` already existed; nothing here bumped
  `SCHEMA_VERSION`.

### 5b. Customer list order — "บันทึกล่าสุด"
`customers.noteUpdatedAt` (VARCHAR ISO-8601 UTC, schema v42) is when the
**note** last changed — not when the row was last saved. `/customers` shows it
as "บันทึกล่าสุด" (`displayDateTimeParts`, Bangkok time, e.g.
`05 ก.ย. 2026 20:25`) and sorts by it, newest first, empty notes last
(`app/lib/customerOrder.ts`). A row whose note changed in the last 12 hours
(`isNoteRecentlyUpdated`, `NOTE_RECENT_WINDOW_MS`) gets a pastel green
background (`bg-green-100`); the page's `now` ticks once a minute so the
highlight expires without a reload. (The column was called "อัปเดตล่าสุด",
which read as "the row was last saved" — a phone fix moves nobody.)

- **The date column is laid out in parts so rows line up:** zero-padded day,
  `tabular-nums` on the cell (Inter has tabular figures), and the month in a
  fixed-width `inline-block` because month names differ in width (`Jul` vs
  `Sep`). A plain string put "5 Sep" and "13 Sep" rows visibly out of line.

- **Every writer of `customers.note` stamps it in the same statement:**
  `POST /api/customers` (note given → creation time, else NULL),
  `PUT /api/customers/[id]` (only when the sanitized note differs from the
  stored one — the same condition as its revision snapshot; returns the stored
  `noteUpdatedAt` so `CustomerDetailsModal` can patch the list in place),
  note-replace and its undo (§5a — "เปลี่ยนคำนี้…" / "เลิกทำ" on /customers),
  and the customer restore (§9a). Emptying a note sets it
  NULL. A new writer of `note` must stamp it too, or that customer silently
  stops moving up the list.
- **Pickers load `GET /api/customers?fields=list` — every column but `note`.**
  The call log is the bulk of the full list and none of the pickers read it
  (task links, equipment/sales forms, quotation, service job, dashboard,
  EquipmentTab). ⚠️ Never write a row from that list back through
  `PUT /api/customers/[id]` — the route treats a missing `note` as empty and
  would erase the log. Only `/customers` (full list) and
  `CustomerDetailsModal` (full row) write customers.
- **The `/customers` table is paged, 50 rows** (`CUSTOMERS_PER_PAGE`). Only
  the rendered rows are sliced — sort order, the count, Excel export and deep
  links use the full `filteredCustomers`; searching resets to page 1, and the
  page is clamped by derivation (no setState-in-effect). The companies tab is
  paged the same way (`COMPANIES_PER_PAGE`), and so is the equipment tab (10),
  whose page is clamped too — a refetch after a save no longer sends it to
  page 1. A page change from the pager scrolls the list's top back into view
  when it is above the screen (the pager sits under 50 rows). Skeleton rows
  show only until a list FIRST arrives: a reload after a save keeps the rows,
  the pager, the legend and the count on screen.
- **Searching and sorting the lists is [`app/customers/listHelpers.ts`](./app/customers/listHelpers.ts)**
  (pure, tested). One box per tab. A query matches when the whole phrase is in
  one field, or every word of it is somewhere among the fields — customers:
  name, company, department, e-mail; companies: name, ตำบล, อำเภอ, จังหวัด,
  รหัสไปรษณีย์ (the three boxes this tab had, in one); salespeople: name,
  e-mail. A one-letter word or a number must START a word there ("บริษัท ก" is
  not every row holding a ก, "ลูกค้า 00" is not ลูกค้า 100); longer words may
  sit inside one (Thai runs words together: "คุณสมชาย"). A phone matches by
  digits — only for a query that looks like a phone number ("ร้าน 2024" is a
  name), from three digits, each number of a "02-…, 081-…" field on its own;
  "+66" reads as "0" on both sides. A clicked header sorts by name / company
  (blank values last either way, ties keep the note order); "บันทึกล่าสุด" is
  the default note order and flips to oldest-first. Companies also sort by
  their customer count (`countCustomersByCompany`, most first), and by จังหวัด
  or by อำเภอ — two columns since 2026-11-24 (`companyProvince` shows the
  official name, so กทม. sits with กรุงเทพมหานคร; each sort breaks ties on the
  other).
  `thCompare` ([`lib/thCompare.ts`](./app/lib/thCompare.ts), shared with
  /product-specs) uses one `Intl.Collator` — `localeCompare` with a locale
  builds a new one per call, ~80,000 calls for one sort of 6,000 customers.
- **The open tab is in the URL** (`?tab=companies|salespeople|equipment`,
  none for ลูกค้า), written with `history.replaceState` by `searchWithTab`, so
  a refresh keeps it. A tab change also drops a deep link's one-shot
  parameters (`customerId`, `edit_eq`, …), or a refresh would reopen them.
- **Sorted on the client, on `/customers` only.** `GET /api/customers` keeps
  `ORDER BY createdAt DESC` because the same list feeds dropdowns in
  `EquipmentEditModal`, `SalesRecordEditModal`, `EquipmentTab`,
  `TaskLinkChips` and `QuotationPickerSection`. The page sorts inside a
  `useMemo` with `sortCustomersByNoteActivity` (parses each timestamp once) —
  a plain `.sort(comparator)` over ~6,000 rows cost ~40–70 ms per render.
- **Backfill (db.ts bootstrap):** rows with a note and no stamp take the newest
  `revisions.createdAt` whose snapshot note DIFFERS from the current note (old
  phone-only saves wrote snapshots too, so "newest snapshot" alone would be
  wrong), else `createdAt`. A failure is logged
  (`noteUpdatedAt backfill FAILED`) and does not abort bootstrap; the page
  falls back to `createdAt` for a NULL stamp.

### 5c. `/customers` — forms, deleting and loading
The page ([`app/customers/page.tsx`](./app/customers/page.tsx)) holds the three
lists and which window is open; the windows live beside it.

- **Forms** — [`EntityForms.tsx`](./app/customers/EntityForms.tsx)
  (`CompanyForm`, `CustomerForm`, `SalespersonForm`) in the shell
  [`FormModal.tsx`](./app/customers/FormModal.tsx). Each keeps its own draft
  ([`formHelpers.ts`](./app/customers/formHelpers.ts): every field as text,
  `isDraftDirty`) and saves itself: a ref + the disabled button stop a second
  submit (a double click used to create the customer twice), the route's own
  `error` is shown ([`lib/apiErrorMessage.ts`](./app/lib/apiErrorMessage.ts),
  a 401 always reads as "เซสชันหมดอายุ"), and the page only closes the form,
  toasts and reloads. Closing with typing in it — backdrop, ✕, ยกเลิก — asks
  first, and a refresh gets `beforeunload`; while saving it cannot close.
  `CustomerForm` sends every field, **the note included**: `PUT` reads a
  missing note as an empty one (§5b).
- **A customer's LINE ID and other contact** (schema v72, `customers.lineId` /
  `otherContact`, plain optional text). `PUT` **keeps** a column whose key is
  absent from the body (a tab opened before the deploy, a caller with an older
  row) and writes it when the key is there, `""` or `null` included. An e-mail
  box holding words ("ส่งข้อมูลทางไลน์") is still refused — the quotation
  prints `customer.email` — and offers "ย้ายไปข้อมูลติดต่ออื่น"
  (`moveEmailToOther`: appended to what is there, never cut) or "แก้อีเมล".
  They show in the detail window (rows after อีเมล, the LINE ID copyable), under
  the name in the customers table (one shortened line each, no new column), on
  the phone cards (two lines at most), in the search box's matching and in the
  Excel export (two columns after อีเมล) — each only when there is one. The
  `?fields=list` rows (quotation, task links) do not carry them.
- **What is wrong is said in Thai, under the field** — the forms are
  `noValidate` (the browser's "Please fill out this field." bubble is gone);
  `companyErrors` / `customerErrors` / `salespersonErrors` in
  [`formHelpers.ts`](./app/customers/formHelpers.ts) decide (missing name, no
  company — or one no longer on the list, a malformed e-mail, a note over its
  ceiling: 20,000 for customers and companies, 5,000 for salespeople), and only
  after a save is tried; the cursor goes to the first field that is wrong. A
  refused save stays in the form as an alert at its top, scrolled into view.
  Notes grow with their text and count characters as you type — except the
  customer's and the company's, which show no counter until 90% full (below).
- **The customer note has no working limit** (the owner: a call log grows for
  years). `CUSTOMER_NOTE_MAX_LENGTH` = 20,000 in
  [`noteSearch.ts`](./app/lib/noteSearch.ts) is a hidden safety ceiling:
  `customers.note` is TEXT (65,535 bytes ≈ 21,800 Thai characters), an Excel
  cell holds 32,767, and the note search skips anything over
  `NOTE_SEARCH_MAX_INPUT_LENGTH` (20,000, never below the ceiling). `POST` and
  `PUT /api/customers` REFUSE a longer note with a 400 that says so
  (`customerNoteTooLong`) before anything is written — it is never cut. Both
  screens show the counter only from 18,000.
  The **company note** is the same: `COMPANY_NOTE_MAX_LENGTH` = 20,000 (also
  TEXT), `POST /api/companies` and `PUT /api/companies/[id]` refuse a longer
  one (`readCompanyInput`), and the form counts from 18,000.
- **Keyboard** (`FormModal`): the cursor is put in the first field on open
  (by the shell, not `autoFocus` — React's dev-mode double effect undid that);
  Enter in a one-line field saves, Ctrl / ⌘ + Enter from a note, Esc closes
  (asking when dirty; Esc again goes back to the form); the focus returns to
  what opened the form. The title has the record's name under it.
- **Likely duplicates are pointed out, never refused** — a company or
  salesperson with the same name, a customer with the same name in the same
  company or the same phone number (`sameNameAs`, `duplicateCustomers`;
  case, spaces and punctuation ignored, phones compared as dialable numbers).
- **"+ เพิ่มบริษัทใหม่" inside the customer form** opens the company form on
  top of it (pre-filled with what was typed in the company list's search);
  saved, the company is put on the page's list at once (`onCompanyCreated`)
  and picked for the customer. The customer form keeps what was typed.
- **Provinces are picked from the 77** ([`lib/thaiProvinces.ts`](./app/lib/thaiProvinces.ts),
  `SearchableDropdown`). Stored values are never rewritten in bulk: a known
  province typed another way ("กทม.", "จ.ชลบุรี") opens in the form under its
  official name (and is saved so the next time the company is saved), is shown
  and sorted under it in the list, and is found by any of its names
  (`provinceSearchText`). A stored value that is none of the 77 stays as typed
  and is offered in the list as "(ที่พิมพ์ไว้เดิม)". An address abroad (no Thai
  in its province) is written without ตำบล / อำเภอ / จังหวัด.
- **`SearchableDropdown`** now closes on Esc, marks its open list
  `data-dropdown-panel` (so a window leaves that Esc to the list), and takes
  `id` / `describedBy` for a label and an error message.
- **Phone fields are free text** (`maxLength` 255): "02-123-4567 ต่อ 105",
  two numbers, "+66 …". They used to strip every non-digit as it was typed,
  running an extension into the number. Search still compares digits
  (`listHelpers.matchesCustomerSearch`).
- **Deleting** — [`DeleteDialog.tsx`](./app/customers/DeleteDialog.tsx) first
  asks `GET /api/{customers,companies,salespeople}/[id]/links` (admin only;
  [`lib/deleteBlockers.ts`](./app/lib/deleteBlockers.ts), one `COUNT` query
  each, run with `Promise.all` beside a second one that counts the record's
  accounting documents per type) what still points at the record, and lists it
  ("เครื่องมือ 2 เครื่อง", "ใบ Job 1 ใบ" — [`linkHelpers.ts`](./app/customers/linkHelpers.ts))
  with only ตกลง, instead of a bare "เกิดข้อผิดพลาดในการลบ" after pressing ลบ.
  **Calls hold a customer whatever their status** (the delete would cascade the
  call history away), while `/crm/alerts` lists only pending calls that are not
  snoozed. So the links answer adds the flat counts `callsCompleted` and
  `callsCancelled` beside `callSchedules` (customers only; same first query),
  the line reads "นัดโทรติดตาม 3 นัด (ยังไม่ได้โทร 1, เสร็จแล้ว 2)" (only the word
  when all are alike; no status at all when the counts are missing or cannot be
  right), a customer held only by calls gets "ต้องลบนัดโทรเหล่านี้ก่อน …
  (ประวัติการโทรจะหายไปด้วย)" instead of the usual hint, and beside ตกลง is
  "เปิดดูนัดโทร" (`onOpenCalls`), which closes the dialog and opens the
  customer's window.
  **A customer who is listed on a ใบ Job as an *additional* contact cannot be
  deleted either** (v71, 2026-12-20): the sheet reads their name and phone live, so
  deleting them would take a person off a paper the customer has signed. The
  customer DELETE route checks `service_job_contacts.customerId` right after
  `service_jobs` (400 "ลบลูกค้ารายนี้ไม่ได้ เพราะยังเป็นผู้ติดต่อเพิ่มเติมในใบ Job อยู่"),
  the links answer adds the flat count `serviceJobContacts` (customers only), and
  `linkLines` lists it as "ใบ Job (ผู้ติดต่อเพิ่มเติม) N ใบ" after "ใบ Job".
  **A company, customer or salesperson that still has an accounting document
  cannot be deleted (the owner), whatever the document's status — drafts and
  void ones count.** `acc_documents.companyId` / `customerId` / `salespersonId`
  (not `signerId`: the document keeps its own copy of the signer's name and
  picture) is checked by each DELETE route, 400 in Thai; the links answer adds
  flat counts `invoices` (INV), `salesOrders` (SO, "PO ลูกค้า"), `billingNotes`
  (BN), `receipts` (RE), `creditNotes` (CN), `debitNotes` (DN) and
  `otherAccountingDocs` (any other docType, so a type added later still blocks),
  and `linkLines` lists them after the record's own lines. `blockedHints(kind,
  counts)` is what the dialog shows under the list, one paragraph per hint: the
  usual `BLOCKED_HINT` when any of the record's own records is there (or no
  list at all — the server's own refusal), and, when accounting documents are
  there, "ใบร่างแก้ไขหรือลบได้ที่หน้าบัญชี ส่วนเอกสารที่ออกแล้วต้องเก็บไว้ จึงควรเก็บ…ไว้" (held only
  by accounting documents: only that one). The DELETE routes stay the
  authority; a refusal the check did not foresee (400) is shown in the server's
  words, with the usual hint, and a failed check (or one slower than 8 s) just
  asks as before. `deleteBlockers.test.ts` reads the DELETE routes' SQL and
  fails if the counts stop checking the same tables.
  `DELETE /api/salespeople/[id]` answers 404 "ไม่พบพนักงานขายคนนี้" (not a logged
  500) for a salesperson already gone.
  A salesperson who is เซลล์ผู้ดูแล of companies is NOT refused: the question
  names those companies (`caretakerNotice`, from the page's own list — five by
  name, the rest counted) and the delete leaves them with nobody.
- **เซลล์ผู้ดูแล (schema v57, the owner 2026-11-24)** — `companies.salespersonId`:
  the salesperson who looks after a company. Optional, one per company, no FK
  (like `sales_records`). Picked in the company form (`SearchableDropdown`,
  "— ไม่ระบุ —" first; a saved id not on the loaded list is kept, so opening the
  form is not an edit); a column on the companies tab (sortable, nobody last),
  a line in the company window, and the search box finds a company by that
  name. The API writes it only when sent (`readCompanyInput` → `undefined` =
  leave alone, `""` / null = nobody) and refuses an id not in `salespeople`
  (`assertSalespersonExists`, 400). `salesStore.deleteSalesperson` sets it back
  to NULL in the same transaction as the delete. Not used to fill in a new
  invoice's salesperson — the owner said not to (2026-11-24). Any query that
  joins `companies` must now prefix `salespersonId` (`sr.`, `d.`) — the bare
  name is ambiguous there. The customers tab shows each customer's too — their
  COMPANY's, derived on the page (`caretakersByCompany` → `customerSalespersonName`,
  by company id), never stored on the customer: a column after บริษัท
  (sortable: name, then company; nobody last), the search box, and the Excel
  export. Their จังหวัด the same way (the owner, 2026-11-26):
  `provincesByCompany` keeps each company's province AS STORED and
  `customerProvince` shows its official name (`provinceName` — "กทม." is
  กรุงเทพมหานคร); a column right after บริษัท (sortable by that name, then
  company; none last), the search box under any of its names
  (`provinceSearchText` — "กทม" finds กรุงเทพมหานคร), and the Excel export.
- **A salesperson's signature picture and the default approver (schema v65, the
  owner 2026-12-13 — step Q5.1 of the quotation paper; the quotation prints it
  since step 5.2, §8 step K)** —
  - `salespeople.signatureUrl` (VARCHAR(1000), NULL = none): ONE Cloudinary
    picture of the person's signature. The form's section
    ([`SignatureField.tsx`](./app/customers/SignatureField.tsx), after อีเมล)
    uploads through `uploadFormData()` with `purpose = "signature"` (§7), so it
    lands in `samples/mycom/signatures`, and only an image is taken. The form
    waits while a picture is on its way (`saving={saving || uploading}`).
    **ลบรูป only empties the field** — it never deletes from Cloudinary: the
    file is still referenced until the form is SAVED, and a cancelled edit would
    otherwise point at a file that is gone (the 2026-07-25 loss, §7); the orphan
    scan lists it after 7 days and the owner deletes it with the emailed code
    (deletes work on the live site only; a saved quotation keeps its own
    copy of the address, §8 step K). `salespersonInputError` and the store refuse a
    value that is not a signature picture of ours: `isSignatureUrl` checks the
    SHAPE (Cloudinary's host with any cloud name, the signatures folder, an image
    extension — the browser cannot know our cloud), and the server (`salesStore`)
    also checks that it is OUR cloud (`CLOUDINARY_CLOUD_NAME`, read when asked;
    nothing is accepted when it is not set, like the quotation save). A pasted
    link to anything else is a 400. The picture is
    not text: it is not run through `sanitizePlainText` and not in
    `PLAIN_TEXT_COLUMNS`. `PUT` writes it only when sent (`undefined` = leave
    alone, `""` / null = none), like `companies.salespersonId`.
  - **The default approver** — ONE salesperson, kept in `settings`
    (`quotation_default_approver`, `DEFAULT_APPROVER_SETTING` in
    [`salesStore.ts`](./app/lib/salesStore.ts)), no FK like the other
    salesperson links. `getDefaultApproverId` answers null when nothing is set
    OR the id names nobody any more; `setDefaultApproverId(null)` clears it.
    `GET`/`PUT /api/salespeople/default-approver` (admin; a static segment
    beside `[id]`) — `{ salespersonId: string | null }`; an id that does not
    exist is a 400, a request without the field is a 400 too (a slip must not
    drop the default). `deleteSalesperson` empties the setting in the same
    transaction when it names the deleted person.
    [`DefaultApproverPicker.tsx`](./app/customers/DefaultApproverPicker.tsx)
    (a `SearchableDropdown`, ไม่ตั้ง first) sits above the salespeople list; the
    list and the window show an orange "ผู้อนุมัติค่าเริ่มต้น" pill and a green
    "มีรูปลายเซ็น" one, and the window shows the picture. A default without a
    picture is allowed — the paper leaves a line to sign by hand. The dropdown
    shows a value and works only when BOTH the picker's own load and the page's
    salespeople list (`listStatus.salespeople`) are `ok` — a deep link opens
    the tab before the list has loaded, and the default must not look "unknown"
    meanwhile; "(ไม่พบในรายชื่อพนักงานขาย)" is added only for a LOADED list that
    lacks the id.
- **Loading** — each list has its own status (`loading | ok | error`). A list
  that has never loaded shows "โหลดรายชื่อ…ไม่สำเร็จ" + ลองใหม่ in its table —
  not "ยังไม่มีข้อมูล…", no "0" on its tab or heading, Export off; a reload
  that fails keeps the rows and toasts. Only the latest load is applied
  (`loadSeqRef`); a 401 goes to /loginlol.
- **The customer window** (`CustomerDetailsModal`, shared with /crm/alerts and
  /crm/tasks) asks before a backdrop click, ✕, Esc or ยกเลิก drops an edit of
  the call log, and saves it once however often บันทึก is pressed. The note
  editor opens with the cursor at the END (the log is written downwards),
  shows no counter until 18,000 (amber; over the 20,000 ceiling it is red,
  บันทึก is off and it says by how many), and saves on Ctrl / ⌘ + Enter.
  Department / phone / e-mail are one label:value table, phone and e-mail
  copyable; the avatar is an icon (every "คุณ…" read "ค"). Two optional props
  hosts may pass: `onEdit` ("แก้ไขข้อมูล" → the host's form) and
  `onOpenCompany` (the company name becomes a button) — /customers passes
  both, the CRM pages neither. The call schedule sits ABOVE the call log
  (the log is shown whole and can be very long). It lists every pending
  appointment, earliest first, then finished / cancelled ones, newest first,
  only up to 3 rows in all
  ([`callScheduleList.ts`](./app/lib/callScheduleList.ts)); the rest are
  behind "ดูนัดที่ผ่านมาอีก N นัด", folded again for another customer.
  Beside its heading: "ยังไม่ได้โทร N" and, in red, "เกินกำหนด N"
  (`isOverdueCall`, the row badge's rule), zeros left out. Until the first
  answer for a customer it says "กำลังโหลดนัดหมาย…"; switching customer drops
  the previous rows and opened histories at once and ignores late answers.
  Below `sm` a row stacks, with buttons at least 40 px high. จบงาน takes
  วันที่ดำเนินการ with the shared `DatePicker`. "+ เพิ่มบันทึกวันนี้" opens the
  note editor with "• โทร (D/M/YY) " (Bangkok's today,
  [`callLogLine.ts`](./app/lib/callLogLine.ts)) on a new line at the end; left
  untyped it is not an edit — no discard question, and บันทึก only closes.
- **The company and salesperson windows** —
  [`ViewWindows.tsx`](./app/customers/ViewWindows.tsx) in the shell
  [`ViewModal.tsx`](./app/customers/ViewModal.tsx), which carries แก้ไข beside
  ✕. A company's address is written by
  [`companyAddress.ts`](./app/customers/companyAddress.ts): "แขวง … เขต …" in
  Bangkok, "ตำบล … อำเภอ … จังหวัด …" elsewhere, no word doubled when the admin
  typed it ("ต.บางพลี"), no empty lines — and "ไม่มีข้อมูลที่อยู่" only when
  every part is empty (it used to show beside a lone district).
  "คัดลอกที่อยู่" copies it as one line.
- **Every window here is a dialog** (`role`, `aria-modal`): Esc closes the
  one on top and only that one (`useModalEscape`, §11) — the task form or a
  call-schedule form over the customer window takes its own Esc — and the
  focus goes into a window when it opens and back to the row it came from
  when it closes. `CustomerCallScheduleSection`'s four sub-windows and
  `TaskCreatedNotice` are marked the same way so this holds for them.
- **Call schedules that fail to load** say "โหลดนัดหมายโทรติดตามไม่สำเร็จ" with
  ลองใหม่ — not "ยังไม่มีนัดหมายโทรติดตาม".
- **The อุปกรณ์ที่ขาย tab** ([`EquipmentTab.tsx`](./app/customers/EquipmentTab.tsx),
  logic in [`equipmentHelpers.ts`](./app/customers/equipmentHelpers.ts)).
  A warranty's END DATE is its last valid day: on it the row says "หมดวันนี้"
  and "อยู่ในประกัน" (it used to say "หมดแล้ว" beside "Active"); expired is
  past the end date or marked `Expired`; no end date is "ไม่ระบุวันหมด", not
  a claimed "Active". Status, filter labels ("ประกัน: …") and the export's
  สถานะ column are Thai; end dates read in Thai with the Christian year
  (`formatDisplayDate`, "The looks" below and "Dates" in the shared-code notes
  — one helper for every date a person reads). Headers sort (customer, product, S/N, end date —
  blanks last). The list keeps its rows through a reload, only the latest
  load is applied, a list that never loaded says so with ลองใหม่, the pager
  takes the view back to the tab's top, and the delete dialog is `z-100`.
- **Phones are shown dashed** — `formatThaiPhone` ([`lib/phone.ts`](./app/lib/phone.ts)):
  a bare Thai number ("0812345678") reads "081-234-5678"; anything typed with
  its own formatting stays as typed. Display only, and what CopyText copies.
- **The note search (§5a — search first, then a guided word change with
  undo) is folded** behind "ค้นหาในบันทึก" beside the list's search box; open,
  it sat above the list as a second, bigger search box. It searches again when
  a note, a customer form or a delete changes what its results describe, and
  after it changes notes itself it tells the page (`onNotesChanged`) to re-read
  the customer list.
- **Every window on the page is `z-100`** — over the admin bell
  (`GlobalAdminBell`, `z-90`), which used to float on top of them and lead off
  the page when clicked. The page has `pb-32` so the bell does not cover the
  pager either.
- **The tables fit the screen** (2026-12-22; measured in a browser: the customers
  table was 1,311 px wide in a 1,166 px box, so จัดการ sat past the right edge).
  The customers table has seven columns, not eight: **แผนก is gone** — the
  department is a small gray line (`text-sm text-gray-500`) under the company's
  name in the บริษัท cell, only when there is one (no "-" line). The companies
  table lost **หมายเหตุ** the same way: the note is one gray line under the
  company's name (`truncate max-w-[18rem]`, the whole note in `title`), only when
  there is one. The name and company cells are `whitespace-normal` with a
  `min-w` (`9rem` / `10rem`) so long names wrap instead of widening the table,
  which stays `whitespace-nowrap` for every other cell; `TH` / `TD` are `px-3`
  (the equipment tab keeps its own `px-4`). In บันทึกล่าสุด the time is a small
  gray second line under the date (`NoteUpdatedAt`), for the same reason — date
  and time on one line left the table 24 px too wide at 1,024 px. The skeleton,
  load-failed and empty
  rows span 7. The search (the customers' one still finds the department),
  the sorts, the Excel export (it still has แผนก and บันทึกลูกค้า), opening a
  row, and the green "recently noted" row are unchanged. On a phone: the
  equipment tab's scroll box is `relative` — the จัดการ header holds an `sr-only`
  span, which is `position: absolute`, and with no positioned ancestor inside
  the box its containing block was OUTSIDE it, so it sat where that column is
  in the unscrolled table and widened a 390 px page to 772 px; and each tab's
  header buttons sit in `flex flex-wrap items-center gap-2 sm:gap-3` with
  `whitespace-nowrap` buttons (`PRIMARY_BUTTON` / `SECONDARY_BUTTON`), so they
  go onto a second row rather than breaking their words onto three lines.
  [`customersTablesFit.test.tsx`](./__tests__/pages/customersTablesFit.test.tsx)
  pins the markup (the pixel widths themselves are only measured in a browser).
- **The looks** (2026-12-22, the step after "the tables fit";
  [`customersLooks.test.tsx`](./__tests__/pages/customersLooks.test.tsx)).
  *Buttons:* a filled orange button is `--brand-orange` with NAVY words
  (`bg-[var(--brand-orange)] text-[var(--brand-navy)] font-semibold`, hover
  `--brand-orange-hover`) — white on that orange was too faint; `PRIMARY_BUTTON`,
  the equipment tab's เพิ่มอุปกรณ์ / "+ เพิ่มอุปกรณ์ตัวแรก" / ลองใหม่ and the forms'
  บันทึกข้อมูล (`FormModal`) all use it, and the open tab's words are
  `--brand-orange-text`. Red (delete) and white buttons are as they were; a test
  scans `app/customers/*.tsx` so no orange-filled button gets white words back.
  *Thai dates:* (first built here as `formatThaiDate` / `thaiDateTimeParts` with
  the Buddhist year; since 2026-12-23 they are gone and `formatDisplayDate` /
  `displayDateTimeParts` write the same Thai month with the CHRISTIAN year —
  "2026-12-22" → "22 ธ.ค. 2026"; day without a leading zero, the parts' day
  zero-padded) in [`lib/dateFormat.ts`](./app/lib/dateFormat.ts) —
  `NoteUpdatedAt` (its month box is `w-[2em]` = 32 px at 16 px: measured in the
  cell's font, the widest Thai short month, "เม.ย.", is about 1.92 em and the
  others 1.56 to 1.71 em, so every month fits and the years line up — a wider
  box, 2.8 em, left 14 to 20 px of empty space before the year) and the
  equipment tab's หมดประกัน cell.
  (History: until 2026-12-23 `formatDisplayDate` / `displayDateTimeParts` still
  wrote English months for the 59 files that use them — Excel files, e-mails,
  error messages, a printed paper, and the windows `CustomerDetailsModal`,
  `EquipmentDetailsModal`, `CustomerCallScheduleSection` shared with the /crm
  pages. The owner then decided on ONE date shape for the whole site, so all of
  those now read "7 ธ.ค. 2026" too; the stored values did not change.)
  *"Expired" is said once:* under the หมดประกัน date the small line is left out
  when the warranty has ended (the สถานะ badge says "หมดประกัน"); "หมดวันนี้" and
  "เหลือ N วัน" stay. `warrantyLeftText` itself is unchanged — the cell decides.
  *A count on the อุปกรณ์ที่ขาย tab:* its list is loaded only by `EquipmentTab`,
  when the tab is open, so the page asks `GET /api/admin/equipments?count=1`
  (`{ count }` from `crmStore.countEquipments` — one `SELECT COUNT(*)` on
  `customer_equipments`, the rows the list returns; `&customerId=` counts that
  customer's machines like the list's own filter) once on load, in an effect of
  its own beside `fetchData` — not a `ListKey`, so a failed call (HTTP error, no
  network, an answer that is not `{ count: <whole number> }`) shows no badge and
  no error. `EquipmentTab` takes an optional `onCountChange` and calls it with
  its list's length each time the list changes (load, add, delete — those reload
  it); the page shows that number in place of the fetched one
  (`equipmentCountFromTab ?? equipmentCountFetched`), so a machine added or
  deleted moves the badge at once. *The rest:* the table header rows are
  `text-gray-600` (was 500; `SortableTh`, shared, is untouched) and the page
  header is shorter (`pt-6 sm:pt-10`, `mb-6`, title `text-2xl sm:text-3xl`,
  subtitle `mt-1 text-sm sm:text-base`).
- **Cards on a phone** (2026-12-23;
  [`customersCards.test.tsx`](./__tests__/pages/customersCards.test.tsx)).
  Below **1,024 px** every tab shows cards instead of its table (seven or eight
  columns do not fit a phone); from 1,024 px up the tables are as they were.
  The page and the equipment tab ask [`useMinWidth(1024)`](./app/lib/useMinWidth.ts)
  (`useSyncExternalStore` over `matchMedia`, so a resize swaps the layout with no
  reload) and render ONE of the two, never both with one hidden by CSS: every
  name would be on the page twice, for a screen reader and for the many tests
  that find a row by its text. **Where the width cannot be asked — the server
  render, and jsdom (no `matchMedia`) — it answers `true`: the table**, so the
  server's markup is the first client render's and every test written before
  the cards keeps seeing its table. The pieces:
  [`ListCards.tsx`](./app/customers/ListCards.tsx) (`CardList` — a `<ul>`,
  `grid sm:grid-cols-2 gap-3` — `ListCard`, `CardFooter`, `CallLink`, `MailLink`,
  `CardSortSelect`), [`EntityCards.tsx`](./app/customers/EntityCards.tsx) (customer,
  company, salesperson), the machine cards in `EquipmentTab.tsx`,
  [`ListBoxes.tsx`](./app/customers/ListBoxes.tsx) and
  [`listStyles.ts`](./app/customers/listStyles.ts) (what a Next page file may
  not export). A card is a white `rounded-2xl` `<li>` that opens its record as a
  row does (`tabIndex=0`, the same "ดูข้อมูล …" label, click, Enter / Space, the
  same focus ring); links and buttons in it stop the click from reaching it.
  *Contents:* customer — name, company and department, "จังหวัด · เซลล์ผู้ดูแล"
  (a missing part is left out, never a lone "-"), "บันทึกล่าสุด" in Thai (none
  without a note), green for a note changed in the last 12 hours; company —
  name, note in two lines, "จังหวัด · อำเภอ", "เซลล์ผู้ดูแล: …", "ลูกค้า N คน";
  salesperson — name and pills; machine — product and status badge, S/N,
  customer, origin, warranty type, หมดประกัน with the days-left line, the 🔕
  chip. Bottom row: **โทร**, **อีเมล**, edit, delete (a machine: ใบ Job, edit,
  delete), each at least 40 px.
  *Links:* `callHref(phone)` ([`lib/phone.ts`](./app/lib/phone.ts)) is the `tel:`
  of the FIRST diallable number of the free-text field (`phoneParts`), else
  null; `CallLink` shows it as "โทร 081-234-5678" and leaves the rest of the
  typed field beside it as text ("02-123-4567/8": "/8" stays), and a field with
  no diallable number as plain text. `mailtoHref(email)` is `mailto:` + the
  trimmed address only for ONE plain address (no space, comma, ";", "?", "#"…),
  else null — "a@b.co, c@d.co" must not become a link.
  *`RowActions size="card"`*: 40 px buttons, and **delete is always visible**
  (a phone has no hover, so `opacity-0 group-hover:opacity-100` would hide it for
  good; the delete dialog still asks first). The machine cards' own buttons are
  treated the same. *Sorting:* above the cards only, one "เรียงตาม"
  `SearchableDropdown` sets the SAME sort the headers set
  ([`cardSort.ts`](./app/customers/cardSort.ts)) and goes back to page 1;
  salespeople have none. A company's or machine's "no sort" is the API's order,
  newest added first (`createdAt DESC`), and is named so ("ค่าเริ่มต้น (เพิ่มล่าสุดก่อน)");
  a sort a header set that is not on offer (name ฮ → ก) is added to the options.
  *Loading, failed, empty:* `EmptyBox` / `LoadErrorBox` (the machine tab's
  `EquipmentEmpty` / `EquipmentLoadError`) are the inner box both the table's
  `<tr><td>` and the cards use — same words, same ลองใหม่ / ล้างคำค้น; the
  skeleton is three gray `animate-pulse` cards. The legend says "การ์ดสีเขียว"
  on cards, "แถวสีเขียว" on the table. Pager, search, Excel exports, windows,
  forms and the delete dialog are unchanged. Also: the table's
  `🔕 ปิดเตือนประกัน` chip no longer breaks onto two lines (`whitespace-nowrap`).
- **Filters, machines and companies per salesperson** (2026-12-23;
  [`customersFilters.test.tsx`](./__tests__/pages/customersFilters.test.tsx),
  [`customersFilters.test.ts`](./__tests__/lib/customersFilters.test.ts)).
  *Filters:* the customers tab and the companies tab each have two
  `SearchableDropdown`s in the search row
  ([`ListFilterDropdowns.tsx`](./app/customers/ListFilterDropdowns.tsx), one piece
  for both tabs, each tab with its own state): เซลล์ผู้ดูแล ("เซลล์ผู้ดูแล:
  ทั้งหมด", every salesperson in Thai order — a search box only from 9 of them —
  then "ไม่มีผู้ดูแล") and จังหวัด ("จังหวัด: ทั้งหมด", the provinces the listed
  companies have by official name — "กทม." and "กรุงเทพมหานคร" are one — then
  "ไม่ระบุจังหวัด"; always searchable). A choice is one string: a salesperson's id,
  a province's official name, or `FILTER_ALL` / `FILTER_NONE` (`listHelpers.ts`,
  with `caretakerIdsByCompany`, `provinceOptions`, `customerMatchesFilters`,
  `companyMatchesFilters`, `validFilterValue`). A customer's caretaker and province
  are their COMPANY's, as the table's two columns show them; "ไม่มีผู้ดูแล" also
  covers a company whose salesperson is no longer on the list. A choice that is
  no longer on offer (a salesperson deleted) counts as "all" (`validFilterValue`),
  never a list that shows nothing. Filters AND with the search and with each
  other; a change goes back to page 1; the count reads "(พบ N จาก M)" as soon as
  either is on (`customerSearching` / `companySearching`); the empty message's
  ล้างคำค้น clears the search AND both filters (the search box's own ✕ only the
  search); the Excel export is `filteredCustomers`, so it follows them. A filter
  that is on rings its closed dropdown (`ring-2 ring-orange-300`) — the closed
  button then shows only a name. The search row is `flex flex-wrap gap-3`: the
  search box `md:flex-1 md:min-w-[16rem] md:max-w-xl`, the dropdowns `w-full
  sm:w-52` / `sm:w-48` (they wrap before the page can get wider), and the green
  legend is on a line of its own under the row. The page container keeps `pb-32`
  (above the bell's 88–96 px).
  *Companies per salesperson:* the salespeople tab has a "บริษัทที่ดูแล" column
  after the name (and a line on the card): `companyCountsBySalesperson`, a button
  (`CompanyCountButton`, `aria-label="ดูบริษัทที่ <name> ดูแล"`, "0" included)
  that switches to the companies tab with that person chosen, the search cleared,
  the province reset and page 1 — so the list is as long as the number. "-" and no
  button while the companies have not loaded.
  *Machines:* [`MachineList.tsx`](./app/customers/MachineList.tsx), one section for
  two windows. It fetches its own list when shown — `GET
  /api/admin/equipments?customerId=` (customer window) or `?companyId=`
  (company window; `crmStore.listCompanyEquipments`, `WHERE c.companyId = ?`, the
  same joined SELECT and newest-first order; both ids together, or `count=1` with
  `companyId`, are a Thai 400) — and lists product, S/N, "ประกันถึง" date
  (`formatDisplayDate`), the state badge (`WARRANTY_STATE_LABEL`: green / red / gray)
  and an amber "หมดวันนี้" / "เหลือ N วัน" for an active warranty of 30 days or
  fewer. States: "กำลังโหลด…", "ยังไม่มีเครื่อง", failed with ลองใหม่ (no number in
  the heading then), 401 → `onUnauthorized` (the page sends the admin to the
  login page). The list scrolls (`max-h-56 overflow-y-auto`) rather than being
  cut at five rows. "ดูในแท็บอุปกรณ์ที่ขาย" closes the window, shows the equipment
  tab and fills its search box with the customer's / the company's name:
  `EquipmentTab` takes an optional `initialSearch` (the box's FIRST value) and the
  page mounts it with `key={jump counter}`, so a second jump applies too; leaving
  the tab by hand forgets the name, and pressing the tab already open changes
  nothing.
  *The customer window:* `CustomerDetailsModal` has ONE new optional prop,
  `extraSections` (a slot between the แผนก / เบอร์โทร / อีเมล box and the call schedule).
  Only /customers passes it — a บริษัท box (`CustomerCompanyBox` in
  `ViewWindows.tsx`: address lines, phone, เซลล์ผู้ดูแล; "ไม่มีข้อมูลบริษัท" for no
  company or one not on the list; the name is not repeated, the title holds it)
  and the customer's `MachineList`. `/crm/alerts` and `/crm/tasks` do not pass it
  and show exactly what they did. The company window shows its `MachineList` after
  "ลูกค้าในบริษัทนี้".

### 6. Security headers & CSRF
- [`next.config.ts`](./next.config.ts) sets an **enforced**
  `Content-Security-Policy`, plus `X-Frame-Options: DENY`, `nosniff`,
  `Referrer-Policy`, `Permissions-Policy` and `Strict-Transport-Security`.
- `script-src` allows `'unsafe-eval'` **only under `next dev`** (React needs it
  there; neither React nor Next uses eval in production). The shipped browser
  libraries were run in Chrome under the production policy — pdf.js (both the
  FontFace and the `new Function` glyph-path branch, which it feature-tests and
  falls back from), html2canvas→jsPDF, Quill and xlsx — with output identical
  to the old policy. Before adding a client library that may `eval` /
  `new Function`, check it works without it
  (`__tests__/nextConfigCsp.test.ts` pins the policy).
- `'unsafe-inline'` stays: a nonce-based policy needs per-request rendering
  (Next applies nonces only when rendering dynamically), which would end the
  static caching of `/`, `/about` and `/catalog`.
- `connect-src` allows `https://api.cloudinary.com`: files over 4 MB are
  uploaded from the browser straight to Cloudinary (§7).
- **`images.remotePatterns` is an allowlist for a public endpoint.**
  `/_next/image` resizes any URL the patterns match, for anyone, on Vercel's
  image-optimization quota. It takes only `flagcdn.com/w40/*.png` (the navbar
  flags, a small fixed set) with `search: ""`.
  - **Cloudinary is deliberately NOT a pattern.** Even pinned to our own
    cloud's `/image/upload/`, anyone could mint endless "new" images: Cloudinary
    accepts any transformation in front of a real public id (`w_1/`, `w_2/`, …),
    each a distinct URL and a fresh optimization.
  - Product and content photos are resized by **Cloudinary itself** instead.
    [`SkeletonImage`](./app/components/SkeletonImage.tsx) gives next/image the
    `cloudinaryImageLoader` from
    [`lib/cloudinaryUrl.ts`](./app/lib/cloudinaryUrl.ts)
    (`f_auto,q_auto,c_limit,w_<next/image's own widths>`).
  - A Cloudinary URL that already carries a transformation renders
    `unoptimized`, as it is.
  - If the resized delivery fails, the photo falls back to the original URL.
    That happens on an account with Cloudinary's "strict transformations"
    turned on, which refuses transformations it was not told about.
  - Those transformations and their bandwidth count on Cloudinary's quota,
    not Vercel's.
  - The LINE QR image is the owner's own file, `public/images/line-oa-qr.png`
    (it encodes https://lin.ee/ucMv0v9), served from this site and rendered
    `unoptimized`, so it is not a pattern either. `api.qrserver.com` is not
    used and not in the CSP.
  - A new remote image host means a new pattern, as tight as its URLs allow
    and only if its URLs cannot be varied at will, plus an `img-src` entry.
  `__tests__/nextConfigImages.test.ts` checks the patterns with Next's own
  matcher.
- CSRF is handled by the `withRoute` same-origin guard (§2). Auth is an httpOnly
  cookie, so a same-origin check is the CSRF defense.

### 7. Cloudinary & PDF document lifecycle
All in [`app/lib/cloudinaryHelper.ts`](./app/lib/cloudinaryHelper.ts):
- `uploadImage(buffer)` — upload, returns the secure URL. PDFs are uploaded twice
  in the upload route: once as `image` (for cover previews) and once as `raw`
  (for the actual document).
- `deleteCloudinaryImage(url)` / `deleteCloudinaryImages(urls)` — both end in
  `destroyCloudinaryAsset(publicId, resourceType)`, **the one function in the
  whole app that sends a delete to Cloudinary** (see "Mass-deletion guards"
  below).
- `getPdfCoverUrl(pdfUrl)` — derive a `.jpg` cover from a PDF URL.
- `collectContentImageUrls(content)` — collects **both** a block's singular
  `imageUrl` (`image` / `text-image` blocks) **and** its `imageUrls[]` array
  (`gallery` blocks), de-duplicated. Use this whenever deleting/diffing content
  images so gallery + text-image assets aren't orphaned on Cloudinary.

**Uploads go through `uploadFormData()`** ([`lib/uploadClient.ts`](./app/lib/uploadClient.ts)),
never a bare `fetch("/api/upload")`. Vercel refuses a request body over 4.5 MB
before it reaches a function, so a large catalog PDF could never arrive at the
route whatever its own limit said. Files up to `DIRECT_UPLOAD_THRESHOLD` (4 MB)
still go through `/api/upload`; bigger ones are checked in the browser against
the same limits (`lib/uploadLimits.ts`, shared by all three) and uploaded
straight to Cloudinary with signatures from `POST /api/upload/sign` (login
required; the signature fixes the folder, the allowed formats and — for a PDF's
raw copy — the public id). Same answer shape either way: `{ url }`, or
`{ url, coverUrl }` for a PDF.

**One size limit: Cloudinary's.** `CLOUDINARY_MAX_FILE_BYTES` (10 MB,
[`lib/uploadLimits.ts`](./app/lib/uploadLimits.ts)) is the per-file limit of the
account's Cloudinary plan — image and raw uploads alike, and a PDF is uploaded
twice (an image copy for the cover, a raw copy to download), so a PDF over it is
refused twice (`400 "File size too large…"`). `MAX_PDF_BYTES` and `MAX_IMAGE_BYTES`
both equal it (the PDF's old 25 MB passed our check only to be refused after a long
upload); raise it only if the plan changes. `lib/pdfValidate.ts`'s 50 MB is the
in-browser PDF editor's own limit — nothing is uploaded there, leave it. A file
that is too big is always said with ONE sentence, `fileTooLargeMessage(bytes,
isDocument)` (the file's size to one decimal, the limit, what to do; a PDF also
gets how to shrink it): `/api/upload` uses it, `uploadFormData` uses it for a file
it refuses itself, and `uploadFormData` also uses it (413) when Cloudinary refuses
anyway — its English `File size too large…` text is turned into the same Thai
words; any other Cloudinary error stays `อัปโหลดไป Cloudinary ไม่สำเร็จ: {message}`.
The documents page (`/documents`, "อัปโหลดเอกสาร PDF") judges a file the moment it
is chosen with `pdfFileProblem(file)` (`NOT_A_PDF_MESSAGE`, then the size message):
a red `role="alert"` under the file box, the file is not kept, and the hint under
the box states the limit from the constant — never a typed number.
**A caller of `uploadFormData` shows the answer's `{ error }`**, read with
`errorMessageOf(res, fallback)` ([`lib/apiErrorMessage.ts`](./app/lib/apiErrorMessage.ts);
a 401 reads as the expired session) and a Thai fallback — never a generic English
text. `/documents`, `/create-content`, `/create-product`, `/edit-product/[id]`,
`/showcase/[id]`, `/quotation` and the signature picture all do. Tests:
`uploadLimits`, `uploadClient`, `upload` route, `documentsUpload`,
`createContentUploadFailure`, `productImageUploadFailure`,
`ShowcaseUploadFailure`, `quotationImageUploadFailure`.

**A salesperson's signature picture** (schema v65, §5c) goes to its own
sub-folder, `SIGNATURE_FOLDER` = `samples/mycom/signatures` — a child of
`UPLOAD_FOLDER`, so the orphan scan's prefix listing sees it too.
`uploadFormData` takes a `purpose` field on the FormData and `/api/upload` and
`/api/upload/sign` both read it through `uploadFolderFor` (`lib/uploadLimits.ts`):
none / empty → `UPLOAD_FOLDER`; `"signature"` → `SIGNATURE_FOLDER`; `"logo"` →
`LOGO_FOLDER` (below); any other word → 400 (never quietly the usual folder); `"signature"` with a PDF (`isDocument` /
`kind: "document"`) → 400 — a signature is an image only. It is judged before the
file is read. `isSignatureUrl` is the strict SHAPE check for a stored value (any
cloud name — it is pure and also runs in the browser); `salesStore` adds that the
address is on OUR cloud (`CLOUDINARY_CLOUD_NAME`), so another cloud's address is
refused when a salesperson is saved.
`isCloudinaryImageInUse` and `getAllUsedImageUrls` count `salespeople.signatureUrl`
(a signature must never look unused to the scan or to a delete). **In
`listImageReferences` too** (the missing-image scan) since step 5.2, because a
quotation now PRINTS it: kind `"salesperson"` (`ImageSourceKind`; label
"ลายเซ็นพนักงานขาย" in `IMAGE_KIND_LABEL`; listed between the catalogs and the
quotations in `KIND_ORDER`), title "ลายเซ็น {name}", where "รูปลายเซ็น", href
`/customers?tab=salespeople`. The copies a quotation keeps
(`sellerSignatureUrl` / `approverSignatureUrl` in its `data`, §8 step K) are
found by the same deep walk as every other address in `data` ("รูปในเอกสาร"), and
protected from deletion by the same JSON search; they are never in
`uploadedImages`.

**The quotation logo library** (the owner, 2026-12-16) — the logo a quotation prints
above our company's name; the server side, the settings page and the quotation's own
picker and paper (step E.3) are built. The BUILT-IN PROFINLAB logo (`/images/profinlab-logo-wordmark.png`, id
`"builtin"`) is always in the library, cannot be renamed or deleted and is **never
stored**; uploaded logos go to `LOGO_FOLDER` = `samples/mycom/logos` (a child of
`UPLOAD_FOLDER`, so the orphan scan lists it). `uploadFolderFor("logo")` →
`LOGO_FOLDER`, and `"logo"` with a PDF (`isDocument` / `kind: "document"`) → 400
`โลโก้ต้องเป็นไฟล์รูปเท่านั้น`, judged before the file is read, like a signature.
`isLogoUrl` (`lib/uploadLimits.ts`) is the same strict SHAPE check as
`isSignatureUrl` for the logos folder (a signature address is not a logo and the
other way round); `isOurLogoUrl` (`lib/quotationLogoStore.ts`) adds that the
address is on OUR cloud (`CLOUDINARY_CLOUD_NAME`, read at call time). The library
is ONE row of the key-value `settings` table, `quotation_logos`
(`QUOTATION_LOGOS_SETTING`), JSON `{"logos":[{"id","url","name","createdAt"}],
"defaultId":"builtin"|"<logo id>"}` — up to 20 uploaded logos, a name of at most
100 characters. [`lib/quotationLogo.ts`](./app/lib/quotationLogo.ts) is PURE (the
browser uses it too): `parseLogoLibrary` never throws (empty, not JSON or the
wrong shape reads as "no logos, built-in is the default" and keeps only entries it
can print), `logoChoices` (built-in first), `defaultLogoUrl` (what a NEW quotation
snapshots; `undefined` for the built-in), `quotationLogoSrc` (what the paper
prints: the stored address if it passes `isLogoUrl`, else the built-in).
`quotationLogoStore` changes the row only through one helper: `INSERT IGNORE` an
empty row → `SELECT … FOR UPDATE` → pure change → `UPDATE`, inside `withTransaction`
(which may run the body again, so a new id / time are made BEFORE it and a retry
adds the same logo; the same address is never added twice). Routes (all
`requireAuth`, all answer `{ logos: logoChoices(lib), defaultId }`):
`GET` / `POST { url, name? }` (201, plus `addedId`) on `/api/settings/quotation-logos`,
`PATCH { name?, isDefault?: true }` / `DELETE` on `/api/settings/quotation-logos/[id]`.
**Removing a logo leaves its file on Cloudinary** — a quotation saved with it keeps
printing it; the unused-picture cleanup deletes it later only when nothing uses it.
A quotation keeps its logo as an optional `logoUrl` in `data`, ONLY for an uploaded
logo (none = built-in); `POST /api/quotations` drops a `logoUrl` that is not
`isOurLogoUrl`, like the signature pictures (`withoutForeignPictures`).
`isCloudinaryImageInUse` (check 7, read leniently — every Cloudinary address
anywhere in the value) and `getAllUsedImageUrls` (section 7; an unreadable value
STOPS the scan with `UnreadableImageDataError("settings quotation_logos")`) count the
library, and `listImageReferences` lists each uploaded logo — kind `"quotationLogo"`
(`ImageSourceKind`; label "โลโก้ใบเสนอราคา"; between `"accountingDocument"` and
`"quotation"` in `KIND_ORDER`), title "โลโก้ {name}", where "คลังโลโก้ใบเสนอราคา",
href `/settings/quotation-logo`. Tests: `quotationLogo`, `quotationLogoStore`,
`quotationLogos` (routes), plus `uploadLimits`, `upload`, `uploadSign`, `quotations`,
`imageUsageHelper`, `imageReferences`, `missingImages`.

**The logo settings page** — `/settings/quotation-logo` (`app/settings/quotation-logo/`,
behind the login proxy's `/settings/:path*`; a link card on `/settings` opens it).
`page.tsx` only renders `QuotationLogoSettings.tsx`; the cards and helpers sit beside
it (`LogoCard`, `LogoUploadCard`, `LogoPaperPreview`, `FromQuotationNote`,
`logoClient.ts` = the four routes from the browser, `logoUpload.ts` = the accepted
files, the logo's name and the trip of one file). It lists the library (built-in
first, an orange ring and a "ค่าเริ่มต้น" badge on the default), sets the default,
renames and deletes (each call answers the whole library; the newest answer wins, so
a slow one cannot bring a deleted card back), and has an upload card (a drop zone and
a file button; at 20 uploaded logos it is disabled). **SVG is accepted but never
reaches the server:** `lib/svgToPng.ts` (`isSvgFile`, `svgRasterSize`, `svgFileToPng`)
draws the SVG as an `<img>` on a transparent canvas — 600 px high, at most 3000 px
wide, at most 5 MB in — in the BROWSER (an SVG with no `xmlns` on its root, or
`xlink:` without `xmlns:xlink`, gets them added to the TEXT first —
`withSvgNamespaces` — never with `setAttribute` after parsing, which would leave the
children in no namespace) and the page uploads the PNG that comes out
(`purpose: "logo"`, `uploadFormData`); the server's own `ALLOWED_IMAGE_TYPES` stays
without `image/svg+xml` on purpose (an SVG file can carry scripts). The upload's
answer must pass `isLogoUrl` before `POST /api/settings/quotation-logos`, and the new
logo is named after the original file without its extension, not made the default.
**`?from=quotation`** (the quotation's "แก้ไขโลโก้" opens this page in a NEW tab, so
the quotation's unsaved work is never lost) shows a blue note; `FromQuotationNote`
reads `useSearchParams` inside its own `<Suspense>` so the rest of the page is not
held up. The paper preview ("ตัวอย่างบนใบเสนอราคา") draws the previewed logo in the
paper's font (the aside is `lg:w-96`: 342 px inside the sheet's border and padding,
room for the widest 280 px logo) with `LOGO_PRINT_HEIGHT_PX` = 59.1 and
`LOGO_PRINT_MAX_WIDTH_PX` = 280 (`lib/quotationLogo.ts`) — **the quotation paper's CSS (`.bn-logo-above`,
`accounting/billing-notes/billingPaperStyle.ts`) must use the same two numbers**, or the
preview lies. Tests: `svgToPng`, `quotationLogoSettingsPage`,
`settingsQuotationLogoLink`, plus the print numbers in `quotationLogo`.

**The logo on the quotation** (step E.3, the owner, 2026-12-16) — a quotation picks
and prints its own logo. `QuoteState.logoUrl` (optional,
[`quoteTypes.ts`](./app/quotation/quoteTypes.ts)) is a SNAPSHOT of an uploaded
logo's address, written ONLY when it passes `isLogoUrl` and REMOVED otherwise (never
`undefined` / `null` / `""`), so a quotation saved before opens, compares and saves
unchanged; no key = the built-in logo; changing the library later touches no saved
quotation. [`quoteLogo.ts`](./app/quotation/quoteLogo.ts) is pure (test
`quotationLogoChoice`): `withLogo` (the SAME object back when nothing changes),
`parseLogoLibraryAnswer` (the browser's tolerant reader of
`GET /api/settings/quotation-logos`: null unless `{logos: [], defaultId: string}`;
drops foreign / signature addresses, repeated ids or addresses and look-alike
built-ins; the built-in is always first; `defaultId` falls back to `"builtin"`),
`defaultLogoOf` / `withDefaultLogo`, and `logoPickerChoices` (the answer's entries,
plus an extra "โลโก้ที่ใช้อยู่ (ลบออกจากคลังแล้ว)" choice at the end when the
quotation's own logo is no longer in the library; a stored value that is not an
uploaded logo's address reads as the built-in, as the paper does). On the page, the
library is fetched once logged in and AGAIN on window `focus` / `visibilitychange`
(visible): the newest request wins, a failure is silent and keeps the list — the
settings page opens in a NEW tab (`?from=quotation`), so unsaved work is never lost.
A NEW quotation takes the library's default as the page's own change (`setQAuto`:
not "unsaved", no draft) while `isFreshRef` is set and `logoLockedRef` is not;
`logoLockedRef` is cleared where `signaturesLockedRef` is (seedFresh, the reset) and
set by `restoreDraft` and by any pick (including a click on the radio already
selected). So a saved, reopened or new-version quotation, a restored draft and a
picked one are never touched, and a fresh unpicked one follows the current default
after each refetch. Section 1 has the picker "โลโก้บนใบเสนอราคา": a `radiogroup` of
thumbnails (a real sr-only radio `name="quote-logo"` inside each label; the first has
`id="quote-logo"`; the selected one has an orange ring) and the link
"แก้ไขโลโก้ / อัปโหลดโลโก้ใหม่" (`target="_blank"`). The paper: `QuotationPaper` prints
`quotationLogoSrc(quote.logoUrl)` — an uploaded logo through
`cloudinaryResized(src, 1000)` (enough for the PDF at scale 3), the built-in as its
plain path. `quotePaperJump.logo = "logo"` → `SheetPaperJump.logo` → `data-jump` on
`img.bn-logo-above`; `jumpTo("logo")` focuses `#quote-logo`. Tests:
`quotationLogoChoice`, `quotationPaper`, `accountingSheetPaper`, `quotePaper`,
`quotationLogoPicker`.

**Image-deletion safety invariant:** deleting a quotation must never destroy a
Cloudinary image still referenced by a product or content block. `quotationStore`
enforces this in two layers — the upload route only accepts URLs on *our* cloud,
and `deleteQuotation`/`purgeExpiredQuotations` cross-check every URL against
`SELECT image FROM products` + content blocks (`imageUrl` **and** `imageUrls[]`)
before calling `cloudinary.destroy`.

**And the other way round:** deleting an image (the confirm dialog →
`/api/upload/delete` → `safeDeleteCloudinaryImage`, or the orphan scanner)
must never destroy one a quotation still shows. A line item picked from the
catalog carries a **copy** of the product's image URL in `quotations.data`
(`imageUrl: p.image, imageUploaded: false`), and `uploadedImages` does not
list it. So `isCloudinaryImageInUse` searches both quotation columns, and
`getAllUsedImageUrls` collects every URL inside `data`, reading a page of
quotations at a time — and a content's `blocks` are read with that same deep
walk (any shape: an object, a null block, a field added later; a
`https://res.cloudinary.com/…` link inside a longer text, e.g. a rich-text
block, is taken out of it). (The old billing documents were covered the same
way until they went, schema v55.) **A saved purchase order** keeps its OWN copy
of the approver's signature picture in `purchase_orders.data`
(`approverSignatureUrl`), which outlives the salesperson's picture; it counts
too — `isCloudinaryImageInUse` check 8 (`JSON_SEARCH(data, 'one', ?)`, last,
no exclusion) and `getAllUsedImageUrls` section 8 (a page of 100 at a time,
the same deep walk; an unreadable `data` STOPS the scan with
`UnreadableImageDataError("purchase_orders <id>")`). Cancelled and replaced POs
count too: they can still be opened and printed. Anything new that stores an
image URL has to be added to both functions in `app/lib/imageUsageHelper.ts` — and to
`listImageReferences` below (`__tests__/lib/imageReferences.test.ts` fails when
the two disagree).

**Orphan scanner (/settings → "Cloudinary Orphan Scanner")** lists the files
on Cloudinary that `getAllUsedImageUrls` finds nowhere and deletes a selection
with an emailed code. The scan itself is ONE function,
[`lib/orphanScan.ts`](./app/lib/orphanScan.ts) `scanOrphans()` — it lists
Cloudinary FIRST, then reads the database (a picture saved in between is then
seen as used), matches by `secure_url` / public id (with and without its
extension), and applies the guards below. `GET /api/cloudinary/orphans` answers
`{ total, inUse, recentCount, orphanCount, orphans }` (`inUse` = total − unused;
a file under 7 days old is neither); `DELETE` runs `scanOrphans()` again after
the emailed code is accepted: a file in use or under 7 days old → `skippedIds`;
among the unused → destroyed, with the resource type **Cloudinary lists** (the
request's is ignored); no longer on Cloudinary → counted as deleted without a
call, but only for an id inside `samples/mycom/` (`UPLOAD_FOLDER`) — any other
id is an error `"…: ไม่ใช่ไฟล์ของเว็บนี้"` and nothing is sent. Both handlers
`maxDuration = 60`. One delete takes at most `ORPHAN_DELETE_MAX` (50,
[`lib/orphanDelete.ts`](./app/lib/orphanDelete.ts)). The route **refuses** a
longer list (400) before comparing or using up the code. It used to take the
first 50 and answer "deleted 50", while the screen dropped every selected file
from its list — the rest stayed on Cloudinary unseen. The answer names
`deletedIds`, `skippedIds` (in use again, or too new) and `errors`, and the
screen removes only the first two; "เลือกทั้งหมด" selects the first 50.

**Mass-deletion guards** (2026-12-10 — so the loss below cannot repeat; guards
only, no recovery, no daily check):
1. **Only the live site deletes** —
   [`lib/cloudinaryDeleteGuard.ts`](./app/lib/cloudinaryDeleteGuard.ts)
   `cloudinaryDeletesAllowed()` is `process.env.VERCEL_ENV === "production"`,
   read at call time (a preview, a local run, a test and an unset variable all
   say no). "Unused" is judged against whichever database the app is connected
   to, and a test site on a test database with the same Cloudinary keys sees
   every live picture as unused. `destroyCloudinaryAsset` THROWS (nothing sent)
   when it says no; `deleteCloudinaryImage` answers false with one
   `console.warn`; `DELETE /api/upload/delete`, `GET`/`DELETE
   /api/cloudinary/orphans` and `POST /api/cloudinary/orphans/otp` answer 403
   `CLOUDINARY_DELETE_BLOCKED` straight after `requireAuth()`. (A product or
   page deleted on a preview therefore leaves its pictures on Cloudinary.)
2. **An abnormal share looks unused → refuse** — `tooManyUnused(total,
   unused)` is `unused * 2 > total` (exactly half is fine; no files is not
   abnormal), recent files counted as unused. Scan and delete answer 409.
3. **Unreadable data → stop** — `getAllUsedImageUrls` throws
   `UnreadableImageDataError(place)` (`contents c1`, `quotations q1`, `purchase_orders po1`) instead
   of skipping a row whose JSON it cannot parse (a skipped row's pictures look
   unused). NULL is not unreadable. `listImageReferences` (which deletes
   nothing) keeps skipping.
4. **A file under 7 days old is never "unused"** — `ORPHAN_MIN_AGE_DAYS`,
   `isRecentUpload(createdAt, now)` (a missing or unreadable date counts as
   recent): a picture uploaded on a form not saved yet is in no database.
- **Do not add another delete.** `__tests__/cloudinaryDeleteSource.test.ts`
  reads `app/` and fails on a second `uploader.destroy(`, on any
  `delete_resources` / `delete_folder` / `delete_all_resources`, or on another
  file importing the `cloudinary` package — a bypass would walk round all four.

**Missing-image scan (/settings → "ตรวจหารูปที่หาย")** — which pages show a
picture or PDF whose file is gone from Cloudinary. ⚠️ Why it exists: pictures
on public pages were found gone from Cloudinary. Two causes, one proven and
one not. (1) Until 2026-08-12 the showcase editor deleted a file the moment ✕
or "replace" was pressed — before the page was saved and without checking
anything else used it (Aug 10–12 it checked, but excluded the page being
edited); a cancelled edit kept pointing at a file that no longer existed.
(Since December 2026 the editor does not even save a block move, delete or
picture swap on its own — see "The content editors save in one place" in §11 — so the
saved page cannot point at a file an unsaved edit gave up.)
(2) The three pages that still show broken pictures come from a sweep on
**2026-07-25, 00:51–01:07 Thai time**: every picture on the public pages
uploaded before then (10 of 10) was deleted from Cloudinary in one go, while
all 426 uploaded later are there. Nothing in git could delete in bulk at that
time, so it was most likely done by hand in Cloudinary's console — **not
proven**. Cloudinary answers such a URL with 404 `x-cld-error: Resource not
found`. Those files cannot come back from the app; the scan finds the pages to
re-upload them on.
- [`lib/imageReferences.ts`](./app/lib/imageReferences.ts) `listImageReferences()`
  — every Cloudinary URL the site SHOWS, with its page: content blocks (`imageUrl`,
  `imageUrls[]`), product pictures, catalog covers and PDFs, and what quotations
  print (`data`, a page of rows at a time; line items
  labelled by `items[i]`), and the pictures a saved purchase order prints (kind
  `"purchaseOrder"`, label "ใบสั่งซื้อ (PO)", last in `KIND_ORDER`; titled
  "{docNo} · {supplier}", opened on `/purchase-order?id=…`; the same loop as the
  quotations, cancelled and replaced POs included). Not `uploadedImages`: a
  file only listed there is printed nowhere.
- `GET /api/admin/missing-images` answers it as pages + files, each file once
  (`indexImageReferences`, [`lib/missingImages.ts`](./app/lib/missingImages.ts));
  `maxDuration` 60 and 10 a minute per admin, since it reads every quotation.
  `POST …/check { urls }` (1–20, 120 batches a minute per admin, `maxDuration`
  60) answers each file with one **HEAD** request ([`lib/imageCheck.ts`](./app/lib/imageCheck.ts)):
  2xx `ok`, 404/410 `missing`, anything else `error` ("could not tell", never
  called missing). The URLs come from the browser, so only
  `https://res.cloudinary.com` (no port, no credentials) is fetched and a
  redirect is never followed; any other address is answered
  `error / unsupported` without a request.
- The section ([`components/MissingImagesScanner.tsx`](./app/components/MissingImagesScanner.tsx))
  sends two batches at a time with a progress bar and หยุด, then lists the pages
  with a missing file (pages visitors see first; 20, then "ดูทั้งหมด", under a
  count by kind — one missing product picture can be on a hundred quotations),
  each linking — in a new tab — to where it is fixed, and offers to re-check
  only the files it could not. It reads; it never deletes or changes anything.
  - A **429 from the check route is a pause, not a failure**: the batch waits
    `Retry-After` (≤ 60 s, หยุด ends the wait) and asks again, three times,
    before its files count as "ตรวจไม่ได้". A scan of more than ~2,400 files
    meets the limit as a matter of course.
  - A lapsed session (401) stops the other batches, and the scan ends only
    once every batch already sent has come back. Ending it at the first 401
    (`Promise.all` rejecting) brought ตรวจใหม่ back while a batch was still
    out, and that batch then carried on through the old list into the new
    scan.
- ⚠️ **Limit: a file deleted less than ~30 days ago can still read "ok".**
  Cloudinary delivers with `max-age=2592000`, its CDN ignores the query string
  (a cache-busting parameter still answers `desc=hit`), and `deleteCloudinaryImage`
  does not pass `invalidate: true` — so an edge that cached the file keeps
  serving it, while other edges already answer 404. Older losses (the ones the
  scan exists for) read "missing" correctly. Asking the Admin API
  (`resources_by_ids`) would be exact, at the cost of its hourly quota.

**⚠️ PDF Strict Delivery Restrictions:** By default, Cloudinary restricts
delivery of `raw` PDFs to prevent XSS. A global setting (Security → Restricted
media types → "Delivery of PDF and ZIP files") **must** be unchecked for the
`react-pdf` viewer to work, else Cloudinary returns `401 deny or ACL failure`.

**⚠️ PDF Proxy Stream Fix:** PDF URLs are proxied through `/api/documents/proxy`
to hide the raw Cloudinary URL and force inline rendering. Because Next.js
auto-decompresses `fetch` responses, we strip `content-encoding` and
`content-length` before passing the stream to `NextResponse` — otherwise the
browser double-decompresses and the PDF is corrupted. The proxy takes an
optional `name` (the document's title, passed by `/document/[id]`) and names
the file after it — `filename*=UTF-8''…` with an ASCII `filename` fallback
(`lib/pdfFilename.ts`); without one it stays `document.pdf`.

**The proxy's PDF is cacheable** (it used to carry no `Cache-Control`, so
every view streamed the whole file through the function again). A versioned
Cloudinary URL (`/v123…/`) names one fixed file, so it gets `public,
max-age=3600, s-maxage=86400` (an hour in the browser, a day at the CDN). An
unversioned one gets five minutes and an hour. Deliberately not a year: these
caches cannot be purged from the app, so their lifetime is how long a document
an admin deletes stays reachable. Only a 200 carries it; refusals and upstream
errors are never stored.

### 8. Quotation builder
[`app/quotation/page.tsx`](./app/quotation/page.tsx) builds a quote and exports a
single-page PDF **client-side** (`jspdf` + `html2canvas-pro`, dynamically imported
— they're oklch-safe for Tailwind v4). Money math lives ONLY in
[`quotationTotals.ts`](./app/lib/quotationTotals.ts) (`computeQuoteTotals`) so the
builder UI and the saved-list summary can never drift. Number inputs use a
raw-text `NumberInput` so sub-1 values (e.g. `0.5%` discount) are enterable.

**Working in the builder:**
- **Saving stays on the page** (`persist` → `afterSaved`): the document turns
  clean, its number is settled, and the URL becomes `?id=<id>` so a refresh
  reopens it. While editing, "บันทึก + ดาวน์โหลด PDF" saves and downloads in
  one step; Ctrl+S / ⌘S saves (matched on `e.code === "KeyS"` too — with the
  Thai layout the key reports "ห"). The leave dialog's บันทึกแล้วออก goes on
  to where the admin was going, and only once the save landed. **No keep-or-delete
  question after a download** (the owner, 2026-12-16: "ถ้ากดบันทึก + ดาวน์โหลดไม่ต้องขึ้นหน้านี้แล้ว
  ให้เซฟเก็บไว้ 2 ปีอย่างเดียว"): once the PDF is made, `handleDownload` only shows
  the success toast "ดาวน์โหลด PDF แล้ว — เก็บใบเสนอราคานี้ไว้ในระบบ {retentionLabel()}"
  (the words follow `RETENTION_DAYS`); the old dialog, its `savePrompt` /
  `deletingQuote` state, `handleDeleteQuotation` and the orphaned-images dialog it
  opened are gone from this page — the page never calls the DELETE route now. A
  quotation is deleted from the saved list (`/quotation/saved`), which keeps its
  own `ImageDeleteConfirmDialog`, or purged by the retention cron.
- **Drafts** ([`app/quotation/quoteDraft.ts`](./app/quotation/quoteDraft.ts)):
  unsaved edits are kept in `localStorage`, one draft per document
  (`new`, `edit:<id>`, `clone:<sourceId>`), half a second after the last
  keystroke and at once on `pagehide`. Opening that document again offers
  กู้คืน / ทิ้ง, and the form is locked (`<fieldset disabled>`) until the admin
  answers — typing meanwhile could not be kept without overwriting that very
  draft. A draft goes when its document is saved or left without saving;
  drafts expire after 14 days, at most 10 are kept. They hold customers'
  details, so they are **per signed-in user** (`<userId>/…` keys — never
  offered to, or overwritten by, another admin on a shared computer; the
  page opens its document only once the user is known) and **cleared on
  logout** (`clearAllDrafts` in AuthContext). An edit's draft remembers the
  saved quotation it started from (`base`); if that has been saved again
  since, the offer warns that restoring and saving would overwrite it. A
  stored draft that is not quotation-shaped is never offered, and drafts are
  compared with documents by content (`contentFingerprint`: sorted keys,
  conditions by text — an old quotation's conditions get new ids each load).
  The five functions (`readDrafts` / `loadDraft` / `saveDraft` / `removeDraft` /
  `clearAllDrafts`) take an **optional last `bucket` argument** — the
  `localStorage` key the drafts live under, default `DRAFTS_STORAGE_KEY` (so the
  quotation's behaviour is byte-for-byte what it was). The purchase order keeps its
  drafts in a bucket of its own, `PO_DRAFTS_STORAGE_KEY` (§8i, step P.5):
  `clearAllDrafts(storage, bucket)` empties just that bucket (and the legacy
  single-draft key only when the bucket is the quotation's), and the logout in
  AuthContext clears both.
- **"Unsaved" means the admin's edits only.** The page's own changes — the
  running number moving past a taken one, our company's lines arriving — go
  through `setQAuto`, which carries the clean snapshot along on a document
  with no edits. (An untouched new quotation used to warn on leaving only
  because its number had advanced.) Every snapshot and comparison uses
  `fingerprintOf`.
- **A new quotation starts filled in:** our company's phone / e-mail / tax id
  from `GET /api/quotations/company-defaults` (`latestCompanyDefaults` — per
  field, the latest saved quotation that has it; the phone falls back to the
  company profile), and the salesperson last saved from this browser
  (`localStorage`, never from merely viewing someone else's quotation).
- **The total in Thai words** under จำนวนเงินรวมทั้งสิ้น comes from
  [`lib/bahtText.ts`](./app/lib/bahtText.ts), which rounds through the same
  `Intl.NumberFormat` as the printed figures — `toFixed(2)` rounds the binary
  value and disagreed with the figure on about one amount in six.
- How long a save keeps is said from
  [`lib/quotationRetention.ts`](./app/lib/quotationRetention.ts), the constant
  the cleanup cron purges by (the page said "30 วัน" long after it became two
  years).
- **The UX pass (the owner, 2026-12-03 — plan in steps A–G).** Rules every
  step keeps: what is measured is never `display:none` and never transformed
  itself, and nothing visible is added to the paper (until step J this was the
  old hand-built `#quote-sheet`, which the PDF cloned and MEASURED by its ids,
  row heights and `offsetWidth`; it is gone — the paper measures its OWN hidden
  copy to cut its sheets, §8g, and a box with no layout measures nothing, so the
  preview pane is never `display:none` on screen); no new fields
  on `QuoteState` (the saved blob, the dirty fingerprint) — the exceptions
  are step H's optional `noCompany` and step I's optional `creditDays`.
  - **A — the summary bar** ([`QuoteSummaryBar.tsx`](./app/quotation/QuoteSummaryBar.tsx)),
    stuck to the bottom of the FORM: รวม · ส่วนลด · VAT · สุทธิ from
    `computeQuoteTotals`, and "ยังขาด n อย่าง" — `quoteProblems`
    ([`quoteChecks.ts`](./app/quotation/quoteChecks.ts), pure: the customer's
    contact name and the company's name (two problems, `missingPartyNames`; step
    H), no lines, each line's name / qty / price, salesperson, number + date, and
    LAST an empty หมายเหตุ — `note`, "ยังไม่ได้ใส่หมายเหตุ (ไม่บังคับ)", 2026-12-19, see the
    bullet on the quotation paper below), each a jump that unfolds what hides the field
    and focuses it. "บันทึก" is
    never held back — except by those two names (step H); "บันทึก + ดาวน์โหลด
    PDF" with something else lacking asks first (กลับไปแก้ = nothing saved). "เก็บร่างอัตโนมัติ HH:MM" beside the status
    while there are unsaved edits — only once the browser really kept the draft.
    **กลับไปแก้ takes the admin to what is missing and marks it red (the owner, 2026-12-15).**
    The "ยังขาดข้อมูลบางอย่าง" question's กลับไปแก้ closes it AND runs `jumpToProblem(problems[0])` —
    the same function the bar's list calls, so it is one behaviour: it jumps to the first problem and sets
    `marksFor` = `q.id` (UI state, never in `QuoteState`). While `marksFor` is this document's, every
    problem of the CURRENT `quoteProblems(q)` is drawn on its box (`markText`: key → a short line, from
    `shortProblemText` — a line's box says "ราคาเป็น 0", not "รายการที่ 1: ราคาเป็น 0"), read afresh on
    every render, so a box goes back to normal the moment its problem is gone and a lack that appears
    meanwhile shows at once. A marked box wears `PROBLEM_BOX` (`!border-red-400 ring-1 ring-red-300`, the
    duplicate number's red, in [`formStyles.ts`](./app/quotation/formStyles.ts)) and a red line under it
    (`PROBLEM_TEXT`, `data-testid="problem-<key>"`): the contact and the company, a line's name / qty / price
    (`item-<id>-name|qty|price`), the add-line row when there are no lines, the salesperson's name, the number
    and the date (whichever is blank), the note's box (`quote-note`) when หมายเหตุ is empty. The marking ends when nothing is lacking any more, or another document
    (another `q.id`) is on screen — a problem that comes back later is not red until the admin is sent to it
    again; nothing is red before that (ดาวน์โหลดต่อ / พิมพ์ต่อ never mark). **A folded line card or the folded
    salesperson section is not opened to show it** (the jump opens only the one it goes to): its header turns
    red and says the problem. A customer problem also opens the five fields — the card has no boxes to
    redden. `missingPartyNames` still blocks and the dialog's texts are unchanged. Tests:
    `__tests__/pages/quotationProblemMarks.test.tsx`.
  - **B — one customer search + a summary card**
    ([`partyOptions.ts`](./app/quotation/partyOptions.ts),
    [`CustomerCard.tsx`](./app/quotation/CustomerCard.tsx)). One
    `SearchableDropdown` over the contacts and the companies together (values
    `customer:<id>` / `company:<id>`, sub-lines with the company / province and
    phone) replaces the two pickers. What is typed is matched by
    `matchesCustomerSearch` / `matchesCompanySearch` from
    [`customers/listHelpers.ts`](./app/customers/listHelpers.ts) — phone by its
    digits (+66 too), a province under any name, so a contact is found by its
    company's province — via `partyOptions(…, query)`, with the dropdown's own
    filter off (`filterOptions={false}`, `partySearch` fed by `onSearchChange`,
    cleared on a pick). A pick
    goes to `pickCustomer` / `pickCompany`, which keep the task-14 id rules and the
    "ไม่ได้อยู่บริษัทนี้" check. After a pick made on the page, a card
    (`customer-card`) stands in for the five fields (แก้ไขรายละเอียด → the fields;
    เปลี่ยนลูกค้า → clears the five fields AND both ids, back to the search). That
    is UI state (`partyUi`, per `q.id`, never in `QuoteState`): a typed, loaded or
    restored document shows the fields as ever, and the bar's "customer" jump
    opens the fields before focusing `quote-customer-contact`.
    **After a company is picked, the contact is chosen next (the owner, 2026-12-15).**
    The rules are pure, in [`companyContacts.ts`](./app/quotation/companyContacts.ts); `pickCompany` asks only when
    the contact's box is empty, or its contact was just cleared for belonging to another company (the toast
    "ไม่ได้อยู่บริษัทนี้" as before); a contact already there, picked or typed by hand, stays and nothing is
    asked. It reads `contactsOfCompany(dbCustomers, comp.id)` — that company's contacts that have an id and a
    name, in Thai order. **Exactly one** is filled in at once through `contactFields` (the contact's name and id;
    phone = the contact's, else the company's, else the document's; e-mail = the contact's, else the document's —
    the rule `pickCustomer` now uses too), and the company just picked is kept, even when the contact's own
    `companyName` was typed by hand.
    **Two or more:** the card stays and a picker (`data-testid="contact-ask"`, a `SearchableDropdown`
    `#quote-contact-pick`, label "เลือกผู้ติดต่อของบริษัทนี้") lists just them and "พิมพ์ชื่อเอง
    (ไม่อยู่ในรายชื่อ)" (`CONTACT_TYPED_OWN`: opens the five fields with the cursor in the contact's box); its
    trigger has the cursor (`focusRequest`) but the list is not opened automatically. **None:** the five fields
    open with the cursor in the contact's box and the hint "บริษัทนี้ยังไม่มีรายชื่อผู้ติดต่อ — พิมพ์ชื่อผู้ติดต่อ".
    The ask is UI state (`contactAsk`: document, company, "pick" | "none"; never in `QuoteState`) set only
    by a pick made on this page — a typed, loaded or restored document is never asked — and forgotten as soon
    as the contact has a name or the company or the document changes, so emptying the box later does not
    bring it back. Until a contact is chosen the contact is still missing, so `missingPartyNames` blocks a save as ever.
    Picking a contact first is unchanged. Tests: the "after a company is picked: the contact" block of
    `quotationCustomerSearch.test.tsx` and `__tests__/lib/companyContacts.test.ts`.
  - **C — a catalog product in one step, and the usual units.** Under the line
    cards: a `SearchableDropdown` "+ เพิ่มสินค้าจากระบบ (ค้นหาชื่อรุ่น)…" and
    "+ รายการพิมพ์เอง" (the old addItem). The header button, formerly
    "+ เพิ่มรายการ", carries that name too and keeps id `quote-add-item`, so the
    bar's "items" jump still lands on it. A pick makes the line with
    `productFill` — the same fill the in-card picker uses (`applyProduct`:
    productId, name, no description, the catalog picture with
    `imageUploaded: false`) — in a single `setQ`, then asks `focusRequest` (step
    A) for its `item-<id>-price`. If the LAST line is still untouched
    (`isUntouchedItem` in
    [`untouchedItem.ts`](./app/quotation/untouchedItem.ts): exactly what
    `blankItemFields()` makes, no product, no discount keys — a new quotation
    starts with one such line) that line is filled, so no empty row stays above
    the new one (a folded card is unfolded first); any other last line is never
    overwritten, and a new one is appended (built OUTSIDE the state updater so
    its id can be named in the focus request). "+ รายการพิมพ์เอง" always appends
    a blank line and focuses `item-<id>-name`. The in-card picker says
    "เปลี่ยนเป็นสินค้าในระบบ…" once the line has a `productId`. Both pickers get
    the same rows (`productOptions`), now with the product's picture:
    `SearchableDropdownOption` has an optional `imageUrl` (a 28px lazy thumbnail
    before the label; a row without one renders exactly as before, so no other
    page changes). Under each line's จำนวน / หน่วย / ราคา boxes, seven chips
    (`UNIT_CHOICES`: เครื่อง ชุด ชิ้น ตัว อัน ครั้ง งาน; a `role="group"`, each
    `aria-pressed` when equal to the line's unit) set the unit; the box stays
    typeable and lights the chip it spells. Nothing here is on the sheet or in
    `QuoteItem`.
  - **D — ready-made conditions**
    ([`conditionPresets.ts`](./app/quotation/conditionPresets.ts), pure;
    [`useConditionHistory.ts`](./app/quotation/useConditionHistory.ts), the
    storage). In the conditions area, above the cards, a row "เพิ่มเงื่อนไขสำเร็จรูป:"
    of chips — the three ready-made texts (`PRESET_CONDITIONS`: ชำระเงิน 100% /
    ส่งมอบ 30-45 วัน / รับประกัน 1 ปี), then the conditions of quotations this
    admin saved from this browser (`presetChoices`: each label + value once, and
    nothing the quotation already has). **A new quotation starts with NO
    condition** (`emptyState().conditions` is `[]`): the three are only offered
    here, and the sheet shows no "เงื่อนไข" heading until one is added (it
    shows only when a condition has a label or a value). There is no
    "คืนค่าเริ่มต้น" button — nothing to go back to. An OLD saved quotation (or
    kept draft) with no `conditions` list at all still opens with the three:
    reopened documents are spread over `savedBase()` (`emptyState()` plus the
    three, each with a fresh id) and `migrateQuoteState` falls back to the
    same; one saved with `conditions: []` opens with none. A chip says
    `label: value` on one line
    (full text in its `title`, `aria-label` "เพิ่มเงื่อนไข …"); a click appends
    that condition with a fresh id, which takes the chip away. "เพิ่มเงื่อนไข" is
    as before. The history is
    `quotation-condition-history-v1:<userId>` in `localStorage` (per signed-in
    user, like the remembered salesperson; a JSON array of `{ label, value }`),
    written by `afterSaved` after a save that landed — never for a failed one,
    never while merely viewing — through `rememberConditions` (newest first, both
    halves non-blank and trimmed, one copy of each, 12 at most, and never the
    three ready-made texts, which the chips offer anyway, so the 12 slots hold only what
    the salesperson wrote; nothing is written when the history would not
    change). It is an
    external store (`useSyncExternalStore`), so the chips follow a save here or
    in another tab with no `setState` in an effect; every read and write is in
    try/catch, and a missing, unparsable or wrong-shaped value is no history.
    Nothing here is on the sheet or in `QuoteState`.
  - **E — small screens, fit to width, click to jump**
    ([`FitToWidth.tsx`](./app/quotation/FitToWidth.tsx)). Below xl (1280px) a
    tablist in the sticky toolbar (`xl:hidden`, edit mode only) shows the form
    (แก้ไข) or the paper (ดูตัวอย่าง), one at a time. `view` is UI state and only
    responsive CSS classes decide what shows, so at xl and up both stand side
    by side as ever. The ดูตัวอย่าง view hides the FORM (`max-xl:hidden`). The
    แก้ไข view moves the sheet's column away with
    `max-xl:fixed max-xl:-left-[10000px] max-xl:invisible` and **never**
    `display:none`: the paper measures its own hidden copy (before step J
    `generatePdf` read the old sheet's `offsetWidth` and its rows'
    `offsetHeight`), and a box that is not laid out reads 0. (`invisible`
    rather than `aria-hidden`: it is a media-query class, so the sheet stays
    readable at xl, and it drops the sheet from the tab order too.) The
    page remembers its scroll position per view, so แก้ไข does not reopen at the
    top of a long form.
    `FitToWidth` wraps the sheet — never the sheet itself: its
    `offsetWidth` / `offsetHeight` ignore an ancestor's transform, and the PDF's
    clones go to `<body>`, outside the wrapper. Since step J it is no longer on
    the page: `SheetPaper` puts one round each sheet of the paper's original
    (§8g). A `ResizeObserver` (guarded:
    none, no scaling) writes `scale(s)`, s = min(maxScale, column ÷ sheet) —
    `maxScale` 1 by default, shrink only, as here; the billing note passes 1.5 so
    its sheet also grows (§8g) — from the
    top left onto an inner box and the scaled size onto the outer one — straight
    to the DOM in its callback, so there is no re-render and no frame with the
    old scale. It watches a 0-height probe for the column's width (our own
    writes cannot change that, so they cannot loop) and the sheet for its height.
    At s = 1 nothing is written. In edit mode a click on a region of the paper
    jumps to the field that makes it: the regions carry `data-jump` (customer;
    the number / date / validity rows → document; the salesperson row; each
    line → `item:<id>`; the totals; a FILLED หมายเหตุ (the conditions and the note)
    → conditions, an EMPTY one (the editor's hint, 2026-12-19) → note, the note's own
    box `quote-note` —
    since step J put by `SheetPaper`'s `jump` prop, step J below),
    ONE click handler on the wrapper reads `closest("[data-jump]")`, and
    `jumpTo(target, fieldId?)` is shared with the summary bar's problem list. It
    unfolds what hides the field, switches back to แก้ไข in the same render,
    and asks `focusRequest` to scroll and focus. Selecting text to copy it is
    not a jump. The ส่วนลด / VAT / เงื่อนไข section has the id
    `quote-section-terms`; its bill discount `quote-discount` is the totals'
    target, `quote-conditions` the conditions' and `quote-note` (the "หมายเหตุเพิ่มเติม"
    textarea) the empty note's. The pointer and the dashed
    outline are CSS under `.quote-preview-live` only, which the PDF's clones
    (in `<body>`) never sit in; view-only has neither the class nor the click.
    Nothing here is visible on the paper (data attributes only) or in
    `QuoteState`.
  - **G — crisp print / PDF.** A secondary toolbar button — **"พิมพ์ + บันทึก"
    while editing, just "พิมพ์" while viewing a saved quotation** (the owner,
    2026-12-16: "เพราะว่าถ้าจะพิมพ์หมายความว่าต้องบันทึกไปแล้วด้วย"; viewing prints
    without saving, so "+ บันทึก" would be untrue there — a decision of ours, the
    owner was told; it was "พิมพ์ / PDF คมชัด" before; the hints (`title`) differ the
    same way: `PRINT_TITLE_EDIT` starts "บันทึกใบนี้ก่อน แล้วเปิดหน้าต่างพิมพ์ — …",
    `PRINT_TITLE_VIEW` is the old "พิมพ์ หรือเลือก «บันทึกเป็น PDF» …") — next to the
    download opens the browser's own print
    dialog, where "บันทึกเป็น PDF" gives a PDF with real, selectable text — the
    image PDF of "ดาวน์โหลด PDF" is a picture of each sheet of the paper
    (step J). Editing: `requestPrint` asks the same question as the download
    when something is lacking (the dialog is shared, `incompleteFor` says which
    button asked; the confirm reads "พิมพ์ต่อ"; กลับไปแก้ = nothing saved,
    nothing printed), then `handlePrint` — the draft-offer and duplicate-number
    guards, `persist()`, and only a save that landed prints, through
    `printPaper()` (since step J: `markPrintTitle()`, then the paper's
    `prepareForPrint()` — web fonts and pictures ready — and only then
    `window.print()`; a failed save → a toast, no print). A print is not a
    download: no "downloaded / kept" message after it. Viewing a saved quotation: `window.print()` at once,
    nothing saved (also through `printPaper()`). Chrome names a "Save as PDF" file after `document.title`,
    so for the time of any print — the button or plain Ctrl+P — the title reads
    `{number}_{item}_{customer's company}` (owner, 2026-12-10), the image
    download's name without ".pdf" (both from `quoteFileBase({ docNo, items,
    customerCompany, customerContact })` in
    [`quoteFileName.ts`](./app/quotation/quoteFileName.ts)): the number (cut at
    40; none → "ใบเสนอราคา"), the name of the first line that has one (cut at 60)
    followed by ` และอีก N รายการ` when more lines are named (N = the OTHER named
    lines; a blank line is not counted; the suffix is never cut), then the
    company — the contact's name when there is none, cut at 60; a part with
    nothing in it is left out, e.g.
    `QT101226-1_เครื่องวัดความหนา และอีก 2 รายการ_บริษัท เอ จำกัด`. Every part goes
    through `safeFileNamePart` ([`fileNamePart.ts`](./app/lib/fileNamePart.ts),
    shared with the billing note's and the invoice's names): Thai kept,
    `/ \ : * ? " < > |` and control characters → a space, no trailing dot or
    space, and a cut never leaves half an emoji. An old saved quotation may lack
    any of the fields or hold a non-array `items` — that reads as "not there".
    The title is set by the shared
    [`usePrintFileTitle`](./app/accounting/usePrintFileTitle.ts) on
    `beforeprint` (and right before the button's own `window.print()`, as some
    browsers read the title early) and put back on `afterprint`; the hook keeps
    the name in a ref and registers its listeners once, so typing — which
    changes the name on every keystroke — does not re-register them or hand the
    title back. Since step J the print stylesheet is mostly the PAPER's own
    (§8g, "Printing": `PAPER_PRINT_CSS` — A4, margin 0, everything
    `visibility:hidden` but the print root, the root absolute at the corner —
    and `BILLING_PAPER_CSS` — the screen scale off the sheets, the measuring copy
    gone, a page break after every sheet but the last, `print-color-adjust:
    exact`), and the page's `<style>` keeps only what the paper cannot know,
    inside `@media print` only, so the screen is untouched:
    - `@page` is A4 with margin 0; `html, body, .min-h-screen` have `height:
      auto`, no minimum and a white background (the page is as high as what is
      printed, and no higher); `.no-print` and `#quote-edit-pane` are `display:none` (the sticky
      toolbar and summary bar would sit over every page, and what is only hidden
      still takes room — blank pages).
    - **A browser prints with the PAGE's width**, so below xl — even on a wide
      screen — step E's layout applies: the pane is fixed and off-screen.
      `#quote-preview-pane` goes back to static (six `!important`s, to win over
      the fixed / sticky classes), so the paper's absolute root is not placed
      against it; the `FitToWidth` scale on the sheets is taken off by the
      paper's own stylesheet.
    - What the old sheet needed here and the paper brings itself is gone from
      the page: the sheet's absolute corner, `min-height:0`, the `thead` that
      repeats, the `break-inside: avoid` rules, the `data-fit` markers and every
      `#quote-header` … `#quote-signatures` rule.

    vitest cannot lay a page out, so it pins the logic and the stylesheets'
    text. The old sheet's layout was checked by printing the real rendered DOM to PDF in
    headless Chrome (3 / 14 / 45 lines, edit and view-only, both
    `FitToWidth` states). The paper on the page (step J) was printed and made
    into an image PDF in headless Chrome on 2026-12-13 (what it found is at the
    end of step J); that check is due again whenever this CSS changes.
  - **F — the form's look.** Only the FORM was touched; the old `#quote-sheet`,
    the PDF and the print were byte-for-byte what they were (a golden copy of that
    sheet's markup was pinned in `__tests__/pages/fixtures/` — deleted in step J
    together with the sheet it pinned). The look is one set of
    constants in [`formStyles.ts`](./app/quotation/formStyles.ts) — cards, headings,
    labels, `INPUT`, `PICKER`, `DATE_INPUT`, three button kinds (the toolbar's
    `min-h-10`, small `h-8`, chip `h-7`) and `FOCUS_RING`, the ONE orange
    `focus-visible:` ring every input, textarea and button wears — shared with
    `CustomerCard` and `QuoteSummaryBar`; a new control takes its classes from there,
    not from a one-off string. The shared `SearchableDropdown` and `DatePicker`
    are NOT restyled: the ring and the sizes reach them through the
    `buttonClassName` / `className` they already take. The five sections carry a
    round orange number badge ([`SectionHeading.tsx`](./app/quotation/SectionHeading.tsx)),
    `aria-hidden`, so a heading's accessible name is still just its words; the
    fifth section is a disclosure button, not an `h2`, and keeps its badge as the
    button's first child (the heading-order test reads it that way). The toolbar is
    three `role="group"`s — navigation, the document's state (title, status,
    autosave time), actions — wrapping tidily on a phone; it is wider than the
    page (`max-w-[1536px]`) so all three still fit one line at 1440 px, as the
    sheet's pane sticks at 90px under it. Below sm the sticky wrapper is
    `max-sm:contents` (pure CSS), so the toolbar row scrolls away and only the tabs
    strip stays pinned (`max-sm:sticky`, against the page container); from sm up the
    whole toolbar is pinned with the tabs inside, as before. **The way back
    ("← ใบเสนอราคาที่บันทึกไว้", `NAV_BUTTON`) is a soft orange pill** (the owner,
    2026-12-16: "ปุ่มนี้เพิ่มสีให้เด่นๆหน่อย") — `bg-orange-50 text-orange-700 border
    border-orange-300`, hover 100 / 800 — on the same `big()` base as the other
    toolbar buttons (height, focus ring), light enough not to be taken for the solid
    orange main action. Layout cannot be tested
    in jsdom: it was checked by rendering the real DOM in headless Chrome at 1440,
    768 and 390 px.
  - **H — both customer names are required (owner, 2026-12-10).** The one
    place where the summary bar's "never stops a save" rule does not hold: with
    the contact's name OR the company's name empty, nothing is saved, printed or
    downloaded. Drafts (the autosave) are untouched, and a view-only saved
    quotation prints and downloads as before. Every other lack (price 0, no
    salesperson …) still only asks.
    - **The rule** is `missingPartyNames(q)` in
      [`quoteChecks.ts`](./app/quotation/quoteChecks.ts): the problems `contact`
      ("ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)") and `company` ("ยังไม่ได้ใส่ชื่อบริษัทลูกค้า"),
      both `target: "customer"`; spaces only is empty; `quoteProblems` starts with
      them. With `noCompany === true` only the contact is required.
    - **The tick "ไม่มีบริษัท"** under the company's box is `QuoteState.noCompany?`
      — optional like the two ids, written as `true` or NOT AT ALL, never `false`:
      ticking then unticking (`setNoCompany`) gives back the same document, so
      the dirty fingerprint of a quotation saved before this existed never
      changes and an old one opens as it was. Ticking empties the company's name
      AND its id (`companyId: ""`, only if there was one); address, phone and
      e-mail stay. The tick comes off (`withoutNoCompany` deletes the key) when a
      company name is typed, when a company is picked (`pickCompany`, or
      `pickCustomer` with a company), and on เปลี่ยนลูกค้า. `CustomerCard` says
      "ไม่มีบริษัท" while ticked with no company. The two labels carry a red star
      (`REQUIRED_STAR` in [`formStyles.ts`](./app/quotation/formStyles.ts)) as a CSS
      `::after`, not text, so a label's text and the tests' `field(label)` are
      unchanged; the company's star goes while ticked. The file name needs
      nothing: with no company `quoteFileBase` already falls back to the contact.
    - **The pop-up** ([`PartyRequiredDialog.tsx`](./app/quotation/PartyRequiredDialog.tsx),
      `role="alertdialog"`, `useModalEscape`): "กรอกชื่อลูกค้าให้ครบก่อน", lists only
      what is missing, buttons ปิด and ไปกรอก (focused on open, the previous focus
      restored on close). NO "go on anyway". ไปกรอก closes it and `jumpTo("customer",
      "quote-customer-contact" | "quote-customer-company")` — the first missing
      one; the bar's problem list jumps to the same two ids.
    - **The guard** is `partyMissing()` in the page: false while view-only or
      nothing is missing, otherwise it opens the pop-up and returns true (opening
      it twice, as Ctrl+S held down does, is one pop-up). `requestDownload` and
      `requestPrint` call it FIRST, before the softer "ยังขาดข้อมูลบางอย่าง" question,
      so the two never stack; `handleSave` calls it after the draft-offer and
      duplicate-number guards and before `savingRef` is set, so the button,
      Ctrl+S and บันทึกแล้วออก (it then stays on the page) all stop there, and
      print / download already stopped one step earlier. The pop-up is forgotten as soon
      as nothing is missing or the document is view-only (reset in render, so it
      cannot spring open by itself later).
    - **Plain Ctrl+P cannot be stopped**, so while a name is missing (and not
      view-only) the page renders `#quote-print-blocked` — "ยังพิมพ์ใบเสนอราคานี้ไม่ได้"
      and what to do — with its OWN `<style>` holding only an `@media print`
      block, placed after the main `<style>` (so `PAPER_PRINT_CSS` and the main
      block stay byte for byte). On screen it is `hidden` and the pane is never
      touched (the paper measures its own hidden copy); on paper
      `#quote-preview-pane` — the paper with it — is `display:none` (before
      step J: `#quote-sheet`) and the notice shows at the top with its own margin
      (`@page` has none). It sits outside `#quote-preview-pane`,
      `#quote-edit-pane` and every `.no-print`, and is not rendered at all when
      nothing is missing.
    Tests: `__tests__/pages/quotationRequiredNames.test.tsx` (every action × every
    missing combination, the tick, the pop-up, the print notice) and
    `__tests__/lib/quoteChecks.test.ts`; any test that saves, prints or
    downloads must name the customer first (several set-ups changed for that) — and, since 2026-12-19, give
    the quotation a หมายเหตุ when it must go straight on (an empty one is asked about, like any other lack).
  - **I — เครดิต (วัน), and the quotation paper (the owner, 2026-12-11; step 4.2 —
    built and tested; put on the page in step 4.3, step J below).** The quotation is to be
    printed like the owner's orange FlowAccount sample (but in the owner's own purple #462279, 2026-12-13), on the shared A4 sheet
    (§8g, "The sheet machinery is shared"). Step 4.3 (J below) swapped it in for
    the old `#quote-sheet`.
    - **The field.** `QuoteState.creditDays?` — how many days the customer has to
      pay — is a fourth box in section ① เอกสาร, after ยืนราคา (วัน): a text input
      (`id="quote-credit-days"`, `inputMode="numeric"`), digits only, three at most.
      **Optional like `noCompany`, for the same reason:** the key is written only
      when a number is typed and REMOVED when the box is emptied — never
      `undefined`, `null` or `NaN` (a `null` would survive the JSON) — through
      `withCreditDays` ([`creditDays.ts`](./app/quotation/creditDays.ts), pure,
      the same object back when nothing changes), so a quotation saved before
      this opens with the box empty, is never "unsaved" because of it, and saves
      with no such key. `emptyState()` does not carry it. It travels with the
      whole document — saved, kept in the browser draft, copied by "New Ver." —
      because all of those copy the state as it is. **A brand-new quotation
      starts at 30** (`DEFAULT_CREDIT_DAYS` in `creditDays.ts`; the owner,
      2026-12-15: "เครดิตในใบเสนอราคาให้ค่าเริ่มต้นเป็น 30 วัน"), put on by the page's
      `freshState` only (what makes every new document, the reset dialog's
      included) — and NEVER on `emptyState()`: every saved quotation, kept draft and new version is
      spread over `emptyState()`, so a 30 there would open an old quotation with
      30 in it. An old quotation stays without the key; a new version and a
      restored draft keep what their source / draft holds; emptying the box still
      removes the key.
    - **What the paper prints, from what** (`quotePaperParts(q)` in
      [`quotePaper.ts`](./app/quotation/quotePaper.ts), pure and unit-tested;
      [`QuotationPaper.tsx`](./app/quotation/QuotationPaper.tsx) hands the parts to
      `SheetPaper` with `idPrefix="quotation"`, `QUOTATION_PURPLE` = #462279 in
      `billingPaperStyle.ts` (the owner's colour, 2026-12-13; it was the sample's orange #f49739),
      `copyWords={null}` and `single`). Details box: เลขที่,
      วันที่ (dd/mm/yyyy), เครดิต, ยืนราคา (each "{n} วัน", — when it is not a
      number from 0 up; **ยืนราคา also names the day it runs to** — "30 วัน
      (ถึงวันที่ 14/01/2027)", the owner 2026-12-15 — = the quotation's date + that
      many days through `addDaysToDateString`, in the วันที่ row's own dd/mm/yyyy,
      only when the date is real and the days a whole number; otherwise the plain
      "{n} วัน". The label stays exactly "ยืนราคา" (the click-to-jump reads it);
      เครดิต is NOT dated — it runs from delivery or the invoice. The longest
      value, "999 วัน (ถึงวันที่ 31/12/2029)", measures about 137 px in CS ChatThai
      at 15 px against the 181 px of the box's value column, so it is one line),
      ผู้ขาย, then โทร. and อีเมล of the salesperson only when
      filled. Our block: `COMPANY.name` and its address with the line break it is
      stored with, so it prints on TWO lines, broken before ตำบล (the owner,
      2026-12-15; the sheet leaves an address with a break of its own above the
      district as it is — the accounting papers still break at อำเภอ), head
      office "00000", the tax id and the phone and e-mail. **The tax id is the
      fixed `COMPANY.taxId` = 0125569024424 on every quotation, old ones too**
      (the owner, 2026-12-15: "เลขประจำตัวผู้เสียภาษีของบริษัทในใบเสนอราคาให้ใช้เลขนี้"),
      never the quotation's own `companyTaxId` — that field, its type,
      `latestCompanyDefaults` and the company-defaults route are left as they
      were (an old document still carries it), it is simply no longer printed or
      edited. The form's "เลขผู้เสียภาษี (บริษัทเรา)" is read-only text
      (`data-testid="quote-company-tax-id"`, grouped 0-1255-69024-42-4 by
      `formatTaxId`, with the gray hint "เลขนี้ใช้กับใบเสนอราคาทุกใบ" — no
      `<input>`), and the folded seller summary always ends "เลขภาษี …" from
      `COMPANY.taxId`; the purchase order's paper prints that fixed number too (§8i).
      The phone and e-mail come from the quotation — never the
      English name. The customer: the
      COMPANY, or the contact when there is none (nothing typed, or the
      "ไม่มีบริษัท" tick even with a company still typed behind it); "ผู้ติดต่อ …"
      under the company's name only when both exist, and one last line
      "โทร. … · …" from the customer's phone and e-mail (just the one that is
      filled); no tax id (a quotation keeps none). **A contact's name prints with
      "คุณ" in front** (the owner, 2026-12-16: "ผู้ติดต่อ ชื่อบริษัทลูกค้า หรือ
      บริษัทซัพพลายเออร์ ให้ใส่คำว่า "คุณ" นำหน้าชื่อตลอด") — `withKhun` in
      [`personName.ts`](./app/lib/personName.ts), pure and display only: no space
      ("คุณพาคุเยน ชังกุ"); a name that already starts with a title (คุณ, นาย, นางสาว, ดร.,
      Mr …; see `PERSON_TITLES` / `ENGLISH_PERSON_TITLES`) is left as it is; blank stays
      blank. It is used in THREE places on THREE documents: here (the "ผู้ติดต่อ …"
      line, the customer's name when there is no company, and the first signature's
      "ในนาม …"), the purchase order's "ผู้ติดต่อ" row (under the details box of its
      paper, the supplier's contact; §8i) and the service job sheet's "ผู้ติดต่อ:" line (`allContacts`, the
      main contact and the additional ones). Never in an input, a picker, a list,
      what is saved, an e-mail, the file name, a company's name or the accounting
      papers (they print the company). The figures are the
      quotation's own arithmetic — `computeQuoteTotals` with the document's
      `totalsVersion` — every baht figure turned into satang by
      `Math.round(round2(x) * 100)`, the rounding the stored totals use, so an
      old quotation prints the satang its stored total has. One group (no
      sub-heading); each item: name ("-" when blank), quantity, unit, price, its
      own line discount, value = the line's net amount, the description as a
      detail line and the picture when not blank.
      **Where the picture prints is each item's choice** (2027-01,
      [`itemPicture.ts`](./app/quotation/itemPicture.ts)): `imagePosition`
      "right" (1, right of the spec — the default of a new line) / "name" (2,
      under the machine's name) / "below" (3, the picture row under the spec),
      and `imageSize` small 20×16 / medium 30×24 / large 40×32 mm. Both keys are
      OPTIONAL: absent reads as below + large, so a quotation saved before
      prints as it did, and opening it adds no key. A picture put on a line
      that never had one (product or upload) brings right + medium
      (`withNewPicture`). The item card shows the chips under the picture row
      (`ItemPictureLayout`) and a guide to the three places (`PictureLayoutGuide`).
      **Since 2026-12-15 (the owner) the table has SEVEN columns — no ภาษี and no
      หัก ณ ที่จ่าย** (#, รายละเอียด, จำนวน, the unit, ราคาต่อหน่วย, ส่วนลด,
      มูลค่า): the paper passes `taxColumns={false}` to `SheetPaper` (§8g), which
      leaves those two columns out of the heading, the `<colgroup>`, every row and
      every colSpan — on the real sheets and on the measuring copy — and gives
      their width (9.17 + 11.08 = 20.25 %) to รายละเอียด (18.4 → 38.65 %, the
      seven still add up to the nine's 99.99 %). The rows keep their `vatText` /
      `whtText` (the row type asks for them) but nothing draws them.
      **The ส่วนลด column goes too when no line has a discount — but only from what goes
      OUT** (the owner, 2026-12-16: "ถ้าไม่ใส่ส่วนลดเลยในแต่ละรายการสักรายการเดียว ก็ให้เอา
      ส่วนลดออก ตอนทำให้โชว์ก่อนแต่พอตอนเซฟหรือตอนพิมพ์ ให้ตัดออก"; also when only the
      BILL discount is filled in): `QuotationPaper`'s `discountColumn` (default true) goes
      to `SheetPaper`'s (§8g) and the table has SIX columns, its 11.08 % given to
      รายละเอียด (49.73 %; still 99.99 % in all). The page works it out — `discountColumn
      = hasLineDiscounts || (!forOutput && !isViewOnly)` — where `hasLineDiscounts` is
      `computeQuoteTotals(q).lineDiscountTotal > 0` (a discount typed but worth 0 baht
      counts as none) and `forOutput` is a UI state, never saved, true only while a
      print or an image PDF is being made: the column SHOWS while the quotation is being
      made (editing), is LEFT OUT while a saved quotation is only viewed (the screen shows
      the paper as it prints), in the print and in the image PDF; one line with a
      discount keeps it everywhere. `generatePdf` and `printPaper` switch `forOutput` on
      with `flushSync` BEFORE `prepareForPrint`, so the sheets are measured and cut
      without the column, then `paperToPdf` / `window.print()`; it is switched back in a
      `finally` (the PDF) or on `afterprint` (once) and again right after
      `window.print()` returns, for a browser that never fires it — harmless twice. The
      paper's own `beforeprint` re-measure runs after the switch, so it sees the same
      columns. **Not covered:** a print made straight from the browser (Ctrl+P, no
      button) — nothing switches the paper then, it prints as it is on screen (with the
      column while editing). The bill discount row (หักส่วนลด) and every figure are
      untouched. Tests: `quotationDiscountColumn.test.tsx` (page) and the
      `discountColumn` group in `accountingSheetPaper.test.tsx`. Totals:
      รวมเป็นเงิน, หักส่วนลด (only when the bill discount takes something off;
      "… 10%" when a percent), **ภาษีมูลค่าเพิ่ม 7%** (the owner, 2026-12-15 — one
      space, no space before the %; the "7" is worked out from `VAT_RATE` in
      `quotationTotals.ts`, rounded because `0.07 * 100` is 7.000000000000001, so
      the label and the arithmetic cannot disagree; with VAT off the row stays at
      0.00 but reads plain ภาษีมูลค่าเพิ่ม — no rate is charged; the accounting
      papers' row is unchanged; `quotePaperVatLabel.test.ts` moves the constant
      and watches the label follow), จำนวนเงินรวมทั้งสิ้น,
      ยอดจ่าย = the total — nothing else ("เหลือแค่คิดราคารวมภาษีตอนท้าย"): **no
      มูลค่าที่ไม่มี/ยกเว้นภาษี, no มูลค่าที่คำนวณภาษี and no หักภาษี ณ ที่จ่ายทั้งสิ้น
      row** (keys `exempt`, `taxable`, `wht`), with VAT on or off. `figures` still
      carries the numbers behind them (`exemptSatang`, `taxableSatang`, `whtSatang`),
      only no row prints them. The totals' tax group begins with the first of its
      rows that is there (`bn-trow-b1`, the 15.2 px gap) — "exempt" on every
      accounting paper, so they do not move, "vat" on the quotation's.
      หมายเหตุ: the conditions that have text, one
      "• label: value" each, then — after an EMPTY line — the note; each only when
      filled, and no หมายเหตุ on what goes OUT when neither is (while the quotation is
      being made the paper shows an empty one as a hint — the next bullet; the text is
      `quoteNoteText`, [`quoteNote.ts`](./app/quotation/quoteNote.ts)). Signatures: "ในนาม {customer}"
      ผู้สั่งซื้อสินค้า and "ในนาม {us}" ผู้อนุมัติ (three blocks since step K, below).
      Nothing on it is in English.
    - **An EMPTY หมายเหตุ is a click-to-fill hint while the quotation is being made, and never goes out** (the owner,
      2026-12-19: "ในใบเสนอราคาให้มีคำว่า หมายเหตุขึ้นไว้ก่อนด้วย ให้คลิ๊กกดไปใส่ได้ แต่ถ้าไม่ใส่ให้ขึ้นเตื่อนแต่ไม่บังคับต้องใส่
      และถ้าไม่ใส่ตอนเซฟก็ไม่ต้องมีในไฟล์ pdf"). "Empty" is ONE test, `quoteNoteText(q) === ""`
      ([`quoteNote.ts`](./app/quotation/quoteNote.ts), pure: the bullets + note builder moved out of `quotePaperParts`, byte for
      byte): no condition with text AND a blank note (spaces only is blank; one condition with text is enough to fill it).
      `quotePaperParts`, `quotePaperJump` and `quoteProblems` all read it, so the paper, the click and the warning cannot
      disagree. The page passes `QuotationPaper`'s `noteHint` = `!forOutput && !isViewOnly` — the scheme of `discountColumn`
      above — and `SheetPaper` (§8g) then draws, for an empty note, the label หมายเหตุ and ONE muted line "กดเพื่อใส่หมายเหตุ
      (ไม่ใส่ก็ได้ จะไม่ขึ้นในใบที่พิมพ์)" (`text-gray-400`) in a `.bn-note print:hidden` block that is also on the measuring copy
      (the sheets are cut with its room). `generatePdf` / `printPaper` switch `forOutput` on first (`flushSync`), so the PDF and the
      print are cut WITHOUT it — sheets and measuring copy — and it is back when `forOutput` is (also after a failed PDF); a viewed
      saved quotation never has it; a plain Ctrl+P hides it through `print:hidden`. **Nothing is written into `q.note`** (no
      schema change, nothing saved, the dirty fingerprint untouched). A click on it leads to the note's box:
      `quotePaperJump(...).note` is `"note"` when empty, `"conditions"` when filled, and `jumpTo("note")` focuses `#quote-note`
      (the textarea has that id, its label `htmlFor`, `redBox("note")` / `redLine("note")` and a gray line saying that an empty
      หมายเหตุ is left off the printed paper). The warning is the LAST `quoteProblems` entry
      `{ key: "note", text: "ยังไม่ได้ใส่หมายเหตุ (ไม่บังคับ)", target: "note" }`: it comes through the bar, the question
      before a PDF / print (พิมพ์ต่อ / ดาวน์โหลดต่อ goes on) and the red marks, never holds anything back (only
      `missingPartyNames` does) and the plain บันทึก asks nothing. Tests: `lib/quoteNote.test.ts`, `lib/quoteChecks.test.ts`,
      `lib/quotePaper.test.ts`, `pages/sheetPaperNoteHint.test.tsx`, `pages/quotationNoteHint.test.tsx`; the page tests that
      need "nothing is missing" now give their quotation a หมายเหตุ.
    - **Shared out of the page** so the paper can use them (a `page.tsx` exports
      only its page): the types
      ([`quoteTypes.ts`](./app/quotation/quoteTypes.ts): `QuoteItem`,
      `QuoteState`), `COMPANY` ([`quoteCompany.ts`](./app/quotation/quoteCompany.ts))
      and `formatPhone` ([`formatPhone.ts`](./app/quotation/formatPhone.ts)) —
      moved verbatim.
    Tests: `__tests__/lib/quotePaper.test.ts`, `quotationCreditDays.test.ts`,
    `quotationFormatPhone.test.ts`, `__tests__/pages/quotationPaper.test.tsx`
    (the paper rendered), the box in `quotationUsability.test.tsx` (typing,
    digits only, saving, emptying, an old quotation clean, a draft, New Ver.),
    and the customer's two new lines in `accountingSheetPaper.test.tsx`.
  - **J — the quotation paper on the page (the owner, 2026-12-12; step 4.3).** The
    old hand-built `#quote-sheet` — its markup, its own pagination, its print
    rules and its `quote-tbody` / `quote-header` / … ids — is deleted. The preview
    pane (`#quote-preview-pane`) holds
    `<div id="quote-paper" className={isViewOnly ? "" : "quote-preview-live"}>`
    with ONE `<QuotationPaper quote={q} jumps={!isViewOnly} ref={paperRef} />`,
    in the edit page and in view-only alike.
    - **Click to jump** is the paper's. `QuotationPaper`'s `jumps` makes
      `quotePaperJump(q, details)` ([`quotePaper.ts`](./app/quotation/quotePaper.ts))
      and hands it to `SheetPaper`'s `jump` prop (§8g): the customer block →
      `customer`; the ruled box's rows by LABEL (เลขที่ / วันที่ / เครดิต /
      ยืนราคา → `document`; ผู้ขาย / โทร. / อีเมล → `seller`; a label the map does
      not know jumps nowhere); the table head → `items`; each item's row and its
      picture row → `item:<id>`; the totals → `totals`; a filled หมายเหตุ → `conditions`, an empty one (the
      editor's hint, step I above) → `note`.
      The page's ONE handler on `#quote-paper` is as before
      (`closest("[data-jump]")`, then `jumpTo(target, target === "document" ?
      "quote-doc-no" : undefined)`), and the dashed outline is still CSS under
      `.quote-preview-live` only: view-only has neither the class, nor the click,
      nor the attributes (`jumps` false).
    - **พิมพ์ + บันทึก** (editing) / **พิมพ์** (viewing) — `printPaper()` (both the
      edit and the view-only branch of `handlePrint`): `markPrintTitle()`, then the
      paper is switched to its output form (`forOutput`, `flushSync` — no ส่วนลด
      column when no line has a discount, see the quotation paper above), then the paper's
      `prepareForPrint()` (web fonts and the pictures still loading; a rejection
      still prints), then `window.print()`; the paper goes back on `afterprint` and right
      after `window.print()` returns. The paper is the print root and brings
      its own stylesheets (step G above); the page keeps only its layout rules.
    - **ดาวน์โหลด PDF** — `generatePdf()` finds
      `#quote-paper [data-testid="quotation-paper"]`, switches the paper to its
      output form (`forOutput`, `flushSync`; back in a `finally`, a failing PDF
      too), awaits `prepareForPrint()`,
      and hands the paper to `paperToPdf`
      ([`paperPdf.ts`](./app/quotation/paperPdf.ts)), then saves
      `${quoteFileBase}.pdf`. `paperToPdf`: ONE A4 page per sheet of the ORIGINAL
      (`.bn-copy:not(.bn-copy-2) .bn-sheet` — never the hidden measuring copy),
      each sheet cloned into an off-screen container (`position:absolute;
      left:-10000px`, 210 mm wide, carrying the paper's own `className` so its
      stylesheet and the `bn-…` classes reach the clone; the clone leaves the
      `FitToWidth` wrapper, so the screen scale is not in the picture), shadow
      off, drawn by `html2canvas-pro` (scale 3, `useCORS`, white,
      `imageSmoothingQuality: "high"`) and put on the
      page as a JPEG at 210 × 296 mm (`BILLING_SHEET.heightMm`); one clone at a
      time, and the container is always removed (`finally`). `html2canvas-pro` and
      `jspdf` are imported only when the button is pressed. A paper with no
      sheet throws, and the page shows its toast "สร้าง PDF ไม่สำเร็จ กรุณาลองใหม่".
      **The signature pictures are resampled first** (the owner, 2026-12-15: in
      the PDF their strokes were jagged, on screen smooth): html2canvas draws an
      `<img>` with ONE `drawImage` at a canvas's default smoothing quality
      ("low"), and a one-step shrink of thin pen strokes aliases. So before a
      sheet's clone is drawn, each `img[data-bn-signature]` OF THE CLONE (never
      the paper's own) goes through `resampleImgForCanvas`
      ([`resampleImage.ts`](./app/quotation/resampleImage.ts)): once it is
      loaded and laid out in the container, its box (`getBoundingClientRect`,
      `object-fit: contain` applied to its natural shape) × the scale, rounded,
      is the size it will occupy on the canvas; it is fetched again with CORS
      (`crossOrigin = "anonymous"` before the src, as `useCORS` does), drawn in
      halving steps (each at most ×0.5, then one last step to the exact size)
      onto canvases with smoothing on at `"high"`, and the last canvas, as a
      PNG data URL, becomes its `src`, with its CSS size set to those pixels
      over the scale (no max-width/height, `object-fit: fill`) so html2canvas
      draws it 1 : 1. The picture fetched is a WIDER copy first
      (`widerCloudinarySrc`: the page's 480 px `cloudinaryResized` picture would
      be enlarged on a 540 px canvas, so the PDF asks Cloudinary for twice the
      canvas width, at most 2000, as `f_auto,q_auto:best,c_limit,w_…`, only for
      a first segment of exactly the shape `cloudinaryResized` writes), and the
      contained size and target are worked out again from what came back; when
      there is no such URL, or the wider fetch fails or times out, the picture
      the clone shows is fetched as before. Any failure (not loaded, no box,
      both CORS fetches fail, no 2d
      context, tainted canvas) leaves that picture exactly as it was — it never
      throws, the PDF still comes out. `imageSmoothingQuality: "high"` also
      helps the item pictures html2canvas shrinks itself. Scale 3 is 2381 px
      for the 210 mm sheet (about 8 million pixels a sheet; the page JPEG stays
      at 0.95). Tests: `quotationPaperPdf.test.tsx` and `resampleImage.test.ts`.
    - **What left the page:** the `FitToWidth` wrapper (it is inside the
      paper), the hand-built pagination, and the imports `bahtText`, `COMPANY`
      and `formatPhone` — the page's form still has its own labels. The golden
      file `__tests__/pages/fixtures/quotationSheetBeforeStepF.html` went with the
      sheet. The missing-names notice (step H) now hides `#quote-preview-pane`.
    Tests: `__tests__/pages/quotationPaperPdf.test.tsx` (new — the PDF's pages,
      clones and clean-up, with html2canvas-pro and jspdf mocked, and the real
      paper), the `jump` group in `accountingSheetPaper.test.tsx`,
      `quotePaperJump` in `quotePaper.test.ts`, `jumps` in
      `quotationPaper.test.tsx`, and the page tests that used to read
      `#quote-sheet` (`quotationPreviewLayout`, `quotationPrint`,
      `quotationFormPolish`, `quotationAddProduct`, `quotationConditionPresets`,
      `quotationConditionsHeading`, `quotationCustomerSearch`,
      `quotationRequiredNames`, `quotationSignatureBlock`,
      `quotationSummaryBar`, `quotationUsability`) now read the paper. vitest
      lays nothing out, so the layout was checked on 2026-12-13 in headless
      Chrome: the paper alone in a page that copies the pane, printed, and
      `paperToPdf` run in the browser, on four quotations — one item as in the
      owner's sample (1 sheet), 25 items (3 sheets), 6 items with pictures (2
      sheets), and one with a percent bill discount, a line discount, two
      conditions and a note (1 sheet). The print and the image PDF both have
      exactly one page per sheet and no blank page at the end; the pictures
      are in the image PDF too. (The sample's orange triangle at the top right
      was drawn here, then taken off at the owner's word on 2026-12-13.)
      Against the sample, the title, the top rule of the details box, every column and
      total of the table and the signature lines are within 0.5 pt. One
      difference is left as it is: the box has one more row (ยืนราคา), so its
      bottom rule is one row lower than the sample's. (The logo sat BESIDE the
      company's name, as on every accounting paper, until the owner's new
      PROFINLAB logo went ABOVE the name on 2026-12-16 — the quotation first (the
      purchase order, the job sheet and, on 2026-12-18, the five accounting papers
      followed),
      `SheetPaper`'s `logoAbove` / `.bn-logo-above` (the quotation's OWN logo since
      step E.3 — see "The logo on the quotation"), placed as in the sample, so
      everything under the heading now starts where the sample has it; it used
      to be about 55 pt higher.) Check again whenever the print CSS changes.
  - **K — the signatures (the owner, 2026-12-13; step 5.2).** The paper's foot
    carries THREE blocks in ONE row, left to right: **ผู้สั่งซื้อสินค้า** ("ในนาม
    {customer company or contact}"; the customer signs by hand — a row of plain
    dots, no brackets, under the line), **ผู้เสนอราคา** (no "ในนาม" line; the quotation's
    salesperson) and **ผู้อนุมัติ** ("ในนาม {us}"). The first has a sign box AND
    a date box (a blank "วันที่" line for the customer to date). The last two
    are ONE sign box each, with **no date box, no "วันที่" and no date text** (the
    owner, 2026-12-13, after seeing the paper in Chrome: "เอาวันที่ข้างๆ ผู้เสนอราคากับ
    ผู้อนุมัติออก"): the person's picture over the line, their name under it, then
    the role. A person with no picture still gets the name, the
    line above left empty; no approver picked = a blank block (the dots). The
    quotation's date is in the วันที่ row of the ruled box, as ever.
    **The name rows (the owner, 2026-12-15: "เอาวงเล็บออก เพิ่มจุดไข่ปลา แล้วเพิ่มระยะห่างระหว่างบรรทัด")**:
    no row has brackets any more — a name prints as it is ("ภูมินทร์ ล้อมวงศ์", for
    the salesperson AND the approver, so the three blocks look alike), and a blank
    row (the customer's always; the salesperson's / approver's when they have no
    name) is a row of 64 plain dots (`BLANK_NAME` in `SheetPaper.tsx` — CS ChatThai's
    "." is 2.88 px at 15 px, so 62 fill the 180 px sign box; the row is
    `nowrap` + `overflow: hidden`, so the customer's 128 px box is filled right
    across too, and nothing wraps). The spacing is the 3-block foot's alone
    (`.billing-paper.bn-single .bn-sign-3 …`; the two-block foot keeps its 4.7 px
    `p` margin): the name row sits 12 px under the sign line, the role 8 px under
    the name, and the customer's วันที่ label 12 px under its line so it stays level
    with the dots beside it. To keep the foot where it was, the room above the
    line went from 75.3 to 64.7 px (75.3 + 4.7 + 4.7 = 64.7 + 12 + 8 = 84.7): the
    role line still ends at 1082.6 px, 7.2 px above the page number (1089.8 px) —
    and a signature picture (at most 64 px tall) still fits its room.
    - **The document** ([`quoteTypes.ts`](./app/quotation/quoteTypes.ts)): five
      optional keys — `sellerSignatureUrl`, `hideSellerSignature` (`true` or
      absent, NEVER `false`), `approverId`, `approverName`,
      `approverSignatureUrl` — written only when they hold something and REMOVED
      otherwise (never `undefined` / `null` / `false`), so a quotation saved
      before them opens with the same fingerprint and is not "unsaved".
      [`signatures.ts`](./app/quotation/signatures.ts) is the one place that
      writes them (`withSellerSignature`, `withHideSellerSignature`,
      `withApprover`, `withDefaultSignatures`, `signatureOf`); each returns the
      SAME object when nothing changes. The pictures are SNAPSHOTS of the
      address the person had when picked: changing a salesperson's picture later
      changes no saved quotation, a deleted person leaves old quotations as
      printed, and they are never in `uploadedImages`.
    - **The form** (the ผู้เสนอราคา section): the salesperson picker (its trigger
      has the id `quote-seller-pick`) now also sets or removes
      `sellerSignatureUrl` from the person's row (typing in the name box
      touches neither the id nor the picture); a checkbox "ไม่แสดงลายเซ็นผู้เสนอราคา"
      (off by default); under it a hint that says what is TRUE, only once the
      salespeople list has arrived, never with the tick on, no id or a snapshot
      already held: "พนักงานขายคนนี้ยังไม่มีรูปลายเซ็น — จะเว้นเส้นให้เซ็นมือ" when the
      person has no picture on file (or is no longer listed), but
      "ใบนี้ยังไม่มีรูปลายเซ็นของพนักงานขาย — จะเว้นเส้นให้เซ็นมือ (เลือกพนักงานขายอีกครั้งเพื่อใส่รูปลายเซ็น)"
      when they HAVE one and this quotation (saved before 5.2) holds no copy — picking
      the same person again takes the copy (the dropdown calls `onChange` for the
      row already chosen, which also resets the name, phone and e-mail from the
      person's row, as every pick does); and a ผู้อนุมัติ picker
      (`SearchableDropdown`, id `quote-approver`): "ไม่ใส่ลายเซ็น (เซ็นมือ)" first
      — it removes all three approver keys — then every salesperson ก→ฮ
      ("มีรูปลายเซ็น" / "ยังไม่มีรูปลายเซ็น — จะเว้นเส้นให้เซ็นมือ"); an approver the
      list no longer has stays a row by the name saved. The collapsed section's
      summary adds "ผู้อนุมัติ {name}". The page fetches
      `GET /api/salespeople/default-approver` once (silent on any failure) and,
      as the page's OWN change (`setQAuto` — so it never makes the quotation
      "unsaved" nor a draft), gives a NEW quotation (`isFreshRef`) the remembered
      salesperson's picture and the default approver, only where the document has
      none (`withDefaultSignatures`). `signaturesLockedRef` stops it for good once
      the admin has picked an approver (even ไม่ใส่ลายเซ็น) or a draft was
      restored, so a late answer never undoes a choice; a saved, reopened or
      New-Ver. quotation is never filled. View-only has no form, so no picker. The
      logo of a NEW quotation works the same way (the library's default,
      `logoLockedRef`) — see "The logo on the quotation".
    - **The paper** ([`quotePaper.ts`](./app/quotation/quotePaper.ts)): the three
      `SheetPaperSignature`s (§8g). Only an address that passes `isSignatureUrl` is
      printed (a saved document is client data; the paper goes to a customer). A
      picture with no approver NAME is not printed; the salesperson's picture, if
      one was snapshotted, prints even with no name; "ไม่แสดงลายเซ็นผู้เสนอราคา"
      leaves the picture off but keeps the name. Blocks 2 and 3 carry
      `dateBox: false` (and no date text at all); block 1 leaves `dateBox` out,
      which is a date box.
      `quotePaperJump(...).signatures` is `[undefined, "seller", "seller"]`: a
      click on the ผู้เสนอราคา or ผู้อนุมัติ block opens the seller's section and
      puts the cursor in it; the customer's block (signed by hand) leads nowhere.
    - **The server** ([`api/quotations/route.ts`](./app/api/quotations/route.ts)):
      on save, `sellerSignatureUrl` / `approverSignatureUrl` that are not
      `isOurSignatureUrl` (`salesStore.ts`, now exported — the shape AND our
      cloud; nothing is accepted while `CLOUDINARY_CLOUD_NAME` is unset) are taken
      out of `data` (any non-text value too) and the save goes on. It is the only
      save path (`[id]` is GET/DELETE).
    - **Layout** (`.billing-paper.bn-single .bn-sign-3 …` in
      `BILLING_PAPER_CSS`, never `PAPER_PRINT_CSS`; every new line sits under
      `.bn-single` — the accounting papers' hash tests ignore those lines and so
      prove nothing else moved): the customer's block is 220 px — sign box 128 px,
      8 px, date box 84 px; the salesperson's and the approver's (`.bn-sig-solo`)
      are ONE sign box of 180 px each, the picture centred over it. The row is
      `space-between` across the 697.7 px content width, so the two gaps are
      (697.7 − 220 − 180 − 180) / 2 ≈ 58.85 px; above each line a room of 64.7 px
      (it was the sample's 75.3 px, the old pair's margin; the owner's 12 px under the
      line and 8 px under the name, 2026-12-15, took 10.6 px of it — see "The name
      rows" above) holds the picture (at most 64 px tall, own proportions; the date
      box's room is empty);
      the customer's "ในนาม …" may run on over the salesperson's empty party line
      (up to 440 px, within block 1 + gap + block 2), every other party line
      ("ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด" is ≈ 169 px, inside the 180 px) and name
      is one line, cut with "…". The tallest
      block ends ≈ 1082.6 px (944.5 + 17.475 + 64.7 + 1 + (12 + 17.475) + (8 + 17.475)),
      7.2 px clear of the page number (1089.8 px) and far above the sheet's foot
      (1118.7 px). vitest lays nothing out: the layout was looked at in Chrome
      on 2026-12-13 (the date still on it, then taken off); check it again with
      real names and pictures, printed and as the image PDF, whenever this CSS
      changes.
    Tests: `quotationSignatures.test.ts` (the pure helpers),
      `quotationSignatures.test.tsx` (the page: defaults, locks, pickers, tick,
      saved / old / view / New Ver., `uploadedImages`, clicks),
      `quotePaper.test.ts`, `quotationPaper.test.tsx` and
      `quotationSignatureBlock.test.tsx` (the three blocks, the jump),
      `accountingSheetPaper.test.tsx` (the three-block markup, `prepareForPrint`,
      the CSS rules; its hash tests are unchanged), `api/quotations.test.ts`,
      `salesStore.test.ts` (`isOurSignatureUrl`), `imageReferences.test.ts`,
      `missingImages.test.ts`.

**The saved list (`/quotation/saved`)** lists the saved quotations, with a
search box and a **date range** — it was a tab of the old `/billing/saved` until
that went (schema v55, §8g). Each row shows its last save and, within 30 days
of the nightly purge, says so (`daysUntilPurge`, `lib/quotationRetention.ts`;
the old list counted down from 30 days for every row). Filtering is
[`app/lib/savedDocFilter.ts`](./app/lib/savedDocFilter.ts), not inline in the
page, because two rules there decide what a bulk delete can reach:
- **The range is a Bangkok calendar day**, via `savedOnBangkokDate`. `createdAt`
  is a UTC instant, so `createdAt.slice(0, 10)` files a document saved at 06:00
  in the office under the *previous* day and drops it out of a filter for the
  day the admin watched it being made. A row whose date cannot be read is shown
  when no range is set and hidden once one is — "delete this range" must not
  sweep up a document that could not be shown to be in it.
- **A bulk delete only ever touches rows on screen** (`visibleSelection`). The
  tick survives a filter change, so without this an admin who ticked 40 rows,
  narrowed the dates and pressed ลบที่เลือก would delete documents he was no longer
  looking at. The selection bar says how many ticked rows the filter is hiding.

`เลือกทั้งหมด` ticks the filtered rows up to `BULK_DELETE_MAX_ITEMS` (100) and
**announces the remainder** rather than trimming quietly — each delete is its
own sequential request. Deletes run one at a time because partial success is
possible (one already gone, a dropped connection), and a refusal is
reported **by document number with the server's reason** (a `role="alert"`
block that stays on screen), not folded into a count. Refused rows stay in the
table and stay ticked. Images freed across the whole sweep are pooled,
**de-duplicated** (an "แก้ไข (New Ver.)" clone reuses its original's image URL)
and handed to `ImageDeleteConfirmDialog` once.

**docNo (quotation number) ledger:** format `QT<YYYYMMDD>-NN`, the trailing
number starts at `DOCNO_START` (22) each day ([`quotationNumber.ts`](./app/lib/quotationNumber.ts)).
Issued numbers are recorded in `used_docnos` — a ledger **separate** from
`quotations` so a number stays reserved (~2 days) even after its quote is
deleted/auto-purged. Save + reserve run in **one transaction**
(`saveQuotationAtomic`, `SELECT … FOR UPDATE` on the ledger row): a docNo owned by
a *different* quote aborts with 409, and the quote can never be persisted without
its reservation — so the "one live number" invariant holds under failure and
concurrency. A Vercel Cron (`/api/quotations/cleanup`, gated by `CRON_SECRET`) purges
quotations past `RETENTION_DAYS` **and expired `alert_snoozes` rows**
(`purgeExpiredAlertSnoozes` in `crmStore.ts`, `snoozesPurged` in the log line),
plus login lockout rows whose window has ended (`purgeExpiredLoginFailures`,
`loginFailuresPurged` — §10), and — since Q7.2 — sends the owner the 30-day notice before
accounting documents are deleted (`sendRetentionNotices`, its own `try/catch`), and — since Q7.3 — deletes the sets that
notice announced 30 days earlier (`runRetentionDeletes`, its own `try/catch`; §8g Q7).
That purge is one day conservative on purpose — it deletes with `<` against
today's Bangkok date, a strict subset of the `snoozeUntil <= today` the alert
queries already treat as spent, so no alert can reappear early because of it.
`service_logs` (real service history) and `used_docnos` (kept for
conversion-rate analytics) are deliberately not swept.

**No PDF of an unsaved document — on every document page.** ⬇️ ดาวน์โหลด PDF
saves first (quotation, PO, service job), and a save that does not
land — an error, no connection, or a number the ledger refused with no free one
to move to — stops there with a Thai toast; nothing is rasterised. The PDF is
the copy the customer keeps: made anyway, the customer would hold a number the
system does not have, free to be issued again to someone else. The quotation
save used to be "best-effort".

**Retention is 2 years (`RETENTION_DAYS = 730`), not 30 days.** This business's
sales cycle runs for months to years, so the old 30-day window purged the
quotation right about when the customer decided to buy — leaving the sale form's
quotation picker (§8a) empty exactly when it mattered. The ledger's own window is
separate and much shorter by design (a docNo is date-prefixed, so it only has to
outlive its own day) and must never be widened along with it; in practice the
cron no longer calls `purgeOldDocNos` at all — `used_docnos` is kept for
conversion-rate analytics, and the function remains for manual use.

> Consequence: `listQuotations()` gained **server-side search**. Its
> `LIST_SAFETY_LIMIT = 2000` cap used to be justified by the 30-day purge; with
> 2 years of quotations the cap can genuinely be hit, and older-but-still-live
> quotations would fall off the bottom of the list unseen. `GET /api/quotations`
> therefore accepts `?search=` (matched in SQL against `docNo` and the customer
> company/contact inside the `data` JSON, with `!` as the LIKE escape char) and
> `?limit=`. Both are optional — omitting them behaves exactly as before. Filter
> the picker through these params; do not raise the cap.

**Two arithmetics — `totalsVersion` (2026-10-07).** The original
`computeQuoteTotals` carries full precision from row to row and rounds only on
paper, so with a bill-level **%** discount a sheet could print rows that do not
add up: 1 × ฿100.37 less 3% printed หลังหักส่วนลด 97.36 + VAT 6.82 = 104.18 over
a ยอดรวมสุทธิ of 104.17. Version 2 settles **every** figure to the satang as it
is made (each line's gross, every sum, the bill discount, the VAT base, the VAT,
the total), so each printed row is the number the next one was computed from.
It is opt-in **per document**, by a `totalsVersion: 2` key in the document's own
`data` blob:
- The quotation and PO builders stamp `CURRENT_TOTALS_VERSION` on every
  **fresh** document (a new page, `?new=1`, `?type=…`, the reset button).
- A document that **continues** another keeps that one's arithmetic, because
  the two must agree to the satang — and with a % bill discount the two
  arithmetics differ by a satang on roughly one document in four:
  - "แก้ไข (New Ver.)" (the in-place button and `?action=clone`) and a PO's
    ออกใบใหม่แทนใบนี้ carry the source's `totalsVersion` over untouched.
- It is **deliberately not in `emptyState()`**: every reopened document is
  spread over `emptyState()`, so putting it there would silently move the
  totals of every document already sent to a customer. A blob without the key
  computes bit-for-bit as before, forever — the stored `totalAmount`, the
  ledger and every re-download included. `quotationTotals.test.ts` pins that
  against a frozen copy of the old function over 2,000 random documents.
- Everything that computes a document's money passes its blob, so it follows
  the document's version without being told: the builders, the saved lists,
  and the quotation → sale conversion
  (`buildLineDrafts({ …, totalsVersion })`).
- `computeLineTotal(item, totalsVersion?)` takes the version as a 2nd
  argument, so never pass it bare to `.map()` — the index would arrive as the
  version and line 2 would compute as version 2.

**A version suffix is read only after a digit** (`splitDocNoVersion` in
`quotationNumber.ts`): "QT050926-23v2" → base "QT050926-23", version 2. The old
`/(?:-V|v)\d+$/i` matched the "V" of the **INV** prefix, so New Ver. of a
hand-typed "INV001" became "INv2". No lookbehind in that regex: older iOS Safari
cannot parse one and the whole page would fail to load.

### 8a. Sales records → line items (schema v33)
A sale is **two** tables: `sales_records` (one row per bill) and
`sales_record_items` (one row per product line — `productId`, `productName`,
`categoryId`, `qty`, `unitPrice`, `totalAmount`, `costAmount`, `sortOrder`, and a
nullable `quotationItemId` naming the QuoteItem it came from). FK
`fk_sri_sales → sales_records(id) ON DELETE CASCADE`.

**Why the child table exists:** before v33 a bill *was* the single
`sales_records` row, with one `productId` and one `categoryId`. A bill of several
different machines therefore attributed **all** of its revenue to one product and
one category, so "สินค้าขายดี" and "รายได้ตามหมวดหมู่" were wrong for every
multi-machine sale. `getTopProducts` / `getRevenueByCategory` now group by the
line items (`LEFT JOIN` + `COALESCE` so lines with no product/category still land
in the existing `"ไม่ระบุสินค้า"` / `"ไม่ระบุหมวด"` buckets rather than
disappearing; `deals = COUNT(DISTINCT COALESCE(sr.dealId, salesRecordId))`, one
bill = one deal — and since v51 every delivery of one customer PO is still that
one deal, §8g step 5; a credit note's negative sale is never a deal, §8g step 8).

- The scalar columns on `sales_records` are still filled, because the overview
  cards and exports read them: `qty`/`totalAmount`/`costAmount` = the **sums**
  over the lines, and `productId`/`productName`/`categoryId`/`unitPrice` = the
  **main** line (highest `totalAmount`, ties broken by lowest `sortOrder`).
  Revenue attribution must never be read from them again.
- **Lines read back as stored.** `mapRow` ([`saleLineItemStore.ts`](./app/lib/saleLineItemStore.ts))
  no longer clamps: a credit note's price-cut line (qty 0, a negative amount) and its
  returned-goods line (a negative qty) come back as they were written. Only a missing
  or unreadable value falls back (qty 1, money 0). The WRITE side still clamps
  (`cleanItem` / `replaceLineItemsForSale`: qty >= 1, money >= 0), so a hand-typed sale
  never holds a 0 or a negative line.
- **A sale a document made keeps its stored quantity.** A debit note's sale holds
  qty 0 (value added, no units), and `cleanInput` lifts every quantity to 1 or more.
  `updateSalesRecord` therefore writes the STORED quantity (`Number(existing.qty)`, 0
  allowed) to the row and to its single line whenever `accountingDoc` is set. The "did
  it change?" test still reads the cleaned values: an old tab that posts 1 for a stored
  0 is no change, a real 2 is a 409. `recalcSaleTotalsTx` sums the lines' qty with a
  floor of 0 (it was 1, so a bill of only qty-0 lines turned into 1).
- Bootstrap backfills one line item per pre-existing sale, reusing the **sale's
  own id** as the line item's id — deterministic, so two instances booting at
  once collide on the PK instead of inserting a second line (which would double
  that sale's historical revenue). Purely additive and idempotent: it never
  UPDATEs or DELETEs, so no historical figure moves.
- `sales_records.quotationId` (v33, `idx_sr_quotation`) links a sale back to the
  quotation it was converted from. It is a **soft link with no FK** on purpose:
  the retention cron hard-deletes quotations, and an FK would either block that
  purge or cascade revenue rows away with it. A sale whose quotation is gone
  reads and edits normally — `quotationRef` (the docNo as text) is always stored
  alongside, and the UI degrades to a disabled "ใบเสนอราคาถูกลบแล้ว" button, not
  an error page.

**`POST /api/admin/sales` is atomic — there is no HTTP 207 any more.**
`createSaleWithLineItems` writes the sales record, every line item and every
`customer_equipments` row inside ONE `withTransaction`; the old flow (commit the
sale, then loop `addEquipment`) could leave a committed sale with only some of
its machines, and the 207 "partial success" response it needed is gone. Either
201 with the whole bill, or nothing is written. `withTransaction` retries its
callback up to 3×, so every UUID is minted **inside** the callback. The legacy
flat single-product payload is still accepted and normalized into exactly one
line item — a sale with no line item would silently vanish from the reports.

Three read-only lookups, all behind `requireAuth()` and all **advisory** (task
5.4 / D12–D13): they feed warnings the user can confirm past, so they must never
fail a save.

| Route | Answers |
| ----- | ------- |
| `GET /api/admin/sales/[id]/items` | the line items **and** machines of one bill, plus its `quotationId`/`quotationRef` — loaded lazily when a sales-table row is expanded, not for every row on page load |
| `GET /api/quotations/[id]/sold` | which lines of a quotation are already sold, summed **across every sale** that references it (a customer taking the remaining machines a month later creates a second sale against the same quote). Never 404s: an unconverted — or purged — quotation is an empty list |
| `GET /api/admin/equipments/serial-check?serials=a,b` | serials already present in `customer_equipments` (trim + case-insensitive, same identity rule the equipment writer uses). Duplicates are **legal** (resale, re-registration), so this only opens a confirm dialog |

### 8b. The two cost definitions — never read them interchangeably ⚠️
The dashboard plots two reddish series that mean **different** things, and they
are *supposed* to differ:

```
sales_records.costAmount   ( = RevenueByPeriod.cost — Chart 1 "ต้นทุนสินค้า" )
  =   SUM(sales_record_items.costAmount)                            per-line product cost
  +   SUM(sale_cost_items.amount WHERE costType <> 'product_cost')  ค่ารถ / ค่าขนส่ง / ค่าคอม
  EXCLUDES the `expenses` table (ค่าเช่า / เงินเดือน / ค่าน้ำ-ค่าไฟ)

RevenueByPeriod.expense    ( Chart 2 "รายจ่าย" )
  =   cost  +  SUM(expenses.amount)      i.e. ต้นทุนสินค้า + รายจ่ายบริษัท
```

Chart 1 is "every cost typed into the sale itself"; Chart 2 adds company
overhead. The dashboard states this in a permanent Thai note under the charts, so
a reader comparing the two bars isn't left guessing. `profit` is always computed
from the **raw** values — `revenue - cost - rawExpense` — never from `expense`,
which already contains `cost` (that would double-count it).

Product cost lives on the **line item**, and only there:

- New write paths never create a `product_cost` row in `sale_cost_items`;
  `addCostItem` refuses one (`ProductCostIsPerLineError`), and the UI aliases
  (`product` → `product_cost`, `labor` → `service_visit`) exist so such a value
  can't fall through to the bill-level `other` bucket and be counted twice.
- Legacy `product_cost` rows are **kept as history** (cost data is never
  auto-deleted) but are **never summed**: the v33 backfill already moved that
  money onto the line item, so counting both would double the product cost —
  and silently restate every profit/margin figure that reads `costAmount`.
- `getCostItems` therefore hides those legacy rows and reports
  `SUM(sales_record_items.costAmount)` as **one synthetic `product_cost` entry**
  under the derived id `product-cost:<saleId>`. The cost form thus reads back
  exactly the number that is counted (GET → save → GET is a fixed point);
  showing a legacy row instead would re-submit a number nobody counts and revert
  the last correction on the very next save.
- Cost writes are **absolute**, never `costAmount + delta` (a delta can't survive
  a `withTransaction` retry), and `recalcCostAmount` / `recalcSaleTotals`
  re-derive the cached totals under `SELECT … FOR UPDATE` on the sale row.
- **A credit note's sale takes no cost write.** `POST …/costs`, `PUT` / `DELETE
  …/costs/[costId]` and `PUT …/costs/sync` call `refuseCreditNoteSale`
  ([`salesDashboardStore.ts`](./app/lib/salesDashboardStore.ts) — the same 409 as
  `updateSalesRecord`, "รายการนี้มาจากใบลดหนี้ …") after the 404 and before any write;
  `GET …/costs` stays open. `PUT …/costs/sync` answers 404 `{ error: "ไม่พบรายการขาย" }`
  for a sale that is gone (400 stays for a body that is not an array). The commission
  screen's own cost path (`applySaleCostEditTx`) is not touched.

### 8c. The manual task board (schema v35, charset fixes v36) — not an alert
The alert feed shows only what the *system* computed. The task board is the
opposite: notes the owner writes for themselves ("โทรหาเจ้านี้", "ทำใบเสนอราคา
ให้เจ้านั้น"). It has its own page, **`/crm/tasks`** ("สิ่งที่ต้องทำ",
[`app/crm/tasks/page.tsx`](./app/crm/tasks/page.tsx)), not a block on the alerts
page — `/crm/alerts` only links to it (in its header and in a card at the end of
the feed), badged with `dueTaskCount`. Nothing on the board is ever created,
completed or deleted by the system, it is not part of the alert tab strip, and
it **never writes to `alert_snoozes`** — a task has no snooze. Store:
[`app/lib/taskStore.ts`](./app/lib/taskStore.ts); UI: `TaskBoardSection` /
`TaskRow` / `TaskQuickAdd` / `TaskFormModal` / `TaskLinkChips` /
`TaskTopicManagerModal`.

Three tables, **no foreign key on any of them**:

| Table | Key | Indexes |
| ----- | --- | ------- |
| `task_topics` | `id INT` PK | `idx_tt_active_sort (isActive, sortOrder)` — "active topics in the order the admin arranged" |
| `crm_tasks` | `id VARCHAR(36)` PK | `idx_ct_status_due (status, dueDate)` (the bell's count), `idx_ct_topic (topicId)` (the topic filter), `idx_ct_createdAt` (ordering the undated tasks) |
| `task_links` | composite PK `(taskId, targetType, targetId)` | `idx_tl_target (targetType, targetId)` |

- Topics are **rows, not an enum** — the owner adds/renames/recolours/reorders
  them at runtime. `color` stores a **token** (`blue`, `amber`, …) that the UI
  maps to a class; a raw CSS value from a user must never reach a `class`/`style`
  attribute. Retiring a topic is `isActive = 0`; `DELETE` is refused (400,
  `TopicInUseError`) while any task — pending *or* done — still references it.
  The five default topics are seeded only while the table is **entirely empty**,
  so a deploy never resurrects a deleted topic or re-asserts a renamed one. The
  emptiness check is a **separate `SELECT`** followed by a plain multi-row
  `VALUES` insert — never one `INSERT … SELECT … WHERE NOT EXISTS (SELECT … FROM
  task_topics)`, which reads the table it writes (a restricted shape in MySQL,
  and one whose result depends on the optimizer). If that insert fails with a
  "someone else got there first" error, the table is **re-checked**: standing
  down is only correct when the rows are actually there, or the board silently
  ends up with no topics at all and the version is stamped anyway.
- **`task_topics.icon`, `task_topics.name`, `crm_tasks.title/detail` and
  `task_links.label` pin `utf8mb4` explicitly** (v36). Every other column in
  `db.ts` inherits the database default, which has never mattered because Thai
  is 3 bytes — an emoji is 4. On a `utf8mb3` default an unpinned column rejects
  the whole INSERT under the strict `sql_mode` TiDB ships with (ERROR 1366
  `Incorrect string value: '\xF0\x9F…' for column 'icon'`) and silently stores
  `?` without it. Any new column meant to hold what a person types should pin it
  too.
- `crm_tasks.dueDate` is **nullable on purpose**: "call this customer back
  sometime" is a complete task. Listing order is overdue → due today → due later
  → undated (newest first).
- `task_links.targetType` ∈ `TASK_LINK_TARGETS` (`customer` | `equipment` |
  `quotation` | `document`), keyed exactly like `alert_snoozes
  (alertType, referenceId)`.

**Why the links are soft, `taskId` included.** Link targets die independently of
the task: quotations are hard-deleted by the 2-year retention cron (§8), so an FK
on `targetId` would either block that purge or (with `ON DELETE CASCADE`) destroy
the link — and with it the only record of what the task was about. A link must
never take a task down with it. The same reasoning already governs
`sales_records.quotationId` (§8a). Leaving `taskId` unconstrained too keeps **one
rule for the whole table** and costs exactly one explicit DELETE: `deleteTask`
drops that task's own link rows inside the same `withTransaction`. Nothing here
is ever cleaned up automatically — a link whose target has been purged is
**kept** and rendered as "ถูกลบแล้ว".

**`label` is a snapshot taken at link time and is deliberately never re-synced.**
Display prefers the target's *current* name while the target still exists and
falls back to the stored label once it is gone. That fallback is the entire
point: it is what keeps a chip readable after its target has been deleted or
purged. Do not "fix" it into a live lookup.

| Route (all `requireAuth()`) | What it does |
| --------------------------- | ------------ |
| `GET /api/admin/tasks` | board listing, `?topicId=&status=&limit=`, each task's links attached. Filtering is a **view** — it writes nothing |
| `POST /api/admin/tasks` | create a task **plus all of its links** in one transaction. The topic must exist and still be active |
| `PATCH /api/admin/tasks/[id]` | edit fields, flip `status` (done/pending), and/or **replace the whole link set**. An absent field is left alone; `dueDate: null`/`""` clears it |
| `DELETE /api/admin/tasks/[id]` | permanent, confirm-gated in the UI; drops this task's link rows in the same transaction and never touches the targets |
| `GET /api/admin/task-topics` | active topics (`?includeHidden=1` for the manage-topics modal) |
| `POST /api/admin/task-topics` · `PATCH /api/admin/task-topics/[id]` | add / rename / re-emoji / recolour / hide-restore (`isActive`) |
| `PATCH /api/admin/task-topics/reorder` | the whole new order in one transaction; unknown ids are ignored so a stale tab can't break it. The static segment wins over the sibling `[id]` route |

**How the page looks and behaves.** The page header owns the title and its one
sentence; `TaskBoardSection` adds none of its own — no second title, no
"บันทึกเอง" stamp (every task here is written by the admin, so it says
nothing), no frame. Its rows sit on the page's gray like the `/crm/alerts` rows
do, and the buttons reuse `PRIMARY_BUTTON` / `SECONDARY_BUTTON` from
[`app/crm/alerts/alertStyles.ts`](./app/crm/alerts/alertStyles.ts) (import them,
never copy them). A topic is told by a small dot (`TOPIC_DOT`: one static class
per colour token, an unknown token is slate; it lives in
[`taskBoardStyles.ts`](./app/components/taskBoardStyles.ts) with the group dots
and the pencil / wastebasket icons, because the board and a row both use them),
never by tinting the row; red means late and amber means due today, the alerts
page's rule.
- **Rows under dated headings.** A task is one thin row
  ([`TaskRow.tsx`](./app/components/TaskRow.tsx), `li[data-testid="task-row"]`):
  the tick box, then the title (`h4`) with the overdue / due-today marker beside
  it, then one small gray line — topic (dot + emoji + name), `📅` date, "· อีก N
  วัน" for a future task, or "✅ ปิดงานเมื่อ …" for a done one — then the detail
  cut to ONE line (`line-clamp-1`), then the link chips; edit and delete sit on
  the right. There is no card and no grid. The *pending* view is split into
  `<section data-testid="task-group-…">` blocks by `taskGroupOf` /
  `groupTasks` in [`taskBoard.ts`](./app/lib/taskBoard.ts): เลยกำหนด · วันนี้ ·
  ภายใน 7 วัน (1–7 days ahead, counted in calendar days) · ภายหลัง (8 or more) ·
  ไม่มีกำหนด, each heading an `h3` with a dot and the number of rows under it; a
  group with nothing in it has no heading. Grouping never re-sorts: rows keep
  `sortTasksForBoard`'s order. The *done* view is ONE flat list, newest closed
  first, with no headings.
- **Quick add** ([`TaskQuickAdd.tsx`](./app/components/TaskQuickAdd.tsx),
  pending view only, above the list). A text box ("งานใหม่", 255 characters), a
  topic picker (`SearchableDropdown`, `searchable={false}`, the ACTIVE topics in
  the order the page gives them) and a "เพิ่ม" button. Enter or the button
  `POST`s `{ topicId, title }` (the title trimmed; a blank one sends nothing and
  the button is disabled) to the same `POST /api/admin/tasks` the create window
  uses. **Which topic:** the topic of the open chip when that is a real, active
  topic, else the first active topic; whenever the chip moves to a real topic the
  picker follows it, and the admin can still choose another by hand. On success
  the box empties (and keeps the focus), a toast says `เพิ่มงาน “…” แล้ว`, the
  list reloads, `onTasksChanged` fires, the open chip goes back to "ทั้งหมด" if
  it is a different topic from the one the task went to, and the search box is
  emptied if it would hide the new task. On failure the server's Thai `error` is
  toasted and the text stays; a 401 calls `onUnauthorized`. While the topics load,
  failed to load, or none is active the whole line is a disabled `fieldset` (with
  no active topic the placeholder says why).
- **Search.** `type="search"` box ("ค้นหางาน") in both views. It filters AFTER the
  topic chip — `matchesTaskSearch` finds the trimmed, case-insensitive text in the
  title, the detail, the topic's name or a link's label — so the chip counts stay
  the counts of ALL the tasks, while the "N งาน" pill, the groups and their counts
  follow the search. When it hides every row the board says `ไม่พบงานที่ตรงกับ
  “…”` with a "ล้างคำค้นหา" button. The text lives in the board, so it survives
  switching between ที่ต้องทำ and เสร็จแล้ว. A task the admin just saved (the
  create window, `revealTask`, or the quick-add line) that the search would hide
  empties the box, as it moves a chip that would hide it.
- **On a phone.** Below `sm` the topic chips are ONE row that scrolls sideways
  (`overflow-x-auto no-scrollbar`, a fade on the right edge, the same recipe as
  the `/crm/alerts` tab strip; from `sm` it wraps) and the picked chip is
  scrolled into view; "จัดการหัวข้อ" shows only its label icon (the words are `sr-only
  sm:not-sr-only`, and the button has an `aria-label`), so the toolbar fits two
  rows on a 390px screen.
- **Tick box + undo bar.** A row has a round tick box (`role="checkbox"`, a
  40x40 tap area round a 24px circle) in front of its title instead of a green
  "เสร็จแล้ว" button. Ticking a *pending* task PATCHes `{ status: "done" }` and
  shows an undo bar (`role="status"`, fixed, floating above the site-wide bell
  AND the corner toast: `bottom-24` full width on a phone, `md:bottom-28` at the
  right from md, so a toast raised while it is up cannot cover its button) —
  "ปิดงาน “…” แล้ว · ยกเลิก" — for 6 seconds, in place of a toast. Only the latest
  tick has a bar: its one timer is restarted by a new tick, stopped by "ยกเลิก"
  and cleared on unmount. "ยกเลิก" PATCHes `{ status: "pending" }` and shows the
  usual "เปิดงานกลับมาแล้ว" toast. Ticking the box of a *done* task (in the
  เสร็จแล้ว view) reopens it at once, with no bar; a failed save shows the error
  toast and no bar. `onTasksChanged` still fires after every status change and
  delete, so the bell count follows.
- Tests: `__tests__/pages/tasksLooks.test.tsx` (the whole page, how it looks),
  `__tests__/pages/tasksUse.test.tsx` (groups, rows, quick add, search, the phone
  strip), `__tests__/components/TaskBoardLooks.test.tsx` (the board alone) and
  `__tests__/lib/taskGroups.test.ts` (the pure rules).

`GET /api/admin/alerts` gained three keys and **kept every old one**:
`customerCallFollowUps` (capped at 100 rows for display),
`customerCallFollowUpsTotal` (the true count) and `dueTaskCount`. The last is
composed in the route from `countDueTasks()` — `crmStore` must not learn about
the board.

### 8d. Asset register + stock (schema v47)

Two admin pages: `/assets` (the company's own things) and `/stock` (bought
to sell on). Spec: `openspec/changes/add-inventory-tracking`.

- **One set of tables, told apart by `kind`** (`'asset'` | `'stock'`):
  `inventory_groups` (a model: name, brand, model, category),
  `inventory_items` (one physical piece each), `inventory_events` (each
  piece's timeline) and `inventory_counters` (the last code number per
  kind). One store (`lib/inventoryStore.ts`), one set of routes
  (`/api/admin/inventory/[kind]/**`) and one UI (`components/inventory/*`)
  serve both. Keeping them apart is the store's job: every statement filters
  on kind, and a piece only joins a group of its own kind. A kind in the URL
  other than asset/stock is a 404.
- **No foreign keys**, like the task board. A group is deleted only when
  empty. The store checks that with a LOCKING read inside its transaction, so
  an item added concurrently is seen. A piece's events are written and
  deleted in the piece's own transaction. `supplierId` is a soft link: a
  piece shows the supplier's CURRENT name (`LEFT JOIN suppliers`), and once
  the supplier is deleted it shows the `supplierName` it carries.
- **Codes** `AS-0001` / `ST-0001` come from `inventory_counters`, in the
  same transaction as the INSERT. The counter only goes up, so a deleted
  piece's code is never handed out again. It also starts past `MAX(seq)`, so
  a lost counter row cannot collide with `UNIQUE (kind, code)`.
- **Statuses** live in `lib/inventoryStatus.ts`, and the two kinds have
  different sets. A status's extra fields share two columns, `statusParty` /
  `statusDate`: borrower + return date, repair shop, reserved for, sold to +
  date, disposal date. The store **clears them whenever the status does not
  use them**. When the status changes, they come from the request alone
  (`mergeItemPatch`), so the old status's borrower can never become the new
  one's "reserved for". The old values stay on the timeline. "Gone" statuses
  (sold, disposed, broken, returned) are hidden by default and left out of
  the total value.
- **A PATCH is checked whole.** The fields sent are laid over the stored row
  and the result is validated. A sale date is checked against the purchase
  date even when only one of them changed. Prices go through
  `parseNonNegativeMoney`, which allows 0 and is otherwise
  `parsePositiveMoney`'s rules.
- **Lock order:** group rows first (ascending id), then item rows. A move
  locks the target group before the piece.
- **The page loads a whole register** (no timelines) and searches and filters
  it in the browser (`lib/inventorySearch.ts`, pure, tested). Every word must
  match, across the group and the piece. The free-text fields (place,
  category, borrower) and the supplier field ("pick from Suppliers or type")
  are built on `SearchableDropdown` (`components/SuggestField.tsx`,
  `InventoryFields.tsx`). They are never a `<datalist>`, which the OS
  paints. **These two pages are phone-friendly**, unlike the rest of the admin
  side: they are used walking round the storeroom, and from a sticker's QR.
- **Stickers are optional.** `/[assets|stock]/labels` takes the chosen ids
  from `sessionStorage` (or `?ids=` for one piece). Paper sizes are in
  `lib/inventoryLabels.ts`; add a new stock there. QR codes are made in the
  browser with `qrcode` and point at `<origin>/<assets|stock>/item/<id>`.
  The printed copy is portalled to `<body>`, and print CSS hides everything
  else.
- Tests: `__tests__/lib/inventoryStore.test.ts` runs the store against an
  in-memory database that executes its statements and rolls back failed
  transactions (`__tests__/helpers/fakeInventoryDb.ts`). Teach it any new
  statement shape. Also `inventoryPure.test.ts`,
  `api/admin-inventory.test.ts` and `components/Inventory.test.tsx`.

### 8e. Suppliers (`/suppliers`)
The page ([`app/suppliers/page.tsx`](./app/suppliers/page.tsx), logic in
[`supplierHelpers.ts`](./app/suppliers/supplierHelpers.ts)) has the same look
and parts as /customers and /product-specs. One word everywhere a supplier is
shown: **ซัพพลายเออร์**. It used to be ผู้ผลิต / รายชื่อ / Suppliers by turns, and
the product forms that link suppliers said ผู้ผลิต.
`__tests__/lib/supplierWording.test.ts` fails if the old word comes back.
- **List.** The search matches the name, the contact, the phone or tax ID by
  their digits ("081 234" finds "081-234-5678"), and the linked products'
  plain names ("ZTA" finds who sells it). It used to search the name only.
  Next to it: a count ("พบ 2 จาก 8"), and `SortableTh` on name, contact
  (empties last either way) and product count (most first). Rows use
  `RowActions` + `openOnKey`, the phone is `CopyText`, and `pb-32` keeps the
  floating admin bell off the last row.
  `missingPoFields` badges what a purchase order would print blank: the
  address always, the tax ID only for a supplier with a Thai-script name.
  One abroad has no Thai tax ID, and flagging every one of them would teach
  the admin to ignore the badge.
- **Load / save / delete.**
  - A failed FIRST load is an error with ลองใหม่, never "no suppliers"; a
    failed reload keeps the list and says so in a toast.
  - Loads are latest-only: a slow reload answering last must not bring back
    a supplier deleted meanwhile.
  - A save is guarded by a ref and the disabled button: a double click on a
    slow line used to add the supplier twice. A refusal stays inside the
    form and is scrolled into view. A 401 says `SESSION_EXPIRED_MESSAGE` in
    Thai, never requireAuth's "Unauthorized".
  - A name or tax ID that is already used gets a WARNING and is never
    refused, because a head office and its branches share one tax ID.
  - The delete question says how many linked products lose the link
    (`product_suppliers` cascades). It also says that issued POs and
    assets / stock keep the old name: the PO holds a snapshot, and an
    inventory item carries `supplierName`.
- **Form.** A `<form>`: Enter submits, and Ctrl + Enter submits from the
  address or note. Esc, the backdrop, ✕ and ยกเลิก ask first when there is
  typing to lose, and so does the browser's `beforeunload`. The focus goes
  back to whatever opened the form — the row, when it came from the
  supplier's window.
  The tax ID is checked by [`lib/thaiTaxId.ts`](./app/lib/thaiTaxId.ts)
  (13 digits; the check digit is (11 − Σ dᵢ·(13−i) mod 11) mod 10). This only
  ever WARNS, after the box is left. "-" means none, and a foreign number is
  left to the admin.
- **E-mail (schema v69; the owner, 2026-12-17, step P.3).** A supplier keeps an
  e-mail — `suppliers.email VARCHAR(255) DEFAULT NULL`, `Supplier.email?`,
  `SUPPLIER_LIMITS.email = 255`; `cleanSupplier` strips tags and trims it, the
  routes pass the body straight to the store (no route change), and a PUT only
  sets it when the key is there. The form has an **อีเมล** box right after the
  phone (`id="supplier-email"`, `type="text"` with `inputMode="email"` — not
  `type="email"`, which refuses a half-typed address and a list of them — and
  no format check); the list has an **อีเมล** column after เบอร์โทร (a `CopyText`,
  "-" when empty, and the empty / loading rows span 6 columns), and the
  supplier's window a row under เบอร์โทร (`SupplierInfo`, only with
  `purchaseOrderFields`: the showcase's compact window still shows contact and
  phone only). The search box does not read it. Why it exists: picking a
  supplier on a purchase order fills the PO's contact e-mail from it, and a
  supplier typed on a PO is added with the e-mail it was given (§8i, "The
  supplier's half of a save"). Tests: `pages/suppliersPage.test.tsx`,
  `lib/supplierHelpers.test.ts`, `lib/supplierStore.test.ts`, `lib/db.test.ts`
  (v69).
- **The supplier's window** ([`SupplierDetailsModal`](./app/suppliers/SupplierDetailsModal.tsx),
  details in the shared [`SupplierInfo`](./app/components/SupplierInfo.tsx)):
  - Thai labels, left-aligned. Each linked product opens `/edit-product/{id}`
    in a new tab; an untitled one still counts, as "(สินค้าไม่มีชื่อ)".
  - Two actions: แก้ไข, and สร้างใบสั่งซื้อ, which opens
    `/purchase-order?supplierId=…`.
  - The PO page picks that supplier once BOTH the new PO is seeded and the
    supplier list is in, whichever is last: `seedFresh` replaces the whole
    state, so a pick applied before it is wiped out. With `?id=` (an issued
    PO) the parameter is ignored.
  - The showcase's admin "ดูซัพพลายเออร์" window uses `SupplierInfo` as well.
    A failed load there is an error with ลองใหม่ — it used to say "no
    supplier linked", or keep the previous product's list.

### 8f. `/dashboard` — the sale form and the sales table
- **The บันทึกยอดขาย / แก้ไขรายการ window** is
  [`SaleFormShell.tsx`](./app/dashboard/SaleFormShell.tsx) (a dialog, `z-100`
  — over the admin bell). Closing it with typing in it (backdrop, ✕, ยกเลิก,
  Esc) asks first; "typing" is `saleFormSnapshot`
  ([`saleFormHelpers.ts`](./app/dashboard/saleFormHelpers.ts)) differing from
  the snapshot taken as the form opened — an empty cost row is not typing.
  While a save, or the serial check before it, runs it cannot close (closing
  mid-check used to let the save go on behind a closed form). Esc closes one
  layer: an open dropdown list, then the page's own questions over the form
  (`interceptEscape`), then the form. The page's confirm dialogs and the toast
  are rendered AFTER the form so they are drawn over it.
- **What stops a save stays in the form**: the checks are one pure function,
  `saleFormProblems` (saleFormHelpers.ts) — the fields to paint red and the
  same in words. The save runs it once; after a save that failed on them the
  form runs it LIVE (`liveProblems`), so the footer's `role="alert"` list
  (SaleFormShell `notice`) and the red borders lose each thing as it is filled
  — it used to be a toast gone in 3 seconds.
- **The form is in sections** — ข้อมูลการขาย, สินค้าและลูกค้า, ต้นทุน,
  เอกสารอ้างอิง, การรับประกัน (a machine sold without quotation lines),
  หมายเหตุ — and the bill's ยอดขาย / ต้นทุน / กำไร / อัตรากำไร sit by the save
  button (SaleFormShell `summary`), live as they are typed, a loss in its own
  red. Its save button is the header's brand orange with navy words, one
  colour for one action (see "Colours and words" below).
- **One colour per meaning** (item 11; recoloured in round 2, step 1): the
  title is plain navy; every interactive accent — links, toggles, the
  jump-to-now button, chips, focus rings, the chart's "now" marker — is the
  brand orange (`--brand-orange-text` as text, `orange-50` / peach as a soft
  ground); amber, red and emerald carry meaning (no cost yet / a warning, a
  loss, a profit). Headings carry no emoji.
- **The header's links to other pages** (item 6; since round 2, step 1 they
  live in the "หน้าอื่น" menu, `DashboardMoreMenu` — see "Colours and words"
  below): อุปกรณ์ที่ขาย (`/customers?tab=equipment`) and บันทึกรายจ่าย
  (`/expenses`, the only way to it) are still real `<Link>`s, never buttons.
  The header's action row wraps at every width (no `flex-nowrap`).
- **Sales an accounting document made** (an invoice's, an external invoice's, a
  credit note's — `accountingDocsOf`, [`salesDashboardStore.ts`](./app/lib/salesDashboardStore.ts):
  one `acc_documents WHERE salesRecordId IN (…)` scan, INV preferred over CN over
  the first; no index, the table is small): `listSalesRecords` / `getSalesRecord`
  carry `accountingDoc: { id, docType, docNo } | null`. The pure names, links and
  Thai refusals live in [`lib/saleAccountingLock.ts`](./app/lib/saleAccountingLock.ts),
  shared by the server and the screens.
  - **No delete**: `deleteSalesRecord` and `DELETE /api/admin/sales/[id]` answer
    409 — the route asks FIRST, before `cleanupEquipmentsForSalesRecord` unlinks
    the machines. The table shows a link to the document where the bin was.
  - **No change of what the document owns**: `updateSalesRecord` compares, through
    `cleanInput` on both sides (DECIMAL strings are not changes), saleType,
    salesperson, customer, company, product, product name, category, qty, unit
    price, the effective total, saleDate, poRef and quotationId — any change is a
    409 naming the fields, nothing written. A plain read before the transaction,
    NO `FOR UPDATE` on acc_documents (the accounting module locks the document
    first and the sale second). `invoiceRef` / `receiptRef` are the accounting
    module's (a payment writes the receipt): the stored values are always kept,
    whatever the body sends. Everything else (note, deliveryRef, quotationRef,
    warranty, costs, serials) behaves as before.
  - **The forms** (the dashboard's and the CRM alerts page's
    `SalesRecordEditModal`) show [`SaleAccountingLockNotice`](./app/components/SaleAccountingLockNotice.tsx)
    and disable those fields with `<fieldset disabled>`; the multi-line banner
    (its "delete and recreate" advice) gives way to it. `saleFormProblems`
    takes `locked`: no date / PO / invoice / product / qty / price / warranty
    checks (an invoice's sale has no PO number or warranty dates of its own), the
    cost checks stay. `syncEquipmentRowsForSalesRecord` leaves the dates of a
    machine alone when the sale-level template carries none (otherwise a
    cost-only save of an invoice's sale would clear every machine's warranty).
  - **The machines keep their own model** (`keepModels`): the PUT route passes
    `{ keepModels: !!updated.accountingDoc }` as the 5th argument of
    `syncEquipmentRowsForSalesRecord`. The sale-level template's product is the
    sale's "main" line — the LARGEST amount, which on an invoice can be a service
    — and a machine list of one model is not "mixed", so every cost-only save
    would otherwise stamp the service's `productId` / `productName` on every
    machine. With `keepModels` an existing machine that inherits the template
    keeps its model; a row that names its own model still writes it, a new
    machine is still born with the template's, and the warranty-date rule above
    is unchanged (typed dates stamp, empty ones leave the machines' own).
  - **The quantity belongs to the sale, not the form.** Both forms read a locked
    sale's `qty` as stored (`storedQty`, [`saleFormHelpers.ts`](./app/dashboard/saleFormHelpers.ts):
    a stored 0 stays 0, 1 only when it is missing) and leave `qty` OUT of the PUT body
    (the serial list is still cut to the stored quantity first); a hand-typed sale
    sends it as before. The expanded bill's ส่วนลด column shows "—" for a line with
    qty 0 or less, or a negative total (a credit note's lines): a discount worked out
    from them was a false "−฿500.00".
  - **A credit note's sale** (docType CN, or a negative total) has no แก้ไข in the
    table and no แก้ไขยอดขาย in the view window; the view window says "มาจาก …"
    with a link.
    Its cost endpoints answer 409 as well (§8b).
- **The two edit dialogs load their lists one by one** (`EquipmentEditModal`,
  `SalesRecordEditModal`; [`useLookupLists.ts`](./app/lib/useLookupLists.ts),
  [`fetchLookupList.ts`](./app/lib/fetchLookupList.ts),
  [`LookupListsNotice.tsx`](./app/components/LookupListsNotice.tsx)). Customers,
  companies, products (and the salespeople, on the sales dialog) are each their own
  request, and `fetchLookupList` throws on a not-ok answer or an answer with no list,
  so a failure is never read as an empty list. The others stay; a red `role="alert"`
  notice "โหลดรายชื่อบางส่วนไม่สำเร็จ ตัวเลือกในช่องค้นหาอาจไม่ครบ" offers ลองใหม่,
  which asks ONLY the lists still missing and never touches what was typed.
  (`/api/salespeople` answers a bare array; the sales dialog read `.salespeople` when
  it fetched them itself, so it got an empty list.)
  - **The sales dialog keeps the record apart from the lists.** Its record effect
    depends on the sale's id and a retry counter only, so an answer from the lists
    cannot reload the form. The dialog is keyed by the sale's id: the costs, lines and
    document of one sale are gone when another opens, and a late answer for the sale
    left is ignored. It stays hidden until the lists and the record have each answered
    once. If the sale or its costs fail (not ok, a network error, or costs with no
    `items` list) a red `role="alert"` panel "โหลดรายการขายไม่สำเร็จ กรุณาลองใหม่" with
    ลองใหม่ takes the form's place, with no save button anywhere (a save from a form
    that never read the costs could overwrite them); ปิด still closes it. A failed
    `/items` is only a hint: it is read for the NUMBER OF LINES (which locks the money
    boxes of a multi-line bill), so a failure leaves those boxes unlocked, and the PUT
    still refuses what the form cannot describe.
- **Old hand-typed sales — the owner's clean-up tool** (2026-12-09: "ลบยอดขายเก่าที่เคยกรอกเองบน
  Dashboard ทั้งหมด"; typed before the accounting module, no payment data; from now
  on ยอดขาย = issued invoices only). **Nothing runs by itself** — no migration, no
  start-up job: the delete cannot be undone and runs on the live database, so it is
  a screen the owner presses and confirms by typing.
  - **What counts as hand-typed**: a `sales_records` row that no
    `acc_documents.salesRecordId` points at AND whose `dealId IS NULL` (a `dealId` is
    set only by the accounting module — the sale belongs to a customer PO and to
    commission, never touched). A credit note's negative sale is linked, so never in.
  - **What goes** (per sale, by hand, in this order): `sales_record_items`,
    `sale_cost_items`, then the sale. **What stays**: the customers' machines
    (`customer_equipments` — warranty and service history; only unlinked,
    `salesRecordId = ''`, never deleted), the accounting module, /expenses,
    commission. Figures of the old months drop (chart, reports, the /expenses
    "ต้นทุนขาย" part) — said in the window's warnings.
  - **Server**: [`lib/manualSalesPurge.ts`](./app/lib/manualSalesPurge.ts) —
    `listManualSales()` (one read with `dealId IS NULL AND NOT EXISTS (acc_documents…)`,
    machines per sale by a grouped count in batches of 500; money summed in satang)
    and `purgeManualSales(ids, actor)`: ONE `withTransaction`, per batch of ≤ 500
    ids it locks the sales rows (`FOR UPDATE`), then RE-CHECKS inside the
    transaction (dealId still NULL; a plain read of `acc_documents`, NO lock on it —
    the accounting module locks the document first); an id that no longer
    qualifies, or is gone, is `skipped`, never deleted, and the last `DELETE` still
    carries `dealId IS NULL`. One audit row, last (`sales.purge`, no document):
    count, total, days, machines kept — none when nothing was deleted.
  - **Route** `GET/POST /api/accounting/manual-sales`
    ([`route.ts`](./app/api/accounting/manual-sales/route.ts)): both behind
    `requireAccountingUser()` — module on, admin AND two-factor (a bulk delete must
    not hang on a password alone). POST `{ ids, confirmText }`: 400 unless `ids` is a
    non-empty list of unique strings (≤ 5,000) and `confirmText` is exactly
    `ลบ {n} รายการ`.
  - **Screen**: [`ManualSalesCleanup.tsx`](./app/dashboard/ManualSalesCleanup.tsx),
    mounted just above the sales table while `isAccountingEnabled()`. Nothing is drawn
    for 0 sales, nor for a 401 / 403 / 404 / failure (a side section never takes the
    dashboard down). Otherwise an amber bar and a window (Esc / ✕ / ยกเลิก close it,
    none of them while it sends) with the summary, the table of every row, four
    warnings in a red box, and the typed confirmation that enables the red button (a
    stray space around the text is forgiven — `typed.trim()` — and the canonical
    `ลบ {n} รายการ` is what is sent, so the server's exact check still holds; product
    names go through `displayText`, a catalog title may carry HTML).
    It POSTs exactly the ids it listed; success → toast (+ "ข้าม n" when some were
    skipped), the page's figures and records list refresh, the bar reads again.
- **ยอดขาย and รายรับ are different figures** (the two views of the money chart,
  one `RevenueByPeriod` row each): `revenue` = ยอดขาย = the invoices issued, by issue
  date (`sales_records.totalAmount` by `saleDate`, unchanged — the overview cards,
  profit and the ยอดขาย & ต้นทุน view read it); `received` = รายรับ = money actually
  collected, before VAT, by the day it was paid (the รายรับ & รายจ่าย view's orange
  bars and tooltip, and the เงินเข้าจริง card — its sum over the period). Each
  `getRevenueByMonth/Day/Quarter` makes a third read: live `acc_payments`
  (`voidedAt IS NULL`) with `paidDate` in `[from, to)`, joined to their document
  (+ their receipt, LEFT), each valued by the pure
  [`paymentExVatSatang`](./app/lib/accounting/receivedRules.ts) — a refund (negative
  row) = amount + its VAT share of the invoice; else amount − the row's own
  `vatSatang` (v53); else amount − its receipt's VAT; else a deposit on a PO
  (`SO`) has its VAT inside the amount (`vatInsideSatang`) and an invoice's payment
  its share of the invoice's VAT. The amount is the SETTLED one, withholding and
  fee included, so what the customer withheld counts as received and a fully paid
  invoice's รายรับ equals its ยอดขาย. Rows are bucketed in JS by the `paidDate`
  text (no Date, no timezone) and summed in satang, divided by 100 once per
  bucket. A deposit (on the PO) plus the invoice made against it (which deducts the
  deposit before VAT) are the whole sale, nothing counted twice. Commission is
  untouched. A permanent note under the chart says all of this in Thai.
- **No "smart insights" are worked out** (item 12): `GET /api/admin/dashboard`
  stopped calling `getSmartInsights` — the page has not shown them since
  2073ab9, and they cost about six queries on every load and every ◀ ▶. The
  function stays in the store, unused.
- **The overview's customer and quotation counts use Bangkok days**
  (`getDashboardOverview`): `customers.createdAt` and `used_docnos.createdAt` are UTC ISO
  strings, while the period's bounds are plain Bangkok dates. The four queries (new
  customers, quotations, both periods) therefore get each bound as the UTC instant of
  Bangkok midnight (`bangkokDateAtHour(day, 0)`); compared as plain dates, a customer
  made between 00:00 and 07:00 on the 1st counted in the month before. The sales,
  expenses and warranty columns are DATEs and keep the plain dates.
- **The table keeps to the period picked at the top** (or "ทุกช่วงเวลา"): its
  days are `periodDateRange` ([`lib/dashboardPeriod.ts`](./app/lib/dashboardPeriod.ts)),
  the same function `getPeriodDateRange` uses for the figures, so the two never
  cover different days. A Top 10 row narrows it to that row's bills by the
  API's own grouping keys ([`salesFilters.ts`](./app/dashboard/salesFilters.ts)):
  a product by `(productId, productName)` of ANY line item — `GET /api/admin/sales`
  (`listSalesRecords`, one extra `IN (…)` query) carries each bill's
  `lineItems` for this — a company by `companyId`; a row with one bill in the
  period opens it. A leaderboard row narrows it to that salesperson by
  `salespersonId` (`kind: "salesperson"`; `unspecified` = the sales with none) —
  it used to type the name into the search, which matched customers of that
  name, and "ไม่ระบุเซลล์" listed every sale. Export writes exactly the table's list, money as numbers
  (mysql2 sends DECIMAL as strings, which Excel kept as text).
- **A failed load is said, never read as "no sales"**: the figures' load
  keeps its error (`loadError`, the route's own message — a 401 reads as the
  session) in a `role="alert"` box with ลองใหม่ until a retry lands; every
  list says "โหลดไม่สำเร็จ" instead of "ยังไม่มีข้อมูล", and the permanent cost
  note under the chart stays. The sales list has its own load state
  (loading / ok / error in `SalesTable`, ลองใหม่), and Export refuses to write
  a file while the list is not loaded.
- **Bars by month or by quarter is a choice for a year only** (`chartView`):
  a month's chart is its days and a quarter's its months, so the toggle
  (named แยกตามเดือน / แยกตามไตรมาส — not like the period picker's
  รายเดือน / รายไตรมาส) shows for a year only; the choice is kept for the
  next year shown.
- **Opening a sale says it is loading**: viewing and editing both fetch the
  sale first (editing its costs too); meanwhile a `role="status"` pill says
  so over everything, the row is `aria-busy`, every แก้ไข is disabled, and a
  ref turns a second click — on any row — away until the first is open.
- **The table reads and works as it says**: a row opens the sale's view (the
  hint used to say it edits) and is reachable from the keyboard (`tabIndex`,
  Enter / Space on the row itself); dates are in the Christian year (`formatDisplayDate`,
  "5 ต.ค. 2026" — the Excel keeps ISO dates); the search is the shared `SearchBox` (it
  wraps on a phone) and finds every document number on a sale — PO, delivery
  note, invoice, receipt — and the date as shown; a sale at a loss has its own
  badge and a red profit; the table can no longer be hidden (since round 2,
  step 2 it is in the รายการขาย tab, whose panel stays mounted — see "Layout"
  below). The view window
  (`ViewRecordModal`) is a real dialog over the admin bell (`z-[100]`) that
  Esc closes.
- **A list cut at its limit says so**: `GET /api/admin/sales` answers at most
  `SALES_LIST_LIMIT` (1,000) sales, newest first, and sends `X-Total-Count`
  (`countSalesRecords` — a COUNT only when the list was cut). When that total
  is more than was loaded AND what is on screen reaches back past the oldest
  sale loaded (an older period, or ทุกช่วงเวลา), an amber note above the table
  says how many there are, and the Excel's success toast says it is not whole.
  The current period, after the oldest loaded sale, is complete and says
  nothing. The cards count in SQL, so they are always whole.
- **Colours and words (round 2, step 1)**: the page wears the brand colours
  only (a test, `__tests__/lib/dashboardColours.test.ts`, reads every
  `app/dashboard/*.ts(x)` and fails on an indigo / sky / violet / purple /
  blue / yellow class or on any gold). The chart colours live in ONE file,
  [`chartColours.ts`](./app/dashboard/chartColours.ts): money coming in is
  the brand orange in BOTH views of the money chart (`MONEY_IN_COLOR`: ยอดขาย
  in one, รายรับ in the other, the leaderboard's share bar, the category bars); ต้นทุนสินค้า is a
  light violet and รายจ่าย a deep violet — deliberately different colours,
  because they are different numbers (§8b: รายจ่าย = ต้นทุนสินค้า + the
  company's own expenses); `CURRENT_MARK_COLOR` is the "now" marker. Meaning
  colours stay for meanings only: emerald = up / profit, red = down / loss /
  an error, amber = a warning. A filled button is `--brand-orange` with
  NAVY words (never white on orange); the words of a chart are never painted
  in a series colour — a tooltip line and a legend entry are gray ink with a
  small coloured swatch (`chartLegend.tsx`: `SeriesSwatch`, `TooltipRow`,
  `legendLabel`). Names are Thai: อัตรากำไร, อัตราปิดการขาย (with the hint
  "ดีล ÷ ใบเสนอราคา"), สินค้าขายดี / ลูกค้ายอดซื้อสูงสุด 10 อันดับแรก,
  หมายเลขซีเรียล, ใบแจ้งหนี้, ขายงานบริการ; the Excel's column is
  "อัตรากำไร%" and its sheet "ยอดขาย …"; Excel, PO, VAT and the Q1–Q4 stay.
  The header row is AdminHomeButton, ONE white "หน้าอื่น" menu button
  ([`DashboardMoreMenu.tsx`](./app/dashboard/DashboardMoreMenu.tsx)), Excel
  and the main button; the menu (อุปกรณ์ที่ขาย, บันทึกรายจ่าย, รายการขาย with
  the table's count) is portaled to `<body>`, `fixed`, `data-dropdown-panel`,
  placed like the accounting row menus, and moves with ArrowDown / ArrowUp /
  Home / End, closes on Esc (focus back to the button), Tab, a click outside
  or a choice. The category chart is a list of bars (no Recharts; same
  grouping in `categorySlices.ts`, at most `MAX_NAMED_CATEGORIES` named, the
  rest folded into "อื่นๆ"). The note under the chart is a short
  "หมายเหตุ" heading and five lines — always on screen, outside the loading
  and error branches, never a tooltip or a collapsed box.
- **Layout (round 2, step 2)** — one page, three tabs, one pinned bar. No
  figure is computed differently; the tests are
  [`dashboardLayout.test.tsx`](./__tests__/pages/dashboardLayout.test.tsx) and
  [`dashboardUseBacklog.test.tsx`](./__tests__/pages/dashboardUseBacklog.test.tsx).
  - **Tabs ภาพรวม / อันดับ / รายการขาย** (`role="tablist"`, `aria-label="ส่วนของหน้า"`;
    roving `tabIndex`, ArrowLeft / ArrowRight wrapping, Home / End select as well
    as move the focus; the รายการขาย tab carries the table's count as
    `data-tab-count`). The three `role="tabpanel"`s are all MOUNTED — an inactive
    one only has the `hidden` attribute — so the sales table keeps its search, page
    and open rows, and a chart measures itself again when shown. ภาพรวม holds the
    cards, the money chart beside the category bars, `OrdersChartSection` and
    `BacklogSection` (`id="backlog-section"`); อันดับ the two Top 10 lists and the
    team's leaderboard; รายการขาย `ManualSalesCleanup` and `SalesTable`. The
    load-error box stays ABOVE the panels (it concerns both ภาพรวม and อันดับ).
    A role query skips a hidden panel: a test picks the tab it needs first.
  - **Every way to the table picks รายการขาย first, then scrolls to it**
    (`goToRecords`): the หน้าอื่น menu's item, a Top 10 row or a leaderboard row
    that narrows the table (`showFocusedRecords`), and the ยอดขาย / กำไร cards
    (`showPeriodRecords`: scope back to the period, focus and search cleared — the
    card says "ดูรายการขาย", so the list is the period's whole one). A Top 10 row
    with ONE bill still opens that bill's window and changes no tab.
  - **ONE scroll helper**, `scrollUnderBar(el, behavior)`: the element's top lands
    just under the pinned bar (`BAR_GAP`), the bar's height read at the moment of
    scrolling (`pinnedBarHeight`: the whole bar from `sm` up; on a phone, where
    the bar is `display: contents` and has no box, its strip). A click only sets
    `scrollJob`; an effect runs the scroll AFTER the render that un-hides the
    panel, so what is measured is where the page now is (no `setTimeout`). Picking a
    tab scrolls (`instant`) only when the page is scrolled past the top of the
    panels (`data-dash-panels`); the card and table jumps scroll `smooth`.
  - **Four big cards, five small ones** (`data-testid="big-cards"` /
    `"small-cards"`). The big ones are `<button>`s with a gray foot line saying
    where they go: ยอดขาย and กำไร → the table; **เงินเข้าจริง** → the chart's
    รายรับ & รายจ่าย view (+ scroll to `#money-chart`) — it is the SUM of the
    period's `received` over `revenueMonthly` (added in whole satang), the very
    bars the chart plots, with no change line (the API has no previous-period
    figure for it and gets none); **ยอดรอส่งของ** (accounting on and the backlog
    not 404) → `#backlog-section`: `totals.backlogSatang / 100` in WHOLE baht, with
    the same `fmt` as the other cards (the section below keeps its exact satang, via
    `formatSatang`), "ณ วันนี้ · n PO"
    and a red "ส่งช้า n" when some are late; a skeleton while loading, a red
    "โหลดไม่สำเร็จ" on error (still clickable). With no backlog the row is three
    cards (`grid-cols-1 sm:grid-cols-3`, else `grid-cols-2 lg:grid-cols-4`), in the
    loading skeleton too. The small ones (ต้นทุนและรายจ่ายรวม, อัตรากำไร, จำนวนดีล,
    ลูกค้าใหม่, อัตราปิดการขาย) are the old cards, smaller, not clickable.
  - **The backlog is read ONCE**: [`useBacklog(enabled)`](./app/dashboard/useBacklog.ts)
    returns `{ state, retry }` (loading / hidden — module off or 404 / error / ok);
    the page calls it, hands `state` and `onRetry` to `BacklogSection` (which no
    longer fetches) and reads the card's numbers from the same `state`.
  - **ONE money chart** (`id="money-chart"`) with a two-button switch
    (`role="group"`, `aria-label="มุมมองกราฟ"`, `aria-pressed`): "ยอดขาย & ต้นทุน"
    (default: bars `cost` + `revenue`, `SalesTooltip`) and "รายรับ & รายจ่าย" (bars
    `expense` + `received`, `CashTooltip`). Its heading follows the view; the
    year-only แยกตามเดือน / แยกตามไตรมาส toggle sits beside the switch; the view
    survives a ◀ ▶ step. The permanent note keeps its five lines (always on
    screen, in both views, outside the loading and error branches), each now
    pointing at the VIEW it belongs to ("(มุมมอง ยอดขาย & ต้นทุน)" …) and the last
    saying "ตัวเลขสองมุมมองจึงไม่เท่ากันเป็นปกติ".
  - **The period bar** (`data-period-toolbar`) holds the period controls AND the
    tabs, one copy of each. From `sm` up it is `sticky top-0 z-30` as a full-width
    strip (the page container is split: header / bar / content). Below `sm` the bar
    and its inner wrapper are `display: contents` — the purchase order's toolbar
    trick: the controls are a white two-row card that scrolls away (row 1: the type
    picker + jump-to-now, `grid-cols-[minmax(0,1fr)_auto]`; row 2: the value
    picker(s) across both columns, `col-span-2`, by `order`), and only the strip
    (`data-period-strip`, `max-sm:sticky`: a compact "◀ period ▶" line whose buttons
    are `data-compact-step` and call the same `stepPeriod`, over the three equal
    tabs) is pinned, about 90 px tall. The card has NO ◀ ▶ of its own on a phone
    (`max-sm:hidden`; from `sm` up they are the only pair and the compact line is
    `sm:hidden`): the strip's pair is the phone's only one, so the period is not
    shown and stepped three times, one under the other. Both wrappers must be
    `contents` or the strip would only stick inside them.
  - **Excel is an icon below `sm`** (its word is `sr-only sm:not-sr-only`, so its
    accessible name stays "Excel" / "กำลังส่งออก…") in a 40 px square (`max-sm:w-10
    max-sm:px-0 max-sm:justify-center`), and the header's button row is `gap-2` below
    `sm` (`sm:gap-3` from there up), so the hub button, หน้าอื่น and Excel share a row
    on a phone: 190 + 102 + 40 + 2 × 8 = 348 px in the 358 px row at 390 px (measured
    in a browser; `AdminHomeButton`, shared by every admin page, is not touched).

- **Round 2, step 3 — ใช้สะดวกขึ้น** (the address, a sorting table, a trend line,
  last year, the table on a phone). No figure is computed differently: every new
  number is the SAME store function over another date range. Tests:
  [`dashboardRound2Step3.test.tsx`](./__tests__/pages/dashboardRound2Step3.test.tsx)
  (through the page), [`dashboardAddress.test.ts`](./__tests__/lib/dashboardAddress.test.ts),
  [`dashboardSalesSort.test.ts`](./__tests__/lib/dashboardSalesSort.test.ts),
  [`Sparkline.test.tsx`](./__tests__/components/Sparkline.test.tsx) and the period / store / route tests.
  - **The address keeps the period and the tab**
    ([`dashboardAddress.ts`](./app/dashboard/dashboardAddress.ts), pure):
    `?period=<month|quarter|year>&value=<value>` and, when the tab is not ภาพรวม,
    `&tab=<ranking|records>`. It is read **once, on arrival**: the page asks
    `useSyncExternalStore(subscribeToNothing, () => window.location.search, () => null)`
    — the server (prerender, and the first render of a hydration) has no address, so
    it renders the default view and the real address is applied right after, **while
    rendering** (React re-renders before anything is committed). That is deliberately
    NOT `useSearchParams` in `DashboardPage` (the hook would need a Suspense boundary
    round the whole page to be prerendered — `AutoEditHandler` keeps the only one,
    for `?edit=`) and NOT a `useState` initializer (the first client render would
    differ from the server's HTML); the apply is not an effect either, so it adds no
    `set-state-in-effect` lint error. `addressRead` holds the dashboard fetch back
    until then, so the FIRST request is already for the address's period (one
    request, never the default one first; the customer-POs chart `OrdersChartSection`
    waits for `addressRead` too, for the same reason — the sales list does not depend
    on the period and is not held). **The snapshot is `null` unless the path is
    `/dashboard`** (`browserSearch`): after a CLIENT navigation (a `next/link` from
    another page, e.g. an invoice linking to `/dashboard?edit=…`) the new page's first
    render runs BEFORE Next writes the new URL — the router calls `pushState` /
    `replaceState` in an insertion effect, i.e. during commit — so `window.location`
    is still the OLD page's address then. While the snapshot is `null` the page waits
    (`addressRead` stays false, no request); the check React adds after mounting a
    store runs after the insertion effects, sees the new address and re-renders at
    once, so the first request is still the right one. (A page rendered anywhere but
    `/dashboard` — only a test can — never reads and never fetches; every test that
    renders it sets `/dashboard` in its `beforeEach`.) **Validation is strict and silent**:
    `readDashboardAddress(search, now)` takes `period` only if it is month / quarter /
    year, and the `value` only if it reads back as itself
    (`formatPeriodValue(parsePeriod(value)) === value`: "2026-5", "2026-13", "2026-11-05"
    fail), is not in the future and not older than the pickers reach
    (`earliestPeriodValue`: January of `PERIOD_YEARS_BACK` = 4 years ago, the same rule
    as ◀ and the year list — both now live in `dashboardPeriod.ts`); a `value` with no
    valid `period` is ignored; a valid `period` with no valid `value` opens that type's
    current period; a `tab` that is not ranking / records is ignored (`overview` = none).
    Nothing is shown for a bad address and it is **left as it is** until the user
    changes something. **Writing**: one effect on period type, period value and tab
    calls `window.history.replaceState(null, "", pathname + dashboardSearch(search, view) + hash)`
    — replaced, never pushed, like /customers' tabs, so Back still leaves the page.
    `dashboardSearch` starts from the address as it is (`new URLSearchParams(search)`)
    and sets / deletes only `period`, `value` and `tab` (`tab` is removed for ภาพรวม), so
    `?edit=` and any other parameter stay. The view on first look is only
    remembered (`shownViewRef`): a bare `/dashboard` stays bare, and a good address is
    not rewritten. `__tests__/setup.ts` puts the jsdom address back to `/` after every
    test — jsdom keeps one address for a whole test file, and a page that writes its
    state into it would otherwise hand that state to the next test.
  - **The sales table sorts by its headers**
    ([`salesSort.ts`](./app/dashboard/salesSort.ts), pure; the shared
    `SortableTh`, §11): **วันที่, ยอดรวม, กำไร, อัตรากำไร** are buttons inside their
    `<th>`; `aria-sort` says ascending / descending on the sorted one (the others say
    "none"), with the shared ↑ ↓ arrow and a faint ↕. It starts as วันที่ ↓ — the order
    the list always had (`GET /api/admin/sales` is `ORDER BY saleDate DESC`) — through a
    **stable sort on a copy**, so equal figures stay in the order they came and the list
    that comes in is left alone. The first click on a column sorts it descending (biggest
    / newest first), a second flips it, another column starts descending; any click goes
    back to page 1, and it sorts the whole filtered list, not the page shown. The profit
    and the margin are `saleProfit` / `saleMarginPercent`, the very functions the row's
    cells call, so the order cannot disagree with the figures; a row that shows the
    "ยังไม่กรอกต้นทุน" badge (no cost typed yet, so no margin number) counts as the lowest
    margin. The sort lives in the table, not in the address, and **the Excel export is
    not changed**: the page builds it from the list it hands the table, in the list's own
    order.
  - **A six-month trend line in the big cards** ยอดขาย, เงินเข้าจริง and กำไร (not ยอดรอส่งของ).
    The API adds `trend`: exactly six monthly rows from the SAME `getRevenueByMonth`
    (which fills an empty month with a zero row) over `trendMonthsRange(type, value, now)`
    (`dashboardPeriod.ts`, via `getPeriodDateRange`'s `trendStart` / `trendEnd`): the six
    months END at the period's last month, or at the current month when that is earlier,
    so this year's trend never ends in empty future months (month 2026-11 → 2026-06 …
    2026-11; quarter 2026-Q3 → 2026-04 … 2026-09; year 2025 → 2025-07 … 2025-12; this year
    in August → 2026-03 … 2026-08). [`Sparkline.tsx`](./app/dashboard/Sparkline.tsx) draws
    `revenue`, `received` and `profit` of those rows as a plain inline SVG: 100% wide ×
    32 px, a 2 px round line in `MONEY_IN_COLOR`, a dot on the newest month, a thin gray
    baseline at zero when a figure is negative (profit can be), and the caption
    "6 เดือนล่าสุด". The line and the dot are `vector-effect: non-scaling-stroke` and the dot
    is a 6 px round-capped point rather than a `<circle>`, so stretching the drawing to the
    card cannot squash it into an oval. All-zero figures, or fewer than two points, give a
    flat line — never NaN. The whole box is `aria-hidden` (the card is a button whose name
    must not grow) and carries `data-sparkline="revenue|received|profit"`. None while the
    figures load or when they fail (the cards are not drawn then).
  - **The same period last year** (month and quarter only). `overview.sameLastYear` holds
    the SAME six figures as `currentPeriod` over the same days one year earlier
    (`sameLastYearDateRange`: month −12, quarter −4 periods); it is `null` for a year,
    whose previous period already IS last year. `getDashboardOverview` now builds each
    period's figures with ONE helper, `periodFigures(start, end)` (its four queries asked
    together), for the current, the previous and the last-year period — and the warranty
    count is still asked once; `getDashboardOverview(..., lastYear = null)` keeps its answer
    for every other caller. On the page ยอดขาย and กำไร show a SECOND change line under the
    first (`data-change="last-year"`): `↑12% จากเดือนเดียวกันปีก่อน` /
    `จากไตรมาสเดียวกันปีก่อน` (`sameLastYearPhrase`), the same `pctChange` and colours; a
    change of "—" (nothing a year ago) is not shown, as for the first line. A year keeps its
    one line; the small cards and เงินเข้าจริง are unchanged.
  - **The table on a phone**: the main table has `min-w-[56rem]` inside its
    `overflow-x-auto` box, so below that width it scrolls sideways instead of squeezing a
    salesperson's name letter by letter ("ฟ / อร์ด") and a customer onto four lines; the
    วันที่ and เซลล์ cells are `whitespace-nowrap`. 56 rem (896 px) still fits a 1,024 px
    screen with room, so a computer looks as before.

### 8g. Accounting module (`/accounting`, schema v50–54) — sales side
The in-house accounting module that replaced the old `/billing` for issuing
documents (phase 1: 10 steps, all below; the old module was then removed —
see "The old /billing is removed" below). Files:
[`lib/accounting/`](./app/lib/accounting/), routes under
[`api/accounting/`](./app/api/accounting/), pages under
[`app/accounting/`](./app/accounting/).

- **Who may use it — checked by every route** (`requireAccountingUser`,
  [`guard.ts`](./app/lib/accounting/guard.ts)): the module switched on
  (always outside production; in production only with
  `NEXT_PUBLIC_ACCOUNTING_ENABLED=1` — [`flags.ts`](./app/lib/accounting/flags.ts),
  also read by the admin panel's menu card), a signed-in admin (401), with
  **two-factor login ON** (403, Thai message). `GET /api/accounting/status` is
  the one route that answers without 2FA, so the page
  ([`AccountingFrame.tsx`](./app/accounting/AccountingFrame.tsx)) can say
  "turn 2FA on first" (link to `/settings#two-factor`) instead of failing.
  Every answer is `Cache-Control: no-store` (`noStoreJson`). `/accounting` is
  in proxy.ts's matcher and robots.ts's disallow list, and in `GlobalAdminBell`'s
  `ADMIN_PATH_PREFIXES` (the bell shows on every accounting page; it sits outside
  the papers' print root, which prints nothing but itself, so it never prints).
- **Password again** before changing what every tax invoice prints
  (`PUT /api/accounting/settings` → `twoFactorReauth.requirePassword`, its own
  lockout) — [`PasswordConfirmDialog.tsx`](./app/accounting/PasswordConfirmDialog.tsx),
  reused for voiding documents and payments and for the Excel export (deleting an issued document takes the
  emailed code instead — `EmailCodeConfirmDialog`, §8g Q6).
- **Our company is kept as VERSIONS** (`acc_seller_versions`, newest =
  current; an unchanged save writes no row). A document points at the version
  it was issued under (`sellerVersionId`) instead of copying it, so a move of
  address never changes an old invoice. Before the first save the form starts
  from the website's company profile. The tax ID must be a valid Thai one
  (13 digits + check digit — [`lib/thaiTaxId.ts`](./app/lib/thaiTaxId.ts),
  shared with the supplier form); branch "00000" = สำนักงานใหญ่.
- **Running numbers** ([`numbering.ts`](./app/lib/accounting/numbering.ts)):
  `TYPE + YYYYMM + 4 digits` (INV2026110001), from 0001 each month, per series
  (INV / RE / BN / CN; a customer PO — SO — has none of ours). Handed out ONLY
  when a document is issued, inside its transaction, from `acc_counters` read
  `FOR UPDATE` (and never below the highest number on a document), so
  concurrent issues neither share nor skip one. Deleting the LATEST document of
  a series/month gives its number back (`releaseDocNoIfLatest`).
- **Audit log** (`acc_audit_log`, [`audit.ts`](./app/lib/accounting/audit.ts)):
  one short line per action, appended only — no UPDATE/DELETE path. Kept
  small: a summary of what changed, never a copy of the document. The
  commission's (§8h): `commission.owner`, `.rates`, `.payout`, `.payout.void`,
  `.cost` and `.creditLoss` (a credit note's "กำไรลดไปเท่าไหร่", schema v70).
- **Customers' tax fields** — `companies.taxId / branchCode / whtPercent`
  (nullable). The /customers company form has a "ข้อมูลภาษี" section: a tax
  ID is only WARNED about (a buyer abroad has its own kind), a branch must be
  one; the API writes the three only when the request sends them (a caller that
  knows nothing of them cannot wipe them).
- **Saving database space** (owner's request): money is whole satang in
  BIGINT; no JSON copy of a document, no stored PDF or file; reports are
  computed on demand; indexes only where a list or a lookup needs them.
- **Money** ([`money.ts`](./app/lib/accounting/money.ts)): typed text is
  parsed into satang without floats; each figure is one `Math.round` of an
  integer ratio (half up). Exclusive prices add VAT on the base; inclusive
  ones take it out. The server computes every total again on save — the
  browser's figures are never stored.
- **Invoices (step 2)** — [`documents.ts`](./app/lib/accounting/documents.ts),
  rules in [`invoiceRules.ts`](./app/lib/accounting/invoiceRules.ts), pages
  under [`app/accounting/invoices/`](./app/accounting/invoices/):
  - **Draft → issue.** A draft has no number and can be edited or deleted.
    Issuing (`issueInvoice`) gives the number, points the document at our
    company's current version, and creates its **/dashboard sale and
    machines in the SAME transaction** (`prepareSaleWithLineItems` before it,
    `insertPreparedSaleTx` inside — split out of `createSaleWithLineItems`
    for this). A draft changed since it was checked (`updatedAt`) is refused
    with no number spent. Saves over a newer save (another tab) are refused.
  - **The VAT timing rule** (owner confirmed): goods → the invoice is the
    tax invoice ("ใบส่งสินค้า / ใบแจ้งหนี้ / ใบกำกับภาษี"); services only → a
    plain ใบแจ้งหนี้, the receipt will be the tax invoice; overridable per
    document (`isTaxInvoice`).
  - **The sale it creates** is the invoice ex VAT, the bill discount (and VAT
    out of inclusive prices) shared over the lines (`allocateProportionally`)
    so they add up to the VAT base; no cost yet — the dashboard's table says
    "ยังไม่กรอกต้นทุน" for any sale with none instead of a 100% margin. A line
    ticked as a machine registers one `customer_equipments` row per unit
    (serials in order, warranty = issue date + months − 1 day), under the
    contact person (issuing needs one when there are machines).
  - **Deleting an issued invoice** (with the emailed code, next bullet) takes its sale (and its
    lines and costs — deleted explicitly, not left to FK cascades) and the
    machines with no service history; machines with history are kept,
    unlinked. Refused while payments or other documents point at it. The
    dialog says all of this first (`deletionImpact`).
  - **Deleting an ISSUED (or voided) document of ANY kind takes a 6-digit code emailed to the owner — in
    place of the password (Q6, the owner 2026-12-13: "ถ้าจะลบให้ส่งรหัสไปที่ email … ส่งรหัสยืนยัน 6 ตัว
    แล้วเอากลับมากรอกถึงลบได้").** Invoice, receipt, billing note, credit note, debit note and customer PO
    are all rows of `acc_documents` and go through ONE path, `DELETE /api/accounting/documents/[id]` →
    `deleteAccDocument`; the code is [`deleteCode.ts`](./app/lib/accounting/deleteCode.ts), a copy of the
    commission rate table's (§8h) on the OTP rules of §10 (`otpAttempts.ts`).
    - **Asking** — `POST /api/accounting/documents/[id]/delete-code`
      ([`route.ts`](./app/api/accounting/documents/[id]/delete-code/route.ts), no body) →
      `requestDeleteCode`. Refused BEFORE a code is used up or an email goes: no such document (404), a
      draft (400 "ใบร่างลบได้ทันที ไม่ต้องใช้รหัสยืนยัน"), a delete that is blocked (409 with the dialog's own
      `impact.blockedReason` — a debit note the customer has paid into stays blocked until its payment is
      voided, `debitDeleteBlock` → `debitWithdrawProblem`), mail not set up (503). Then ONE otp key,
      `acc_delete_otp`, for every document: `claimOtpIssue` (one a minute — all documents
      share it) and the state in the settings row `acc_delete_otp_state` = `{ otp, expiresAt (+10 min),
      documentId, userId }`, so there is ONE live code at a time and a new request replaces the old one —
      the code opens that document's delete for that user and no other. It is emailed to
      `PASSWORD_OTP_EMAIL` only (never the contact email): subject "[รหัสยืนยัน] ลบเอกสาร ‹number›", the code
      and how long it lasts, the document (Thai type + number), customer, total, status, who asked and when —
      no other personal data. A failed email withdraws the code (502). The route answers
      `{ sent, email (masked), minutes: 10 }`, or 429 + `Retry-After`.
    - **Deleting** — `DELETE …/documents/[id]`: a DRAFT as before — no body, no code, no password. Anything
      else needs `{ code }`: `checkDeleteCode` runs BEFORE the transaction — six digits (400), a live code asked
      for THIS document by THIS user within the 10 minutes (else one answer, 400 "ไม่มีคำขอลบเอกสารนี้…"), the
      guess taken before it is compared (five, the fifth wrong one wipes the code) — and returns the raw state it
      read. The route calls `deleteAccDocument(id, actor, { confirmed: true, spendCode })`, and the code is
      SPENT INSIDE its transaction (`spendDeleteCodeTx`: `UPDATE settings SET value = '' WHERE name = ? AND
      value = <the raw state>`, 409 "รหัสนี้ถูกใช้ไปแล้ว" when no row changed) — after the row is locked and
      `impact.blockedReason` has passed, before anything is deleted. So two tabs with one code delete once, a
      blocked delete never spends it, and a refusal later in the transaction rolls the spend back. Afterwards
      `clearDeleteCodeAttempts`. The delete's audit line ends "(ยืนยันด้วยรหัสจากอีเมล)". `deleteAccDocument` still
      re-checks under the lock: a draft issued in another tab since the route looked (`confirmed: false`) is
      refused, 409 "เอกสารนี้เพิ่งถูกออกเป็นเอกสารจริง — กดลบอีกครั้ง (ต้องใช้รหัสยืนยันจากอีเมล)".
    - **Voiding keeps the password** — every `…/void` route is as before; only deleting moved to the code.
    - **The window (Q6.2)** — [`DocumentDeleteDialog`](./app/accounting/DocumentDeleteDialog.tsx)'s issued branch is
      [`EmailCodeConfirmDialog`](./app/accounting/EmailCodeConfirmDialog.tsx) (the sibling of `PasswordConfirmDialog`, which
      voids, the Excel export and the company settings still use). It opens on what the delete takes with it (every impact
      line and amber note as before) and the line "การลบเอกสารที่ออกแล้วต้องใช้รหัสยืนยัน 6 หลักที่ส่งไปทางอีเมลของเจ้าของ"
      with ONE button, **"ส่งรหัสไปที่อีเมล"** — **opening it sends nothing**: reading what a delete would do must not
      email anyone. The button calls `POST …/documents/[id]/delete-code` (`onRequestCode`); then the window says
      "ส่งรหัส 6 หลักไปที่ {masked email} แล้ว ใช้ได้ {minutes} นาที" and shows the 6-digit field (digits only, max 6,
      `inputMode="numeric"`, `autoComplete="one-time-code"`, focused), **"ขอรหัสใหม่"** (asks again, empties the field, green
      line "ส่งรหัสใหม่แล้ว — ใช้รหัสล่าสุดเท่านั้น") and the red "ลบเอกสาร" button, off until there are six digits. That button
      sends `DELETE { code }`. Any error (a refused ask — 429, 409 blocked, 503, 502 — or a refused delete — wrong code, expired,
      used) shows as a red `role="alert"` under the field, in the server's own Thai; after a failed DELETE the field is
      emptied and focused again and the window stays on the code stage; a failed ask leaves it where it was (on the send
      button if no code had gone yet). Busy: every button off, "กำลังส่งรหัส…" / "กำลังลบ…", Escape and the backdrop do
      nothing; a thrown network error says "ส่งข้อมูลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่". An ask refused as too soon
      (429 with `Retry-After`) is not that fixed sentence but a countdown (§11, `useOtpWait`), with the asking button off
      until it ends; the code already sent can still be typed and submitted. A draft and a blocked document
      are unchanged (`ConfirmDialog`, `{}` / the reason). The seven pages that open `DocumentDeleteDialog` (invoices list and
      detail, receipts, billing notes, credit notes, debit notes, customer POs) kept its props, so none of them changed.
  - **Deleting MANY documents at once, with ONE emailed code (Q8, the owner 2026-12-14: "ทำให้เลือกลบพร้อมกันหลายๆใบได้ด้วย
    ถ้าอยากเลือกลบ").** Q6's delete done in a batch, server side
    ([`bulkDelete.ts`](./app/lib/accounting/bulkDelete.ts); the tick boxes on the six lists are "The screen (Q8.2)", last bullet below).
    **No schema change.**
    - **Three routes**, all behind `requireAccountingUser()`, all `noStoreJson`, all `maxDuration = 60` (route segment
      config, documented in `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/02-route-segment-config/maxDuration.md`
      for `route.ts`; the platform decides what it does with it — a batch of 100 is thousands of queries, and the code route
      previews the batch too, so it has the minute as well as the preview and the delete):
      `POST /api/accounting/documents/bulk-delete/preview { ids }` → `{ deleted, skipped, needsCode }`;
      `POST …/bulk-delete/code { ids }` → `{ sent, email (masked), minutes: 10, preview }` or 429 + `Retry-After`;
      `POST …/bulk-delete { ids, code? }` → `{ deleted, skipped }`. `deleted` is in the order they went; `skipped` is in the
      order selected, each with its `reason`; an item is `{ id, docType, docNo, customerPoNo, buyerName, totalSatang,
      status }` (an id that is not there has only `id`, `docType: ""`).
    - **The limit: 1 to 100 distinct ids** (`BULK_DELETE_LIMIT`; "เลือกได้ครั้งละไม่เกิน 100 ใบ"), a non-string, empty or
      repeated id is a 400 — checked first by every entry point, before any transaction, code or email.
    - **The order, and why.** `runBulkDelete(conn, ids, actor, { codeUsed, refused })` runs in ONE transaction. A document goes
      only when nothing is left that holds it, so a pass goes receipts (RE), credit notes (CN), debit notes (DN), invoices,
      billing notes, customer POs — the latest number of a type first (`parseDocNo`: month, then sequence, so each latest
      number goes back to the counter in turn; drafts last) — and asks for **each** document's impact (`deletionImpactTx`,
      locking reads in the single delete's lock order) only when its turn comes, AFTER the ones before it have gone: a
      receipt goes before its invoice, which then has no live payment left. A document that is still held is left for the
      next pass (an invoice on an open billing note: the note comes after it in the order, so it goes in the same pass and
      the invoice in the next). Passes repeat until one deletes nothing.
    - **What is skipped, and the reason** (the single delete's own words): a document whose `impact.blockedReason` is set, or
      that has `livePayments` ("มีรายการรับชำระแล้ว — ยกเลิกรายการรับชำระก่อนจึงจะลบได้") or `dependentDocs` ("มีเอกสารอื่นอ้างถึงใบนี้ —
      ลบเอกสารนั้นก่อน"); an id that is not there ("ไม่พบเอกสารนี้ (อาจถูกลบไปแล้ว)"). It never stops the others.
    - **The preview** (`previewBulkDelete`) runs that same batch with the real deletes inside a transaction it THROWS AWAY (a
      sentinel thrown out of `withTransaction`, so never a commit), so every later document sees what the earlier ones took
      away, and returns what would happen. `needsCode` = a selected document that exists is not a draft — exactly the
      rule `bulkDelete` applies (NOT "something that would go is not a draft": with a draft to go and an issued one that
      stays, `bulkDelete` still wants the code, so the screen must be told so too). The code request previews first, so the
      owner is told what is skipped and why **before** a code is used up or sent.
    - **A refusal from INSIDE a delete** (a check that runs after the impact check and some writes — a deposit still
      deducted, `assertDepositNotDeductedTx`): the transaction may hold partial writes, so `runBulkDelete` does not carry on —
      it throws `BulkDocRefused { id, message }`; the caller (`withRefusalRetry`) rolls the transaction back and runs the batch
      again in a fresh one with that id skipped (reason: the refusal's message), at most one more try than there are ids. Any
      other error is a real fault: the batch fails (500) and nothing is deleted.
    - **ONE code for the batch** — `requestBulkDeleteCode`: preview, then nothing deletable (409 "ไม่มีเอกสารที่ลบได้ในรายการที่เลือก"),
      only drafts selected (400 "ใบร่างลบได้ทันที ไม่ต้องใช้รหัสยืนยัน"), mail not set up (503), `claimOtpIssue`. It shares Q6's key
      `acc_delete_otp` (so one live code at a time across single and batch, one a minute — `issueDeleteCode`
      is the issuing both use), to `PASSWORD_OTP_EMAIL` only, 10 minutes, once; the state is `{ otp, expiresAt, documentIds:
      the sorted ids, userId }`. A code made for ONE document (`documentId`) never opens a batch and a batch's never opens a
      single delete (`checkDeleteCode` refuses a state that has `documentIds`); another selection needs a new code. The email
      (`bulkDeleteCodeEmail`) gives the count, the total, who and when, a table of the documents to be deleted in the order they
      go (เอกสาร, ลูกค้า, ยอดรวม, สถานะ — a customer PO as "PO ลูกค้า ‹number›") and, when there are any, the table "ข้ามไป (ลบไม่ได้)"
      with the reasons — no address or tax id.
    - **Deleting** — `bulkDelete`: every selected id that exists is a draft → no code; otherwise `checkBulkDeleteCode` BEFORE the
      transaction (the same six-digit, five-guess rules as the single code; the stored `documentIds` must equal the sorted
      ids). In ONE `withTransaction`: `spendDeleteCodeTx` first (inside every try — a rolled-back try gives the code back),
      then `runBulkDelete`; after the commit `clearDeleteCodeAttempts`. If nothing at all could be deleted the spend is still
      committed (the code was used on that selection) and the answer is the empty `deleted` with the reasons. A drafts-only
      batch runs with `confirmed: false`, so a draft issued in another tab since the lookup is refused by the delete under its
      lock (skipped, not deleted without a code).
    - **The audit**: `deleteAccDocumentTx(conn, id, actor, { confirmed, spendCode?, auditNote? })` is `deleteAccDocument`'s body
      for a caller that owns the transaction (`deleteAccDocument` is `withTransaction` around it, unchanged); each delete in the
      batch writes its own `doc.delete` line ending `auditNote` — " (ลบหลายใบพร้อมกัน · ยืนยันด้วยรหัสจากอีเมล)", or
      " (ลบหลายใบพร้อมกัน)" for drafts only — in place of the single delete's " (ยืนยันด้วยรหัสจากอีเมล)".
    - **The screen (Q8.2)** — tick boxes on EVERY accounting list (invoices, receipts, billing notes, credit notes, debit
      notes, customer POs: `app/accounting/{invoices,receipts,billing-notes,credit-notes,debit-notes,sales-orders}/page.tsx`)
      and the window that goes with them. **No schema change.**
      - [`useBulkSelection(shownIds)`](./app/accounting/useBulkSelection.ts) — the ticks, over the rows the page SHOWS, in the
        order it shows them: `isSelected`, `toggle`, `allShownSelected`, `someShownSelected` (SOME but not all — the header
        box's half-ticked state), `toggleAllShown`, `clear`, `selectedIds`, `count`. When the shown rows change (a search, a
        status tab, a range, a reload) an id that is no longer shown drops out **in that very render** (state adjusted while
        rendering, not in an effect) and does not come back ticked when shown again, and `toggle` ignores an id that is not
        shown — so nothing hidden can ever be handed to the delete. A page passes `[]` while its list is loading or failed.
      - [`BulkSelectBox`](./app/accounting/BulkSelectBox.tsx) — the checkbox (its `aria-label`, the `indeterminate` property,
        and a click that never reaches the row), with `BulkHeaderCell` (first `<th>`, "เลือกทั้งหมดที่แสดงอยู่") and
        `BulkRowCell` (first `<td>`, "เลือก ‹number›" — "ร่าง" for a draft, the customer's PO number for a customer PO; it
        swallows clicks, so neither the box nor the space round it opens the row). A ticked row is `bg-sky-50`. The pages with
        a `md:hidden` card list (invoices, receipts, customer POs) put the same box in each card OUTSIDE its `<Link>`; the
        billing, credit and debit note tables are the same table on every width, so they have no cards. The receipts total
        line's `colSpan` went from 4 to 5 for the new column.
      - [`BulkDeleteBar`](./app/accounting/BulkDeleteBar.tsx) — shown only while something is ticked: a white bar fixed to the
        bottom (`z-40`: above the page, under the dialogs' `z-110`) with "เลือกแล้ว {n} ใบ", the red "ลบที่เลือก" and "ยกเลิกการเลือก".
        Over 100 (`BULK_DELETE_MAX`, pinned by a test to the server's `BULK_DELETE_LIMIT`, which a client file cannot import
        because bulkDelete.ts is `server-only`) the red button is off and the bar says "เลือกได้ครั้งละไม่เกิน 100 ใบ". The page's
        list container gets `pb-20` while the bar shows, so the last row is never under it, and the bar's content has
        `pl-24 md:pl-32` of left padding because the admin bell (`GlobalAdminBell`, `z-[90]`) floats over the bottom-left corner.
      - [`BulkDeleteControls`](./app/accounting/BulkDeleteControls.tsx) — the bar and the window as ONE piece for a page: it
        opens the window on `selection.selectedIds` as they are at that moment; on `onDone` it clears the ticks and calls the
        page's `onDeleted` (`setStatus("loading")` + `setReload`, the page's own way); closing with `onCancel` keeps the ticks.
      - [`BulkDeleteDialog`](./app/accounting/BulkDeleteDialog.tsx) `{ ids, onCancel, onDone(result) }` — works from the ids it
        was opened with (a later prop change is ignored: what is read and what is sent are one set). **On open** it POSTs
        `…/bulk-delete/preview` (spinner "กำลังตรวจสอบเอกสารที่เลือก…") and **emails nothing, deletes nothing** — a failed preview
        shows the server's words with "ลองอีกครั้ง" and "ปิด". Then two lists, each scrollable: "จะลบ {n} ใบ" (in the server's
        delete order — "‹Thai type› ‹number›" through `docTypeLabel` (exportRules.ts, the label map the email uses), a customer
        PO as "PO ลูกค้า ‹number›", a draft as "‹type› (ร่าง)" — the customer and the total, and "ยอดรวม ‹sum› บาท") and the amber
        "ลบไม่ได้ — จะข้ามไป {m} ใบ" with each reason, under the note "ระบบจะลบตามลำดับนี้เอง … ลบแล้วกู้คืนไม่ได้". Nothing deletable →
        the skipped list, "ไม่มีเอกสารที่ลบได้ในรายการที่เลือก" and only "ปิด". `needsCode` false (drafts only) → a red
        "ลบ {n} ใบ" that POSTs `…/bulk-delete { ids }` with no code. `needsCode` true → the Q6.2 window
        (`EmailCodeConfirmDialog`, not copied) with the lists as its children, titled "ลบเอกสาร {n} ใบ?", confirm "ลบ {n} ใบ", red:
        `onRequestCode` POSTs `…/bulk-delete/code { ids }` and, when the answer carries a `preview`, the lists update to it (what
        will go may have changed since the window opened — an amber line says so when the two lists differ from what was first
        shown); `onSubmit(code)` POSTs `…/bulk-delete { ids, code }`. After a successful delete: "ลบแล้ว {k} ใบ" (what the SERVER
        deleted, not what the preview promised), the amber "ข้ามไป {m} ใบ" with reasons if it skipped any, and "ปิด" — which, like
        Escape and the backdrop, calls `onDone(result)` so the list always reloads. Busy: no Escape, no backdrop, every button
        off; a network failure says "ส่งข้อมูลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่". `role="dialog"`, `aria-modal`, the title as its
        name, `useModalEscape`. `EmailCodeConfirmDialog` only gained `max-h-[90vh] overflow-y-auto` on its panel (two lists made it
        taller than a short screen).
      - Tests: `__tests__/pages/accountingBulkSelection.test.tsx` (hook, bar, box), `accountingBulkDeleteDialog.test.tsx` (the
        window alone, fetch mocked), `accountingBulkDeletePages.test.tsx` (each of the six pages, and the invoices page's whole flow).
  - **Keeping accounting documents 6 years, then deleting them (Q7, the owner 2026-12-14: "เอกสารบัญชีทั้งหมด: ใบแจ้งหนี้/ใบกำกับภาษี,
    ใบเสร็จ, ใบวางบิล, ใบลดหนี้, ใบเพิ่มหนี้ เก็บไว้แค่ 6 ปีแล้วลบอัตโนมัติ").** Four steps: **7.1 the rules (done)**,
    **7.2 the 30-day notice — an email with an Excel list to the owner (done — "Step 7.2" below)**, **7.3 the delete itself (done —
    "Step 7.3" below)**, **7.4a the pause switch, the status and the Excel download — the server (done — "Step 7.4a" below)**, **7.4b
    the settings card on `/accounting/settings` (next date, Excel download, the pause switch — done, "Step 7.4b" below)**. **Steps 7.1 and 7.2 delete
    nothing; step 7.3 is the one that does; step 7.4a is what can stop it.** Step 7.1 emailed nothing and had no route, no screen and
    no schema change; step 7.2 emails the notice from the nightly job (schema v66); step 7.3 makes the nightly job delete (no schema
    change); step 7.4a adds the pause switch (one `settings` row, no schema change) and the status and export routes; step 7.4b is the
    screen for all of it (a card on `/accounting/settings`, no schema change).
    - **The owner's three answers.** (1) The 6 years count from the END of the document's year: everything dated in 2026 is due
      on **1 January 2033**. (2) Linked documents are ONE SET and go together, and only when EVERY document in the set is past
      its 6 years. (3) The notice email is 30 days before each deletion (step 7.2).
    - **The rules** — [`retentionRules.ts`](./app/lib/accounting/retentionRules.ts), pure (no DB, no `server-only`, so a test or
      the screen can import it): `RETENTION_YEARS = 6`, `retentionDueDate(date)`, `buildRetentionSets({ documents, payments,
      billingItems, payouts })`, `isDueOn(set, day)`, `setsDueBy(sets, day)`.
      - **Which documents are one set** (union-find): one's `relatedDocId` is the other's id (receipt → invoice or customer PO,
        credit / debit note → invoice, invoice → the billing note it was made from — ANY non-empty link, whatever the types);
        one's `salesOrderId` is the other's id (an invoice delivered from a customer PO); they share a non-empty `salesRecordId`;
        one `acc_payments` row names both (its `documentId`, `receiptId` and `billingNoteId` are all one set); an
        `acc_billing_items` row (its note and its invoice). Chains are transitive, so a customer PO, its invoices, their receipts,
        credit notes and the billing note that gathered them are one set. A link to an id that is not among the documents is
        ignored (it makes no member and joins nothing); a document with no links is a set of one; drafts and voided documents
        are members like any other.
      - **The newest date** of a set is the latest of every member's `issueDate`, the `paidDate` of every payment row that names
        a member (voided rows too) and the `paidDate` of every commission payout of a member customer PO (voided too) — so a
        set is never due earlier than its last money movement + 6 years. **The due date** is 1 January of (the year of the
        newest date + 6 + 1): `2026-03-05` and `2026-12-31` → `2033-01-01`, `2027-01-01` → `2034-01-01`, a leap day like
        `2028-02-29` → `2035-01-01`.
      - **An unreadable date means NEVER due** (`newestDate` and `dueDate` are `null`, and `setsDueBy` never returns the set).
        A date is readable only if `isValidDateString` accepts it AND its year is 2000 or later — the company's system began in
        2026, so `0026` or `1026` is a typing mistake that would otherwise delete a set almost at once. ONE unreadable date
        among a set's documents, payments or payouts is enough. A due date that would need five digits (a document of year
        9993 or later) is `null` too, because the dates are compared as text. `isDueOn(set, day)` is also false when `day`
        itself is not a real date. The rule is always: keep when in doubt.
      - **Deterministic**: ids are compared as plain strings (not by locale); `key` is the smallest id of the set; `documentIds`
        are sorted; `documents` are sorted by issue date, then number (no number last), then id; the sets come out by `dueDate`
        (null last), then `key` — the same input in any order gives the same output.
    - **The reading** — [`retention.ts`](./app/lib/accounting/retention.ts) (`server-only`): `loadRetentionSets()` runs four plain
      SELECTs through `query` (`acc_documents`, `acc_payments`, `acc_billing_items`, `acc_commission_payouts`, only the columns
      the rules need, every row, no WHERE — accounting volume is a few thousand documents a year), maps the rows (BIGINT as a
      string → number; a null or empty link, or an empty `docNo`, → null) and calls `buildRetentionSets`. No transaction, no
      lock, no write.
    - **The nightly job no longer says accounting documents are never auto-deleted** —
      [`app/api/quotations/cleanup/route.ts`](./app/api/quotations/cleanup/route.ts): the comment on `billingDeleted` records the
      owner's decision of 2026-12-14 (kept 6 years, then deleted, 30 days after the owner is told), says this job sends the notice
      (step 7.2) and does the deletion (step 7.3). `billingDeleted` keeps its name in the JSON for compatibility and is now the
      number of accounting documents that night's delete removed (it was always 0 before 7.3).
    - Tests: `__tests__/lib/accountingRetentionRules.test.ts` (the rules, pure), `__tests__/lib/accountingRetention.test.ts` (the
      reading, `query` mocked).
    - **Step 7.2, the notice (the owner: "30 วันก่อนลบ ส่งอีเมลมาที่เรา พร้อมไฟล์ Excel รายการที่จะลบ") — deletes NOTHING; schema v66.**
      Every night the cleanup job calls `sendRetentionNotices(today?)` ([`retentionNotice.ts`](./app/lib/accounting/retentionNotice.ts),
      `server-only`): the sets due within the next `NOTICE_DAYS` (30) days — and any already overdue — that the owner has not
      been told about are emailed to the owner's fixed address (`PASSWORD_OTP_EMAIL`, the one Q6's codes use) in ONE email with ONE
      Excel file attached, and each is written down as told.
      - **The table** — `acc_retention_notices` (**v66**, one `CREATE TABLE IF NOT EXISTS` with its indexes inside — a fresh database
        and an existing one get it the same way; no foreign keys): `id`, `setKey` (the set's smallest id), `idsHash CHAR(64)`
        (UNIQUE `uq_arn_hash`), `documentIds MEDIUMTEXT` (the JSON array of the set's sorted ids), `documentCount`, `dueDate` (the
        set's, from 7.1), `deleteOn` (INDEX `idx_arn_delete`: the earliest day step 7.3 may delete it), `noticedAt` (ISO instant the
        email went) and `deletedAt` (NULL until step 7.3 sets it).
      - **Told ONCE per exact set.** `retentionIdsHash(ids)` is the sha256 (hex) of `JSON.stringify(sortedIds)`; a set whose hash
        already has a row is dropped from the night's work. A set that GAINED or LOST a document has another hash, so it counts as
        not yet told and the owner is told again — which can only delay a deletion, never hurry one. Nothing due and untold → status
        `none`: no email, no write, and the documents are not even read.
      - **The horizon and `deleteOn`.** `setsDueBy(sets, today + 30 days)` (7.1): a set due exactly today + 30 is in, today + 31 is
        not, an overdue one is in. `deleteOn` = the LATER of today + 30 and the set's own `dueDate` — so an overdue set is never
        deleted sooner than 30 days after it was told (in practice every set of a night has the same `deleteOn`, today + 30, because
        the horizon is the due-by day; the later-of is the guarantee, the earliest is what the email and the file name say).
      - **One transaction, the email inside it.** The rows are INSERTed (batches of up to 50 sets), THEN `sendSystemHtmlEmail` is called,
        THEN the transaction commits — all in one `withTransaction`. An email that throws rolls the rows back and the error comes out
        (the nightly job logs it and tomorrow tries again): **no email = no row = no delete later**. If an INSERT hits the unique hash
        (`ER_DUP_ENTRY`: another run told the owner a moment ago) it rolls back, sends nothing and answers `already`. (A transient
        database error exactly at the commit can run the body again, and then the owner gets the same email twice — harmless, since
        a delete needs a row.) Every read is a plain SELECT done BEFORE the transaction, so it stays short.
      - **Mail off.** `isMailConfigured()` false (checked after the untold sets are known, before any document is read) → one
        `console.warn` line and status `mail-off`: NOTHING is written, so nothing can be deleted until the owner has been told.
      - **Reading the details** — only for the sets to tell, in `IN (…)` lists of at most 500 ids (every `?` a value, nothing
        spliced into the SQL): `acc_documents` (id, docType, docNo, status, isTaxInvoice, issueDate, buyerName, buyerTaxId, buyerBranch,
        customerPoNo, projectName, vatBaseSatang, vatSatang, totalSatang, paidSatang, voidReason), `acc_document_lines` by
        `documentId`, and `acc_payments` where `documentId`, `receiptId` OR `billingNoteId` is one of them (a payment that names
        documents in two lists comes back twice and is kept once, by its id). BIGINT / DECIMAL arrive as strings and are turned
        into numbers.
      - **The Excel** — [`retentionSheets.ts`](./app/lib/accounting/retentionSheets.ts), pure: `retentionSheets({ sets, deleteOn,
        documents, lines, payments })` → three sheets, each with two heading lines (what it is, and the delete day), satang in and
        baht out as numbers listed in `moneyColumns`, dates through `formatDisplayDate`. **"เอกสาร"** — one row per document, set by
        set (ชุดที่ 1..N in the order given) then in the set's own member order: ชุดที่, วันที่จะลบ, ประเภทเอกสาร (`docTypeLabel`; a
        customer PO is "PO ลูกค้า"), เลขที่ (a customer PO's own number; "(ร่าง)" for a draft with none), สถานะ (ร่าง / ออกแล้ว /
        ยกเลิกแล้ว), วันที่เอกสาร, ลูกค้า, เลขประจำตัวผู้เสียภาษี, สาขา, PO ลูกค้า, โปรเจค, มูลค่าก่อนภาษี, ภาษีมูลค่าเพิ่ม, ยอดรวม, รับชำระแล้ว,
        เหตุผลที่ยกเลิก (only on a void). **"รายการสินค้า"** — one row per line, document by document in that order, each by
        `sortOrder`: ชุดที่, เลขที่เอกสาร, ลำดับ, สินค้า/บริการ, รายละเอียด, จำนวน, หน่วย, ราคาต่อหน่วย, ส่วนลด, จำนวนเงิน, หมายเลขเครื่อง.
        **"รับชำระ"** — one row per payment row that names a document of the notice, by paid date: ชุดที่, เอกสาร, ใบเสร็จ, ใบวางบิล
        (the numbers of its `documentId`, `receiptId`, `billingNoteId`), วันที่รับ, วิธีรับ (`methodLabel`), จำนวนเงิน, หัก ณ ที่จ่าย,
        ค่าธรรมเนียม, หมายเหตุ, สถานะ ("ยกเลิกแล้ว" for a voided payment). A document whose full row could not be read (it went
        between the two reads) is still listed, from what the rules know, with its other money cells empty. The file is
        `retentionFileName(deleteOn)` = `เอกสารบัญชีครบ6ปี-ลบวันที่-<YYYY-MM-DD>.xlsx`.
      - **The bytes** — `buildExcelWorkbook(XLSX, sheets)` was lifted out of the client's `downloadExcel` in
        [`xlsxExport.ts`](./app/lib/xlsxExport.ts) (the download button behaves as before; the module is still never imported there,
        it is handed in), and [`xlsxServer.ts`](./app/lib/xlsxServer.ts) (`server-only`) `excelFileBuffer(sheets)` writes it to a
        `Buffer` with `await import("xlsx")`. Text that looks like a formula is neutralised exactly as in every other export.
      - **The email** — `retentionNoticeEmail({ sets, deleteOn, taxInvoiceIds? })` through `renderEmail`, in the style of `bulkDeleteCodeEmail`:
        subject `[แจ้งล่วงหน้า] เอกสารบัญชีครบ 6 ปี <n> ใบ จะถูกลบวันที่ <date>`; title "เอกสารบัญชีที่จะถูกลบอัตโนมัติ"; an intro (past 6
        years counted from the end of their year, deleted on or after the day, linked documents together as a set); the facts
        (วันที่จะลบ, จำนวนชุด, จำนวนเอกสาร, and "มูลค่าใบแจ้งหนี้รวม (ไม่นับที่ยกเลิก)" — the sum of `totalSatang` of the documents whose
        `docType` is `INV` and that are not void, and **only those**: a set also holds its receipts, credit and debit notes, billing
        note and customer PO, which are the same money again, so adding every document would show a 1,000 baht sale with its receipt
        as 2,000; a notice with no invoice shows 0.00 บาท); a table (ชุดที่, เอกสาร, วันที่, ลูกค้า, ยอดรวม — the per-row column
        stays: one row is one document) of **at most `EMAIL_ROWS_MAX` = 100 rows** then "และอีก N ใบ — ดูทั้งหมดในไฟล์ Excel ที่แนบมา";
        and a note that the attached file is a full copy to keep. A document is named as it is printed, the same as in the Excel
        (`docTypeLabel(docType, isTaxInvoice)`: "ใบแจ้งหนี้/ใบกำกับภาษี" for a tax invoice): the email takes the optional
        `taxInvoiceIds` (a `ReadonlySet` of ids) and `sendRetentionNotices` passes the ids of the detail rows read for the Excel whose
        `isTaxInvoice` is true — none given means every document is named plain. **No "if it was not you" warning** — nobody asked
        for this email.
        `sendSystemHtmlEmail` gained an optional 5th argument `attachments` (`{ filename, content: Buffer, contentType? }[]`), passed
        to nodemailer only when given, so every other caller is unchanged.
      - **The nightly job** — after the existing purges, in its OWN `try/catch`: a notice that throws is logged
        (`[cron:quotations-cleanup] retention notice FAILED`) and the run still answers 200 — it must not fail the other cleanups, and it
        can only delay a deletion. The JSON and the `ok` log line gained `retentionNotice` (`none` / `sent` / `mail-off` / `already` / `paused`,
        or `failed`), `retentionSets` and `retentionDocs`. The auth logic is untouched. Step 7.3's delete runs right after it
        ("Step 7.3" below), and a notice that failed does not stop it.
      - Tests: `__tests__/lib/accountingRetentionSheets.test.ts` (the sheets, pure), `accountingRetentionNotice.test.ts` (the notice
        and the email — `db`, `mailer`, `xlsxServer` and `retention` mocked; the transaction really keeps or drops what was
        written), `xlsxServer.test.ts` (the REAL `xlsx`: built, read back), the `sendSystemHtmlEmail` cases in `mailer.test.ts`,
        the v66 cases in `db.test.ts`, and the retention cases of the cleanup route in `__tests__/api/quotations.test.ts`.
    - **Step 7.3, the delete itself (the owner: "เก็บไว้แค่ 6 ปีแล้วลบอัตโนมัติ") — DELETES FINANCIAL RECORDS FOR GOOD; no schema change.**
      Every night, right after the notice, the cleanup job calls `runRetentionDeletes(today?, opts?)`
      ([`retentionDelete.ts`](./app/lib/accounting/retentionDelete.ts), `server-only`). Every rule below keeps when in doubt.
      - **Which sets may go** (decided OUTSIDE any transaction). `setsDueBy(loadRetentionSets(), today)` — due ON OR BEFORE today
        (not the notice's 30-day horizon); then the notices are read (`SELECT id, idsHash, documentIds, deleteOn, noticedAt FROM
        acc_retention_notices WHERE idsHash IN (…) AND deletedAt IS NULL`, lists of at most 500). A set is deletable only when ALL
        hold: a notice row has the set's hash (`retentionIdsHash`), that row's `documentIds` is EXACTLY
        `JSON.stringify(set.documentIds)`, it is unused (`deletedAt IS NULL`), and its `deleteOn` is a real date that is `<= today`
        (an empty or broken `deleteOn` never lets a set go — as text it would sort before every day). Every other DUE set is
        `waiting` (it will be, or already was, told by 7.2; a set that changed since its notice has another hash, so no notice, so it
        waits for a new one). A set that is not due yet is not looked at and not counted.
      - **One transaction per set** (`withTransaction`, so one bad set cannot undo another), in this order. (a) **Lock the members** —
        `SELECT <the RetentionDoc columns + isTaxInvoice> FROM acc_documents WHERE id IN (…) ORDER BY id FOR UPDATE`; a member that
        is gone → skip `changed`, nothing written. (b) **Re-check under the lock** that the set is still EXACTLY what the owner was
        told and still due. The neighbourhood is read in the same transaction — documents pointing at a member
        (`relatedDocId` / `salesOrderId`), documents a member points at, documents sharing a member's `salesRecordId`,
        `acc_payments` naming a member in any of its three columns, `acc_billing_items` of a member, `acc_commission_payouts` of a
        member, and the documents those rows name — and 7.1's `buildRetentionSets` is run on it (the rules are not copied).
        **These reads are LOCKING reads (`FOR UPDATE`), one indexed column per statement** (`relatedDocId`, `salesOrderId`,
        `documentId`, `receiptId`, `billingNoteId` of payments, `billingNoteId` and `invoiceId` of billing items — each read in its
        own query and kept once by its row `id` —, the payouts' `salesOrderId`, and the named documents by primary key). Why: on
        TiDB (pessimistic transactions) a plain SELECT reads the snapshot of the transaction's START, so a payment, receipt or
        credit note committed while the lock on the members was being waited for (the payment code locks the invoice first, so it
        wins and we wait) would be invisible — the set would look unchanged and be deleted, our DELETEs reading the latest rows,
        leaving the new receipt orphaned. A locking read returns the latest committed rows on TiDB and MySQL alike; one column per
        statement because an OR over two columns can fall back to a full scan, which on MySQL locks every row it scans. **The one
        PLAIN read left is the documents sharing a member's `salesRecordId`** (`acc_documents.salesRecordId` has no index, so
        FOR UPDATE would lock the whole table): acceptable because a document that joins a member's sale is made with a
        `relatedDocId` / `salesOrderId` link to that member (a credit or debit note gets a sale of its own, not the invoice's),
        which the locking reads already catch. The set
        that holds the notice's key must have the notice's `documentIds` (else skip `changed`: a credit note, a payment, a billing
        item or a shared sale joined it, or a link moved) and must still be `isDueOn(today)` (else skip `not-due`: e.g. a payment
        dated later appeared). A skip writes NOTHING: the transaction commits empty and the result lists `{ key, reason }`. A
        neighbour's own neighbours are not read — one neighbour already makes the set different. (c) **Delete**, every IN list
        chunked ≤ 500, children first: the sales of the members' non-empty `salesRecordId`s — `UPDATE customer_equipments SET
        salesRecordId = ''` (the machines are KEPT, only unlinked; the rows changed are `machinesKept`), then `DELETE` from
        `sales_record_items`, `sale_cost_items`, `sales_records` — then `UPDATE sales_records SET dealId = NULL WHERE dealId IN
        (members)`, `DELETE acc_payments` (`documentId`, `receiptId` or `billingNoteId` a member — live and voided alike),
        `acc_billing_items`, `acc_plan_items`, `acc_commission_payouts`, `acc_document_lines`, `acc_documents`; then ONE audit line per
        document (`writeAudit`, the new action `doc.retention.delete`, `userId` "system", `username` "ระบบ (ลบอัตโนมัติ ครบ 6 ปี)", the
        document's id and number — a customer PO's own number — cut to the column's 60, and `detail` "ลบอัตโนมัติ (เก็บครบ 6 ปี) ·
        <type and number> · <buyer, cut to 150> · <total> บาท · แจ้งเจ้าของล่วงหน้าเมื่อ <the notice's day>"); and last `UPDATE
        acc_retention_notices SET deletedAt = ? WHERE id = ? AND deletedAt IS NULL`, which must change exactly ONE row — otherwise it
        throws and the whole set rolls back (another run did it). **Kept:** the machines, the audit log (nothing in it is ever
        deleted), and the document numbers (`releaseDocNoIfLatest` is NOT called — these are years-old numbers). The body keeps
        nothing outside itself — `withTransaction` may run it again after a transient error — so what it found goes out through its
        return value.
      - **The nightly limits.** At most `DELETE_SETS_PER_NIGHT` = 100 sets are STARTED a night (a skipped or failed one counts), and no
        new set starts once `now() - start >= DELETE_TIME_BUDGET_MS` = 25 s (`opts.maxSets`, `opts.timeBudgetMs`, `opts.now` are for
        tests): the sets left are `more: true` and go the next nights. A set whose transaction throws is logged (`[retention] delete
        FAILED`, its key, the error), counted in `failed` and tried again tomorrow; the next set still runs. The result is `{
        deletedSets, deletedDocs, machinesKept, waiting, skipped[], failed, more, paused }`. It throws only when the sets or the notices
        cannot be READ (nothing is deleted then).
      - **The summary e-mail.** If anything was deleted and mail is set up, ONE e-mail goes to `PASSWORD_OTP_EMAIL` (no attachment) AFTER
        the deletes are committed, in its own `try/catch` — a failure is only logged (`[retention] delete summary e-mail FAILED`) and
        the result still reports the deletes. `retentionDeletedEmail({ sets, at, more, taxInvoiceIds? })` (the sets are those deleted,
        from the LOCKED rows) through `renderEmail`: subject `[ลบแล้ว] เอกสารบัญชีครบ 6 ปี <docs> ใบ (<sets> ชุด)`, title "ลบเอกสารบัญชีที่เก็บครบ 6
        ปีแล้ว", an intro (deleted automatically as announced 30 days earlier, the Excel copy is in that earlier e-mail, machines are
        kept), the facts (ลบเมื่อ in Bangkok time, จำนวนชุด, จำนวนเอกสาร and the invoices-only value of 7.2), the table of at most
        `EMAIL_ROWS_MAX` documents then "และอีก N ใบ", and — when `more` — "ยังมีเอกสารที่ครบกำหนดเหลืออยู่ ระบบจะลบต่อในคืนถัดไป". No warning.
        To share the wording with 7.2, `retentionNotice.ts` now exports `documentName`, `invoiceValueSatang`, `EMAIL_TABLE_HEAD` and
        `emailDocumentRows` (the notice e-mail uses them too; its output is unchanged).
      - **The nightly job** — `runRetentionDeletes()` runs right after `sendRetentionNotices` in its OWN `try/catch`
        (`[cron:quotations-cleanup] retention delete FAILED`; the run still answers 200 — it must not turn the purges already done into
        a FAILED run — and since it only ever deletes a set that has a notice on record, it runs even when tonight's notice failed).
        `billingDeleted` is now the documents deleted (`deletedDocs`; 0 when it failed). The JSON and the `ok` log line gained
        `retentionDelete` (`ok` / `failed`), `retentionDeletedSets`, `retentionWaiting` and `retentionMore`. The route exports
        `maxDuration = 60` so the 25-second budget fits inside the function's limit. The auth logic is untouched.
      - Tests: `__tests__/lib/accountingRetentionDelete.test.ts` (a small fake world — documents, payments, billing items, payouts and
        notices — behind the mocked `db`, with the real rules and hash; every statement of a transaction is recorded and a transaction
        that throws is "rolled back") and the delete cases of the cleanup route in `__tests__/api/quotations.test.ts`.
    - **Step 7.4a, the pause and the status (the owner: "หยุดลบอัตโนมัติ", behind the password like every other settings change) — the
      server only: no schema change, no screen (the card is step 7.4b, below).** **While it is paused NOTHING is deleted and no notice is
      sent.**
      - **The switch** — [`retentionSettings.ts`](./app/lib/accounting/retentionSettings.ts) (`server-only`): one `settings` row,
        `acc_retention_paused` (`RETENTION_PAUSE_KEY`). `getRetentionPause()` → `{ paused, at, by }`. No row, or an empty value, is
        not paused; a JSON `{ "at": "<ISO>", "by": "<username>" }` is paused, with those values; **any other non-empty value is paused
        too**, with `at` and `by` null (and a field that is not a text is null) — fail safe: a damaged setting keeps documents, it
        never deletes them. A database error is not caught: the nightly job must not carry on blind.
      - **Pausing** — `setRetentionPause(true, actor)`: already paused (a damaged value counts) → nothing changes, no audit line, the
        current state comes back. Otherwise it writes `{ at: now, by: the username }` and ONE audit line.
      - **Resuming** — `setRetentionPause(false, actor, today?)`: not paused → nothing changes. Otherwise, in this order: (1) **push
        every unused notice forward** — `UPDATE acc_retention_notices SET deleteOn = ? WHERE deletedAt IS NULL AND deleteOn < ?`, both
        values `today + NOTICE_DAYS` (30 days; `today` defaults to Bangkok's day; a `today` that is not a real date throws before
        anything is written) — so nothing the owner was told about goes the moment the switch is turned on, they get 30 days again;
        (2) **then** clear the flag (`setSetting(key, "")`) — in this order a nightly run in between still sees "paused", and if the
        UPDATE fails the switch stays on; (3) the audit line. `NOTICE_DAYS` now lives in the pure
        [`retentionRules.ts`](./app/lib/accounting/retentionRules.ts) and `retentionNotice.ts` re-exports it (so every old import still
        works): the notice reads the switch and the switch needs the 30, and keeping the constant in the rules avoids the two importing
        each other.
      - **Where the nightly job looks.** `sendRetentionNotices`: its FIRST action is `getRetentionPause()`; paused → `{ status:
        "paused", sets: 0, documents: 0, deleteOn: null }` having read, written and emailed nothing. `runRetentionDeletes`: the same
        first action → the empty result with `paused: true` (nothing else read — no sets, no notices, no mail check); **and again
        before EACH set** (after the cap and the time budget, which cost nothing to check), because the owner may press the switch while
        the night's run is going: paused midway → the run stops, `paused: true` and `more: true` (the sets not started are neither
        `waiting`, `skipped` nor `failed`), and the summary e-mail still covers what was already deleted. The result gained `paused`
        (false normally). A switch that cannot be read at the START throws (the route logs it; nothing was deleted); one that cannot be
        read MIDWAY stops the run with `more: true`, logs `[retention] could not read the pause switch midway` and still sends the
        summary (throwing there would have lost the e-mail for sets already deleted). **The nightly route** reports `retentionNotice:
        "paused"` and a new `retentionPaused` (the delete's `paused`; false when the delete failed) in its JSON and on the `ok` log
        line.
      - **The status** — [`retentionStatus.ts`](./app/lib/accounting/retentionStatus.ts) (`server-only`): `retentionStatus(today?)` →
        `{ paused, pausedAt, pausedBy, today, totalSets, totalDocs, nextDueDate, roundSets, roundDocs, notifiedSets, earliestDeleteOn,
        neverDueSets }`. `nextDueDate` is the earliest non-null `dueDate` of any set (it may be in the past: overdue). **The round**
        is `setsDueBy(sets, max(today + 30, nextDueDate))`: within 30 days of the next due date, everything due by then (what the
        nightly notice tells); further off, the sets of the next due date alone. A **notified** set is one with an unused notice
        (`deletedAt IS NULL`) whose hash is `retentionIdsHash(ids)` and whose stored `documentIds` are exactly the set's ids and whose
        `deleteOn` is a real day — the delete's own test, now the exported `noticeCovers` of
        [`retentionDelete.ts`](./app/lib/accounting/retentionDelete.ts) (with `readNotices` and `NoticeRow` exported; the delete uses
        them too). `earliestDeleteOn` is the smallest, over the round, of a told set's notice `deleteOn` and an untold set's
        `max(dueDate, today + 30)` (it still has to be told); null when the round is empty. `neverDueSets` are the sets with no due
        date (an unreadable date): counted, in no round, never deleted.
      - **The export** — `retentionExport(today?)` → `{ filename, sheets, sets, documents }` or null when the round is empty: the
        round's details through the notice's own `readDetails` (now exported) and `retentionSheets` (the same three sheets the notice
        attaches), `deleteOn` = `earliestDeleteOn`, `filename` = `retentionFileName(earliestDeleteOn)`. **Both functions only READ**:
        nothing is written, nothing is emailed.
      - **The routes** (`withRoute`, `requireAccountingUser()`, `noStoreJson`, Thai messages, `maxDuration = 60` on both):
        `GET /api/accounting/retention` → the status. `PUT /api/accounting/retention` `{ paused, password }` → `paused` must be a boolean
        (else 400 "กรุณาเลือกว่าจะหยุดหรือเปิดการลบอัตโนมัติ", checked BEFORE the password so a slip spends no try; a missing or unreadable
        body is the same 400), then `requirePassword` (a wrong one is its own 403 and nothing changes), then `setRetentionPause`, then the
        FRESH status. `GET /api/accounting/retention/export` → `{ filename, sheets }` for the browser to write as .xlsx, or 404
        "ยังไม่มีเอกสารที่ครบกำหนดลบ" when the round is empty; it asks no password (the page is behind the module's gate, and the file is a
        copy of what the owner was emailed) but leaves an audit line.
      - **The audit lines** (`acc_audit_log`, written by the person's own username): pausing → `settings.update` "หยุดลบเอกสารบัญชีอัตโนมัติ
        (เก็บ 6 ปี)"; resuming → `settings.update` "เปิดลบเอกสารบัญชีอัตโนมัติอีกครั้ง — ชุดที่แจ้งไว้แล้วจะลบได้ไม่ก่อนวันที่ <today + 30>"; the
        download → `data.export` "ดาวน์โหลดรายการเอกสารที่จะถูกลบ (เก็บครบ 6 ปี) · <n> ชุด <m> ใบ".
      - Tests: `__tests__/lib/accountingRetentionSettings.test.ts` (the switch, the resume's UPDATE and its order),
        `accountingRetentionStatus.test.ts` (the status and the export), the pause cases added to `accountingRetentionNotice.test.ts` and
        `accountingRetentionDelete.test.ts`, `__tests__/api/accountingRetention.test.ts` (the three routes) and the pause cases of the
        cleanup route in `__tests__/api/quotations.test.ts`.
    - **Step 7.4b, the card — the screen for 7.4a (no schema change, no new route).**
      [`RetentionCard.tsx`](./app/accounting/settings/RetentionCard.tsx) (`"use client"`) sits at the foot of `/accounting/settings`,
      right after the bank accounts, inside `SettingsBody` — so it only shows once the page is past its two-factor gate and its
      settings loaded. It loads its own status (`GET /api/accounting/retention`, `no-store`); a failed or damaged load (a shape check
      on the JSON: `paused` a boolean, the counts numbers, `today` a text, the dates text or null) is a `role="alert"` line with the
      server's reason (or "โหลดสถานะการลบเอกสารอัตโนมัติไม่สำเร็จ") and "ลองใหม่" **inside the card only** — the rest of the page never
      depends on it. It imports only the TYPE `RetentionStatus` (`import type` — `retentionStatus.ts` is `server-only`) and the pure
      `NOTICE_DAYS` from `retentionRules.ts`.
      - **Running**: a green "เปิดอยู่ — ระบบลบเอกสารที่ครบ 6 ปีให้อัตโนมัติ"; no sets at all → "ยังไม่มีเอกสารบัญชีในระบบ" and nothing
        else; otherwise the totals, "ชุดแรกครบ 6 ปีวันที่ …" (with "(เลยกำหนดแล้ว)" when `nextDueDate <= today`; "ยังไม่มีชุดใดที่จะครบ 6 ปี"
        when there is none), and — when there is a round — "รอบถัดไป N ใบ (M ชุด) · แจ้งทางอีเมลแล้ว K จาก M ชุด" and "ลบได้เร็วที่สุดวันที่ …"
        (`earliestDeleteOn`); an amber note for `neverDueSets > 0`.
      - **Paused**: an amber box "หยุดอยู่" (+ " ตั้งแต่ <Bangkok time>" and " โดย <username>" only when known — a damaged setting has
        neither) and "ระหว่างนี้ระบบไม่ส่งอีเมลแจ้งและไม่ลบเอกสารใดเลย…". **The stored `earliestDeleteOn` is NOT shown as if it were live**:
        while paused it can be long past (the notice day came and nothing was deleted), and turning the switch on moves every told set
        to `today + 30` (7.4a), so the date line reads "ถ้าเปิดอีกครั้งวันนี้ จะลบได้ไม่ก่อนวันที่ **max(earliestDeleteOn, today + 30)**"
        (`today` is the status's own Bangkok day; a string compare of "YYYY-MM-DD" is the max).
      - **Two buttons.** (1) "ดาวน์โหลดรายการที่จะลบ (Excel)" — off when `roundSets === 0`; busy ("กำลังเตรียมไฟล์…", off) while it runs
        `GET /api/accounting/retention/export` then `downloadExcel(filename, sheets)`; a refusal (the 404 "ยังไม่มีเอกสารที่ครบกำหนดลบ"), an
        answer that is not a file, or a thrown error is a `role="alert"` line in the card and nothing is downloaded. (2) The switch —
        "หยุดลบอัตโนมัติ" (amber) / "เปิดลบอัตโนมัติอีกครั้ง" (sky) — opens `PasswordConfirmDialog` (the pause one says nothing is sent or
        deleted meanwhile; the resume one names `today + 30` and says untold sets are told first as before) which sends ONE
        `PUT /api/accounting/retention` `{ paused: <the new state>, password }`; a refusal (wrong password 403, 429, 500) stays in the dialog
        and leaves the card as it was; the answer (the fresh status, shape-checked) replaces the card's status — no second GET — and a
        `role="status"` line says "หยุดลบอัตโนมัติแล้ว" / "เปิดลบอัตโนมัติแล้ว". The dialog sits in a wrapper `<div>` of its own, because
        the page spaces its direct children with `space-y-*` and a margin on the `fixed` overlay would push it off the corner. No `<select>`.
      - Tests: `__tests__/pages/accountingRetentionCard.test.tsx` (through the real page, `fetch` stubbed by path, `downloadExcel`
        mocked: running, overdue / future / none, no sets, never-due note, paused with and without who / when and both sides of the
        `max`, the pause / wrong password / damaged answer / resume flows, the download and each way it fails, a failed and a damaged load
        with ลองใหม่, no `<select>`); the default fetch mock of `accountingSettings.test.tsx` answers a valid status for the new route.
  - **Printing** is the browser's: the paper ([`InvoicePaper.tsx`](./app/accounting/invoices/InvoicePaper.tsx))
    hides the rest of the page in print; "Save as PDF" makes the file. Nothing is
    stored. **The invoice paper is the owner's FlowAccount invoice sample
    (2026-12-09) — the billing note's sheet in blue** (`INVOICE_BLUE` = **#2c97ce**,
    [`billingPaperStyle.ts`](./app/accounting/billing-notes/billingPaperStyle.ts)),
    on the shared [`SheetPaper`](./app/accounting/SheetPaper.tsx) (see §8g, "The sheet
    machinery is shared"); `InvoicePaper` only supplies the words and the figures:
    the title is `invoiceTitle` with the spaces round the "/" taken out
    ("ใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษี", 17 pt — `titleSize: "small"` — whenever it has a "/",
    else the large 21 pt); under it the copy word "ต้นฉบับ (เอกสารออกเป็นชุด)" /
    "สำเนา (เอกสารออกเป็นชุด)"; the ruled box says เลขที่ ("(ได้เลขตอนออกเอกสาร)" on a draft),
    วันที่, เครดิต, ครบกำหนด (`billingCreditOf`) and ผู้ขาย, and **under** the box
    ชื่องาน alone when filled (`detailsAfter`) — **the customer's PO number is NOT on the paper**
    (owner's decision, 2026-12-10): it shows on the page only, in the issued page's side panel as "PO ลูกค้า"
    (`invoice-customer-po`) with "(ไม่แสดงในเอกสาร)" under it — without that bracket on an outside
    document — and the editor's field says "(ไม่แสดงในเอกสาร)" under it on an invoice form (not the PO
    form, not the outside-invoice form); the field, list, search, link to the PO and the Excel files keep it;
    the nine columns, an item's
    description (schema v62, below) and then a machine's serial numbers as an "S/N: A1, A2"
    line under its name (`detailLines`; the S/N only for a line ticked as a machine), the totals, หมายเหตุ and the signatures "ในนาม {customer}" /
    ผู้รับสินค้า / บริการ and "ในนาม {us}" / ผู้อนุมัติ. The money is
    `billingPaperFigures` over the ONE invoice (nothing credited, all of it billed), so the
    rows read as in the sample; the **withholding** is the customer company's usual rate
    (`companies.whtPercent`) on the SERVICES' share of the VAT base (`serviceBaseSatang`),
    shown "{rate} %" on a service row and "ไม่หัก" on the rest. The document holds
    neither the rate nor ผู้ขาย's name, so `GET /api/accounting/documents/[id]` answers, for an
    INVOICE (draft too), `paper: { salespersonName, whtPercent }`
    (`invoicePaperExtras`, [`documents.ts`](./app/lib/accounting/documents.ts) — the two reads
    the billing note's detail makes); the page passes them in, the editor's preview takes them
    from its lists. **One print = ต้นฉบับ then สำเนา in one file**: the page has ONE
    button "พิมพ์ / บันทึก PDF" (the two "พิมพ์ต้นฉบับ" / "พิมพ์สำเนา" are gone) which readies the
    sheets (`prepareForPrint`) and prints; the PDF is named
    `{our company}_{number}_{customer}_{ชื่องาน}` (`paperFileBase`,
    [`billingFileName.ts`](./app/lib/accounting/billingFileName.ts), the project left out when
    blank) through [`usePrintFileTitle`](./app/accounting/usePrintFileTitle.ts) — shared with the
    billing note's page; the page is `wide` so the sheet can grow on screen. A paper that is
    only looked at is `printable={false}` — an invoice issued elsewhere (no print button) and the
    editor's preview (a grey "ร่าง" stamp, no copy word): no print root, no print stylesheet and
    no copy, so Ctrl+P there prints the page as it is. Every paper of the module (invoice / tax
    invoice, receipt, billing note, credit note, debit note) — like the quotation's, the job sheet's
    and the purchase order's — has the owner's new PROFINLAB logo (`BUILTIN_LOGO_URL`,
    `/images/profinlab-logo-wordmark.png`, FIXED: it does not follow the quotation-logo library's default)
    ABOVE our company's name (`SheetPaper`'s `logoAbove`, see below). That is the owner's word of
    2026-12-18 ("เอกสารทางบัญชีทั้งหมดให้ย้าย logo บริษัทไปข้างบนชื่อบริษัทเรา เหมือนกับใบเสนอราคา");
    from 2026-11-20 to 2026-12-17 the accounting papers drew the website's own small logo BESIDE the name
    ([`SellerLogo.tsx`](./app/accounting/SellerLogo.tsx) — a plain `<img>`, 11 mm wide). That file stays, but only as
    SheetPaper's fallback for a paper that passes no `logoAbove` (the website's logo beside the name); no paper
    does now. The commission payout paper (§8h, not a SheetPaper) has the same logo above its company's name.
    All of them print with
    ONE stylesheet, [`paperPrint.ts`](./app/accounting/paperPrint.ts) (the invoice, the receipt and the billing
    note add their sheet rules after it, `BILLING_PAPER_CSS`): the PAGE has
    no margin, so the browser has nowhere to print its date, time and page title
    (the owner, 2026-11-23); the paper keeps its 10 mm inside itself
    (`box-decoration-break: clone` repeats it on a second page where supported).
    Addresses — ours and the customer's — are spaced after each label word when
    drawn ("อำเภอเมือง" → "อำเภอ เมือง",
    [`thaiAddressSpacing.ts`](./app/lib/thaiAddressSpacing.ts)), never in the stored
    text, so documents already issued print spaced too (on the invoice and the billing
    note the address also breaks to a new line at the district).
  - **The dashboard's บันทึกยอดขาย** leads to a new invoice while the module
    is on (so a sale is never typed in twice); with it off (the live site
    before go-live) the old form still records sales. The server says the same:
    `POST /api/admin/sales` answers 409 while `isAccountingEnabled()`.
  - **A sale a document made is the document's** (`acc_documents.salesRecordId`;
    invoice, external invoice, credit note). The dashboard may not delete it
    (409, "ยกเลิกใบแจ้งหนี้ที่ระบบบัญชี" — cancelling the document removes the
    sale itself, by direct SQL, never through `deleteSalesRecord`) nor change what
    the document owns — see §8f "Sales an accounting document made". Costs, note,
    delivery note, warranty and serials stay editable: the owner types costs
    into these sales afterwards.
  - The store's functions are `getAccDocument` / `listAccDocuments` /
    `deleteAccDocument` — not `getDocument` & co., which are the PDF
    catalog's (`documentStore.ts`; `catalogCacheInvalidation.test.ts` matches
    mutators by name).
- **Documents issued elsewhere (step 3)** — `/accounting/invoices/record-external`,
  `recordExternalInvoice`: the number as printed and where the paper is kept
  (`externalNote`, required; recent ones suggested) — **no file upload** (the
  owner's choice). Recorded as issued at once (`source = 'external'`), with
  its dashboard sale and machines in the same transaction, so it counts in
  receivables and on the dashboard like one issued here. It never takes one
  of our numbers, and a number shaped like ours (`INV2026110001`) is refused —
  the two series would collide (the unique `(docType, docNo)` index is the
  backstop). The VAT may be typed as printed, within ฿1 of the system's
  (`withVatOverride`). Its page prints nothing (the original is elsewhere)
  and fixes a typo in the number or storage note with a reason
  (`updateExternalReference`, audited; the sale's `invoiceRef` follows); a
  wrong amount is deleted and recorded again. The list tags it "ภายนอก".
- **Payments, receipts, withholding, receivables (step 4)** —
  [`payments.ts`](./app/lib/accounting/payments.ts), rules in
  [`paymentRules.ts`](./app/lib/accounting/paymentRules.ts), the two caches in
  [`paymentLedger.ts`](./app/lib/accounting/paymentLedger.ts); UI in
  [`app/accounting/payments/`](./app/accounting/payments/) (the dialog and the
  invoice's payment panel), [`receipts/`](./app/accounting/receipts/) and
  [`receivables/`](./app/accounting/receivables/):
  - **รับชำระเงิน on an issued invoice** (internal or external) records ONE
    `acc_payments` row: `amountSatang` = what it settles; `whtSatang` withheld
    by the customer; `feeSatang` kept by the bank; what arrived = amount − wht
    − fee. More than is owed is refused — checked again under the invoice's
    lock. A future date is refused; one before the invoice is only warned of.
    **วิธีรับเงิน** (`acc_payments.method`, VARCHAR(10), no schema change): "ไม่ระบุ" (`none`) is the FIRST choice and
    the dialog's default for money received (all three: payment, billing note, deposit) — it goes into no account
    (`bankAccountId` "", no เข้าบัญชี field), like cash (`methodUsesAccount`: only transfer and cheque use one); the
    receipt paper ticks no box for it. Refunds keep three methods (`REFUND_METHODS`, default โอนเงิน; "none" there is
    read as a transfer).
  - **Its receipt is issued in the same transaction**: an `RE` document (our
    next RE number in the month of the payment date), `relatedDocId` = the
    invoice, the buyer copied as printed, **no lines stored** — the paper
    lists the document it pays (and, on a tax-invoice receipt, its items — see below). `isTaxInvoice` = NOT the
    invoice's: services → "ใบเสร็จรับเงิน/ใบกำกับภาษี" (VAT falls due on
    payment); goods → a plain ใบเสร็จรับเงิน (the invoice was the tax
    invoice). The receipt's VAT is its share of the invoice's, and the payment
    that settles the invoice takes what is left, so an invoice's receipts add
    up to its VAT to the satang (`receiptVatSatang`; products of satang can pass
    2^53, so these ratios are BigInt-exact). With "ออกใบเสร็จจากที่อื่นแล้ว"
    the outside number is kept (`externalReceiptNo`) and no RE is issued.
    (Step 9: only REs with `isTaxInvoice = 1` and not void go in ภาษีขาย.)
  - **The receipt paper is the owner's FlowAccount receipt sample (2026-12-10) — the same sheet
    as the invoice's, in green** (`RECEIPT_GREEN` = **#56af31**,
    [`billingPaperStyle.ts`](./app/accounting/billing-notes/billingPaperStyle.ts)), on the shared
    [`SheetPaper`](./app/accounting/SheetPaper.tsx) (§8g, "The sheet machinery is shared");
    [`receipts/ReceiptPaper.tsx`](./app/accounting/receipts/ReceiptPaper.tsx) only supplies the
    words, the figures and the green (`idPrefix="receipt"`); every receipt — the ones issued
    already too — prints so. Title `receiptTitle` (large) with "ต้นฉบับ" / "สำเนา", or "… (เอกสารออกเป็นชุด)" on one
    that is the tax invoice; the box says เลขที่, วันที่, ผู้ขาย (the receipt's own salesperson —
    `GET /api/accounting/documents/[id]` answers `paper` for an RE as for an INV; the receipt uses the
    name only), ชื่องาน under it. **The customer's PO number is not on the paper** — except on a
    deposit's receipt, where the PO is the document paid ("PO {no}"; a number that already begins with PO prints as it stands). Instead of items it has a **table of
    the documents it pays** (`SheetPaper`'s `table`): # | เลขที่เอกสาร | เอกสารวันที่ | วันครบกำหนด |
    ยอดก่อนหัก ณ ที่จ่าย | หัก ณ ที่จ่าย | ยอดชำระ (the sample's "ยอดรวมก่อนภาษี" held a VAT-inclusive
    amount, so ours says what it is), with lines under a row: "ตามใบวางบิล …" (first invoice of a billing
    note's receipt), "ชำระบางส่วน จากยอด … บาท", a deposit's "เงินมัดจำ ตาม PO ลูกค้า …", and — only on a
    receipt that is the tax invoice — each item ("{name} {qty} {unit}"). The documents come from
    `receiptDetail` ([`payments.ts`](./app/lib/accounting/payments.ts)): besides `payment` / `invoice` /
    `billing` it answers `pays: ReceiptPaysRef[]` — one entry for an invoice or a PO, one per invoice of a
    billing note (the invoices and their items in ONE query each) — and `payment` is now always the receipt's
    payments added up (with `bankName` / `accountNo` apart), so the table and the payment row cannot
    disagree. The figures are pure, [`receiptPaperTotals.ts`](./app/lib/accounting/receiptPaperTotals.ts)
    (`receiptPaperFigures`): จำนวนรวม "{n} รายการ" (a text row), รวมเป็นเงิน, a light rule, มูลค่าที่ไม่มี/ยกเว้นภาษี
    (the documents without VAT, never more than the base), มูลค่าที่คำนวณภาษี, ภาษีมูลค่าเพิ่ม {rate}%,
    จำนวนเงินรวมทั้งสิ้น (exempt + taxed + VAT = the total, to the satang), the heavy rule, หักภาษี ณ ที่จ่ายทั้งสิ้น
    (**the sum of the rows' own column — ONE figure**; the payment's is read only when there is no row) and ยอดชำระ;
    the bank's fee is not on the paper. Pinned above the signatures (`closingBlock`, top 866.93 px) is the
    **payment row**: "การชำระเงินจะสมบูรณ์เมื่อบริษัทได้รับเงินเรียบร้อยแล้ว", boxes เงินสด · เช็ค · โอนเงิน · บัตรเครดิต
    (a box only — the system has no such method) drawn as an inline SVG (the stylesheet keeps one rule colour,
    #d5d5d5; the boxes are #999999) and ธนาคาร / เลขที่ / วันที่ / จำนวนเงิน on rules. **The two lines are 8 pt
    further apart than the sample's** (the owner, 2026-12-15, "2 บรรทัดนี้เพิ่มความห่างอีกหน่อย"): line 2 is already
    close to the signatures, so it did not move down — line 1 (the sentence and the boxes with their words) moved UP:
    `RECEIPT_PAY.topPx` is the sample's 877.6 px less 8 pt (10.67 px), line 1's tops inside the block are as they were
    (worked out from the sample's top, `SAMPLE_PAY_TOP_PX`) and line 2's (`labelTop`, `ruleTop`, `valueTop`) are
    10.67 px larger, so line 2 sits where it always sat on the sheet; the closing room above the block (the
    paginator's `signGapPx` above `topPx`) is 10.67 px smaller. Only the receipt reads `RECEIPT_PAY` — the billing
    note and the invoice are untouched. It is **filled** from the
    payment (the method's box ticked, วันที่, จำนวนเงิน = amount − withholding; ธนาคาร and เลขที่ for a TRANSFER
    only — a cheque's are the customer's) unless the page's switch "เติมวิธีชำระเงินที่บันทึกไว้ในใบเสร็จ"
    (on by default, hidden when there is no payment) is off: then the whole row is blank for handwriting — a choice
    for that print, never stored. The receipt's page is `wide` with ONE button "พิมพ์ / บันทึก PDF"
    (ต้นฉบับ + สำเนา in one file, named `{us}_{RE no.}_{customer}_{ชื่องาน}` through `paperFileBase` +
    `usePrintFileTitle`, as the invoice's).
  - **Withholding (หัก ณ ที่จ่าย)** is worked out on the SERVICES before VAT
    only (`serviceBaseSatang`: the services' share of the VAT base), in
    proportion to what is paid, at the customer's usual rate
    (`companies.whtPercent`) — a suggestion the dialog lets the admin type over.
  - **50 ทวิ**: a received flag + where the paper is kept (`cert50Note`) — no
    file (owner's choice); ticked when paying or later (`PATCH
    /api/accounting/payments/[id]`, audited). /accounting/receivables lists the
    ones still to come in.
  - **`paidSatang` is a cache with one writer** (`recomputePaidSatang`): a full
    re-sum of live payments in the same transaction, never `+= amount`. The
    sale's `receiptRef` follows the live payments'
    receipt numbers (`syncSaleReceiptRef`) — it belongs to the module now.
  - **⚠️ Locks: invoice first, then its payments/receipts** — recording, voiding
    and deleting a receipt all take that order, so they cannot deadlock each
    other. And every read inside those transactions that a money decision rests
    on is a LOCKING read (`FOR UPDATE`): a plain SELECT reads the snapshot the
    transaction began with (TiDB), which misses a payment committed while it
    waited for the invoice's lock — deleting an invoice would have counted
    "no payments" and gone ahead.
  - **A payment is never edited.** A mistake is VOIDED (reason + password —
    `POST /api/accounting/payments/[id]/void`; a missing reason spends no
    password try): its receipt is voided with it, keeping its number in the
    register. Deleting the RECEIPT (the emailed code, impact dialog; latest number goes
    back) takes its payment along — for test data or a paper never handed over.
    Deleting an invoice takes the payments voided on it; a live one, or any
    receipt pointing at it, still refuses it.
  - **Receivables** (`GET /api/accounting/receivables`): open invoices by
    customer (the record when linked, else the printed name; named as on the
    latest invoice) in ageing buckets from the due date as of today in Bangkok
    (`ยังไม่ถึงกำหนด`, 1–30, 31–60, 61–90, 90+).
- **Customer POs and the dashboard's backlog (step 5, schema v51)** —
  [`salesOrders.ts`](./app/lib/accounting/salesOrders.ts), rules in
  [`orderRules.ts`](./app/lib/accounting/orderRules.ts), the delivery check and
  cache in [`orderDelivery.ts`](./app/lib/accounting/orderDelivery.ts); routes
  under [`api/accounting/sales-orders/`](./app/api/accounting/sales-orders/);
  pages under [`app/accounting/sales-orders/`](./app/accounting/sales-orders/)
  (tab "PO ลูกค้า"); the dashboard's
  [`BacklogSection.tsx`](./app/dashboard/BacklogSection.tsx).
  - **A customer PO ("PO ลูกค้า") is NOT a sale and never "ใบสั่งซื้อ"** (that is
    OUR order to a supplier — /purchase-order). It is an `acc_documents` row
    with `docType = 'SO'`: no number of ours (`docNo` NULL — the customer's is
    `customerPoNo`, required, and the same number of the same customer cannot
    be recorded twice unless cancelled), `status` `issued` (open) or `void`
    (cancelled, with a reason), never a tax invoice, nothing due;
    `expectedDeliveryDate` and where the paper is kept (`externalNote` — no file).
    It can be filled from the quotation the customer accepted
    ([`quotationSeed.ts`](./app/accounting/sales-orders/quotationSeed.ts),
    `buildLineDrafts`' arithmetic — a catalog product becomes goods/a machine,
    anything else a service, for the admin to check). Machines are only MARKED
    on it (the 50-per-document cap is the delivery invoice's, not the PO's);
    serials come at delivery.
  - **Recorded once, even by two saves at once**: `createSalesOrder` and `updateSalesOrder`
    take ONE lock row FIRST — the `settings` row `acc_sales_order_lock` (`lockSalesOrders`:
    created if missing, then `SELECT … FOR UPDATE`, the `claimOtpIssue` pattern; before
    `lockOrder`, so both lock in the same order; nothing lists `settings`, so the row shows
    nowhere) — and then look for the duplicate with a LOCKING read (`duplicateOf(conn, …)`,
    oldest first; without a connection it is a plain read, only the quick answer before the
    transaction). A unique key is not possible (the same number may come back after a
    cancelled PO, and the customer is a company id or a typed name), and TiDB takes no gap
    lock on a row that does not exist, so a plain check-then-insert let a double press
    record a PO twice. `createSalesOrder`'s document id is made ONCE, outside the callback:
    a replay after a lost COMMIT finds its own row and writes nothing again.
  - **Its state is derived, not stored**: รอส่งของ → ส่งบางส่วน → ส่งครบ by
    the lines' `deliveredQty` against `qty` (by QUANTITY — a free item still to
    send keeps it open), ยกเลิก when void (`orderStatusOf`). A PO delivered in
    full cannot be cancelled. Its lines can be edited only while no invoice
    (drafts too) points at it; its date and notes any time before it is
    cancelled. Deleting it is refused while an invoice delivers from it.
  - **A delivery is an ordinary invoice** with `salesOrderId` = the PO and each
    line's `sourceLineId` = the PO line it sends (`/accounting/invoices/new?fromOrder=`
    or `record-external?fromOrder=` for one issued elsewhere). It opens with
    everything left; each line's discount follows the quantity sent and the
    delivery that empties a line takes the rest of its discount (the bill
    discount likewise, over the PO's own lines only) — until the admin types
    one. Nothing beyond what a line still holds: said under the field, checked
    on save (plain reads), and checked for real when issued — **the PO locked
    AFTER the invoice** (the lock order everywhere: invoice → PO) with locking
    reads, BEFORE the number is spent.
  - **`deliveredQty` is a cache with one writer** (`recomputeDeliveredTx`): a
    full re-sum of the ISSUED invoices' lines that point at each PO line, in the
    transaction that issued, recorded or deleted one — never `+ qty`. Deleting
    a delivery gives its quantities back (the dialog says so — `fromOrder`).
  - **One PO = one deal on the dashboard.** Each delivery is its own sale (its
    own month, machines and costs) with `sales_records.dealId` = the PO (v51);
    every deal count is `COUNT(DISTINCT COALESCE(dealId, id))` — overview,
    charts, top products/customers, leaderboard and the repeat-customer
    insight — so revenue lands month by month as delivered while a PO in three
    deliveries is still one deal. (Over `totalAmount >= 0` rows only since
    step 8: a credit note's negative sale lowers revenue but is no deal.)
  - **The PO list never hides a waiting PO** (`/accounting/sales-orders`, opens
    on "ปีนี้"): it shows the range's rows plus the backlog's `rows` it lacks (by
    id), for every range, merged by `issueDate`
    ([`listHelpers.ts`](./app/accounting/sales-orders/listHelpers.ts),
    `withWaiting`), so the tabs, search and tick boxes cover them too. A gray line
    says how many came from other dates (not on "ทั้งหมด"). A PO delivered in full
    or cancelled follows the range only; an unsound backlog answer leaves the
    range's list alone.
  - **"ยอดรอส่งของ · ณ วันนี้"** on /dashboard (`GET /api/accounting/sales-orders/backlog`):
    every open PO still holding something, as of today in Bangkok whatever
    period the page shows, **ex VAT** (`backlogSatang` — the undelivered share
    of each line, then of the VAT base, so the bill discount and VAT out of
    inclusive prices come off too), late ones first in red. Kept OUT of the
    sales cards and charts. The route 404s while the module is off, and the
    section then hides; a bad answer shows an error in the section — it never
    takes the dashboard down (nor does any side panel of this module: they
    check the answer's shape first).
  - **"ยอดตาม PO ลูกค้า"** on /dashboard (`GET /api/accounting/sales-orders/by-date?from&to`,
    [`OrdersChartSection.tsx`](./app/dashboard/OrdersChartSection.tsx), buckets in
    [`orderChart.ts`](./app/lib/accounting/orderChart.ts)): the customer POs RECEIVED
    in the period on screen, by their own PO date (`issueDate`) — counted the
    moment one is recorded, not when delivered or paid (the owner, 2026-11-20).
    Open POs only (a cancelled one is not counted; a delivered one still is),
    ex VAT (`vatBaseSatang`). Its bars are divided "แบ่งตาม" สัปดาห์ (Monday to
    Sunday) / เดือน / ไตรมาส / ปี — and วัน for a month; a month or a quarter
    on the page opens by its own way (day / month) — offering only the ways that
    draw more than one bar (`orderChartGrains`); by year it draws the five years
    up to the period's. The buttons are never named like the period picker's
    (รายเดือน …) or the sales chart's (แยกตามเดือน …). Its own chart, apart from the sales one — sales count when each
    delivery is invoiced — so one deal is never in one chart twice. Same gate
    and same failure rules as the backlog (404 hides it; ≤ 5 years a request).
- **Deposits and the payment plan (step 6, schema v52)** —
  [`deposits.ts`](./app/lib/accounting/deposits.ts) (context, record), the
  ledger in [`depositLedger.ts`](./app/lib/accounting/depositLedger.ts) (db
  only — documents, payments and orderDelivery all use it without an import
  cycle), rules in [`depositRules.ts`](./app/lib/accounting/depositRules.ts);
  routes `sales-orders/[id]/deposits` (GET context, POST record) and
  `sales-orders/[id]/plan` (PUT); UI on the PO page (the payment dialog and
  panel reused: `PaymentDialog kind="deposit"`, `useOrderDeposits`).
  - **A deposit (มัดจำ) is money received against a customer PO before
    delivery**: one `acc_payments` row whose `documentId` is the PO, and its
    receipt — an RE with `relatedDocId` = the PO, **always a
    ใบเสร็จรับเงิน/ใบกำกับภาษี** (VAT falls due when money comes in before
    delivery), its VAT taken out of the amount paid (`vatInsideSatang`). No
    outside receipt. The PO's `paidSatang` is the deposits received (the same
    one-writer re-sum). Never more than the PO still holds before VAT, counting
    the deposits not yet deducted (`depositRoomSatang`) — checked again under
    the PO's lock. Withholding works as on an invoice (the PO's services).
  - **A delivery invoice deducts its share BEFORE VAT** (`depositSatang`,
    deducted by `computeTotals`): what is left of the deposits in proportion to
    what it sends of what the PO still holds, the delivery that empties the PO
    taking the rest (`deliveryDepositSatang`), never more than its own value —
    until the admin types one. VAT on the invoice is on the remainder only, so
    VAT is charged once. Checked on save and, for real, when issued (PO
    locked, locking reads — `depositDeductionProblem`). A delivery paid in full
    by its deposit comes to 0 and may still be issued (it is the delivery
    note). **The dashboard sale keeps the full value** (`vatBase + deposit`) —
    the deposit paid ahead for those same goods. The paper prints "หักเงินมัดจำ"
    (with its VAT on inclusive prices, so the rows add up).
  - **The ledger is sums of what is there** (`depositLedgerOf`): live deposits
    (before VAT from their receipts) less what ISSUED invoices deducted —
    nothing kept as a running figure. So a deposit the invoices lean on cannot
    be voided nor its receipt deleted (`assertDepositNotDeductedTx`); a PO with
    live deposits (or their receipts) cannot be deleted; a PO's lines cannot be
    edited below its deposits; deleting a delivery gives its deduction back by
    itself. Cancelling a PO keeps an undeducted deposit on record (the history
    says so — a refund is a credit note, step 8); a PO delivered in full with
    some left says the customer paid too much. The 50 ทวิ list includes a
    deposit's withholding (named by its PO).
  - **The payment plan (แผนเก็บเงิน)** — `acc_plan_items` (label, stage
    `deposit` | `invoice`, amount with VAT, due date), saved whole, never more
    than the PO. **Its status is not stored**: `planProgress` applies the
    deposits to the deposit items and the payments on the PO's invoices to the
    others, in order (paid / partial / open, late past its date), so a voided
    payment puts its item back. Each open item says what to do next — take the
    deposit (the dialog opens with what is left of the item), collect on the
    oldest invoice still owing, or deliver. The dashboard's backlog shows the
    deposits received and not yet deducted (ex VAT, as the backlog).
- **Billing notes (ใบวางบิล, step 7, schema v53)** —
  [`billingNotes.ts`](./app/lib/accounting/billingNotes.ts), rules in
  [`billingRules.ts`](./app/lib/accounting/billingRules.ts); routes under
  [`api/accounting/billing-notes/`](./app/api/accounting/billing-notes/); pages
  under [`app/accounting/billing-notes/`](./app/accounting/billing-notes/) (tab
  "ใบวางบิล"; "ออกใบวางบิล" per customer on the receivables page).
  - **A BN lists one customer's open invoices** — by default; it may also be of
    typed items, see the next bullet — (`acc_billing_items`: each
    invoice and what it owed when billed — read under its lock), numbered at
    once (BN + month + running number), pointing at our company's version, the
    customer as on the latest of them (the tax ID and branch come from the
    customer's company record when the invoice carries none); a **credit in
    days** (`creditDays`, 0–365; the form starts it from the invoices' own — the
    most common, the larger on a tie — `defaultBillingCreditDays`) and the due
    date it makes (`dueDate` = issue date + credit, stored when the note is
    made; an old note may hold only the date — `billingCreditOf`). Its
    **ผู้ขาย** (owner, 2026-12-08) is chosen on the form with
    [`SalespersonPicker`](./app/accounting/SalespersonPicker.tsx): it starts as the
    latest picked invoice's salesperson (`defaultBillingSalespersonId` — none when
    the list was read and they are no longer in it; the list unread, it is still
    sent and the field says "เซลล์ที่ตั้งไว้" — `useAccountingLookups().salespeopleRead`,
    since its `status` ignores that list) and follows the ticks until chosen; "— ไม่ระบุ —"
    is none; a name typed that is not in the list offers "+ เพิ่มเซลล์ใหม่ “…”",
    which adds it to the salespeople (`POST /api/salespeople`) and picks it. The
    server checks a chosen one exists, inside the transaction before the number
    is spent (400 if deleted meanwhile); a request without `salespersonId` takes
    the latest invoice's, as notes were made before. Not a
    tax document: cancelled with a reason (no password), but not once money
    came in against it. Its state is derived from its invoices as they are now
    (paid on it or directly): รอชำระ / ชำระบางส่วน / ชำระครบ / ยกเลิก. An
    invoice may be billed again (a lost note); an invoice on an OPEN note
    cannot be deleted.
  - **A BN of typed items** (owner, 2026-12-08: "ใบวางบิลสร้างใหม่เองได้โดยที่ไม่ต้องมีใบแจ้งหนี้ค้างชำระ"
    — no schema change at first; the per-line withholding below is schema v61). A BN made of items typed as an invoice's are, with no
    invoice: a **statement only** (แจ้งยอด) — no receivable, no sale (it has no
    `salesRecordId`, no payment can be recorded against it: `recordBillingPayment`
    answers 409 "…รับชำระไม่ได้ — ออกใบแจ้งหนี้แล้วรับชำระที่ใบแจ้งหนี้"; money is
    received on an invoice issued for it). **The kind is never stored**: a BN with
    lines of its own (`acc_document_lines`) is kind `"items"`, one with
    `acc_billing_items` is `"invoices"` — `billingNoteDetail` answers `kind` (and
    `own`, the note as ONE `PaperInvoiceIn`: its lines and figures, the services'
    share for the withholding — `null` for a note of invoices), `listBillingNotes`
    adds `kind` + `lineCount` to each row with ONE extra `GROUP BY` read. Its
    status is `statement` ("แจ้งยอด", violet; a cancelled one is still ยกเลิก —
    `billingStatusOf({status, kind})`); an answer or caller without a kind is a
    note of invoices as before.
    **Writers** (`createTypedBillingNote`, `updateTypedBillingNote`;
    `POST /api/accounting/billing-notes` and `PUT …/[id]` dispatch on
    `body.kind === "items"` and read the body as an INVOICE's, with the lines'
    withholding rate on top: `cleanTypedBillingInput`):
    the invoice's own `invoiceProblems` (the same Thai words — `typedBillingProblems`
    adds the rate of each line), then what a note does
    not carry is **forced off** by the pure `typedBillingInputOf` — no tax-invoice
    tick, customer PO no., project name, PO link, deposit, and per line no machine,
    serials, warranty, PO line — the totals are the SERVER's `computeTotals` at the
    accounting settings' VAT rate (a total of 0 or less is 400 "ยอดรวมต้องมากกว่า 0
    บาท"), and the header columns are the invoice's own `columnsOf` (the due date is
    issue date + credit, worked out here). The ผู้ขาย, when one is chosen, is looked
    up before the number is taken (400 if it is gone; none = "" — no lookup). It is
    numbered at once (BN series), points at our company's version (409 if not set
    up) and leaves ONE audit line ("ออกใบวางบิล (พิมพ์รายการเอง) · …"). **Editing it**
    is everything, any time (no money to protect): the note locked first, then its
    own lines (`FOR UPDATE`; none = a note of invoices → 409), `expectedUpdatedAt`
    → 409 when stale, cancelled → 409. `typedBillingNoteChanges` says what changed
    (the six customer fields, date, credit, ผู้ขาย, price mode, bill discount, the
    lines — every field, qty compared as a number, ORDER counted — and the note):
    nothing changed writes nothing and leaves no audit line; otherwise ONE UPDATE
    (the server's totals again, **the number and the company's version never**),
    the lines rewritten only when they changed, ONE audit line saying what changed
    (and the total before → after). The invoices kind's `updateBillingNote` refuses
    a note that has lines of its own (a locking `COUNT(*)` right after the note's
    lock — it could never be given billing items).
    **The UI**: `/accounting/billing-notes/new` has a two-button switch (not a
    select; `aria-pressed`) — "จากใบแจ้งหนี้ค้างชำระ" (the form as ever, opened for
    `?companyId=` / `?buyerName=`) and "พิมพ์รายการเอง" (`?kind=items`: the
    [`InvoiceEditor`](./app/accounting/invoices/InvoiceEditor.tsx) in its
    **`mode="billing"`**, wrapped by
    [`TypedBillingEditor.tsx`](./app/accounting/billing-notes/TypedBillingEditor.tsx)
    with the accounting settings and lookups). Billing mode asks for the customer,
    วันที่วางบิล, เครดิต (the due date under it), ผู้ขาย
    ([`SalespersonPicker`](./app/accounting/SalespersonPicker.tsx), may add a
    salesperson), the items (goods/service, catalog product, name, qty, unit, price,
    line discount, bill discount, price with or without VAT), หมายเหตุ — and has NO
    tax-invoice tick, machine/serials/warranty, PO no., project, deposit, preview,
    draft or delete; the editor's `input` itself is the forced-off one, so what is
    checked, totalled and sent agree. ONE button: "ออกใบวางบิล" (POST), or
    "บันทึกการแก้ไข" (PUT with the page's `updatedAt`) once it holds a saved note; then
    the note's page opens. The edit page (`[id]/edit`) opens it with the note's own
    items when the detail answer says `kind: "items"`. The note's page shows its own
    items as ONE paper group (no per-invoice heading), a "แจ้งยอด" note instead of
    the invoices/payments sections, only ยอดวางบิล in the aside (no รับชำระแล้ว / ยังค้าง
    / pay button), and keeps print, แก้ไข, แก้หมายเหตุ, ยกเลิก and ลบ; the list says
    "พิมพ์รายการเอง" where an invoice note says "N ใบ".
    **Withholding, per line** (owner, 2026-12-08: "หักภาษี ณ ที่จ่าย — เลือก %
    ทีละรายการ"; **schema v61**: `acc_document_lines.whtPercent DECIMAL(5,2) DEFAULT
    NULL`, `DocLineInput.whtPercent`, written by `replaceLines`, read by
    `rowToLine`; null = none): in billing mode ONLY, each line has a
    หัก ณ ที่จ่าย dropdown (`SearchableDropdown`, no search box) — ไม่หัก / 1% / 2% /
    3% / 5% (`WHT_LINE_RATES`; a rate outside them, such as a customer's usual 1.5,
    is shown in its place). The editor's rule (`withLineWht`, run by `set()`):
    a **service** line takes the picked customer's usual rate and a **goods** line
    ไม่หัก, until a rate is picked for that line (`whtTouched`); a note opened for
    editing keeps every line's saved rate. Nothing else sends `whtPercent` (the
    invoice, PO and external editors' requests are unchanged). The money is
    `lineWhtSatang` (billingRules.ts): each line's share of the VAT base
    (`allocateProportionally`, by the lines' amounts) added up PER RATE, then each
    rate's share through `suggestedWhtSatang` — so the editor's "หักภาษี ณ ที่จ่าย"
    and "ยอดชำระ (หลังหัก ณ ที่จ่าย)" rows, the paper and the server agree to the
    satang. A rate must be 0–100 with at most two decimals (400 "หัก ณ ที่จ่ายไม่ถูกต้อง" under the
    line); editing the rate of a line is a change of the
    lines (an audit line, `typedBillingNoteChanges`). VAT-exempt choices are NOT
    offered (none was asked for).
    **An item's description** (owner, 2026-12-10: the FlowAccount sample prints a second
    line under each item's name; **schema v62**: `acc_document_lines.description VARCHAR(1000)
    NOT NULL DEFAULT ''`, `DocLineInput.description?` — "" / absent = none,
    `INVOICE_LIMITS.description` = 1000; `cleanInvoiceInput` trims only its two ends and keeps
    its line breaks, `replaceLines` writes it, `rowToLine` reads it): a SEPARATE field — the
    name (the dashboard sale, the machine register, the lists) is unchanged. The editor (invoice,
    PO and typed note alike) has a `<textarea>` "รายละเอียด (พิมพ์ใต้ชื่อในเอกสาร ถ้ามี)" under the
    name. It goes wherever a line is copied: a PO's lines onto its delivery invoice
    (`deliveryLinesOf`), a typed note's items onto the invoice made from it
    (`invoiceSeedFromBillingNote`), a quotation item's "รายละเอียด / สเปค" onto the PO made
    from it (`orderSeedFromQuotation`), and a credit note's picked line (from the invoice's own, editable —
    see "Credit notes" below; a typed credit-note line starts empty).
    Printed as the paper row's `detailLines`: on the invoice, the description and then the
    "S/N: …" line; on the billing note, the description of each billed invoice's item
    (`paperOf` reads it with the lines) and of a typed note's own item. A description changed
    ALONE is a change of a typed note's lines (`typedBillingNoteChanges` compares it → the items
    are rewritten, ONE audit line "แก้รายการ"); a draft and a PO rewrite their lines whole on every
    save, so they compare nothing.
    **An invoice made from it** (owner, 2026-12-08: money is received through an
    invoice made from the note; **no schema change** — it uses the existing
    `acc_documents.relatedDocId`, INV → BN). The note's page offers "สร้างใบแจ้งหนี้จาก
    ใบวางบิลนี้" (`/accounting/invoices/new?fromBilling=<id>`; a note of typed items,
    not cancelled, with no invoice yet); the new-invoice page reads the note
    (`invoiceSeedFromBillingNote`, [`invoiceFromBilling.ts`](./app/accounting/billing-notes/invoiceFromBilling.ts))
    and opens the editor seeded with its customer, ผู้ขาย, price mode, bill discount,
    credit, หมายเหตุ and items — **the per-line withholding does NOT carry into the
    invoice** (an invoice has none: it is typed when the money is received), the
    date is today's, and the tax-invoice tick follows the items as ever. `?fromOrder`
    wins when both are given. The FIRST save (the POST) sends `billingNoteId`;
    `createInvoiceDraft(input, actor, {billingNoteId})` then, in its transaction,
    locks the note (**BN first**: 404 / 409 cancelled), its own lines (409
    "สร้างใบแจ้งหนี้ได้เฉพาะใบวางบิลแบบพิมพ์รายการเอง" when it has none) and any invoice already made
    from it, and sets `relatedDocId` — **only at creation, under that lock**; no update
    ever writes it (`columnsOf` never has it), and a PO link / deposit are forced off.
    **One non-void invoice (draft or issued) per note**: a second is 409 naming it
    ("(INV…)" or "(ร่าง)"); a voided one does not count, another may be made.
    **The lock**: while one stands (`madeInvoiceOf`, a locking read after the note's
    lock), `updateTypedBillingNote` changes ONLY the ผู้ขาย and the หมายเหตุ
    (`typedBillingLockedChange` → anything else is 409 "…มีใบแจ้งหนี้ … แล้ว —
    แก้ได้เฉพาะผู้ขายและหมายเหตุ"), writing just those columns (never the items or
    totals, ONE audit line), and `voidBillingNote` is 409 "…ยกเลิกหรือลบใบแจ้งหนี้
    นั้นก่อน"; deleting the note is refused while ANY invoice (void included)
    points at it (`impactOf`: payments, then the invoice, then receipts). The
    note's **status follows the issued invoice's money** (net of its credit notes):
    open / partial / paid — a draft, or none, is still แจ้งยอด; `billingNoteDetail`
    answers `madeInvoice` ({id, docNo, status, totalSatang, paidSatang,
    outstandingSatang} or null), `listBillingNotes` follows it with ONE extra read
    for the page's typed notes. `listAccDocuments`' `onBillingNote` is also true for
    an invoice made from an issued note. `GET /api/accounting/documents/[id]` answers
    `fromBillingNote` ({id, docNo}) for an invoice linked to a BN; the invoice's page
    links back ("สร้างจากใบวางบิล … →"). On the note's edit page the editor gets
    `billingLocked`: a banner and every field but ผู้ขาย and หมายเหตุ in a
    `<fieldset disabled>`.
  - **The sheet machinery is shared** ([`SheetPaper.tsx`](./app/accounting/SheetPaper.tsx)):
    the fixed A4 sheets, the measuring copy, the pagination, ต้นฉบับ + สำเนา in one
    print root, the copy's corner and the screen scale all live there, given the
    words, the details rows, the signatures, the figures and ONE accent colour
    (`idPrefix` makes every `data-testid`: "billing" gives `billing-paper` …). Four papers
    stand on it: the billing note in purple,
    [`BillingNotePaper.tsx`](./app/accounting/billing-notes/BillingNotePaper.tsx), the
    invoice in blue, [`InvoicePaper.tsx`](./app/accounting/invoices/InvoicePaper.tsx) (§8g,
    "Printing"), the receipt in green, [`ReceiptPaper.tsx`](./app/accounting/receipts/ReceiptPaper.tsx)
    (§8g, step 4), and the credit note in navy (`CREDIT_NOTE_NAVY` = #0b4792),
    [`CreditNotePaper.tsx`](./app/accounting/credit-notes/CreditNotePaper.tsx) (§8g, step 8) — and the debit note
    in the same navy, [`DebitNotePaper.tsx`](./app/accounting/debit-notes/DebitNotePaper.tsx) (`DEBIT_NOTE_NAVY`, below) — thin wrappers that
    only supply those; the CSS classes (`billing-paper`,
    `bn-…`) and `data-bn-…` markers keep their names for all of them. Options beyond the
    billing note's: `copyWords` may be null (no word under the title), `printable` false (no print
    root / print stylesheet / copy — the original's sheets only), `draft` (a grey "ร่าง" stamp on
    every sheet, `{prefix}-draft-mark`; the cancelled stamp is `{prefix}-void-mark`),
    `titleSize` "small" (17 pt on a 24 px line, `.bn-title-small`), `detailsAfter` (rows under the ruled box,
    `.bn-details-after`) and an item's `detailLines` (lines under its name). The receipt added three more,
    each unused (and so byte-for-byte invisible) by the other two papers — a test hashes their markup and the
    old stylesheet: `table` (another table than the items' — `{ className, columns, rows }`, a row being a
    document's cells or a detail line spanning from the 2nd column; every row is one unit of the paginator, the rule
    only under the LAST row of a document, no `tall` split, `figures.groups` unused; a document's lines are kept on its sheet —
    `keepWithPrevious` makes a row and the detail rows under it one block that starts the next sheet whole when it does not
    fit what is left, and only a block taller than an empty sheet is broken, between its rows), totals rows with a `text`
    ("1 รายการ" in the amount's place, no บาท) and a `ruleBefore` (the sample's light rule), and `closingBlock`
    (`{ topPx, content }` pinned above the signatures on the closing sheet only — never on the measuring copy;
    `billingBodyLimits(bodyTop, closingTopPx = signTopPx)` ends the closing room `signGapPx` above it). The quotation's
    paper (the owner's orange FlowAccount sample, 2026-12-12) asks two more, likewise unused — and so byte-for-byte
    invisible — on the accounting papers: `single` (ONE paper: no duplicate section even when `printable`, while the print
    root and its stylesheet stay, so the page's print button still prints only the paper; `bn-single` on the root moves the
    details box up to 2.73 px under the title where there is no copy word — `copyWords: null`; there is NO triangle at the
    top right — the sample has one, and it was drawn here (`{prefix}-top-corner`, `BILLING_SHEET.topCorner`), but the owner
    took it off on 2026-12-13, so neither the markup, the stylesheet nor the constants have it any more; and
    the original's LAST sheet is `bn-sheet-last`, so printing does not end in a blank page — every sheet ends its page to
    start the copy on a new one) and an item's `imageUrl` (its picture is a unit of the paginator of its own, a
    `tr.bn-pic` right under the item's row — an empty first cell and one cell over the other eight — kept with that row by
    `keepWithPrevious`, the row giving up its rule (`bn-row-pic`) when the picture follows it on the same sheet; the
    measuring copy measures again when a picture loads or fails, and `prepareForPrint` waits for the pictures still
    loading — `img[data-bn-picture]` and the signature pictures `img[data-bn-signature]`, never the logo — for 5 s at the most, `PICTURE_WAIT_MS`).
    A row with `imagePosition` "right" / "name" (the quotation's choice, §8f) has NO picture row and no unit of its own:
    the `<img>` is inside the รายละเอียด cell (floated right, or between the name and the detail lines); `imageSize` adds
    `bn-pic-s` / `bn-pic-m` (both also on the picture row). When such a row is split over sheets the picture is on the
    FIRST piece only (a right one placed absolutely there — `bn-pic-cell` — since the drawn lines cannot wrap round a
    float); `measureBillingPaper` gives `firstLines` (and `nameLines`) and the paginator starts the row on a begun sheet
    only if that many lines fit. The quotation's paper
    also gives the customer's block two optional lines — `buyer.linesAfterName` (each its own `<p>` right under the
    customer's name, before the address: its "ผู้ติดต่อ …") and `buyer.linesAtEnd` (each a `<p>` after the tax ID line: its
    "โทร. … · …"); an empty or blank string is skipped, and where they are absent — every accounting paper — the markup is byte
    for byte what it was (the hash tests). `signatures` is TWO blocks (every accounting paper — the customer's flush left, ours
    flush right, markup unchanged) or THREE (the quotation's, step K: one `.bn-sign.bn-sign-3` row of `.bn-sig-3` blocks,
    each a "ในนาม …" line over a [sign box | date box] pair, each box a `.bn-sig-room` above its line — or over the sign box
    ALONE when the block's `dateBox` is false (default true; such a block also wears `.bn-sig-solo`, the stylesheet's hook
    for its 180 px; the date box's room is always empty, the date is written by hand); the optional
    `name` / `nameRow` / `dateBox` of a `SheetPaperSignature` are read only by three blocks and ignored by two (a `name` prints as it is, no brackets; `nameRow` without a name is a row of dots — see step K); `imageUrl` is read by BOTH feet and `dateText` by the two-block foot only (the next bullet). The
    picture is `<img data-bn-signature alt="ลายเซ็น {name}">` (on a two-block foot `alt="ลายเซ็น"`, no name) through `cloudinaryResized(url, 480)`, on the real sheets only —
    never the measuring copy, so it feeds no measure; the empty party line is a non-breaking space so it keeps its height).
    The quotation's paper also passes `taxColumns={false}` (default `true` — every accounting paper): the items' table without its
    ภาษี and หัก ณ ที่จ่าย columns (seven instead of nine; their width goes to รายละเอียด; every colSpan follows — see step I) and part of
    `dataKey`, so a switch is measured again; the documents' `table` ignores it. `Totals` gives `bn-trow-b1` to the FIRST row of the tax
    group (`exempt`, `taxable`, `vat`, `grand`) that is present — `exempt` on every accounting paper, `vat` on the quotation's, which has
    neither exempt nor taxable. **`discountColumn`** (default `true`, 2026-12-16) is the same kind of switch for the ส่วนลด column (the sixth of the
    nine): `false` leaves it out of the heading, the `<colgroup>`, every row's cells and every colSpan, on the real sheets and the
    measuring copy, and gives its 11.08 % to รายละเอียด. It combines with `taxColumns` — one small function, `columnsWithout(leftOut)`,
    builds the four `ItemColumns` sets once (nine; seven = no tax; eight = no discount, รายละเอียด 29.48 %; six = neither, 49.73 %; each adds
    up to the nine's 99.99 %, rounded to the hundredth), each carrying `keep` (which of the nine cells it draws), so a row builds all nine cells
    and draws `keep.map(at => cells[at])`. It is part of `dataKey` (a switch is measured again), and with ส่วนลด gone the stylesheet's
    `td:nth-child(6)` rule (5.33px of right padding, meant for the discount) would land on ภาษี / มูลค่า, which sat past the sixth place and
    had 9.33px — so that cell gets an inline `padding-right: 9.33px` (written only then: the stylesheet and every default markup stay as they
    were, the hash tests). The documents' `table` ignores it. The quotation page asks for it through `QuotationPaper`'s `discountColumn`
    (§8, step I: only when no line has a discount, and only from what goes out). **`noteHint`** (a string, 2026-12-19; absent or ""
    — every paper but the quotation's editor — changes nothing): with an EMPTY `note` and no `ruledNote` the closing sheet draws the
    หมายเหตุ block all the same — `<div class="bn-note print:hidden">` holding the label (accent colour) and the hint as ONE
    `<p class="text-gray-400">`, with `data-testid="{prefix}-note-hint"` and the note's `data-jump` on a real sheet and `data-bn-note` (no test
    id, no jump) on the measuring copy, so its room is measured; a filled `note` or a `ruledNote` wins; part of `dataKey`, so turning it off is
    measured again. The quotation page asks for it through `QuotationPaper`'s `noteHint` (§8, step I: only while editing, never in the print, the
    image PDF or a viewed quotation). **`logoAbove`** (an address, 2026-12-16; every paper that prints
    passes one since 2026-12-18) draws a plain `<img class="bn-logo-above">` straight in the heading's left column, ABOVE our company's lines, in place
    of the website's `SellerLogo` beside them (the lines are one variable, used by both branches, so they are the same either way); the
    quotation passes ITS OWN logo (`quotationLogoSrc(quote.logoUrl)`: an uploaded logo as Cloudinary's `cloudinaryResized(src, 1000)` copy, else
    the built-in `QUOTATION_LOGO_SRC` = `BUILTIN_LOGO_URL`, `/images/profinlab-logo-wordmark.png`, 5232 x 1530); the job sheet's and the
    purchase order's papers — and, since 2026-12-18, the invoice's, receipt's, billing note's, credit note's and debit note's — pass `BUILTIN_LOGO_URL`
    (fixed). **Without it SheetPaper still draws the website's logo beside the name — a fallback no paper uses now** (the SheetPaper tests
    guard that default directly, and the stylesheet's `.billing-paper .bn-head-left img` nudge for it is dormant: the `.bn-logo-above` rule is more specific and comes after it).
    It is on every sheet and in the measuring copy, carries `data-jump={jump.logo}` on the
    sheets only (never the measuring copy) and no `data-bn-picture` (so the print never waits for it), is part of `dataKey`, and the
    stylesheet gives it a box exactly 59.1 px tall and at most 280 px wide (`LOGO_PRINT_HEIGHT_PX` / `LOGO_PRINT_MAX_WIDTH_PX` of
    `lib/quotationLogo.ts`; `object-fit: contain; object-position: left center`), so the heading measures the same before the picture has
    loaded and a wide or tall upload keeps its proportions. The quotation's page also passes `jump` (a `SheetPaperJump`:
    `buyer`, `logo`, `details[]`, `detailsAfter[]`, `items`, `rows` by row number, `totals`, `note`, `signatures[]` by block,
    `signatureDates[]` by block, and — for the CUSTOM table (`table`, drawn by `DocsTable`: the job sheet's machine table, the
    receipt's list of documents; step S.1) — `tableHead` and `tableRows`, a map keyed by `SheetPaperTableRow.key` — each a target string or
    undefined): it becomes a `data-jump` attribute on the customer block, each details row's `dt` and `dd` (and each row
    under the box, `detailsAfter`, the same way),
    the table's `thead`, each item row and its picture row (every piece of a split row), the custom table's `thead` (`tableHead`, on every sheet the
    heading repeats on) and each of its rows' `tr` (`tableRows`: a document's row and a detail row alike; a row whose key is not an OWN key of the map
    carries none — `constructor` is not a hit; the items' table ignores both and the custom table ignores `items` / `rows`), the totals and the note
    of the ORIGINAL's sheets — never the measuring copy, and never nested (one exception below). `signatures[]` puts it on the
    block's outer `div` on EVERY foot (`.bn-sig-3` on the three-block one; since step P.1 also the block's own `div` on the one- and
    two-block feet, which used to ignore it; a one-block foot reads entry 0), and `signatureDates[]` on the DATE box (the second
    `.bn-sig-box` of the pair) of the one- and two-block feet — the three-block foot ignores it. The date box lies INSIDE its block, so
    a click on it finds its own value first through `closest()` and the rest of the block finds the block's: the one part inside
    another, on purpose (the purchase order's approver date, §8i). Tests: `pages/sheetPaperFootJump.test.tsx` (the foot and `detailsAfter`),
    `pages/sheetPaperTableJump.test.tsx` (`tableHead` / `tableRows`: head and rows, an unlisted key, none given → the markup unchanged, never the measuring copy, a table
    split over sheets). It is not part of `dataKey` (an
    attribute changes no size, so nothing is measured again), and where it is absent — every accounting paper —
    no attribute is written and the markup is byte for byte what it was (the hash tests). The paper is
    [`QuotationPaper.tsx`](./app/quotation/QuotationPaper.tsx) in the owner's purple (`QUOTATION_PURPLE` = #462279, 2026-12-13; it was the sample's orange #f49739; §8, step I). What
    follows describes the billing note's paper itself.
  - **The job sheet's options (§13, steps C.1–C.3, 2026-12-17)** — the printed service job sheet,
    [`JobSheetPaper.tsx`](./app/service-job/JobSheetPaper.tsx), stands on `SheetPaper` too and asks
    four things of it, each **opt-in**, so every other paper is dealt and drawn exactly as before:
    `totals={false}` (no totals box on any real sheet — the measuring copy keeps an EMPTY
    `<div data-bn-totals>`, because `measureBillingPaper` gives no measure at all without that
    marker; with it, the totals take no room), `ruledNote` (`{ label, lines, fillTo? }`: the handwriting
    area in place of the note block on the closing sheet — a label over `lines` ruled lines, each a
    `div.bn-rule-line` 8.5 mm tall with a real `border-bottom`, because "Background graphics" is off
    and a gradient would vanish when printed), `SheetPaperRow.blank` (an empty value of a `details` /
    `detailsAfter` row draws a LINE to write on, `<span class="bn-blank">`, instead of an empty cell)
    and the **one-block foot** (`signatures` with ONE block: the sole signer's, flush right in the
    place OUR block has on the two-block foot — the very same markup). The class names these use have
    their rules in `SHEET_HANDWRITING_CSS` (`billingPaperStyle.ts`: `.bn-blank`, `.bn-rule-line`, and
    `.bn-docs.bn-job`'s 17 mm rows with a left rule on the last column), which is rendered as a
    **second `<style>`, only when the paper uses one of them** (`usesHandwriting`: a `ruledNote`, a
    `blank` row or a `bn-job` table) — so `BILLING_PAPER_CSS` stays byte-identical and every other
    paper's markup, style text included, is what it was (the hash tests). Two more, from C.2:
    **`closingWithLastRow`** (→ `closingTakesLastUnit` in `billingPages.ts`: when the closing part —
    the ruled area and the signature — does not fit under the last rows, the LAST row, with the rows
    glued to it, moves down to the closing sheet, so the signature never sits on a sheet with no row;
    only when one row on a sheet leaves no room does the closing part stay alone) and
    **`ruledNote.fillTo`** (on the REAL closing sheet the ruled area grows into the room left above
    the signature, up to `fillTo` lines — `closingRuledLines` in `billingPages.ts`; `lines` stays the
    MINIMUM, what the paginator reserves and what the measuring copy always draws, so measuring and
    filling never chase each other; not measured yet, as in jsdom, it is exactly `lines`). Both are
    opt-in: absent, the paginator is given nothing new. The job sheet passes `fillTo = 12`.
  - **The two-block foot draws OUR picture and date (step 2 of the signature work, the owner, 2026-12-16).** The picture and the
    date go in the 75.3 px room (`.bn-sig-pair { margin-top: 75.3px }`) the pair already has above its lines, **taken out of the
    flow** — so nothing on the sheet moves, the sheet's height is the same and the paginator measures nothing new. `Signature`
    (in `SheetPaper.tsx`) takes `imageUrl` and `dateText` per block (both optional; only OUR block, `signatures[1]`, ever gets
    them from the accounting papers). Given a picture, OUR sign box becomes `bn-sig-box bn-sig-signed` and its FIRST child is
    `<div class="bn-sig-over"><img alt="ลายเซ็น" data-bn-signature></div>`; given `dateText`, OUR date box is
    `bn-sig-box bn-sig-signed` with `<div class="bn-sig-when">dd/mm/yyyy</div>` first (a `div`, not a `p`: `.bn-sig-box p` would give
    it the role's 4.7 px margin). Given neither, **the markup is byte for byte what it was** — the two hash tests in
    `accountingSheetPaper.test.tsx` / `accountingBillingPaper.test.tsx` pass unchanged. The CSS is NEW lines only (each holds one
    of the new class names; every existing line is untouched, and `PAPER_PRINT_CSS` too): `.bn-sig-signed` is `position: relative`
    (the anchor); `.bn-sig-over` is `position: absolute; left: 0; right: 0; bottom: 100%; padding-bottom: 1px` (a flex row,
    centred) so its bottom edge is the line's top, lifted 1 px; its `img` is `max-height: 64px; max-width: 100%; width/height: auto;
    object-fit: contain` (64 + 1 < 75.3: it never reaches the "ในนาม …" line above; 126.67 px at the widest — the sign box);
    `.bn-sig-when` is `position: absolute; left: 0; right: 0; bottom: 100%; text-align: center; white-space: nowrap` over the 120 px
    date box, with no font size, weight or colour of its own (the paper's text). The `bn-sig-date…` names are NOT used: the
    stylesheet-guard test forbids that prefix outside the quotation's `.bn-sign-3` rules. The picture is on the real sheets
    only (never the measuring copy), is part of `dataKey` like every `signatures` change, and `prepareForPrint` waits for it
    (`img[data-bn-signature]`). Only an address that passes `isSignatureUrl` is drawn and only a real day (`isValidDateString`)
    is written — through `ourSignatureOf` in [`paperSignature.ts`](./app/accounting/paperSignature.ts), so a document row that
    holds anything else prints a plain paper. No NAME is ever printed.
  - **The paper** ([`BillingNotePaper.tsx`](./app/accounting/billing-notes/BillingNotePaper.tsx),
    the owner's FlowAccount sample, 2026-12-07; no FlowAccount branding):
    our name followed by our branch, tax IDs without dashes, DD/MM/YYYY dates
    (`formatSlashDate`), เครดิต / ครบกำหนด / ผู้ขาย (the note's salesperson),
    and a table of the **items** of the invoices billed — a small heading per
    invoice when there are several — then the totals (รวมเป็นเงิน … จำนวนเงินรวมทั้งสิ้น
    with its baht text, หักลดหนี้, หักรับชำระแล้ว, หักภาษี ณ ที่จ่าย, ยอดจ่าย), หมายเหตุ and
    "ในนาม …" signature lines. The money is **pure**:
    [`billingPaperTotals.ts`](./app/lib/accounting/billingPaperTotals.ts) —
    each invoice's own figures (VAT added on the base, taken out of inclusive
    prices; an inclusive deposit comes off with its VAT, as on InvoicePaper), the
    withholding is the payment dialog's `suggestedWhtSatang` on the BILLED share
    (half up, invoice by invoice), so the rows reconcile to the satang and
    ยอดจ่าย is what the dialog offers. A note of **typed items** has no
    customer rate: its `own` paper is `lineWht: true`, each row's หัก ณ ที่จ่าย
    column says the line's own rate ("3 %", ไม่หัก) and the withholding is
    `lineWhtSatang` over the lines. The billed amount is capped at what the
    invoice owes NOW (a credit note issued after billing cannot make a negative
    row). The detail route returns each invoice's `paper` (items + own figures,
    one read of `acc_documents`, one of `acc_document_lines`) and
    `salespersonName`. Purple is one constant (`BILLING_PURPLE` = **#754595**, the
    sample's own) and the rule colour another (`BILLING_LINE` = #d5d5d5), the font
    is **CS ChatThai** (© Chanok Samiti, BoonUni, CC BY 4.0 — files and credit in
    [`public/fonts/cs-chatthai/`](./public/fonts/cs-chatthai/), used by this paper
    only; **TrueType `.ttf` files, converted from the published `.otf`** (owner,
    2026-12-08: the PDF's text looked thinner and greyer than FlowAccount's) —
    Chrome's print-to-PDF turns a CFF-outline font into Type3 glyphs, which PDF
    viewers paint softer than text, but embeds a TrueType font as a real font
    (CIDFontType2, as FlowAccount's PDF has it), crisp and dark; same letters,
    widths and Thai mark tables, pinned by a test; the credit says the files were
    converted, as CC BY 4.0 asks), all in [`billingPaperStyle.ts`](./app/accounting/billing-notes/billingPaperStyle.ts),
    every selector scoped to `.billing-paper` / `.bn-` so the other papers print
    as before. **The text, rules and signatures are the sample's, MEASURED off its
    PDF (owner, 2026-12-07, round 2)**: ONE regular weight — **nothing on the paper
    is bold** (the root sets 400, and `th`, a bold element by default, is set to
    400 too; the bold @font-face is declared for the red "ยกเลิก" stamp alone) — at
    15 px (11.25 pt) in black, the labels (ลูกค้า, เลขที่ … ผู้ขาย, the totals'
    labels, หมายเหตุ) purple (**printed exactly**: `.billing-paper` carries
    `-webkit-print-color-adjust: exact; print-color-adjust: exact` — with the print
    dialog's "Background graphics" off, its default, Chrome's `economy` DARKENS a
    text colour it judges too light for white, and #754595 printed as #331e41 on the
    owner's real PDF; `exact` is inherited, so the whole paper keeps its colours, and
    the red ยกเลิก stamp prints in its real light red; verify a print change with
    BOTH settings, `printBackground` false and true), the title 28 px, ต้นฉบับ / สำเนา 16 px, line-height
    1.165 (the sample's 13.1 pt pitch), every rule 1 px #d5d5d5; no grey text, no
    `text-xs`/`text-base` anywhere (a test fails on a font-bold/semibold class or a
    text-size/grey utility on any element but the stamp). **No top-right corner** —
    neither FlowAccount's purple triangle nor a number. **The copy's corner (owner,
    2026-12-08)**: every sheet of the สำเนา — never the ต้นฉบับ — has a small purple
    right-angled triangle in its BOTTOM-RIGHT corner (`BILLING_SHEET.copyCorner`: 6 mm
    a side, the right angle 4 mm in from the paper's right and bottom edges, inside
    what a printer prints; the whole of it 2.7 mm outside the 12.7 mm margin, where
    the totals' figures and our signatures end, and below everything on the sheet).
    It went live at the bottom LEFT first (1b8d27c, beside "หน้าที่ n/N"); the owner
    moved it to the right the same day. An inline `<svg>` in `BILLING_PURPLE`,
    absolutely placed (`right`, from the 210 mm sheet's edge), so it takes no room
    and moves nothing; not drawn in the measurer. **The heading**: seller (the owner's new PROFINLAB logo ABOVE our name since 2026-12-18 — `logoAbove` /
    `.bn-logo-above`, in a box 59.1 px tall and at most 280 px wide, as on the quotation (2026-12-16); until then the
    website's small logo sat BESIDE the name, as round 3 below describes) and
    customer on the left, the title block 79.7 mm wide on the right (its edge 7.3 mm
    inside the margin) with rules above and below its five rows; no rule under the
    heading. **Round 3 (2026-12-08)**: the seller block (logo, name, address, tax ID,
    phone) starts **level with the top of the ใบวางบิล title** — `.bn-head-left
    { padding-top: 13px }` (it was 69.3 px, the sample's lower y) and the logo nudged
    up 4 px (`.bn-head-left img`: the image has ~6 pt of clear space above the
    penguin), measured in Chrome — title glyphs 47.0 pt, first text line 46.5, penguin
    48.5, so both are within 2 pt; the customer follows it up keeping its 13.5 px gap,
    the right block does not move, and the table starts under whichever column is
    taller (so about 40 pt higher than FlowAccount's 239.9 pt: 18 rows fit a sheet
    where theirs holds 16, and the totals stay on page 1 up to 13 rows where theirs
    up to 12 — the paginator measures `bodyTop`, nothing is hard-coded). (That 4 px
    nudge was for the website's logo beside the name; since 2026-12-18 the logo is above the
    name and `.bn-logo-above`'s own margins place it, so the nudge rule is dormant.)
    **The address breaks at the district** (round 3): after `spaceAddressLabels`
    (which is shared and unchanged) the paper runs the seller's and the customer's
    address through [`breakAtDistrict`](./app/lib/accounting/billingAddress.ts) — one
    line break in place of the whitespace before the FIRST marker that starts a word:
    "อำเภอ", "อ." before a name (not "อ.ส.ม."), and "เขต" in a Bangkok address only
    (กรุงเทพ / กทม; not เขตอุตสาหกรรม / เขตประกอบการ) — so the postcode is not left
    alone on a line: "93 ถนน งามวงศ์วาน ตำบล บางเขน" / "อำเภอ เมืองนนทบุรี จ. นนทบุรี
    11000". Nothing is added at the text's start, before a marker that already starts
    a line, or when the writer's own line break is above it; no marker → unchanged.
    The address `<p>` is `whitespace-pre-line`. The invoice's, receipt's and credit
    note's addresses are untouched. **The items table** is `table-layout: fixed` in the sample's nine
    columns (6.31 · 18.4 · 9.75 · 8.22 · 12.99 · 11.08 · 9.17 · 11.08 · 12.99 %):
    # · รายละเอียด · จำนวน · **unit (a column of its own, heading empty)** · ราคาต่อหน่วย
    · ส่วนลด · ภาษี · หัก ณ ที่จ่าย · มูลค่า; a rule above the head, below it and
    below every item row (the per-invoice sub-heading draws none), no vertical lines
    (a phone scales the whole sheet — see the sheets below — so the table has no
    scroll box and no minimum width of its own). **The
    totals** are three groups in a 230 pt box on the right — รวมเป็นเงิน (+ หักส่วนลด,
    หักเงินมัดจำ); the tax rows and จำนวนเงินรวมทั้งสิ้น at a looser pitch (`bn-trow-b1` /
    `bn-trow-b`); a rule; then หักลดหนี้, หักรับชำระแล้ว, หักภาษี ณ ที่จ่ายทั้งสิ้น, ยอดจ่าย —
    with the amount in words on the left, 10 pt BELOW the grand total's line
    (`bn-baht`, a relative offset). **The signatures**: "ในนาม {customer}" flush left,
    "ในนาม {us}" flush right (`bn-sig-right`, a column whose items sit flush right),
    each side a pair of 95 pt lines 10 pt apart (the sample's own right pair is 95 +
    90 pt) with its label centred under. The numbers were checked in headless Chrome
    against the sample's PDF: every anchor within about 1 pt vertically and 1.5 pt
    across (the seller block's x differs by the logo's width on purpose).
    **ONE print root holds both copies** (ต้นฉบับ then สำเนา — the shared
    stylesheet makes a root `position: absolute`, so two roots would overprint);
    the copy shows only in print. **Pages (step 2, 2026-12-08 — the owner's
    12-item and 16-item FlowAccount samples).** The paper is a pile of fixed A4
    **sheets** (`.bn-sheet`: 210 mm × **296 mm** — a hair under 297 so rounding can
    never spill a blank page — `overflow: hidden`, the sample's 12.7 mm margin built
    in as padding `12.7mm 12.7mm 0`, `break-after: page`, the copy's last sheet
    `auto`). In print `[data-print-root].billing-paper { padding: 0 !important }`
    takes off the shared stylesheet's 10 mm for THIS paper only (`PAPER_PRINT_CSS`
    is untouched, byte for byte — it is the invoice's, receipt's and credit note's
    too). The browser can neither repeat the whole heading on a page nor count
    pages, so the paper cuts itself: a **pure paginator**
    ([`billingPages.ts`](./app/lib/accounting/billingPages.ts), tested alone in
    `__tests__/lib/accountingBillingPages.test.ts`) takes the MEASURED heights —
    the table's head, each unit (an item row; an invoice's sub-heading is glued to
    its first row, `glueUnits`), the totals, the note — and the room under the
    heading, and answers which sheet holds what: (1) **every sheet repeats the
    whole heading**, and the table head starts every sheet that has rows; (2) rows
    fill a sheet in order, a sub-heading never ends a sheet alone, and a row is kept
    whole — it is split **only when it is taller than an empty sheet** (a 1,000-character
    description in the 3.4 cm column can be), at a LINE of its description, the
    figures on the first piece only (see "A row taller than a sheet" below); (3) the **totals are never split** — if they do not fit under the last
    rows they go to the next sheet under a repeated table head with no rows
    (sample16); (4) **หมายเหตุ + the note + the signatures are ONE closing unit** on
    the last sheet — if the note does not fit above the signatures (which are pinned,
    below) the closing unit gets a sheet of its own: the heading, the note, the
    signatures, NO table head (sample12); (5) "**หน้าที่ n/N**" at the sheet's
    bottom-left (x 36 pt, baseline 825.5 pt), only when N > 1, numbered again from 1
    on the copy. The sheet's numbers live in `BILLING_SHEET` (the stylesheet and the
    paginator read the same ones): rows, totals and note may reach **788.05 pt**
    from the top (the samples' limit is 787.7–788.85 pt: their 12-item totals end
    at 787.7 and fit, a 17th row would end at 788.85 and did not; ours end at 787.5
    and 788.6, so the limit sits between them), the signatures start at 944.5 px
    (baseline 716.5 pt; lines at 778.3 pt, labels 790.5 pt) and are **absolutely
    positioned from the sheet's top**, so they are at the same foot on every sheet,
    the page number at 1089.8 px, and the closing unit must end 48 px above the
    signatures. The row pitch is the samples' own — a two-line name is **41.63 px**
    (31.22 pt; `td:nth-child(2)` padding-top 5.7 px — 5.9 px, which fitted the
    1-item sample, drifted 2 pt over 12 rows and tipped the totals onto page 2).
    **Measuring** ([`measureBillingPaper.ts`](./app/accounting/billing-notes/measureBillingPaper.ts)):
    a hidden copy of ONE sheet of auto height inside the print root (`.bn-measure`:
    `height: 0; overflow: hidden; visibility: hidden` on screen — it takes no room —
    and `display: none !important` in print) holds the heading, ALL the rows, the
    totals and the note in the same markup and width as the printed sheets;
    every height is read off `getBoundingClientRect` tops (each unit runs to the
    top of the next, the last to the table's foot) so the parts add up exactly. It is
    measured in the real font: on mount and when the DATA changes (the key is the
    content, so a parent that renders again with the same note does not re-measure),
    when the font arrives (`document.fonts.ready` / `loadingdone`) or the
    measurer's size changes, on `beforeprint` (Ctrl+P; `flushSync`), and from the
    print button — the paper's ref (`BillingPaperHandle.prepareForPrint`) waits for a
    loading font, measures, and only then does the page call `window.print()`.
    Until there is a measure that matches the rows on the page (the first paint, no
    layout engine such as jsdom) the paper is ONE flowing sheet with everything.
    **A row taller than a sheet** (step 3b): for a unit taller than an empty sheet
    (`isTallUnit`) the measurer also reads the row's description cell line by line
    ([`readLines.ts`](./app/accounting/billing-notes/readLines.ts) walks the text
    character by character with `Range.getClientRects`; a new line is a new block, a
    kept "\n", or a `top` more than half a line below the line's) into `tall`
    (`lines`, `pitch`, `pad`; only such units, so a normal paper pays nothing and its
    measure has no `tall`). The paginator gets the counts only and splits the row at
    a line: the first piece starts under the rows already on the sheet when
    `MIN_SPLIT_LINES` (3) lines fit there, else on a new sheet; the sheets' `fromLine` /
    `toLine` say where a piece starts and stops; a row that fits an empty sheet, or
    whose empty sheet could not hold 3 lines, is whole as ever. `SheetPaper` draws a
    piece as its lines, each a `block whitespace-nowrap` span (an empty line a
    non-breaking space), and on a continued piece no sub-heading and eight empty
    cells; the measuring copy always draws whole rows, and `sameMeasure` compares
    the words too.
    On screen each sheet of the original sits in
    [`FitToWidth`](./app/quotation/FitToWidth.tsx) (a phone shows the A4 sheet
    scaled to the column) with `maxScale` = `BILLING_SCREEN_MAX_SCALE` (1.5), so a
    wide screen shows it GROWN to the column, up to 1.5× (owner, 2026-12-08: bigger
    letters to read on screen, the PDF exactly as before). The note's page passes
    `wide` to `AccountingFrame` (100 rem instead of the module's 80) for the room —
    measured in Chrome: 1.11× at a 1280 px window, 1.31× at 1440, 1.5× from about
    1900 px up, 0.43× on a 390 px phone; the letters are redrawn crisp at the scale,
    not stretched. The paper's root has no 210 mm cap (each sheet is 210 mm itself).
    Growing needs a column that does NOT shrink to its content: under a fit-content
    or flex-ROW ancestor the column is exactly the sheet (794 px) and nothing grows
    (the real page is body flex-col → block → grid `1fr`). Printing resets that
    scale for this paper only — a PDF printed from the 1.5× screen has every text
    run where the 1× one has it, in all eight test cases. The
    ยกเลิก stamp is on every sheet. A closing sheet's body is limited to the room
    above the signatures, so a long note is **clipped there** rather than printed
    over them (about 31 lines on a sheet of its own; `BILLING_LIMITS.note` is 1000
    characters, which only reaches that with many line breaks). **Checked in headless
    Chrome** (real layout and font; PDFs from `Page.printToPDF`) page by page against
    the three samples — 1, 12 and 16 items give 1, 2 and 2 sheets per copy with the
    same breaks, every table/head/totals rule within 0.5 pt and the signature lines,
    labels (790.5) and page number (825.5) in place, no blank page — and a 2-invoice
    25-line note (3 sheets), 100 items (7), a 500-character name (words, or Thai
    with no spaces: 25–35 lines, it fits one sheet; the description cell has
    `overflow-wrap: anywhere`, so an unbroken string wraps instead of running over
    the figures — a row taller than a sheet, such as an absurd 500 × "W", goes on over
    the next sheet) and a 1000-character note. Not copied: the purple top-right corner, the footer
    text, and FlowAccount's glitch of dropping the หัก ณ ที่จ่าย column from the
    repeated head on page 2 (ours keeps every column); an invoice's sub-heading is
    not repeated on a sheet that continues its rows. One button, "พิมพ์ / บันทึก PDF",
    prints both; the PDF's name is
    `{our company}_{number}_{customer}` ([`billingFileName.ts`](./app/lib/accounting/billingFileName.ts)),
    set as `document.title` on `beforeprint` and given back on `afterprint`
    by [`usePrintFileTitle`](./app/accounting/usePrintFileTitle.ts) —
    listeners registered once on mount, in a LAYOUT effect (a passive one is too late on the
    invoice's page, whose hook mounts in the same commit as the paper), the latest name read
    from a ref another layout effect keeps current; the invoice's and the quotation's pages
    use the same hook, and each part of the names goes through `safeFileNamePart`
    ([`fileNamePart.ts`](./app/lib/fileNamePart.ts)).
  - **A note can be edited after it is made — everything until money is
    received, then only ผู้ขาย and หมายเหตุ** (owner, 2026-12-08: "แก้ได้ทุกอย่าง
    จนกว่าจะรับเงิน"). `PUT /api/accounting/billing-notes/[id]` (`updateBillingNote`;
    the body is the create body, cleaned by `cleanBillingNoteInput`, plus
    `expectedUpdatedAt`): customer, invoices, date, credit, ผู้ขาย, หมายเหตุ. What an
    edit changes is the pure `billingNoteEditChanges(before, after)` (customer by
    record id — a customer typed by hand by name, any case; the invoice list
    ORDER counts, it is the order money is spread in); `billingEditBlockedByPayment`
    says which changes a live payment forbids (customer, invoices, date, credit →
    **409** "ใบวางบิลนี้มีการรับชำระแล้ว — แก้ได้เฉพาะผู้ขายและหมายเหตุ"; the ผู้ขาย and
    the text pass). **The BN number never changes** (`docNo` and `sellerVersionId`
    are never in the UPDATE — not even when the date moves to another month). In
    ONE transaction, in the lock order: the note (`FOR UPDATE`; not a BN 404, void
    409, `expectedUpdatedAt` ≠ stored `updatedAt` 409 "ถูกแก้ไขไปแล้ว"), then its
    items and its live-payment count (both locking reads), then — only when the
    customer or the invoices changed — the new invoice set (one `FOR UPDATE`
    statement, via `lockedInvoicesFor`, shared with create: each exists and is an
    INV 404, issued 409, the customer's 400). **Items**: an invoice already on the
    note keeps the amount it was billed at and need not still owe (it may have
    been paid directly since); a NEW one must still owe (409) and is billed at what
    it owes now (total − credited + debited − paid); the rows are deleted and re-inserted
    in the order given (`sortOrder` 0..n), `totalSatang` is their sum, and the buyer
    snapshot (customer, address, tax ID with the companies-record fallback, branch,
    VAT rate) is re-taken from the LATEST invoice of the new set (`buyerSnapshotOf`,
    shared with create). The new ผู้ขาย must exist (400) — an UNCHANGED id is never
    checked (an old note may point at a deleted salesperson); none sent keeps the
    stored one. **Only what changed is written**: `issueDate` / `creditDays` /
    `dueDate` (= `dueDateOf(issueDate, creditDays)`, the server's own sum) only when
    the date or credit changed — so an edit of the text leaves an OLD note's typed due
    date alone. Nothing changed writes nothing and leaves no audit line; otherwise ONE
    `doc.update` line says only what changed (date, credit, ผู้ขาย names with "–" for
    none, customer, invoices added / taken off by number, total before → after,
    "แก้หมายเหตุ"). `PATCH { note }` (`updateBillingNoteText`) stays as the quick
    "แก้หมายเหตุ" dialog on the note's page. The edit page
    [`[id]/edit/page.tsx`](./app/accounting/billing-notes/[id]/edit/page.tsx) reads
    `GET …/[id]` and hands the shared form
    [`BillingNoteForm`](./app/accounting/billing-notes/BillingNoteForm.tsx)
    (`mode="new"` is the old create page; `mode="edit"`) the note and `locked` (a
    live payment — one without `voidedAt`); a cancelled note says so, no form. In
    edit the form starts from the note: its invoices ticked (the others listed, not
    ticked — `GET open-invoices?…&forNote=<id>` adds `billedOnThisNoteSatang` to the
    note's own invoices, leaves the note itself out of "อยู่ในใบวางบิล … แล้ว", and
    lists the ones that owe nothing now, "ชำระครบแล้ว — คงไว้ในใบวางบิลได้"), each at
    the amount it stays billed at; the credit as if typed, the ผู้ขาย as if chosen.
    Changing the customer behaves like a new note for the new customer (all
    ticked, credit and ผู้ขาย following the invoices), and back to the note's own
    customer restores the note's own. The same invoices keep the note's own order
    on save; **locked** sends the note's own invoices, customer, date and credit
    untouched (only ผู้ขาย and หมายเหตุ can differ) and shows them inside
    `<fieldset disabled>`. A "แก้ไขใบวางบิล" button on the note's page (not on a cancelled
    one) leads there; the saved edit returns to the note.
  - **Money received against it** (`recordBillingPayment`, the payment dialog
    with `kind="billing"`): spread over its invoices that still owe, in its
    order (the oldest first) — `spreadBillingPayment`: the withholding by each
    share's services (by amount when nothing is a service), the bank fee by
    amount, each share's VAT its invoice's (the settling payment takes what is
    left). **One payment row per invoice** (`billingNoteId`, one `groupId`) so
    each invoice owes less — under **ONE combined receipt** (the owner's
    choice, 2026-11-19), **two when goods and services mix**: the services'
    receipt is the tax invoice, the goods' is not (their invoices were). The
    receipt's `relatedDocId` is the BN; it prints every invoice it pays.
  - **Each payment keeps its own share of VAT** (`acc_payments.vatSatang`,
    v53; also on every new single payment and deposit): a receipt covering
    several invoices cannot say which part of its VAT is whose, and the next
    payment on an invoice must know what was declared on it before
    (`vatOnLivePayments` prefers the payment's own figure; older rows fall back
    to their receipt's).
  - **It goes as it came**: voiding any share voids the whole group and its
    receipt(s); its 50 ทวิ is one certificate for all the shares (marked on
    every share withheld; one line in the 50 ทวิ list, named by the BN);
    deleting its receipt gives each invoice it paid its share back. Locks:
    the BN first, then its invoices, then payments and receipts — so these
    queue behind each other. On an invoice page such a payment says it came
    through the note, and that voiding it voids all of it.
- **Credit notes, voiding an invoice, refunds (step 8, schema v54)** —
  [`creditNotes.ts`](./app/lib/accounting/creditNotes.ts), rules in
  [`creditRules.ts`](./app/lib/accounting/creditRules.ts), the credited sum in
  [`creditLedger.ts`](./app/lib/accounting/creditLedger.ts); routes under
  [`api/accounting/credit-notes/`](./app/api/accounting/credit-notes/) and
  `documents/[id]/void` · `documents/[id]/refunds`; pages under
  [`app/accounting/credit-notes/`](./app/accounting/credit-notes/) (tab
  "ใบลดหนี้"; "ออกใบลดหนี้" on an issued invoice). The debit notes' mirror —
  [`api/accounting/debit-notes/`](./app/api/accounting/debit-notes/), pages under
  [`app/accounting/debit-notes/`](./app/accounting/debit-notes/) (tab "ใบเพิ่มหนี้",
  right after "ใบลดหนี้"; "ออกใบเพิ่มหนี้" on an issued invoice) — is the debit-notes paragraph below.
  - **A credit note (ใบลดหนี้, CN)** is issued at once (CN + month + running
    number) against an issued invoice (`relatedDocId`), in the cases §86/10
    allows (picked from `CREDIT_REASONS`, or typed). It is a tax document when
    the invoice was the tax invoice (goods); a services invoice that is not yet
    the tax invoice gets a plain one, and only what is still owed can come off
    it (what was received went out on receipts that ARE tax invoices). Its
    lines are the invoice's own, picked and cut back (a line's discount shared
    by the quantity), or one typed in for a price cut — at the invoice's price
    mode and VAT rate; never more than the invoice has left. The paper prints
    what §86/10 asks: the original invoice's number, date and value
    (`refValueSatang` — the value less earlier credit notes, kept at issue),
    the correct value, the difference and the VAT on it, and why.
    **Description and หมายเหตุ (owner, 2026-12-12: the FlowAccount credit-note
    sample)**: a credit-note line's `description` (v62) is copied from the
    invoice line it was picked from (the editor's "คำอธิบายรายการที่ n" box, a
    `<textarea>` so its line breaks survive; editable; a typed line starts
    empty) and stored by `replaceLines` like an invoice's. **Schema v63**:
    `acc_documents.remark VARCHAR(1000) NOT NULL DEFAULT ''` (`AccDocument.remark`,
    `CREDIT_LIMITS.remark` = 1000, `CreditNoteInput.remark`, the editor's
    "หมายเหตุ (ไม่บังคับ)" box) is the free หมายเหตุ printed under the reason — `note`
    stays the REASON ("สาเหตุ: …"), nothing was moved; '' = none (the debit
    note will use `remark` too). `GET documents/[id]` of a CN also answers
    `paper` (ผู้ขาย and the customer's usual WHT rate, as an INV's and an RE's)
    and `creditOf.creditDays` (the invoice's เครดิต — number or null) for the
    paper.
    **The paper (owner, 2026-12-11: "ทำใบลดหนี้ให้เหมือนตามตัวอย่างที่แนบ")** is the
    owner's FlowAccount credit-note sample, on the shared `SheetPaper` in navy
    ([`CreditNotePaper.tsx`](./app/accounting/credit-notes/CreditNotePaper.tsx), `idPrefix` "credit"): the title
    "ใบลดหนี้/ใบกำกับภาษี" in the LARGE size (just "ใบลดหนี้" when it is not a tax
    document), ต้นฉบับ + สำเนา in one print, the details box เลขที่ · วันที่ · เครดิต ·
    ครบกำหนด · ผู้ขาย · **อ้างอิง** (the invoice's number and date, "INV… (dd/mm/yyyy)") with
    ชื่องาน under it, and the invoice's nine columns with each line's description
    ([`paperLinesOf`](./app/lib/accounting/paperLines.ts) — the one place that lays an item's
    description and "S/N: …" out, shared with `InvoicePaper`). **เครดิต / ครบกำหนด are the
    INVOICE's credit days counted from the credit note's own date** (`billingCreditOf`, the owner's
    choice), "—" when it has none. The totals open with มูลค่าตามเอกสารเดิม
    (`refValueSatang`; an old CN with null falls back on its own VAT base) · มูลค่าที่ถูกต้อง ·
    ผลต่าง and an EMPTY row (`gap`: a non-breaking space — no label, no amount, no บาท — that
    only keeps a line's height; `SheetPaper`'s `Totals` spaces correct, difference, gap and the
    รวมเป็นเงิน after the gap a `.bn-trow-b` apart, the sample's 17.1 pt pitch), then รวมเป็นเงิน … ยอดจ่าย
    exactly as the invoice's paper has them: [`adjustmentPaperFigures`](./app/lib/accounting/adjustmentPaperTotals.ts)
    takes the CN as ONE invoice through `billingPaperFigures` (so the withholding is the invoice paper's
    rule — the customer's usual rate on the services' share — and an inclusive-price CN says so), and puts
    the three values on top as given (the debit note's paper reuses it with correct = original + difference).
    หมายเหตุ is "สาเหตุ: {reason}", then — only when the CN's `remark` is not blank — an empty
    line and the remark; the signatures are ผู้ส่งสินค้าคืน/ผู้รับบริการ and ผู้อนุมัติ/ผู้รับสินค้าคืน. The
    page is `wide` with ONE button "พิมพ์ / บันทึก PDF" (both copies in one file, named
    `{us}_{CN no.}_{customer}_{ชื่องาน}` through `paperFileBase` + `usePrintFileTitle`, as the invoice's).
  - **The invoice keeps what its issued credit notes took off it**
    (`creditedSatang` / `creditedVatSatang`, v54) — a cache with ONE writer,
    `recomputeCreditedTx`, a full re-sum like `paidSatang` (issue, void and
    delete of a CN all call it, under the invoice's lock). Everything that asks
    what an invoice owes takes it off: **owed = total − credited + debited − paid**
    (`debited` is the debit notes' sum, v64 — see the debit-notes paragraph below)
    (`owedSatang`; receivables, the summary cards, the invoice list's status,
    billing notes, the PO page). Its payments see the invoice as
    `effectiveInvoice` (total and VAT less what was credited), so the receipt
    that settles it declares the VAT that is left; a billing note's invoice
    shrinks its service base in proportion, as the single-payment dialog does.
  - **The dashboard (the owner's choice, 2026-11-19)**: sales go down in the
    credit note's OWN month — the original month stays as it was — as a sale of
    NEGATIVE amounts (`insertCreditSaleTx`, ex VAT) in the invoice sale's deal
    (`dealId`). Quantity goes down only for goods taken back (the "รับคืนสินค้า"
    case; a price cut takes value only, qty 0). It is no purchase: every deal
    count is over `totalAmount >= 0` rows only, and the dormant-customer
    insight ignores it. The dashboard form refuses to edit it (409 — it would
    clamp it to ฿0); voiding or deleting the CN removes it.
  - **Money due back**: a credit note on an invoice already paid leaves the
    customer having paid too much (`refundDueSatang`). The invoice page and
    receivables say "ต้องคืนเงินลูกค้า"; **บันทึกคืนเงิน** records it as a
    payment of a NEGATIVE amount — no receipt, no VAT (the CN took that off) —
    never more than is due, checked under the invoice's lock; voided like any
    payment. The credit may also simply stay for the next invoice. `recordRefund`
    takes the date as a real calendar day (`isValidDateString`: `2026-02-31` is
    refused, and so is a day still to come) and, under the lock, refuses an invoice
    that is not issued — a draft (409 "ออกใบแจ้งหนี้ก่อนจึงจะคืนเงินได้"), a cancelled one
    (409 "ใบแจ้งหนี้นี้ถูกยกเลิกแล้ว — คืนเงินไม่ได้"). That never traps an owed refund:
    `voidInvoice` refuses while a live payment (a refund's negative row too) or an
    issued credit note stands on the invoice.
  - **Voiding** keeps the number in the register, marked ยกเลิก with the
    reason (route: the reason first, then the password — a typo spends no
    try). A **credit note**: the invoice owes its value again, its negative
    sale goes. An **invoice** (`voidInvoice`, for one already sent; a test one
    is deleted): refused while it has a live payment, an issued credit note or
    an open billing note (the page offers the button only when none hangs
    off it); its sale and history-free machines go (others kept, unlinked), a
    delivery's quantities go back to its PO; printed, it says ยกเลิก across
    it. Deleting a CN locks its invoice first and gives the value back too.
    Locks: the invoice, then its credit notes / payments.
  - **Debit notes (ใบเพิ่มหนี้, DN — owner 2026-12-11), v64 + issue / void / delete (step 3.2a) + the pages (step 3.3)** — the mirror of the credit note.
    **The extra is ADDED TO THE ORIGINAL INVOICE**: what the invoice owes becomes
    **total − credited + debited − paid** (`owedSatang`), collected through the invoice's own รับชำระ,
    receipt and billing note — no invoice of its own. A debit note is a tax document when the invoice was
    the tax invoice (§86/9, the mirror of §86/10); numbers look like `DN2026120001` (`"DN"` is in
    `NUMBERED_DOC_TYPES` and `DOC_NO_SHAPE`, `AccDocType`). The invoice keeps what its issued debit notes added
    (`debitedSatang` / `debitedVatSatang`, **schema v64**, ALTERs only) — a cache with ONE writer,
    `recomputeDebitedTx` ([`creditLedger.ts`](./app/lib/accounting/creditLedger.ts), a full re-sum like
    `recomputeCreditedTx`; `debitedOf` is the locking read) — called by issuing, voiding and deleting a debit note (below).
    [`netTotal.ts`](./app/lib/accounting/netTotal.ts) is the ONE SQL form of "what an invoice comes to
    now" (`netTotalSql`, `netVatSql`, `owingSql`, `overpaidSql` — `(i.totalSatang - i.creditedSatang + i.debitedSatang)`),
    so each hand-written `totalSatang - creditedSatang` can be replaced by it. [`debitRules.ts`](./app/lib/accounting/debitRules.ts)
    holds the pure rules: the three §86/9 reasons (`DEBIT_REASONS`), `cleanDebitNoteInput`, `debitTotals`,
    `debitValues` (original = value − credited + debited; correct = original + difference), `debitAddsGoods` and
    `debitWithdrawProblem` (below) and `debitNoteProblems` — which has **no upper limit**, a debit note only has to add something. **Already counted**: `creditValues` (the
    value a credit note is set against, and `refValueSatang` at issue) and the credit limit
    (`creditNoteProblems`: what is left to credit is total − credited + **debited**; read under the invoice's lock
    in `issueCreditNote`) count the debit notes, `effectiveInvoice` and `refundDueSatang` take them into account,
    `displayStatusOf` is "paid" only when paid + credited ≥ total + debited, and the billing note's paper has a row
    **บวกเพิ่มหนี้** after หักลดหนี้ (`BillingInvoicePaper.debitedSatang?`, absent = 0). **Every place that works out what an
    invoice owes / comes to / whether it is paid now counts the debit notes** (step 3.1b: the billing notes, payments and
    receivables, the documents summary, the CRM billing-date alert, the commission's owed figure, the PO's deliveries, the
    invoice pages — SQL through `netTotal.ts`, code through `owedSatang` / `effectiveInvoice` / `displayStatusOf`; the
    accountant's Excel came with the paper, step 3.4 below); `DN` is also one of the number shapes an outside document may not
    take (`INTERNAL_NUMBER`).
    **Issue, void, delete (step 3.2a — the server side; its pages are step 3.3, below)** —
    [`debitNotes.ts`](./app/lib/accounting/debitNotes.ts), routes under
    [`api/accounting/debit-notes/`](./app/api/accounting/debit-notes/) (`GET` list `?from&to&q` · `POST` issue ·
    `GET context?invoice=` · `POST [id]/void` { reason, password } — the reason first, then the password, as a credit
    note's). `issueDebitNote` mirrors `issueCreditNote` step by step: the invoice must be issued (404 / 409), the rules are
    checked before (400) AND again under the invoice's `FOR UPDATE` lock (409, with the credited / debited sums and the
    live payments read there), then in ONE transaction the DN number (`allocateDocNo(…, "DN", date)`), the `acc_documents`
    row (`note` = the reason, `remark`, `refValueSatang` = the invoice's value − credit notes + earlier debit notes, the
    buyer / seller / price fields copied from the invoice), its lines, the dashboard sale, `recomputeDebitedTx` and two
    audit lines (one on the DN, one on the invoice). **The dashboard (owner's choice)**: the sale is POSITIVE, ex VAT, dated
    the DN's own month and written into the SAME deal as the invoice's sale (`dealId = sale.dealId || sale.id` — not a new
    deal; only when that sale still exists), by `insertDebitSaleTx` ([`salesDashboardStore.ts`](./app/lib/salesDashboardStore.ts),
    the mirror of `insertCreditSaleTx`, one shared private writer): its lines are the DN's lines with its `vatBaseSatang`
    shared over them (`allocateProportionally`), `qty` is the line's quantity only for the first reason
    (`debitAddsGoods` — goods beyond the quantity agreed) on goods lines, otherwise 0 (value added, no units), and its
    cost is 0 until the owner types it. `SaleAccountingDoc` can be "DN" ("ใบเพิ่มหนี้", links to
    `/accounting/debit-notes/{id}`, ranked like a CN in `accountingDocsOf`); a DN's sale is positive, so `updateSalesRecord`
    does not refuse it as a credit note — its cost and note stay editable like an invoice's. **Commission**: the sale sits
    in the PO's deal, so it is already one of the PO's sales, and its profit counts AT ONCE — `commissionMonth`,
    `commissionCosts` and `commissionCostsFor` read `EXISTS (… dn.docType = 'DN') AS fromDebitNote` on each sale and a
    DN's sale is never "waiting for cost" (an ordinary delivery with cost 0 still waits); `DeliveryCosts.debit` is true
    for it, `deliveryTitles` calls it "ใบเพิ่มหนี้" without numbering it, the Excel notes it "ใบเพิ่มหนี้", and its cost is
    editable on the commission screen (`editDeliveryCosts` refuses only a NEGATIVE sale).
    **Taking one away** — a debit note the customer has ALREADY PAID INTO can be neither voided nor deleted (its receipts
    declared its VAT): `debitWithdrawProblem(invoice, noteTotal, "void" | "delete")` is non-null when the invoice's live
    payments exceed total − credited + debited − this note's total (paid exactly up to that is allowed), with the figures
    read under the invoice's lock (`creditedOf` / `debitedOf` with the connection, the payments `SUM … FOR UPDATE`).
    `voidDebitNote` (reason required, ≤ 300; invoice locked FIRST, then the DN; must be an issued DN) applies it, then marks
    the DN void (number kept), deletes its sale with its `sales_record_items` and `sale_cost_items` (a cost may have been
    typed on it), re-sums, and audits both documents. `deleteAccDocument` of a DN locks its invoice first (as for "RE" /
    "CN"), applies the same rule in `impactOf` (an ISSUED DN only — a voided one deletes freely; locking reads inside the
    delete, plain reads for `deletionImpact`), takes its sale along, re-sums `debitedSatang` and writes "ลบใบเพิ่มหนี้ … ออกจาก
    ยอดของใบนี้" on the invoice — its own branch, BEFORE the receipt branch (which would re-sum payments). `voidInvoice` is
    refused while an ISSUED debit note stands on the invoice ("มีใบเพิ่มหนี้ของใบนี้ — ยกเลิกใบเพิ่มหนี้ก่อน…", a locking
    read, after the credit-note check); the generic "มีเอกสารอื่นอ้างถึงใบนี้" delete refusal now names
    "(ใบเสร็จ / ใบลดหนี้ / ใบเพิ่มหนี้)". Locks: the invoice, then its debit notes / payments.
    **The billing note's paper and the withholding's pool (step 3.2b)**: the paper shows only the debit notes issued BEFORE
    the note was made — one issued afterwards would print as "บวกเพิ่มหนี้" and then come straight off again as
    "หักรับชำระแล้ว", money nobody received. `billingNoteDetail` reads, in ONE query for all the note's invoices that have a
    debit note, the sum of each one's ISSUED debit notes with `issuedAt < note.createdAt` (skipped when none has any) and sets
    each paper's `debitedSatang` with the pure `paperDebitedSatang` ([`billingPaperTotals.ts`](./app/lib/accounting/billingPaperTotals.ts)):
    `min(debited now, max(debited before the note, billed − (total − credited)))` — the debit notes that existed when the note
    was made, or more where it billed more than the invoice came to without them (an invoice put on the note by an edit after
    a debit note), so the paper never asks for less than was billed. Its services are then scaled to the paper's own net
    (`BillingInvoicePaper.serviceBaseSatang?`, set only when the shown debit differs from the current one; the page uses
    `i.paper.serviceBaseSatang ?? i.serviceBaseSatang`), so the paper's withholding equals what the payment dialog offers.
    **The withholding's pool** of an invoice is the invoice PLUS its issued debit notes: `whtPoolOf(invoice, debitNotes)`
    ([`paymentRules.ts`](./app/lib/accounting/paymentRules.ts)) → total = total + the notes' totals (gross of credit notes) and services =
    `serviceBaseSatang` of the invoice + of each note, each over its own lines — so a debit note of services on an invoice
    of goods brings services in, and one of goods does not scale the invoice's own up. `issuedDebitNotesOf(conn, invoiceIds)`
    ([`creditLedger.ts`](./app/lib/accounting/creditLedger.ts)) reads the issued notes with their lines for many invoices in two
    reads (locking with a `conn`, nothing for an empty list). `paymentContext` answers the pool's services as
    `serviceBaseSatang` and its total as the new optional `PaymentContext.whtTotalSatang` (the dialog suggests
    `suggestedWhtSatang(amount, context.whtTotalSatang ?? invoice.totalSatang, serviceBaseSatang, %)`; the billing-note and deposit
    pages build their own context without it); `billedInvoices` takes the pool's services, scaled by net ÷ pool total only
    when something was credited. Both read the debit notes only for an invoice with `debitedSatang > 0`. `InvoicePaper`,
    `CreditNotePaper`, `deposits.ts` and the typed billing note keep their own services (a paper prints its own figures).
    **The pages (step 3.3)** — [`app/accounting/debit-notes/`](./app/accounting/debit-notes/), the mirror of
    `credit-notes/` (same layout, load / error states and tests; the new tests are
    [`accountingDebitNotes.test.tsx`](./__tests__/pages/accountingDebitNotes.test.tsx)). **The tab** "ใบเพิ่มหนี้"
    (`key: "debits"`, `/accounting/debit-notes`) sits right after "ใบลดหนี้" in `ACCOUNTING_TABS`. **The list**
    (`page.tsx`, `tab="debits"`): range dropdown (`debit-range`), search, a table (`debit-table`) of date · number ·
    customer · its invoice · reason · amount, voided rows grey with "ยกเลิก". **The editor** (`new/page.tsx`,
    `?invoice=`, loads `GET debit-notes/context`, posts `POST debit-notes`): the invoice's summary (total, credited,
    debited, paid, owed — `owedSatang` — and the §86/9 line), the reason (the three `DEBIT_REASONS` or typed by hand, a
    detail box, the หมายเหตุ), the date, the lines, the values block (`debit-values`: original, correct, difference, VAT,
    total — `debitValues` / `debitTotals`; the original's label says "(รวมที่ปรับครั้งก่อน)" once a credit or debit
    note exists), and a confirm dialog that previews the number (`next-number?type=DN`). **A debit note has no upper
    limit**, so there is no "ลดได้ไม่เกิน" line and no over-credit warning. A line is "+ {an invoice line}" (quantity **1**
    to start — what is added is usually a few more; the line's per-unit discount follows the quantity as in the credit
    editor) or "+ พิมพ์รายการเอง", whose type follows the reason (the second reason → service, the first → goods,
    otherwise service only when every invoice line is a service). **Every line has a type picker** (สินค้า / บริการ,
    the shared dropdown, labelled for screen readers with an `sr-only` label) because the withholding tax pool counts a
    debit note's SERVICE lines (step 3.2b), so a service typed on an invoice of goods has to be markable as one.
    **One debit note** (`[id]/page.tsx`, a `wide` page): the paper on the left (`DebitNotePaper`, step 3.4 below) and an
    aside with the number, an indigo "ออกแล้ว" / grey "ยกเลิก" badge, the amount, a link to the invoice,
    the voided box, the print button, "ยกเลิกใบเพิ่มหนี้" (`VoidDocumentDialog` → `POST debit-notes/{id}/void`; says the amount leaves the
    invoice, the dashboard sale goes, and a paid-into note cannot be voided) and "ลบเอกสาร" (`DocumentDeleteDialog`
    with `docType="DN"`: the invoice loses the amount, and an amber note that voiding is the way once the customer
    has it; afterwards back to the invoice, or the list when it is unknown). **The invoice page** (`invoices/[id]`):
    a "เพิ่มหนี้แล้ว" row in the side figures (`invoice-debited`, only when > 0), its debit notes listed in the
    `invoice-credit` panel under the credit notes (a voided one struck through), an indigo **"ออกใบเพิ่มหนี้"** link
    (→ `/accounting/debit-notes/new?invoice=`) on every ISSUED invoice — unlike the credit button it is never
    withheld — and `voidBlocked` also while an issued debit note stands (the note's text names it); a DN opened at the
    invoice URL is redirected to its own page. **`GET documents/[id]`**: an issued or voided invoice also answers
    `debit: { debitNotes }` (from `debitContext(id, doc)`, only the notes), and a DN answers `debitOf` — the invoice
    it was added to, shaped like `creditOf` (`id`, `docNo`, `issueDate`, `isTaxInvoice`, `creditDays` or null), and — from
    step 3.4 — `paper` like a credit note's. The generic "other documents point at this" delete refusal now reads
    "(ใบเสร็จ / ใบลดหนี้ / ใบเพิ่มหนี้)".
    **The paper and the Excel (step 3.4)** — the owner gave no debit-note sample, so the paper is the credit note's mirror.
    [`DebitNotePaper.tsx`](./app/accounting/debit-notes/DebitNotePaper.tsx) (`idPrefix` "debit", on the shared `SheetPaper`;
    `DebitPaperDocument` is `CreditPaperDocument`'s twin): the title "ใบเพิ่มหนี้/ใบกำกับภาษี" in the large size (just "ใบเพิ่มหนี้"
    when it is not a tax document), ต้นฉบับ + สำเนา in one print, the details เลขที่ · วันที่ · เครดิต · ครบกำหนด (the INVOICE's
    credit days counted from the debit note's own date, `billingCreditOf`) · ผู้ขาย · อ้างอิง ("INV… (dd/mm/yyyy)", "—" when
    unknown) with ชื่องาน under the box, the invoice's nine columns with each line's description, and the totals laid out by
    `adjustmentPaperFigures` with **correct = original + difference** (a credit note's is original − difference) and **original =
    `refValueSatang ?? 0`** — not the VAT base as the credit paper falls back to: every debit note keeps `refValueSatang`, so 0 is
    the honest value for an old row; the rows under the empty one are the note taken as ONE invoice, so the withholding is the invoice
    paper's rule (the customer's usual rate on the SERVICES' share of its lines). หมายเหตุ is "สาเหตุ: {reason}" then, only when
    there is a remark, an empty line and the remark. The signatures are the owner's choice: "ในนาม {customer}" over
    ผู้รับสินค้า/ผู้รับบริการ and "ในนาม {us}" over ผู้อนุมัติ. **The colour is the credit note's navy**, borrowed in one constant,
    `DEBIT_NOTE_NAVY = CREDIT_NOTE_NAVY` ([`billingPaperStyle.ts`](./app/accounting/billing-notes/billingPaperStyle.ts)) — change
    it there if the owner ever asks for its own. The page prints through the same ONE button "พิมพ์ / บันทึก PDF" (both copies in one
    file, `{us}_{DN no.}_{customer}_{ชื่องาน}` via `paperFileBase` + `usePrintFileTitle`, `prepareForPrint` first), placed after the
    voided box and before "ยกเลิกใบเพิ่มหนี้"; `GET documents/[id]` of a DN answers `paper` (ผู้ขาย + the usual WHT rate, read by
    `invoicePaperExtras`) and `debitOf.creditDays` for it.
    **The Excel** (`exportData.ts` / `exportRules.ts`; see "The accountant's Excel" below): a DN is read with the month's
    documents (`docType IN ('INV','RE','BN','CN','DN')`) and is in the sales-tax report when it is a tax document; its figures are
    **positive** (it raises that month's output VAT, where a credit note's are negative) with the note "เพิ่มหนี้ของ {invoice}", a
    voided one 0 and marked ยกเลิก; the register lists it in the order INV · RE · CN · DN · BN, positive; the receivables sheet
    has a new column **เพิ่มหนี้** right after ลดหนี้ and owes **total − credited + debited − paid** at the month's end (debit notes
    issued before the next month, `ReceivableAsAt.debitedSatang`, the mirror of `creditedSatang`).
- **The accountant's Excel (step 9, no schema change)** — page
  [`app/accounting/export/`](./app/accounting/export/page.tsx) (tab "Excel
  นักบัญชี"), `POST /api/accounting/export` { month, password }; the rows are
  built by [`exportRules.ts`](./app/lib/accounting/exportRules.ts) (pure) from
  what [`exportData.ts`](./app/lib/accounting/exportData.ts) reads; the
  browser writes the .xlsx (`downloadExcel`, its `title` lines and
  `moneyColumns` formatted #,##0.00). **Nothing is stored** — computed on
  click, as the owner asked.
  - **One workbook per month, six sheets**: ภาษีขาย (the sales-tax report:
    every tax document dated in the month — INV / RE / CN / DN that are tax
    documents, plus a services invoice's receipt issued ELSEWHERE, one row per
    receipt; a voided one stays at 0 marked ยกเลิก so the numbers run complete;
    a credit note negative and a debit note positive ("เพิ่มหนี้ของ …"); headed
    with our name, tax ID, branch and the tax
    month in Thai), ทะเบียนเอกสาร (every document dated in the month, voided
    and external too; credit notes negative, debit notes positive), รับชำระ (a voided payment at 0 with what it was; a
    refund negative), หัก ณ ที่จ่าย (and whether each 50 ทวิ came in),
    ลูกหนี้คงค้าง and มัดจำคงเหลือ **as at the month's last day** (only what
    was dated before the next month — credit notes, debit notes, live payments,
    deductions; receivables' columns are ยอดตามใบแจ้งหนี้ · ลดหนี้ · เพิ่มหนี้ ·
    รับชำระแล้ว · คงค้าง, owed = total − credited + debited − paid).
  - **Money is NUMBERS in baht**, summed in satang first so a total row is
    exact; dates as printed (`formatDisplayDate`). Every string goes through
    the formula-injection guard, headings too.
  - **The whole month's tax data in one file**: the month is checked first
    (no password try spent on a slip), then the password again, and the
    download is a line in the audit log (`data.export`).
- **วันวางบิล (schema v56, the owner 2026-11-23)** — `acc_documents.billingDate`:
  the day an invoice's bill is to be handed to the customer. Set, moved or
  cleared on the invoice's page (`setInvoiceBillingDate`, `PATCH
  /api/accounting/documents/[id]/billing-date`; any invoice not cancelled,
  never before its own date, each change in the history, its `updatedAt` left
  alone), with "* ระบบจะแจ้งเตือนก่อนถึงวันวางบิล 7 วัน". Internal — never
  printed. The CRM feed's "วางบิล" (`billingDueAlerts` in crmStore.ts,
  `CrmAlerts.billingDue` + `billingDueTotal`, counted on the bell) shows it
  from `BILLING_REMINDER_LEAD_DAYS` (7) before the day until a billing note
  carrying the invoice is issued, it is paid in full or cancelled, or it is
  snoozed (`alertType` "billing_date"); its card opens the invoice and offers
  ออกใบวางบิล for that customer. Nothing is asked of the accounting tables
  while the module is off. NB: the CRM feed is not behind two-factor login,
  so an admin without it sees these invoices' numbers, customers and amounts
  there — the owner chose this (2026-11-23).
- **The invoice list says whether the bill is out** (the owner, 2026-11-23): an
  invoice still owed (รอเก็บเงิน, เกินกำหนด, ชำระบางส่วน) carries "ออกใบวางบิลแล้ว"
  or "ยังไม่ได้ออกใบวางบิล" under its status (`billingStateOf` in invoiceRules.ts,
  from `listAccDocuments`' `onBillingNote` — an ISSUED billing note carries it,
  the rule `billingNotesOf` reads), and two tabs narrow to them.
- **The invoice list says what each one is for** (the owner, 2026-11-26): the
  items' names on the line under the PO number (under the customer when there
  is no PO), at most two lines, all of them on hover. `listAccDocuments` gives
  every row `lineNames` (its lines' names, in their order, each once) from ONE
  read of `acc_document_lines` for the whole list, never one per document.
- **The old /billing is removed (schema v55).** Step 10 first stopped it
  issuing once this module was switched on; with the module live, the old one
  went entirely (its documents were test documents — the owner's word):
  - Deleted: its three pages, the nine `/api/billing` routes, and what only
    they used (`billingStore`, `billingPayments`, `billingNumber`,
    `receivables`, `paymentMethods`, `ReceivablesGuidePanel`,
    `RecordPaymentModal`). The saved quotations got their own list,
    `/quotation/saved` (§8).
  - The CRM alert "ลูกหนี้ค้างชำระ" (its unpaid invoices) is gone from the
    feed, the bell, the date search and the guide. Debts are on
    `/accounting/receivables`.
  - /settings "เครดิตเทอมเริ่มต้น" (`billing_credit_term_days`) went too: it
    only pre-filled the old builder. This module keeps its own default credit
    days (its settings page).
  - v55 drops `billing_payments` and `billing_documents`, then the alert
    snoozes and the settings row that belonged to them. `used_docnos` keeps
    the old numbers — it is shared with quotations and POs.
  - A bookmark lands on what replaced it (`next.config.ts` redirects, 307):
    `/billing/saved` → `/quotation/saved`, `/billing/receivables` →
    `/accounting/receivables`, anything else → `/accounting`.
  - [`__tests__/billingRemoved.test.ts`](./__tests__/billingRemoved.test.ts)
    pins that no page, route or library still links to it, fetches it or
    queries its tables.
- **A menu or list drawn inside a rounded `overflow-hidden` box is cut off** —
  the lists in this module sit in such a box (for the rounded corners). So the
  invoice list's ⋯ menu (`RowMenu`) is drawn on <body> like
  `SearchableDropdown`'s list: `fixed`, placed from the button's box (below
  it, or above when there is no room; kept on screen), following the page
  while it scrolls, marked `data-dropdown-panel`. Anything new that pops out of
  a list row must do the same.
- **Customer tax id — or the tick (v67, in 2 steps: the server, then the screens; the owner, 2026-12-15).** Every accounting document carries
  the CUSTOMER's tax id; our own is already required. Step 1 was the server and the rules; step 2 (the form: the tick box and
  the message under the tax-id field, and the warning on the five issued pages) is done — see the last bullet. Papers and
  Excel exports are unchanged.
  - **Issuing needs one of two things.** Issuing an invoice (`issueInvoice`, rule `issueProblems`) and making a typed billing
    note (`typedBillingProblems`) is refused without the customer's tax id, unless the document carries the tick `buyerNoTaxId`
    ("ลูกค้าไม่มีเลขผู้เสียภาษี"). The message is `BUYER_TAX_ID_NEEDED`; the rule is `missingBuyerTaxId`, both in
    [`invoiceRules.ts`](./app/lib/accounting/invoiceRules.ts), and it is the LAST problem in `issueProblems`.
  - **What is never refused.** A DRAFT invoice may still be saved without it (`invoiceProblems` never asks), so an outside
    invoice (`recordExternalInvoice`) is never refused, and a customer PO is always SAVED without it (it is never printed — but its
    deposit is refused, see the last bullet). A document made FROM an invoice is never
    refused: it COPIES the tick from the document it comes from. That covers the billing note from invoices (the latest
    invoice decides; the company record's tax id still wins), the credit note, the debit note, every receipt
    (`insertReceiptTx` — deposit and billing-note receipts too), and the invoice made from a billing note or from a customer PO
    (through the editor's seed).
  - **How the tick is stored.** `cleanInvoiceInput` keeps it true only for a real `true` with an empty tax id (a number
    wins over the tick). `columnsOf` writes it as given, so the clearing lives at the route boundary, not there.
  - **The update rule for a typed billing note.** A note needs the tax id or the tick ONLY while its customer part can still
    change: on create, always; on update, only when no invoice has been made from it. `updateTypedBillingNote` plans with
    `requireTaxId: false` (`typedBillingProblems(input, vatRate, { requireTaxId })`, default true) and, inside the transaction,
    after `madeInvoiceOf` and the locked-change 409, refuses with `BUYER_TAX_ID_NEEDED` when `!made && missingBuyerTaxId(after)`.
    Once an invoice is made only ผู้ขาย and หมายเหตุ can change and the rule is not asked, so an old note made without a tax
    id can still have those edited. The editor passes `{ requireTaxId: !locked }`, so the screen and the server agree.
  - **The audit log shows the tick.** ` · ลูกค้าไม่มีเลขผู้เสียภาษี` ends the `doc.issue` line of an invoice and of a typed
    billing note; a typed-note update says `ติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี"` or `เอาติ๊ก "ลูกค้าไม่มีเลขผู้เสียภาษี" ออก`.
  - **Old documents** issued without a tax id stay as they are and may still be printed.
  - **Step 2 — the screens (done).** In [`InvoiceEditor.tsx`](./app/accounting/invoices/InvoiceEditor.tsx), on an INVOICE draft and
    on a TYPED billing note and on a customer PO (not on an outside invoice — `asksTaxId = !external`), a checkbox "ลูกค้าไม่มีเลขผู้เสียภาษี"
    (`#inv-buyerNoTaxId`, with the grey hint "(บุคคลธรรมดา / บริษัทต่างประเทศ)") sits right under the tax id box. Ticking EMPTIES the
    box and switches it off (grey); unticking opens it again; picking a company clears the tick; it counts as a change (the draft
    snapshot holds it); inside the locked fieldset of a note an invoice was made from it is disabled with the rest. With neither a
    number nor the tick: an INVOICE draft shows a YELLOW line under the box at once (it still saves); pressing ออกเอกสาร with that
    as the first issue puts the cursor in `#inv-buyerTaxId` and turns the line RED (`taxIdRefused`, cleared by the next save or
    issue attempt) — the toast is unchanged; a TYPED note shows the red field problem `shown.fields.buyerTaxId` after an attempt,
    like `buyerName`. On the pages of issued documents (invoice, billing note, credit note, debit note, receipt)
    [`BuyerTaxIdNotice`](./app/accounting/BuyerTaxIdNotice.tsx), above the print button (the signature picker, 2026-12-16 — see "Our side's signature and date on a paper" below — now sits between the two), shows a small amber warning
    (`data-testid="no-buyer-tax-id-warning"`) when `missingBuyerTaxId` is true — also for a voided document, never for an outside
    invoice, never blocking the print — or one grey line (`buyer-no-tax-id-note`) when the tick is on. An older answer without
    the tick counts as no tick. The papers print nothing for either. The warning reads `NO_BUYER_TAX_ID_WARNING` (no claim about
    when the document was made — it is also true of one whose tick was taken off).
  - **The customer PO and its deposit (the owner, 2026-12-15).** A PO is never printed, so saving one is never blocked
    (`orderProblems` does not ask) — but a deposit's RECEIPT is a printed tax invoice that copies the PO's customer, and that was a
    gap: a deposit could be issued for a PO with neither. Now (1) the PO form shows the tick and a yellow line of its own
    (`ORDER_TAX_ID_LINE`: "บันทึก PO ได้ แต่รับมัดจำไม่ได้จนกว่าจะใส่เลข หรือติ๊ก …"; never red — a PO has no issue button), and the
    PO's UPDATE and INSERT already store `buyerNoTaxId` through `columnsOf`; (2) `recordDeposit`
    ([`deposits.ts`](./app/lib/accounting/deposits.ts)) refuses with HTTP 400 `DEPOSIT_TAX_ID_NEEDED` (in `invoiceRules.ts`, the one
    source of the words) when `missingBuyerTaxId(order)` AND the PO can still be edited (below), right after the "no outside receipt" check and before any read or write of
    the ledger — no transaction, number or audit row; refunding or voiding a deposit already taken is NOT blocked; (3) on
    [`sales-orders/[id]/page.tsx`](./app/accounting/sales-orders/[id]/page.tsx) an amber box (`deposit-no-tax-id-warning`) with the
    same words sits above the "รับเงินมัดจำ" button whenever a deposit could be taken (`canTakeDeposit`), the PO has neither and can still be edited (`canEditLines`); the
    button stays usable, so the server's 400 shows in the dialog like any other refusal. **Only while the PO can still be edited:** the deposit asks for the tax id or the tick only while no invoice (a draft
    too) delivers from the PO — the one predicate `orderCanBeEdited` in [`salesOrders.ts`](./app/lib/accounting/salesOrders.ts), the
    same one behind `updateSalesOrder`'s 409 (a plain read outside a transaction, `FOR UPDATE` inside one). Once an invoice delivers
    from it the PO cannot be put right there, and those invoices need the tax id themselves when issued, so the deposit is taken and
    the page shows no warning. The check sits with the other pre-checks, before the transaction, and only when the PO has neither
    (no extra read otherwise); a refusal is safe to retry, and the one race (a draft invoice deleted just after the read) lets
    through a single receipt the rule already allows.
    Tests: `accountingDeposits.test.ts` (refused with no delivery, taken with one — issued or draft), `accountingSalesOrders.test.ts`
    (`orderCanBeEdited`) and `accountingSalesOrders.test.tsx` (the PO form, the page warning).
- **Our side's signature and date on a paper (v68, in 2 steps: the server, then the paper and the picker; the owner, 2026-12-16:
  "ในเอกสารบัญชีทุกเอกสาร ทำให้เลือกใส่ลายเซ็นกับวันที่ได้ด้วย ลายเซ็นให้เลือกจากรายชื่อเซลล์").** On each of the five papers
  (ใบแจ้งหนี้/ใบกำกับภาษี, ใบวางบิล, ใบเสร็จ, ใบลดหนี้, ใบเพิ่มหนี้) OUR sign line may carry a salesperson's signature PICTURE and OUR
  "วันที่" line a DATE. The owner's four decisions: the picker sits on each document's own page right above the print button;
  only the picture prints, never a name; the date is a tick "ใส่วันที่" that starts at the document's own date and can be changed;
  a document starts with neither, and either can be changed any time (also after it is issued) and is saved with the document,
  so every reprint is the same. A customer PO is never printed as a paper and an invoice recorded from elsewhere has none here,
  so neither has it.
  - **Step 1 — the server.** Four columns on `acc_documents` (schema v68, "Database"): `signerId`, `signerName` (the name when picked,
    for the history and for the picker if the person is deleted later — never printed), `signatureUrl` (a SNAPSHOT of the
    picture's address, like a quotation's `approverSignatureUrl`, so changing or deleting the salesperson's picture later changes
    no document) and `signDate` (`YYYY-MM-DD`). `setDocumentSignature` in [`documents.ts`](./app/lib/accounting/documents.ts) takes the
    WHOLE wanted state `{ signerId, signDate }`; `PATCH /api/accounting/documents/[id]/signature` (body keys both required,
    null or "" = none) answers the document, unwrapped, like `…/billing-date`. Only a salesperson with a picture of OURS
    (`isOurSignatureUrl`) can be picked; picking the same person again takes their NEW picture (or name) if it changed; the
    document's OWN signer who can no longer be picked keeps the stored copy, so the day beside it can still be changed. Refused
    with 400 (a day that is not real, a salesperson not found, one with no picture), 404 (not a printed type) and 409 (an outside
    invoice, a cancelled document). Nothing is written, and no history line, when nothing would change; otherwise one UPDATE and one
    history line naming only what changed — `ลายเซ็น {old|—} → {new|—}` (`ลายเซ็น {name} (รูปใหม่)` for the same person with a new
    picture) and `วันที่ข้างลายเซ็น {old|—} → {new|—}`. `updatedAt` is left alone (it is not the document's content). The four
    fields are NEVER copied to a document made from another (a receipt, a credit note, an invoice from a billing note …): each
    signs for itself (static tests). Image safety: the pictures documents keep count as "in use" (`isCloudinaryImageInUse`,
    `getAllUsedImageUrls`), so cleaning up a salesperson's old picture cannot delete one a paper still prints, and the
    missing-image scan lists them (`listImageReferences`, kind `accountingDocument`, label "ลายเซ็นในเอกสารบัญชี").
  - **Step 2 — the paper.** The five papers' `doc` takes the two printable fields (`signatureUrl?`, `signDate?`, both optional,
    so an older answer is a plain paper) and each exports the words of OUR role as a constant that the picker reads too:
    `INVOICE_OUR_SIGN_ROLE` "ผู้อนุมัติ", `BILLING_OUR_SIGN_ROLE` "ผู้วางบิล", `RECEIPT_OUR_SIGN_ROLE` "ผู้รับเงิน",
    `CREDIT_NOTE_OUR_SIGN_ROLE` "ผู้อนุมัติ/ผู้รับสินค้าคืน", `DEBIT_NOTE_OUR_SIGN_ROLE` "ผู้อนุมัติ". Each paper's `signatures[1]` is
    `{ party, role, ...ourSignatureOf(doc) }` and the customer's block is unchanged. [`paperSignature.ts`](./app/accounting/paperSignature.ts)
    holds the pure rules the papers and the pages share and the picker's test guards: `ourSignatureOf` (the picture only when the
    address passes `isSignatureUrl`, the date only when `isValidDateString`, written dd/mm/yyyy; a key is left out when there is
    nothing) and `signatureFieldsOf` (the four fields out of the server's answer, `null` for what is not text). How the sheet
    draws them is the previous section ("The two-block foot draws OUR picture and date"). `CommissionPayoutPaper` is not one of
    the five and is untouched.
  - **Step 2 — the picker** ([`PaperSignaturePicker.tsx`](./app/accounting/PaperSignaturePicker.tsx)). Props: `documentId`, `role`,
    `issueDate`, the saved `signerId` / `signerName` / `signDate`, and `onSaved(fields)`. It fetches `/api/salespeople` once
    (`no-store`; an error answer, the network or something that is not a list shows one small grey line, never "nobody has a
    picture") and keeps the state on its root (`data-testid="paper-signature-picker"`, `data-list` = `loading | ready | failed`).
    Controls, in a `<fieldset disabled>` while a save is on its way: a `SearchableDropdown` (`#paper-signer`, labelled
    "ลายเซ็นช่อง “{role}”") listing "ไม่ใส่ลายเซ็น (เซ็นมือ)" first and then ONLY the people with a picture of ours (`signatureOf`),
    ก to ฮ, with a search box only above 6 rows; the saved signer who can no longer be listed stays as one row, second, by the
    name saved, with the note "ลายเซ็นที่บันทึกไว้ — ไม่อยู่ในรายชื่อแล้ว" (said ONLY once the list has been read — `data-list="ready"`;
    while it is loading, or when it failed to load, nothing is known about the person and the row has no note); a tick "ใส่วันที่" (`#paper-sign-date-on`) that saves the
    document's own date (today in Bangkok when that is not a real day) and, ticked, the shared `DatePicker` (`#paper-sign-date`).
    Every change is saved at ONCE (the date: see the last paragraph of this bullet) with the whole state (`PATCH …/signature`) — the same listed person again is sent (the server
    takes a new picture if there is one); "none" when none is chosen, the stored row again, and the same day again send nothing
    — and what the server answered goes to `onSaved`. A refusal shows the server's words in a red `role="alert"` (401: the
    session-expired message), the props stay as they were, so the old state stays on screen. A grey line says what prints where
    and that no name is printed; when nobody has a picture a grey hint links to `/customers?tab=salespeople`.
    **The date is saved when its calendar CLOSES, never on a keystroke.** The shared `DatePicker` (react-datepicker, `yyyy-MM-dd`)
    calls `onChange` on every typed prefix that parses — typing 2026-12-15 passes through 2026-12-01 — so saving there would write
    a history line per keystroke and the fieldset would switch the input off under the typist's hands. So `onChange` only keeps a
    DRAFT (a ref read by the close, and a state that draws the field), and `DatePicker` takes ONE optional prop for it,
    `onCalendarClose`, passed straight to react-datepicker (nothing else in [`DatePicker.tsx`](./app/components/DatePicker.tsx)
    changed; every other user is unaffected). The close saves the draft once, only when it is a real day other than the saved one:
    a click on a day closes the calendar (one save); typing saves when the field is left (Tab, Enter, a click outside). A draft
    belongs to the saved day and the document it was typed against (`documentId|day`), so a saved day that changed (after a
    save, or another document) leaves it behind; after the save — whatever the answer — it is let go, so a refusal puts the
    field back on the saved day. An unparseable or cleared text is no draft. Tests: `DatePicker.test.tsx` (the prop is passed
    through) and the date describe of `accountingPaperSignaturePicker.test.tsx` (typing character by character makes no request
    until the field is left, then exactly one).
  - **Step 2 — the five pages** (`invoices`, `billing-notes`, `receipts`, `credit-notes`, `debit-notes` `/[id]/page.tsx`). Each
    shows the picker right above the print button, under `BuyerTaxIdNotice` (so the notice's next element is the picker, no longer
    the button), in the same panel — not on a cancelled document; on the invoice page also not on an outside invoice (it has no
    print button) and not on a draft (it is in the editor). `onSaved` merges the four fields into the document the page holds (a billing
    note's into `note`) — the paper on screen shows the picture and the date at once, with no spinner and no fetch of the document
    again; the invoice page and the receipt page also read the history again (the save added a line to it; the credit and debit
    note pages have no history list). Tests: `accountingPaperSignaturePicker.test.tsx` (the picker and the two helpers),
    `__tests__/helpers/ourSignatureOnPaper.tsx` (the same eight checks for each of the five papers) and
    `__tests__/helpers/signatureOnPage.tsx` (the same page checks for each of the five pages), plus the sheet cases at the end of
    `accountingSheetPaper.test.tsx`.

### 8h. Commission — ฟอร์ด and พี่ต่อ (ค่าคอมมิชชั่น, the owner 2026-11-25)
Part of the accounting module (same gate: admin + two-factor, no-store). The
owner's rules: the company always keeps 50% of a deal's profit; the other 50%
goes to ฟอร์ด and พี่ต่อ by the kind of deal **chosen by hand on each PO**
(ลูกค้าฟอร์ด / ลูกค้าพี่ต่อ — not the PO's salesperson, not the company's
เซลล์ผู้ดูแล). Everything runs by the PO's date; a commission may be PAID only
once the customer has paid the whole PO.

- **The calculator** ([`commission.ts`](./app/lib/accounting/commission.ts),
  pure — server and browser alike): money in satang, rates in basis points
  (2700 = 27%). `monthCommission(pos, rules)` puts one month's POs in PO-date
  order (then the one recorded first, then id) and runs ONE ladder over the
  ลูกค้าฟอร์ด POs — **unpaid ones too**: a customer paying decides when a
  commission may be paid, never how much. Each takes the slice of the running
  profit it spans, every slice at its own step's rates (`ladderSlices` —
  "100,000 แรก × 27% + 200,000 ถัดมา × 32%"). ลูกค้าพี่ต่อ POs are flat
  (`torFlat`) and do not move the ladder; a PO not chosen yet, a loss, or a
  profit not known yet takes nothing. Each share is its percentage rounded
  half up (`mulDivRound`) and the company keeps the rest, so the three add up
  to the profit exactly (`splitAmount`).
- `DEFAULT_COMMISSION_RULES` is the owner's table (27/23 up to 100,000, 32/18
  up to 300,000, 34/16 up to 500,000, 37/13 beyond; ลูกค้าพี่ต่อ 15/35).
  `rateSetForMonth` picks a month's set — **a set starts on the 1st of a
  month** (the owner's rule), so a month is one set; `rateRulesProblems` says
  in Thai what stops a table being saved. `accountingCommission.test.ts` runs
  the owner's own example table (profit 50,000 … 600,000) row by row.
- **Whose commission a PO is (schema v58)** — `acc_documents.commissionOf`
  ('ford' | 'tor', NULL until chosen), a "ค่าคอมของ" row on the PO's page with a
  window to choose (SearchableDropdown); `PUT
  /api/accounting/sales-orders/[id]/commission` → `setSalesOrderCommission`
  ([`commissionOwner.ts`](./app/lib/accounting/commissionOwner.ts)): the PO
  locked, a history line (`commission.owner`), its `updatedAt` left alone; a
  cancelled PO may still be chosen (what it delivered still counts).
- **The commission emails go to the owner's fixed inbox only**
  ([`commissionEmails.ts`](./app/lib/accounting/commissionEmails.ts) —
  `COMMISSION_EMAIL` = `PASSWORD_OTP_EMAIL`, the owner's choice): never the
  contact email, which an admin session can change. A PO **switched** from one
  person to the other is emailed (PO, customer, PO date, from → to, who, when —
  no money); the first choice is not. The email goes after the change is
  saved; a failed one never undoes it (`emailSent: false`, the page says so).
  The look is the shared designed email (§9).
- **The rate table (schema v59)** — `acc_commission_rates` (`effectiveMonth`
  "YYYY-MM" or "0000-00" = from the beginning, `rulesJson`, `removed`),
  **append-only**: every save and every removal is a row; the newest row of a
  month is that month's set, so the history is the table itself
  ([`commissionRates.ts`](./app/lib/accounting/commissionRates.ts) `loadRates`;
  nothing stored = the owner's table). Changes are pure in
  [`commissionRateChange.ts`](./app/lib/accounting/commissionRateChange.ts): a
  save of one month's set or the removal of a later one (the first never);
  the same figures as already apply to that month are refused ("ไม่มีอะไรเปลี่ยน");
  steps end on whole baht; `rateChangeTable` draws before → after for the
  emails. Page `/accounting/commission` (tab "ค่าคอมมิชชั่น"), sub-tab "ตารางอัตรา"
  ([`RatesView.tsx`](./app/accounting/commission/RatesView.tsx)): the sets as
  the owner's table writes them, an editor (the company's share follows; a new
  set picks its starting month), the code window, the history.
- **A change is saved ONLY with a 6-digit code emailed to the owner** (the
  owner's rule — no password): `POST /api/accounting/commission/rates/otp
  { change }` validates it, takes an issue (`claimOtpIssue`, one a minute), stores `{ otp, expiresAt +15 min, pending, userId }` in ONE settings
  row and emails the code with the before → after table (a failed email
  withdraws the code, 502). `PUT /api/accounting/commission/rates { otp }`
  saves the change STORED with the code — never anything the request carries:
  the guess is taken before it is compared (five, the fifth wipes it), the
  change is checked again against the tables as they are now (409 when
  overtaken), and the code is spent IN the transaction that inserts the row
  (`UPDATE settings … WHERE value = <the row read>` — two tabs with one code
  save once; the company-profile route only blanks its row). Then the latest
  tables are emailed — who, when, what changed, every set in force — and
  `summaryEmailSent: false` when that email did not go (the save stands).
- **The month (no schema change)** — `GET /api/accounting/commission?month=`
  → `commissionMonth` ([`commissionData.ts`](./app/lib/accounting/commissionData.ts)):
  the customer POs dated in the month (one cancelled before anything went is
  left out; one cancelled after a delivery counts for what it delivered).
  A PO's profit = its sales by `sr.dealId` (every delivery, a credit note's
  negative) less `sr.costAmount` minus its "ค่าคอมมิชชั่น" cost rows; a sale with
  something to charge and no cost typed is not known yet and is left out
  (`costMissing`). DECIMALs are read as text (`signedDecimalToSatang`, a
  minus sign kept). The month's set (`rateSetForMonth`) and `monthCommission`
  give each its place and shares; its status, in this order: ยังไม่เลือก
  (`unassigned`) → ยังส่งของไม่ครบ → ยังไม่กรอกต้นทุน → รอลูกค้าจ่าย (every
  issued invoice owes 0 by `owedSatang`) → จ่ายได้. **A PO that would be จ่ายได้
  shows "รอต้นทุน PO อื่นในเดือนนี้" (`month-cost-missing`) while any PO of the
  month lacks its cost** (the owner, 2026-12-17: "ต้องบันทึกต้นทุนให้ครบก่อนจ่าย
  ค่าคอม" — the ladder counts the month's running profit, so one unknown cost can
  change the others' amounts). `lacksCost` counts EVERY PO of the month — chosen
  or not, delivered in full or only in part, paid out or not: a delivered sale
  with something to charge and no cost (`costMissing`), or a PO delivered in
  full with no sale at all — as `totals.costMissing`. A held-back PO's amounts go
  to waiting, `recordPayout` refuses it the same way (409), and a paid-out mark
  is NOT flagged by it (`paidButNot` keeps to the PO's OWN status, so an earlier
  payout is not marked because another PO lacks its cost now). A credit note's
  negative sale lowers the profit by its full amount — unless its "กำไรลดไปเท่าไหร่"
  was typed (below). Totals per person
  split into payable now and waiting; invoices of the month not from a PO are
  counted and said (no commission).
- **The month's screen** — sub-tab "สรุปรายเดือน", the page's first
  ([`MonthView.tsx`](./app/accounting/commission/MonthView.tsx)): a month
  picker (by PO date), cards per person, a banner (`banner-cost-missing`) while
  any PO of the month lacks its cost (`totals.costMissing`; no pay button on any
  PO of the month until it is 0), the rows in the ladder's order with a
  link to each PO, a chooser in the row of a PO nobody chose yet, and each
  PO's costs on a click — `GET /api/accounting/commission/orders/[id]/costs`
  (`commissionCosts`), loaded the first time only: by delivery, each product's
  cost on its lines and the other costs by kind (`COST_TYPE_LABELS`, now in
  [`lib/costTypes.ts`](./app/lib/costTypes.ts), shared with the dashboard; the
  old `product_cost` rows left out as the dashboard leaves them), the
  "ค่าคอมมิชชั่น" rows shown but not deducted, a delivery with no cost flagged,
  then ยอดขาย − ต้นทุน = กำไร as the commission counts it, and "แก้ต้นทุน" on
  each delivery (not a credit note — that one gets "แก้กำไรที่ลด" instead, below) —
  edited right there, see below.
- **Costs edited on the commission screen (the owner, 2026-11-26; no schema
  change)** — the delivery's editor
  ([`CostEditor.tsx`](./app/accounting/commission/CostEditor.tsx)): each product
  line's cost (the whole line's, as the dashboard stores it), the other costs
  added / changed / removed (SearchableDropdown for the kind; ต้นทุนสินค้า is
  not one — it lives on the lines), a live "ต้นทุนครั้งนี้ · กำไรครั้งนี้", a
  warning when the PO's commission is already paid (what was paid stays; the
  change shows as ส่วนต่างหลังจ่าย), then ONE save of only what changed.
  The rules are pure and shared
  ([`costEditRules.ts`](./app/lib/accounting/costEditRules.ts) — what an edit is,
  what is wrong in Thai, the history line). `PUT
  /api/accounting/commission/orders/[id]/costs { saleId, expectedCostSatang,
  lines, add, update, remove }` → `editDeliveryCosts`
  ([`commissionCostEdit.ts`](./app/lib/accounting/commissionCostEdit.ts)): the
  sale LOCKED (locking read), one of THIS PO's deliveries, not a credit note,
  its stored cost (`storedCostSatang`, ค่าคอม rows included) still what the
  editor opened with (else 409 — never overwrite an edit made meanwhile on the
  dashboard); written through the dashboard's own store,
  `applySaleCostEditTx` ([`salesDashboardStore.ts`](./app/lib/salesDashboardStore.ts)
  — absolute line costs, rows by id, only the sale's own, never a legacy
  `product_cost` row, text cleaned by `cleanCostInput`, EVERY read a locking
  read and `costAmount` re-summed from the rows after the writes: a plain
  SELECT in a TiDB transaction reads its start snapshot and would drop a cost
  saved while this waited); a `commission.cost` line in the PO's history (each
  change before → after, the delivery's cost before → after). Answers the PO's
  costs; the month is read again, the screen keeping what it shows until then
  (no jump to the top). The same figures sent back are "ไม่มีอะไรเปลี่ยน".
- **A credit note's "กำไรลดไปเท่าไหร่" (schema v70; the owner, 2026-12-18; the credit note's own document is NOT changed).** A credit
  note's sale is ONE `sales_records` row with a NEGATIVE `totalAmount` (ex VAT, `creditSaleLines`, §8g) in the PO's deal, its
  `costAmount` normally 0, so it took its FULL amount off the PO's profit (`total − cost`) — even when the goods came back and
  can be sold again. The new column `sales_records.creditProfitLoss DECIMAL(12,2) NULL` (the type of `totalAmount`) says how much
  profit the credit really took: **0 up to the credit's amount, ex VAT** (the unit of every profit on this screen); **NULL (never
  typed) = the full credit amount**, exactly as before — it never holds a payout back and is never "waiting for cost" (a credit
  never waits). The field lives on the **commission screen** only: a line under the credit's title ("กำไรลดลง 300.00", or, while
  blank, "กำไรลดลงเต็มจำนวน 1,000.00 (ยังไม่ได้กรอก)" in a muted colour — not an alarm) and the button "แก้กำไรที่ลด" where an
  ordinary delivery has "แก้ต้นทุน" (which a credit still never gets: `editDeliveryCosts` still refuses it), sharing the one
  `editingSale` state — one editor at a time. [`CreditLossEditor.tsx`](./app/accounting/commission/CreditLossEditor.tsx), modelled
  on `CostEditor`: one number box "กำไรลดไปเท่าไหร่ (บาท ไม่รวม VAT)" starting at the stored value (empty = blank; a stored 0.00 shows
  "0.00"), the credit's amount in its hint, the problems of `creditLossProblems` under it as it is typed (บันทึก off while there is
  one), an empty box saved = null, "ใช้เต็มจำนวน" (only when a figure is stored; sends null), the same `paid` note as the cost editor.
  /dashboard is NOT part of this and keeps today's figures. **The rule is pure** in
  [`creditLossRules.ts`](./app/lib/accounting/creditLossRules.ts): `creditCostSatang(total, storedCost, loss)` — a credit
  (`total < 0`) with a loss typed counts cost = `total + loss`, so its profit `total − cost` is exactly `−loss`, and its stored
  cost and cost rows (ค่าคอม rows too) are NOT counted; anything else counts its stored cost (a loss on a sale that is not a credit is
  ignored); `lossSatangOfColumn` (NULL = null, 0.00 = 0), `cleanCreditLossEdit` (never throws; both figures must be present — null is
  a figure — and whole satang), `creditLossProblems` (not negative; not above the credit's amount), `creditLossDetail` (the history
  line). [`commissionData.ts`](./app/lib/accounting/commissionData.ts) selects `sr.creditProfitLoss` in ALL THREE sales reads (the
  month, `commissionCosts`, `commissionCostsFor`) and counts a credit's cost with `creditCostSatang` in BOTH places that work a profit
  out — the month's loop (the ladder, the payouts) and `poCostsOf` (the breakdown) — so they keep agreeing;
  `DeliveryCosts.creditLossSatang` is the stored value (null when blank or not a credit) and a credit delivery's `costSatang` /
  `profitSatang` are the counted ones, its items and cost rows still listed as stored. The workbook, the payout paper and
  `recordPayout` read those same figures and needed no change (the credit's loss itself is not printed on them — only its effect on
  the PO's profit line). `PUT /api/accounting/commission/orders/[id]/credit-loss { saleId, expectedLossSatang, lossSatang }` →
  `editCreditLoss` ([`commissionCreditLoss.ts`](./app/lib/accounting/commissionCreditLoss.ts)): the body cleaned (400
  "ข้อมูลกำไรที่ลดไม่ถูกต้อง") → the PO a customer PO (404) → in ONE transaction the sale LOCKED (a locking read) → one of THIS PO's (404) → a credit
  note (409) → its stored loss still what the editor opened with (409 — never overwrite an edit made meanwhile) → in range (400, the
  first problem) → not the same as stored (400 "ไม่มีอะไรเปลี่ยน") → `UPDATE sales_records SET creditProfitLoss` (NULL = back to the
  full amount) and ONE `commission.creditLoss` line in the PO's history ("ใบลดหนี้ CN-001: กำไรที่ลด เต็มจำนวน 1,000.00 → 300.00");
  it answers the PO's costs, and the screen reads the month again. A PO already marked paid may still be edited: nothing here reads the
  payouts, so what was paid stays locked and the change shows as ส่วนต่างหลังจ่าย. **A preview deploy never bootstraps**, so on a
  preview the commission month and a PO's costs (which now SELECT the column) fail against the live database until production's first
  cold start after the merge runs v70. Tests: `lib/accountingCreditLossRules.test.ts` (the rules), `lib/accountingCommissionCreditLoss.test.ts`
  (every refusal, the save, the clear, the audit line, a paid PO), `api/accountingCommissionCreditLoss.test.ts` (the route and its gate),
  `pages/accountingCommissionCreditLoss.test.tsx` (both lines, the buttons, the editor), the credit-loss group of
  `lib/accountingCommissionData.test.ts` (the month and the breakdown agree, a paid PO's difference, the workbook) and the v70 cases of
  `lib/db.test.ts`.
- **Paid-out marks (schema v60)** — `acc_commission_payouts`, one row per
  mark with the amounts **LOCKED** as they were when it was paid (kind, PO
  month, profit counted, ladder range, the three shares, rate set id, paid
  date, who); undone with a reason (`voidedAt` / `voidedBy` / `voidReason`),
  never deleted. `POST /api/accounting/commission/payouts { salesOrderId,
  paidDate }` → `recordPayout`
  ([`commissionPayouts.ts`](./app/lib/accounting/commissionPayouts.ts)): the
  date a real day and not in the future; worked out by `commissionMonth`
  exactly as the screen shows it; only a PO that is `payable`, only once
  (409 in Thai with the reason otherwise). Then under the PO's lock (the PO
  only, never an invoice — the module's order is invoice → PO) it checks the
  choice has not just been switched and re-reads the PO's live marks with a
  LOCKING read (a plain one in a TiDB transaction reads its start snapshot),
  inserts the mark and a history line (`commission.payout`). `POST
  …/payouts/[id]/void { reason }` → `voidPayout`: the PO then the mark
  locked, a reason required, `commission.payout.void`. In the month a marked
  PO is `paid` (`payout` — what was locked); a change since (a cost fixed, a
  credit note) shows as `differenceFordSatang` / `differenceTorSatang`
  (as it stands now − locked) and never rewrites what was paid, and
  `paidButNot` says when it could no longer be paid as it stands now. Per
  person: total = paid (locked) + difference + payable + waiting. A PO
  cancelled with nothing delivered is left out of its month — unless it has a
  live mark (its deliveries taken back after it was paid): it stays, at 0 on
  the ladder, `paidButNot` "not-delivered", so the mark shows and can be
  undone. While a PO
  has a live mark its choice cannot be switched (409 — undo the mark first);
  a PO with any mark, live or undone, cannot be deleted (`impactOf` — cancel
  it instead). The screen: a "จ่ายค่าคอมแล้ว" button on a payable row (a window
  with the three amounts and the paid date, today by default), "จ่ายแล้ว
  <date>" plus "ส่วนต่างหลังจ่าย" on a paid row, "ยกเลิกการบันทึกจ่าย" with a
  reason, and the cards add จ่ายแล้ว and ส่วนต่างหลังจ่าย.
- **The Excel and the PDF (no schema change).** The shapes live in
  [`commissionTypes.ts`](./app/lib/accounting/commissionTypes.ts) (pure — the
  browser draws them; `commissionData.ts` re-exports them) with
  `COMMISSION_STATUS_LABELS`, the one set of status words. **Excel** — the
  month screen's "ดาวน์โหลด Excel" reads `GET /api/accounting/commission?month=
  &withCosts=1` (`costs` by PO id from `commissionCostsFor`: every PO's sales,
  lines and cost rows in three reads, the way `commissionCosts` reads one) and
  [`commissionExport.ts`](./app/lib/accounting/commissionExport.ts) builds three
  sheets for `downloadExcel`: สรุปรายเดือน (every PO, what was paid and the
  difference, a รวม row, the totals per person above), ขั้นบันได (slice by
  slice at each step's rates; ลูกค้าพี่ต่อ flat), รายละเอียดต้นทุน (line by line).
  **PDF** — sub-tab "สรุปการจ่าย"
  ([`PayoutsView.tsx`](./app/accounting/commission/PayoutsView.tsx)): a range of
  PAID dates (this month first; เดือนนี้ / เดือนที่แล้ว), what was paid in it,
  and "ส่งออก PDF" with a "แสดงรายละเอียดต้นทุน" switch, off by default (the paper
  may be handed to the two). `GET /api/accounting/commission/payouts?from&to
  [&withCosts=1]` → `payoutReport`
  ([`commissionReport.ts`](./app/lib/accounting/commissionReport.ts)): the live
  marks paid in the range with their PO (the LOCKED amounts), `changedSince`
  per mark (against its PO's month as it stands now, by the PO's date now), the
  rate sets used (`rateSetId` null = the owner's table; a saved set by its id —
  append-only, so still there), the seller, who exported it and when; at most
  a year and 2,000 marks. The paper
  ([`CommissionPayoutPaper.tsx`](./app/accounting/commission/CommissionPayoutPaper.tsx),
  the logic pure in
  [`commissionPayoutPaper.ts`](./app/lib/accounting/commissionPayoutPaper.ts)) is
  made in the browser the quotation's way (html2canvas-pro + jsPDF, nothing
  stored): every part drawn once off-screen in `<body>` and measured after the
  fonts and the logo are ready, `paginatePaper` places them (a part never
  splits; a PO's row goes over with its cost detail only when the two fit the
  next page together — a page is never overfilled, as `overflow: hidden` would
  cut rows off the PDF; the totals + rates + notes + signatures stay together
  on the last page; heights are measured, so a gap under a measured block is
  padding, never margin; `accountingCommissionProperties.test.ts` checks the
  breaks and the calculator against a separate reference on random months),
  then each A4 page is painted —
  the company (the built-in PROFINLAB logo, `BUILTIN_LOGO_URL`, ABOVE its name since the
  owner's word of 2026-12-18, as on the quotation: a plain `<img>` with a FIXED height of
  48 px, at most 200 px wide, so `[data-paper-first-header]` measures the same before the
  picture has loaded; the `whenDrawn` wait — fonts, then each `<img>`'s `decode()`, at most
  5 s — is the one it always had, so the logo is in the PDF) and the range, three cards (ฟอร์ดได้รับ / พี่ต่อได้รับ from which
  deals, รวมจ่าย), the table (navy head on every page, zebra rows, the ladder
  range under the customer), รวม, อัตราที่ใช้คิด, the notes, three signatures,
  and "หน้า x/y · ส่งออกโดย … · when" on every page. File
  `commission-payout_<from>_<to>.pdf`.

### 8i. ใบสั่งซื้อ — the purchase order (`/purchase-order` and `/purchase-order/saved`, steps D.1–D.2 and P.1–P.5, 2026-12-17)
Admin-only builder ([`page.tsx`](./app/purchase-order/page.tsx)), the same shape as /quotation (§8): the form on
the left, the live A4 paper on the right. **A PO is never edited in place once saved** — `?id=` is always
view-only; an issued one changes only by ยกเลิกใบนี้ (cancel: it stops counting, the row stays) or ออกใบใหม่แทนใบนี้
(supersede: a brand-new PO and number, linked back — it STARTS FROM the old one's data, so it keeps its approver
and e-mail like every other field). A `page.tsx` exports only its page, so the pieces sit beside it:
[`poTypes.ts`](./app/purchase-order/poTypes.ts) (`PoItem`, `PoState`),
[`poPaper.ts`](./app/purchase-order/poPaper.ts) (what the paper prints),
[`PurchaseOrderPaper.tsx`](./app/purchase-order/PurchaseOrderPaper.tsx) (the paper) and
[`poApprover.ts`](./app/purchase-order/poApprover.ts) (the approver picker's rules), [`poChecks.ts`](./app/purchase-order/poChecks.ts) (what is missing) and
[`PoRequiredDialog.tsx`](./app/purchase-order/PoRequiredDialog.tsx) (the pop-up of the two blockers — since step S.1 a thin wrapper that gives the PO's sentence,
"ก่อนบันทึก พิมพ์ หรือดาวน์โหลดใบสั่งซื้อ ต้องมี", to the shared [`components/RequiredDialog.tsx`](./app/components/RequiredDialog.tsx): generic over the problem, `intro` is the one
prop that differs, and the service job sheet uses it too, §13) and
[`poSupplierSync.ts`](./app/purchase-order/poSupplierSync.ts) (what a save does to the supplier list, P.3) and
[`poSavedFilter.ts`](./app/purchase-order/poSavedFilter.ts) (the saved list's rules, P.4) and
[`poProducts.ts`](./app/purchase-order/poProducts.ts) (the catalog picker's rules, P.5) and
[`poDraft.ts`](./app/purchase-order/poDraft.ts) (the draft's key, fingerprints and the leave guard's data, P.5).
- **The paper (the owner's FlowAccount sample).** `PurchaseOrderPaper` on the shared `SheetPaper` (§8g): the
  sample's pink `PURCHASE_ORDER_PINK` (#E72168), the new PROFINLAB logo ABOVE our name (`logoAbove` =
  `BUILTIN_LOGO_URL`), no triangle, ONE paper (no copy word), nothing in English, the second party labelled
  ผู้จำหน่าย (`buyerLabel`), the accounting papers' eight columns and totals (with หักภาษี ณ ที่จ่าย 0 and ยอดจ่าย)
  and a foot of TWO blocks — ผู้ขาย (the supplier signs by hand) and ผู้อนุมัติ (ours, with the approver's picture
  over the line, only with an approver NAME). *What* is printed is `poPaperParts` (pure,
  `lib/poPaper.test.ts`): our tax id is the fixed `COMPANY.taxId`, **never the PO's own `companyTaxId`**. The form
  therefore has NO box for it: in the "ข้อมูลเอกสาร" section a read-only line "เลขผู้เสียภาษี (บริษัทเรา)"
  (`data-testid="po-company-tax-id"`, `formatTaxId(COMPANY.taxId)`, grouped 0-1255-69024-42-4, with the hint "เลขนี้ใช้กับ
  ใบสั่งซื้อทุกใบ") stands in its place, as on the quotation (§8). The `companyTaxId` key stays in `PoState` and in
  `emptyState()` ("" for a new PO; an old PO has its own value): it is still stored and POSTed exactly as before, the
  paper just never reads it. The supplier contact's name prints with
  คุณ (`withKhun`, display only). **หมายเหตุ also prints the terms** (the owner, 2026-12-17; the first paper left them out): the
  note string is `เงื่อนไขการชำระเงิน: <paymentTerms>`, `เงื่อนไขการส่งมอบ: <deliveryTerms>`, then the PO's own note as typed — each
  line only when filled (terms trimmed, a blank or whitespace-only one is left out; a missing key or a non-text value reads as blank),
  joined with a line break, so the block is there when ANY of the three is filled and gone when all three are blank. The page hands the paper `po`, `profile` and
  `cancelled` (a cancelled PO carries the ยกเลิก stamp, `po-void-mark`; a superseded one has none — the page has
  its banner). The old hand-made `#po-sheet` with its html2canvas clones, measuring and page numbers is gone;
  `SheetPaper` measures and deals the sheets itself.
- **Our address and phone**: `GET /api/settings/company-profile` once logged in (`addressDisplay`, `phone`), with
  the job-sheet page's fixed fallback until it arrives or when it fails — the paper prints an address either way.
- **On paper — ONE save-first gate for both buttons** (`saveBeforePaper`; since P.2 each press of บันทึก, พิมพ์ and ดาวน์โหลด PDF is first
  checked by `requestAction`, below): a PO not saved yet, or being
  superseded, is saved first (a PO already saved is not saved again); a save that does not land — an error, a
  409 (the save's answers, below), no connection, no item — stops there with its toast, and nothing is made or printed.
  - **⬇️ ดาวน์โหลด PDF**: the gate, two animation frames, `paperRef.prepareForPrint()` (the font in, the sheets
    dealt), `paperToPdf` of `[data-testid="po-paper"]` (the quotation's exporter), `PO-<number>.pdf` (the number
    made safe for a file system: `[^\w.-]` → `_`). A failure shows "สร้าง PDF ไม่สำเร็จ กรุณาลองใหม่".
  - **🖨️ พิมพ์** (white, orange border): the same gate and two frames, then the title `PO-<number>`
    (`usePrintFileTitle`, so "Save as PDF" suggests the PDF's name; Ctrl+P is covered by the hook's own
    `beforeprint`), `prepareForPrint`, `window.print()`. The paper is the print root, so only it prints. Ctrl+P
    prints the paper straight off the screen.
  - Both buttons are shut while either one (or a save) runs.
- **What the save answers (`POST /api/purchase-orders` and `…/[id]/supersede`, step 4).** Every 409 carries a `code`, built by ONE function for both
  routes ([`poConflict.ts`](./app/api/purchase-orders/poConflict.ts)): `docno-taken` (the number is another PO's), `po-exists` (this id is saved already as
  something else, or was cancelled or replaced since — `PurchaseOrderExistsError`, reason `different` / `cancelled` / `superseded`) and `po-finalized` (the PO
  being replaced is cancelled, or replaced by ANOTHER one). **Only `docno-taken` moves the page to the next free number** (`handleDocNoConflict`; the toast says
  so and nothing is saved again by itself); any other 409 shows the server's own message and the page stays as it is — the number, the form and the draft. A
  grand total that is not a finite number is a 400 ("ยอดรวมสุทธิไม่ถูกต้อง …": `1e200 × 1e200` overflows and `1e999 × 0` is NaN, and neither is `< 0`); a negative one
  keeps its own 400.
  - **A saved PO row is never overwritten** ([`poStore.ts`](./app/lib/poStore.ts)): `insertPurchaseOrderOnce` is a plain `INSERT` (no `ON DUPLICATE KEY UPDATE`). On a
    duplicate id it reads the row `FOR UPDATE`: cancelled or superseded → refused; the same number and the same content (`samePurchaseOrderContent`: deep equality after a
    JSON round trip, key order ignored, array order kept) → success with nothing written, `createdAt` stays the first one; anything else → `different`. So
    `withTransaction`'s replay after a lost COMMIT, and a second press of save after a lost answer, are harmless. `supersedePurchaseOrder` is safe to replay the same
    way (the old row already naming THIS replacement → the new row is checked and nothing is written, no second stamp) and refuses a PO as its own replacement.
- **อีเมลผู้ติดต่อ** (`supplierEmail`, optional): a text box in the supplier's section. Written only when filled,
  and **REMOVED when emptied** (or blank) — never `""` left behind, so a PO looks as it did before the box. The
  paper prints it as the อีเมล row under the details box, only when filled. **Picking a supplier fills it from the supplier's own e-mail (step P.3 —
  a supplier keeps one since schema v69, §8e), over whatever was typed; a supplier with none REMOVES the key** (`withSupplier` in `page.tsx`: every
  supplier box is replaced by the supplier's, the e-mail included, exactly as `setSupplierEmail("")` removes it).
- **The supplier's half of a save (step P.3, 2026-12-17; the owner: "ถ้าเป็นข้อมูลใหม่ให้เซฟข้อมูลใหม่ของรายชื่อผู้ขายไปด้วย — เพิ่มผู้ขายได้ในหน้านี้ไม่ต้องไป
  เพิ่มที่หน้ารายชื่อผู้ขาย").** Saving a PO also saves its supplier. The PO stays a SNAPSHOT (a supplier edited later never rewrites an issued PO); this is
  the other direction, the PO's boxes teaching the list. [`poSupplierSync.ts`](./app/purchase-order/poSupplierSync.ts) `supplierPlan(po, suppliers)` (pure,
  never throws on odd JSON) answers one of three:
  - `{ kind: "none" }` — the supplier's name is blank (a blocker anyway).
  - `{ kind: "create", data }` — no supplier has that name; `data` = `companyName, contactName, phone, email, address, taxId`, all trimmed.
  - `{ kind: "linked", supplierId, changes, patch }` — `changes` is `SupplierChange[]` (`{ field, label, from, to }`, in the form's order: ผู้ติดต่อ, เบอร์โทร, อีเมล,
    ที่อยู่, เลขผู้เสียภาษี; may be empty); `patch` is the changed fields plus `companyName` (the list's own, trimmed — the PUT route requires one).
  - **Which supplier** goes by NAME (`normalizeCompanyName`: case, spacing and "Co., Ltd." punctuation do not count): `po.supplierId` names a supplier of the
    list AND its name equals the PO's → that one (a head office and a branch can share a name, so the id breaks the tie); else the FIRST supplier with
    that name (a stale or deleted id lands here); else a new supplier. So a picked supplier whose name is typed over with ANOTHER company's is not the picked
    one any more — and is never renamed. A name that differs only in punctuation is no change.
  - **What differs**: a field whose PO value, trimmed, is NOT EMPTY and differs from the supplier's (a missing key reads as ""). A BLANK box never erases the
    list's value. The tax id is compared by its digits ("0-1055-…" = "01055…"; `to` is shown as typed) and one with no digit ("-" = none) is never a change.
  - **On the form** (`page.tsx`, under the supplier's boxes while editing — new PO or replacement; a viewed PO has no form at all): `create` → a note
    `po-supplier-new` "ผู้ขายรายใหม่ — จะเพิ่มเข้ารายชื่อผู้ขายให้เมื่อกดบันทึก"; `linked` with changes → a checkbox `po-supplier-update` (id and test id) "อัปเดตข้อมูล
    ผู้ขายในรายชื่อด้วย", TICKED by default, and under it each change as "label: from → to" ("(ว่าง)" for an empty `from`); anything else → nothing. The tick is
    UI state only (`updateSupplierList`) — never in the saved PO — and starts ticked again for each new PO (`seedFresh`) and replacement (`startSupersede`).
  - **The save** (`handleSave` → `syncSupplier`, AFTER the gates — `requestAction`, `poBlockers` — and BEFORE the PO is POSTed): `create` → `POST /api/suppliers`
    with `data`; `linked` with changes and the box ticked → `PUT /api/suppliers/<id>` with `patch`; `linked` otherwise → nothing is sent. The PO is then POSTed
    with `data.supplierId` = the new or matched id (the PO's own JSON, so a by-name match gives it its link), and the same id goes into the page's state, so a
    save that fails after the supplier was added (a taken number, 409 `docno-taken`) and is pressed again finds that supplier by name and links to it — no duplicate. What
    succeeded is also put in the page's supplier list at once (the answer's supplier), and `fetchSuppliers()` reloads the list after any supplier change.
  - **Failures never stop the PO.** A supplier request that answers an error or throws → the PO is saved all the same (without `supplierId` when the supplier
    could not be added; with the matched id when an update failed), and AFTER the success toast — one toast replaces another, so this stays — an error toast says
    "บันทึกใบสั่งซื้อแล้ว แต่เพิ่มผู้ขายเข้ารายชื่อไม่สำเร็จ" or "… แต่อัปเดตรายชื่อผู้ขายไม่สำเร็จ". A 200 answer with no id is not a failure: the PO is saved unlinked.
  - On a Vercel preview the live database has no `suppliers.email` until production's first cold start runs v69 (§Database), so adding a supplier (the INSERT
    names the column) — or updating one with an e-mail in the patch — fails from a preview: exactly this "the PO is still saved, the toast says the list was
    not" path.
- **ผู้อนุมัติ** — a section of its own in the form: a `SearchableDropdown` (`id="po-approver"`) of the
  salespeople (`GET /api/salespeople` once logged in; a failure leaves just the "เซ็นมือ" row). A **NEW PO starts
  with the DEFAULT APPROVER** — the quotation's own setting (`GET /api/salespeople/default-approver` → `{ salespersonId }`; step P.2, see
  below) — and with nobody (เซ็นมือ, a blank line to sign on) when none is set, the call fails or that person has left the list.
  `withPoApprover(po, person | null)` writes `approverId`, `approverName` and
  `approverSignatureUrl` (a SNAPSHOT of the picture's address, only if `signatureOf` accepts it), or removes ALL
  THREE for เซ็นมือ; a person with no picture leaves the picture key out; the same object comes back when nothing
  changes. `poApproverOptions` builds the rows like the quotation's picker (เซ็นมือ first; the stored approver who
  has left the list as one more row by the name saved, "ไม่อยู่ในรายชื่อพนักงานขายแล้ว"; then ก→ฮ, each saying
  whether there is a picture); choosing that stored row again changes nothing. `withDefaultPoApprover(po, people, defaultApproverId)` (the quotation's
  `withDefaultSignatures`, approver only) picks the default person only when the PO has NONE of the three keys, the id is a non-empty text and the
  list has that person — otherwise the same object. A reopened PO is read-only, so it
  has no picker — its paper shows what was saved. The server drops a picture that is not ours
  (`withoutForeignPoPictures`, `app/lib/poPictures.ts`), since the paper goes to a supplier. That saved copy is a picture in use: the
  picture scanners read `purchase_orders.data` too (§7, the missing-image scan's kind `purchaseOrder`), so the old picture
  of a replaced or deleted salesperson is never offered for deletion while a PO — cancelled or replaced ones included — still prints it.
- **วันที่อนุมัติ, the missing-list and click-to-jump (step P.1, 2026-12-17 — the pure parts; the page's wiring is the last bullet of this list, step P.2).**
  - `approvedDate` (`PoState`, OPTIONAL like `supplierEmail`: yyyy-mm-dd, typed on the form) is printed as dd/mm/yyyy on the
    วันที่ line of ผู้อนุมัติ — `signatures[1].dateText`, only when `isValidDateString` says it is a real date (anything else, or
    nothing, leaves the key out and the line blank to be written by hand), and whether or not an approver is picked. The supplier's
    block never gets one. No DB change: a saved PO is one JSON blob, and an old one reads as empty.
  - [`poChecks.ts`](./app/purchase-order/poChecks.ts) (pure, as the quotation's `quoteChecks.ts`; `PoProblem` IS `QuoteProblem`, so
    the same summary bar can list them). `poBlockers(po)` is what holds a save, a print and a PDF back — ONLY two things: no supplier
    name, no items at all. `poProblems(po)` is everything missing, blockers first, then: เลขที่/วันที่, วันที่ต้องการรับสินค้า,
    ผู้สั่งซื้อ, the supplier's contact / phone / address / tax id, each item (`name:<id>`, `qty:<id>`, `price:<id>`, as the quotation
    writes them; an id that is missing or repeated is keyed by its row number, `name:#3`, so keys stay unique), the payment terms and
    the delivery terms (target "terms"), and last วันที่อนุมัติ (target "approver"). All of those after the blockers only WARN. The
    e-mail and the approver PERSON (nobody picked = sign by hand) are never flagged. It never throws on odd JSON.
  - `poPaperJump(po)` (in `poPaper.ts`, pure) gives the `jump` of SheetPaper: `buyer` → "supplier"; the four rows of the box →
    docNo, docDate, deliveryDate, issuedBy; the rows under the box → supplierContact / supplierPhone / supplierEmail, one per row
    `poPaperParts` prints (both read ONE helper, so the lists cannot drift apart); `items`; each row by its number → `item:<id>` (no
    entry for an id that is not a non-empty text); `totals`; `note` (the terms and the note are one block); `signatures` →
    ["supplier", "approver"]; `signatureDates` → [undefined, "approvedDate"]. `PurchaseOrderPaper` takes `jumps` (default false)
    and passes `poPaperJump(po)` (memoised) only when true, as `QuotationPaper` does; a viewed PO has none.
  - **The page's wiring (step P.2, 2026-12-17)** — modelled on the quotation builder (§8), `page.tsx` + `PoRequiredDialog.tsx`:
    - *Ids.* Sections `po-section-document|supplier|items|totals|terms|approver`; boxes `po-doc-no`, `po-doc-date`, `po-delivery-date`, `po-issued-by`,
      `po-supplier-company|contact|phone|email|address|tax-id`, `po-add-item` (the + เพิ่มรายการ button), per item the card `po-item-<id>` and
      `po-item-<id>-name|qty|price` (`NumberInput` takes an optional `id`), `po-discount`, `po-payment-terms`, `po-delivery-terms`, `po-note`,
      `po-approver`, `po-approved-date`. Every aria-label stayed.
    - *Jumps.* `jumpTo(target, fieldId?)` maps a target (`docNo`, `docDate`, `deliveryDate`, `issuedBy`, `document`, `supplier`, `supplierContact|Phone|Email`,
      `items`, `item:<id>`, `totals`, `terms`/`note` → the payment-terms box, `approver`, `approvedDate`) to a box and its section and sets a FRESH `focusRequest`; the
      focus effect focuses `getElementById(id) ?? getElementById(section)` and scrolls it to the centre when `scrollIntoView` exists (jsdom has none). An unknown
      target does nothing; a `#n` item (no id, from `poChecks`) has no card, so it goes to the items section. `jumpToProblem(p)` picks the box from the
      problem's KEY (`boxOfProblem`; "document" → the number, or the date when the number is filled), jumps, and turns the red marks on.
      `onSheetClick` (not while text is selected) reads `closest("[data-jump]")` and calls `jumpTo`. The paper sits in `#po-paper-live` (class
      `po-preview-live`, with the quotation's hover hint — pointer and a dashed orange outline — under `.po-preview-live [data-jump]`) and gets
      `jumps={!isReadOnly}`: a viewed PO has no `data-jump` at all.
    - *Red marks and the bar.* `marksFor` is the id of the PO that was jumped to by a problem; while it is the PO on screen (edit mode), every box whose key is in
      the CURRENT `poProblems` wears `PROBLEM_BOX` and a `PROBLEM_TEXT` line `data-testid="problem-<key>"` (an item's lines are the short ones — "ยังไม่มีชื่อ",
      "จำนวนเป็น 0", "ราคาเป็น 0"; the document's number and date are marked only when THAT box is blank). No problems left, or another PO on screen, ends the
      marking. `QuoteSummaryBar` (the quotation's) sits sticky at the bottom of the form column while editing: the money from `computeQuoteTotals` and
      "ยังขาด N อย่าง", each problem a jump.
    - *The two gates* (`requestAction`, in front of บันทึก, พิมพ์ and ดาวน์โหลด PDF — the SAVE button asks too — while EDITING; a viewed PO prints and downloads as
      before, never asked). `poBlockers` (no supplier name, no items) → `PoRequiredDialog` ("กรอกข้อมูลให้ครบก่อน": an alert dialog, Esc closes it, the focus starts
      on ไปกรอก, ปิด only closes, ไปกรอก → `jumpToProblem` of the first blocker, no "go on anyway"); nothing is saved or fetched, and it replaces the old items toast.
      Else any other problem → a `ConfirmDialog` "ยังขาดข้อมูลบางอย่าง" ("ใบสั่งซื้อนี้ยังขาด N อย่าง", the first 8 as "• text", "…และอีก M อย่าง", "จะ<บันทึก|พิมพ์|ดาวน์โหลด>ต่อเลยก็ได้
      หรือกลับไปแก้ก่อน"; บันทึกต่อ / พิมพ์ต่อ / ดาวน์โหลดต่อ, or กลับไปแก้ → nothing saved + `jumpToProblem` of the first). Going on calls `runAction` directly, so the save
      inside the print and the PDF never asks a second time (`handleSave` itself only re-checks the blockers). Nothing missing → straight on.
    - *วันที่อนุมัติ.* A date box (`po-approved-date`, label + aria-label "วันที่อนุมัติ", hint "พิมพ์บนเส้นวันที่ข้างลายเซ็นผู้อนุมัติ") under the approver's picker; emptying it
      REMOVES the key (`setApprovedDate`, as `setSupplierEmail`); a new PO has none.
    - *No default terms.* `emptyState()` has `paymentTerms: ""` and `deliveryTerms: ""`; a saved PO keeps its own. A blank term is only warned about.
    - *The default approver.* The page fetches `/api/salespeople/default-approver` once logged in (any failure silent). A FRESH PO (`freshRef`: set by `seedFresh`, cleared by
      `loadExisting`, `startSupersede` and a successful save, so never a viewed PO, a replacement or a saved one) gets it through `applyDefaultApprover` — called as each
      answer (the salespeople, the default) arrives and by `seedFresh`, from refs, not an effect (the lint rule `react-hooks/set-state-in-effect`) — only when both are in. Any pick
      in the approver's picker, เซ็นมือ included, sets `approverLockedRef` so the default never comes back for that PO; `seedFresh` resets it.
- **The saved list — `/purchase-order/saved` (step P.4, 2026-12-17; the owner: "ย้ายที่จัดเก็บใบสั่งซื้อให้ดูง่ายใช้ง่ายกว่านี้").** The POs that used to be a small table
  under the paper on `/purchase-order` ("📋 ใบสั่งซื้อล่าสุด" — with its search box and its delete) have a page of their own, as the quotations have
  (`/quotation/saved`, §8) — [`saved/page.tsx`](./app/purchase-order/saved/page.tsx), "📄 ใบสั่งซื้อที่บันทึกไว้". **The builder no longer loads, shows or deletes
  from a list at all**: the table, `PoSummary`, its delete and the `GET /api/purchase-orders` call (and the reloads after a save and a cancel) are gone from
  `page.tsx`. Its way in: the toolbar button "📄 ใบสั่งซื้อที่บันทึกไว้" (`goToSaved`, `guardedNavigate("/purchase-order/saved")` since P.5 — it asks first with unsaved work —, before "+ สร้างใบใหม่", the
  secondary white style; there for a viewed PO too) and the admin panel's card "ใบสั่งซื้อที่บันทึกไว้" right after the "ใบสั่งซื้อ (Purchase Order)" card
  (`app/lol/DashboardActions.tsx`; the builder's card now says "พิมพ์หรือดาวน์โหลด PDF" — there is no Excel). `proxy.ts`, `robots.ts` and
  `GlobalAdminBell` already cover the sub-path by prefix, so nothing there changed.
  - *The page* follows the quotation's saved page (login guard, `AdminHomeButton` and "+ สร้างใบสั่งซื้อใหม่" → `/purchase-order`, loading / error with ลองใหม่ /
    empty / no-match states, `SearchBox` "ค้นหาเลขที่ หรือ ชื่อผู้จำหน่าย...", the date range with its shortcuts and its guard against a backwards range), and adds the
    **status filter** — a `SearchableDropdown` (`id="po-saved-status"`, `searchable={false}`): ทั้งหมด / ใช้งานอยู่ / ยกเลิกแล้ว / ออกใบใหม่แทนแล้ว, each with its count.
    The list is `GET /api/purchase-orders` with `cache: "no-store"`, shown in the order the server gives (newest SAVED first, at most 2000); an answer that is not a
    list is a failed load, never an empty one. The table: checkbox, เลขที่ (a real link), ผู้จำหน่าย, วันที่, ยอดรวม, สถานะ chip (colours as the old table's), and a bin
    (`aria-label` "ลบใบสั่งซื้อ <docNo>"); a click on the row opens `/purchase-order?id=<id>` (view-only there); "พบ N ใบ" says how many are on screen. There is NO purge
    notice: a PO is never deleted by itself.
  - *Delete.* One: a `ConfirmDialog` (ลบถาวร) — "ต้องการลบใบสั่งซื้อ "<docNo>" ออกจากระบบถาวรใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้" — then `DELETE /api/purchase-orders/<id>`,
    which works for a PO of ANY status; a refusal keeps the row and toasts the server's reason ("ไม่พบใบสั่งซื้อ" for a 404). Many: เลือกทั้งหมด (rows ON SCREEN only,
    at most `BULK_DELETE_MAX_ITEMS` = 100, the remainder announced), ลบที่เลือก (N) with a question that names the count, WHAT is going (the statuses —
    "ใช้งานอยู่ 2 ใบ · ยกเลิกแล้ว 1 ใบ" — so a PO still in use is noticed) and the date range, then the single DELETEs one at a time (there is no bulk endpoint), a
    `role="alert"` report of each refused PO with its reason (they stay in the table, still ticked), and a toast. A ticked row the search, the range or the status
    has hidden is never deleted (`visiblePoSelection`); the bar says how many are hidden.
  - *The rules* are [`poSavedFilter.ts`](./app/purchase-order/poSavedFilter.ts) (pure, `lib/poSavedFilter.test.ts`), in the shape of `lib/savedDocFilter.ts`, which it
    reuses (`savedOnBangkokDate`, `selectAllPlan` — the PO rows are mapped into its row shape —, `BULK_DELETE_MAX_ITEMS`; the page uses `isImpossibleRange`):
    - `poStatusOf(row)` → "active" | "cancelled" | "superseded"; **cancelled wins over superseded** (as the old table drew it). `PO_STATUS_LABEL` is the chip's and the
      filter's wording; `poStatusOptions(counts)` the filter's rows, "ใช้งานอยู่ (12)".
    - `filterSavedPos(rows, { search, from, to, status })` keeps the row order: search over the number and the supplier (any case, trimmed); **the range is read on the
      PO's OWN date** (`docDate`, the one printed on the paper — what a supplier was sent), both ends inclusive, a blank or invalid end = no end; a PO with no readable
      `docDate` is filed under the **Bangkok day of `createdAt`** (`poRowDate`, so the column shows that day too instead of a dash), and one with neither is in
      while no range is set and out once one is (the quotation list's rule); the status is "all" or exactly one.
    - `statusCounts(rows)` — the page counts the rows the search and the range leave (**not** the status choice), so each number is what choosing it would show.
    - `toSavedPos(json)` makes the server's answer safe (null = not a list; an entry with no id or that is no object is dropped; a total that is not a number is 0);
      `poThaiDate` is the short Thai date in the Christian year (`formatDisplayDate`, "17 ธ.ค. 2026"); `summarisePoStatuses` is the bulk question's status line; `poSelectAllPlan` and
      `visiblePoSelection` are what เลือกทั้งหมด and ลบที่เลือก reach.
- **The form like the quotation's (step P.5, 2026-12-17; the owner: the last step of the PO redesign).** Six things, all in `page.tsx` (with the two pure modules beside it):
  - *Numbered sections.* The form is six cards on the quotation's `SECTION` / `SectionHeading` (a round orange badge, `data-testid="section-badge"`, `aria-hidden`), with the
    shared `formStyles` (`INPUT`, `LABEL`, `PICKER` on every dropdown — the local `inputCls` / `labelCls` are gone): 1 ข้อมูลเอกสาร, 2 ผู้จำหน่าย (was "ผู้ขาย / ซัพพลายเออร์" — the
    paper says ผู้จำหน่าย), 3 รายการสินค้า (its "+ เพิ่มรายการ" in the heading's `actions`), 4 ส่วนลด / ภาษี, 5 เงื่อนไข / หมายเหตุ, 6 ผู้อนุมัติ. Every id, `aria-label` and test id of
    P.2–P.3 is kept (`po-section-*` too). The summary bar sits OUTSIDE the `<fieldset>` that wraps the sections, at the bottom of the form pane (`#po-edit-pane`).
  - *Edit / preview tabs below xl* (the quotation's, copied): `view` state, a `role="tablist"` "มุมมอง" with `#po-tab-edit` / `#po-tab-preview` (`aria-controls` the two panes
    `#po-edit-pane` / `#po-preview-pane`, roving `tabIndex`, ←/→/Home/End), in the toolbar (`xl:hidden`; below sm the toolbar is `max-sm:contents` and only the tab strip is
    `max-sm:sticky`). The other view is hidden by CLASS only — the form `max-xl:hidden`, the paper `max-xl:fixed max-xl:-left-[10000px] max-xl:w-[900px] max-xl:invisible` —
    **never display:none: the paper measures its own copy to cut its sheets.** `switchView` remembers the page's scroll in each view and `useLayoutEffect([view])` goes back
    there; `jumpTo` (a click on the paper, the bar's list) calls `switchView("edit")` first. A PO that is only looked at has no form, so no tabs. At xl and up nothing changes.
    **In print the pane is static again** (the page's `@media print { #po-preview-pane { position: static !important; … } }`, as the quotation's): a printed page is narrower than xl, so the `max-xl:` classes apply there too, and the paper's absolute print root would otherwise land off the page and print blank.
  - *A saved PO viewed alone is centred.* The layout container (`data-testid="po-layout"`) is `flex flex-col items-center` when `isReadOnly` and the two-column grid with
    `items-start` otherwise — the unconditional `items-start` that pushed a viewed paper to the left is gone (a test pins the classes).
  - *The leave guard* (`useLeaveGuard` / `LeaveGuardModal`, as /service-job; the hook's baseline is React STATE, so `setSnapshot()` re-renders and takes the warning off at once, and
    `patchSnapshot({ key })` moves only some keys of it, for a change the admin did not make — `/create-product` and `/edit-product/[id]` use it for the category the page picks and
    for a rewrite by the rich-text editor; this page predates it and keeps its own mirror): **editing only** — a new PO or a replacement, never a viewed PO. The guard's data is
    `poGuardData(po, isReadOnly)` (poDraft.ts): the PO WITHOUT its id, or one fixed mark while it is only looked at. The hook's snapshot is private, so the page keeps a mirror
    (`cleanKeyRef`) and takes the baseline with `takeSnapshot` whenever it seeds, loads, starts a replacement, or saves (a saved PO is read-only = clean). **Page-made fills
    are not edits**: the default approver, the `?supplierId=` supplier and the number moving past a taken one go through `setPoAuto` (the quotation's `setQAuto`), which moves
    the snapshot along while the PO is clean. (`takeSnapshot` sets the guard's state from INSIDE the `setPo` updater — fine: the same component, so it converges, and a second run of
    the updater in StrictMode is a no-op because `cleanKeyRef` already holds the new key; `pages/purchaseOrderStrictMode.test.tsx` pins it.) A restored draft keeps the old baseline — it IS unsaved. It covers `beforeunload`, the toolbar's 📄 saved-list button
    (`goToSaved` → `guardedNavigate`), `AdminHomeButton` (its `guard` prop) and "+ สร้างใบใหม่" (`requestNewPo`: with unsaved work it opens the same modal, and the answer
    starts a new PO instead of leaving: `pendingNewRef`, `leaveDone`, `discardWork`). 💾 บันทึกแล้วออก saves, and only a successful save goes on; the modal's save is disabled while
    the supplier's name or the items are missing (`poBlockers`). After a save nothing is left to lose. The old "ใบสั่งซื้อล่าสุด" list did not come back.
  - *Items from the catalog* ([`poProducts.ts`](./app/purchase-order/poProducts.ts), `lib/poProducts.test.ts`). The page fetches `/api/products` once, when logged in (a failure is
    silent: no rows). `poProductLabel(p)` = the Thai title, else the English, tags stripped (the quotation's penguin mark too); `poProductOptions(products, linkedIds)` lists the
    picked supplier's linked products FIRST (sub-label "สินค้าของผู้จำหน่ายรายนี้"; `linkedProductIds(supplier)` reads `linkedProducts`, safe on odd JSON), then all the others
    ก→ฮ (`thCompare`), each product once, with its picture. A `SearchableDropdown` `#po-add-product` "เลือกจากสินค้าในระบบ..." under the list: the pick FILLS the last line when it is
    still untouched (`isUntouchedPoItem`: no name, no description, qty 1, price 0, no discount), else APPENDS one, and the cursor goes to that line's price box. **It fills the
    NAME only — never the price**: the catalog's price is a selling price, a PO's is what the supplier charges.
  - *The automatic draft* (the quotation's `quoteDraft.ts`, §8, with its optional `bucket`: the PO's drafts live under `PO_DRAFTS_STORAGE_KEY` = `purchase-order-drafts-v1`, so
    the two documents' drafts never meet, and a logout clears both). One draft per document — `poDraftKey`: `<userId>/new` or `<userId>/supersede:<oldId>`, so another admin on the
    same computer never sees it. While a PO is being edited and differs from the baseline the page saves it half a second after the last keystroke (and on `pagehide`);
    not while a draft is on offer, never for a viewed PO. Opening a new PO or a replacement that has a draft offers it in a banner "พบใบสั่งซื้อที่ยังไม่ได้บันทึก (บันทึกร่างไว้เมื่อ …)":
    **กู้คืน** puts everything back except the `id`, and mints a fresh number when the draft's was one the page issued (`autoDocNo` — someone may have taken it since); **ทิ้ง**
    removes it. The form, บันทึก, พิมพ์ and ดาวน์โหลด PDF are locked (`<fieldset disabled>`, the buttons disabled, the bar's problem list empty) until it is answered. A successful
    save, and ออกโดยไม่บันทึก, remove the draft. A stored draft that is not PO-shaped (`isUsablePoDraftState`) or equals the document on screen (`poFingerprint`) is dropped, never
    offered. Because the draft key names the user, the page now hydrates only once `isLoggedIn` (the `?id=` load and the first seed wait for it).
- Tests: `pages/purchaseOrderLayout.test.tsx` (P.5: the numbered headings and badges, the tabs — classes, keys, scroll memory, jump back to edit, none for a viewed PO — and the
  centred viewed PO), `pages/purchaseOrderGuard.test.tsx` (P.5: what counts as unsaved — page fills do not —, the modal on the saved-list button, AdminHomeButton and "+ สร้างใบใหม่",
  never on a viewed PO), `pages/purchaseOrderStrictMode.test.tsx` (the same page inside `<StrictMode>`: the page's own fills — one, and two in one tick — are no edit, no React warning,
  no draft; the admin's change is), `pages/purchaseOrderProducts.test.tsx` (P.5: the one fetch, the order, fill-or-append, the cursor in the price, name only), `pages/purchaseOrderDraft.test.tsx`
  (P.5: the autosave, the offer, กู้คืน incl. the new number, ทิ้ง, removal on save and on leaving, per user, apart from the quotation's drafts, stale and malformed drafts),
  `components/RequiredDialog.test.tsx` (S.1: the shared dialog behind `PoRequiredDialog`, and the wrapper's own sentence),
  `lib/poProducts.test.ts` and `lib/poDraft.test.ts` (P.5: the pure rules), `lib/quoteDraft.test.ts` (the second bucket) and `components/AuthLogoutDrafts.test.tsx` (logout clears both),
  `pages/purchaseOrderSaved.test.tsx` (P.4: the saved page — the list and its states, the search, the status filter and its counts, the range on `docDate` with the
  `createdAt` fallback, opening a row, single delete, bulk delete: only rows on screen, one refusal named, the cap), `lib/poSavedFilter.test.ts` (P.4: its rules, odd JSON),
  `components/DashboardActionsPurchaseOrder.test.tsx` (P.4: the two admin-panel cards), `pages/purchaseOrder.test.tsx` (the page — paper, profile, both buttons and their order, e-mail incl. what picking a supplier does to it,
  approver; its saves fill the PO first with `completePo`; P.4: the toolbar button leads to /purchase-order/saved, and the old list under the paper and the call that fed it
  are gone — the old list's own tests moved to the saved page's), `pages/purchaseOrderJump.test.tsx` (P.2: the ids, the clicks on the paper, the bar and the red marks,
  the two gates, วันที่อนุมัติ, no default terms, the default approver), `pages/purchaseOrderSupplierSync.test.tsx` (P.3: the note, the checkbox and its tick,
  the save's order — supplier first, then the PO with its id —, a failed supplier request, a 409 then a second save, a viewed PO, a replacement,
  the gates still first), `lib/poSupplierSync.test.ts` (P.3: `supplierPlan` — the matching, the changes and the patch, odd JSON), `pages/purchaseOrderPaper.test.tsx` (the paper, incl. `jumps` and the approver's date), `lib/poPaper.test.ts`
  (the parts, the terms in หมายเหตุ, `poPaperJump`), `lib/poChecks.test.ts` (the missing-list), `pages/sheetPaperFootJump.test.tsx`
  (SheetPaper's foot and `detailsAfter` jumps), `lib/poApprover.test.ts` (the picker's rules, `withDefaultPoApprover`), `api/purchase-orders.test.ts` (the routes, incl. every 409's `code`),
  `lib/poStore.test.ts` (the store on an in-memory fake DB: a PO row is never overwritten, a replayed save and a replayed supersede change nothing).

### 9. Email (contact form) + lead persistence
[`app/lib/mailer.ts`](./app/lib/mailer.ts) sends via SMTP (`nodemailer`, Gmail by
default). Addresses go to nodemailer as structured `{ name, address }` objects,
never hand-built `"name" <addr>` strings, so a visitor's name cannot add a
second From/Reply-To address. `__tests__/lib/mailerHeaders.test.ts` checks
this with the REAL nodemailer, so an upgrade that changes it fails the suite.
The public `POST /api/contact` **persists the lead to `contact_messages`
first** (via [`contactMessageStore`](./app/lib/contactMessageStore.ts)), then
emails the address stored in `settings.contact_email` (default from
[`contact.ts`](./app/lib/contact.ts), changeable at `/settings`). A send failure
is logged and reported as `emailed:false` but the submission still succeeds — the
lead is never dropped, and admins read it via `GET /api/contact/messages`.
The same holds when SMTP is not configured at all (it used to answer 503 before
saving anything). Against bots ([`contactSpamGuard.ts`](./app/lib/contactSpamGuard.ts)):
a honeypot input (`website`, off-screen, out of the tab order) — a submission
that fills it is answered "sent" and dropped; and an hourly email cap counted in
the database (`countContactMessagesSince`), because the per-IP limit is per
serverless instance — past 30 leads an hour, leads are still stored but no
longer emailed one by one.
Changing the recipient notifies **both** the old and new addresses. Visitor
fields go into structured `{name,address}` objects to prevent header injection.

- LINE contact is the company's **LINE Official Account** (owner, 2026-12-16):
  one add-friend link (`LINE_URL`) and the owner's QR image (`LINE_QR_IMAGE`),
  both in [`contact.ts`](./app/lib/contact.ts). The Official Account's own ID,
  `LINE_OA_ID` = `@598bhfvv` (owner, 2026-12-19; the same account `LINE_URL`
  opens), is shown as "LINE ID: …" in the QR pop-up (`LineQrModal`, between the
  QR and the buttons) and in the LINE card of `/contact` (in the text column, so a
  phone, which hides the QR, shows it too); never on the maintenance screen
  (`MaintenanceOverlay.test.tsx` checks). The old PERSONAL LINE ID is gone
  from the site, and `__tests__/lib/lineOfficialOnly.test.ts` keeps it (and its
  `line.me/ti/p` link, and the online QR generator) out of `app/` and
  `next.config.ts`.
- **The LINE pop-up (`LineQrModal`) opens on a computer only**; a phone goes
  straight to `LINE_URL` (`useLineContact`). Under the QR and the ID it asks
  whether LINE is used on this computer and offers **เปิดแอป LINE เลย**, a plain
  link to `LINE_APP_URL` (`line://ti/p/%40598bhfvv`, built from `LINE_OA_ID`). The
  pop-up stays open after the click: a browser does nothing when the LINE program
  is not installed, so the QR must still be there. The company's window can open
  behind LINE's main window and a web page cannot change that, so the pop-up says
  so. `line://oaMessage/…` is refused on a computer. `contact.ts` is the one file
  that may hold a `line://` link; `lineOfficialOnly.test.ts` fails on a second.
- **The `/contact` page** (redesigned 2026-12-17,
  [`Contact.tsx`](./app/components/Contact.tsx)). Top to bottom: a header band
  (title, two "trust chips" — on-site service nationwide, business hours — and
  product photos); the contact channels (the **LINE Official card** with the QR,
  the `LINE_OA_ID` and an add-friend link to `LINE_URL`, the phone card with `tel:` links, left
  out when the phone is blank, and the email card); the navy **company card**
  (legal name, formatted tax id, address when there is one, business hours, and
  the nationwide-service note); and the form (every field has a visible label tied
  by `htmlFor`; behaviour and the spam trap unchanged). The page uses no QR modal
  (that stays for the Hero and Footer). **There is no map**, no `geo`/`hasMap` and
  no "visit us" wording: this is a service-area business — customers never come to
  the premises, the equipment is delivered and serviced at theirs, anywhere in
  Thailand. The header's photos come from
  [`pickContactPhotos`](./app/lib/contactShowcase.ts): public products with a
  picture, best sellers first (then catalog order), no photo twice, and a whole
  number of rows — 6, or 3, or **none** below 3 (one or two lonely frames look
  broken); each links to its product page. They are rendered by
  [`ContactProductPhotos`](./app/components/ContactProductPhotos.tsx), through
  `SkeletonImage`, in identical white frames with `object-contain`. Because the page
  now reads the catalog (`getProductsData`, which never throws — a database failure
  is an empty catalog, so the photos just do not appear) it is cached like
  `/products`: `export const revalidate = 60`. `COMPANY_LEGAL_NAME` and
  `COMPANY_TAX_ID` in [`contact.ts`](./app/lib/contact.ts) mirror `COMPANY.name` /
  `COMPANY.taxId` in `app/quotation/quoteCompany.ts` (repeated, not imported, so
  the public contact details do not depend on the quotation feature), and
  `__tests__/lib/contact.test.ts` keeps them equal. Layout gotcha:
  `.section-wrapper` sets its own padding in **unlayered** CSS (`globals.css`),
  which beats Tailwind's layered `py-*` on the same element — so the page puts
  the vertical padding on an OUTER div and keeps `section-wrapper` alone on the
  inner one (a test checks it). The channel row is four columns from `lg`: LINE
  takes two, phone and email one each (email takes two when there is no phone). Tests:
  `__tests__/components/ContactPage.test.tsx`,
  `__tests__/lib/contactShowcase.test.ts`, `__tests__/pages/contactPageData.test.tsx`.

**Designed system emails** ([`emailHtml.ts`](./app/lib/emailHtml.ts),
`renderEmail` → `sendSystemHtmlEmail`): one look for the alerts the owner is
sent — the contact email's navy header bar, a white card, at most 600px, inline
CSS only, no picture fetched from the web — built from blocks (facts, from → to,
a big code, tables with right-aligned numbers and highlighted changes, a warning
box). Every value is escaped (`escapeHtml` lives here now; mailer.ts imports
it), and the same facts go as plain text for a mail app that shows no HTML. The
OTP notifications are still plain text. `sendSystemHtmlEmail(to, subject, html, text,
attachments?)` can carry files (`{ filename, content: Buffer, contentType? }[]`, handed to
nodemailer only when given) — the 30-day retention notice attaches its Excel list this way (§8g Q7.2).

### 9a. Edit history (revisions)
Every `updateProduct` / `updateContent` / `updateDocument` that actually changes
something snapshots the previous value into `revisions`
([`revisionStore.ts`](./app/lib/revisionStore.ts)) BEFORE
overwriting, so an accidental edit is restorable via
`POST /api/revisions/[id]/restore`. Restore lives in the route (not the store) so
the stores → `revisionStore` dependency stays acyclic. Restore is itself an
update, so it too is undoable.

**Customers** (`entityType: "customer"`) are in the same history: every write to
`customers.note` — the ✏️ hand edit, the guided word change and its undo
(§5a) alike — snapshots the previous note first. (`saveRevision` returns the id
of the snapshot it wrote — the word change hands it to the screen so "เลิกทำ"
names the exact snapshot — and `getRevisions(ids, conn?)` reads many by id in
one query; the undo checks that the snapshot is that customer's own and holds a
`note` before it writes anything.) Their restore writes **one column of data,
`note`** (plus a fresh `noteUpdatedAt` stamp, §5b — never taken from the
snapshot), and says so in the response (`restoredFields: ["note"]`), because
`note` is the only field those writers ever overwrite; putting `name` / `phone`
/ `email` / `companyId` back from an old snapshot would revert edits nobody asked
to revert and could point a customer at a deleted company. It refuses, in Thai,
a snapshot longer than the 20,000-character ceiling the customer routes enforce
(`CUSTOMER_NOTE_MAX_LENGTH`; it is refused, never cut) and a customer row that has since been deleted — an undo of a note does not
resurrect a customer. The allowlist in `app/api/revisions/route.ts` is keyed by
`RevisionEntityType`, so adding a type to the union fails the build until the
list route can serve it.

**Storage is bounded — three rules, all in `revisionStore.ts`.** `revisions` is
the biggest thing this database will hold once ~6,000 customers with years-long
call logs are imported, so:

1. **A customer snapshot stores `{ name, note }`, not the whole row.** The
   restore writes one column, so `companyId` / `department` / `phone` / `email`
   / `id` were bytes that could never be restored. The shape is
   **self-describing, not versioned**: the restore route keys off the presence
   of a `note` key, so the full-row snapshots already in production restore
   exactly as before and no migration is needed. `product` / `content` /
   `document` snapshots are still whole — their restores re-apply every field.
2. **No change, no snapshot — all four entity types.** `PUT /api/customers/[id]`
   compares the **post-`sanitizePlainText`** note
   against the stored one and skips the revision when they match (comparing the
   raw request body instead would still snapshot a save that changed nothing
   that gets written). `replaceInNotes` and the restore route already had the
   same rule. `updateContent` / `updateProduct` / `updateDocument` now follow
   it too: they used to decide from **which fields were supplied**, and an edit
   form posts every field on every save, so opening something and pressing save
   wrote a full snapshot — for a content, the whole rich-text document. Each
   store's `set()` now takes a third argument, "does this column's new value
   differ from the row's", and only `saveRevision` is gated on it; **the UPDATE
   is built exactly as before**. The comparison is always against the value the
   UPDATE will write (post-sanitize, post-truncation) and treats a stored NULL
   as the `""` / `0` / `null` that the row-mapper reads it back as.
   `contents.blocks` is JSON, so both sides go through the same
   `sanitizeBlocks()` and a key-sorting serializer (`canonicalize` in
   `contentStore.ts`) — object key order is not a value here, block order is,
   and the written value is still a plain `JSON.stringify`. A product's
   `supplierIds` counts as a change even though it is not a column of
   `products`: it is in the snapshot and a restore re-applies it.
3. **A per-entity ceiling (`REVISION_KEEP`).** After every INSERT, `saveRevision`
   keeps the newest N snapshots for that `(entityType, entityId)` and deletes
   the rest **on the same connection**, so inside `withTransaction` the trim
   commits or rolls back with the snapshot. N is `customer: 10`, `content: 5`
   (full rich-text HTML — individually the largest rows), `product: 20`,
   `document: 20`.
   > ⚠️ The ordering is the load-bearing part: `createdAt` is a VARCHAR ISO
   > string, so two snapshots written in the same millisecond share it exactly.
   > The trim orders `(id = ?) DESC, createdAt DESC, id DESC` — the primary key
   > breaks the tie so the order is total and deterministic, and the row just
   > inserted is pinned to the front so neither a tie nor a skewed serverless
   > clock can make the newest write the one thrown away.

**A restore checks what the snapshot names still exists** (2026-10-07).
- A product snapshot whose **best-seller rank** another product holds now is
  answered **409** with the reason (`BestSellerRankConflictError`), as the edit
  page answers it — it used to be a bare 500.
- A product snapshot whose **picture was deleted from Cloudinary** since is
  restored **without** `image`: the product keeps its current picture and the
  answer carries a Thai `warning` saying so. A **content** snapshot with deleted
  pictures is **refused** (409, naming how many) — its pictures are inside
  blocks, and publishing them would put broken images on the public page.
- "Deleted" is asked of the **Admin API** (`isCloudinaryImageMissing` in
  `cloudinaryHelper.ts`), never the CDN, which serves a deleted image from
  cache for a while. Only a definite 404 counts; a foreign URL, missing
  credentials, a rate limit or a network error all read as "not missing", so an
  outage can never block a restore.

### 9b. Observability
[`instrumentation.ts`](./instrumentation.ts) (Next 16, project root) exports
`onRequestError`, which fires for every uncaught server error. Today it emits one
structured JSON line per error; wire a real tracker (Sentry has first-class Vercel
support) by initialising it in `register()` and calling `captureException` in the
hook. The daily cleanup cron logs a structured success line and rethrows failures
so Vercel marks the run FAILED instead of losing it silently.

### 10. Sessions
[`app/lib/session.ts`](./app/lib/session.ts) is `server-only`. A 3-day HS256 JWT
stored in an httpOnly `session` cookie. `createSession` / `getSession` /
`deleteSession`. `SESSION_SECRET` **must** be set or the module throws at import.

**Login (`app/api/auth/login/route.ts`):**
- `username` / `password` must be non-empty **strings** — checked before the
  lock or the DB is touched. `query()` inlines a non-string parameter as-is, so
  `"username": [0]` became `WHERE username = 0`, which matches every user
  (MySQL/TiDB cast non-numeric strings to 0) while its failures were counted
  under the lock key "0". Any route taking a value from a public request body
  into SQL needs the same type check.
- The row the DB returns must BE the typed username (case aside), or it is
  treated as no user. The DB compares by collation, looser than the lock key:
  TiDB's default `utf8mb4_bin` is PAD SPACE, so `"admin "`, `"admin  "`… all
  found the admin row, each under its own lock bucket — 5 more guesses per
  trailing space (an `_ai_` collation does the same with accents).
- Lockout: 5 failures / 15 min per bucket, DB-backed. The bucket is the
  username — unless the request carries a valid **device cookie**
  (`app/lib/loginDevice.ts`: `login_device`, issued on every successful login,
  180 days, httpOnly, `Path=/api/auth/login`, SameSite=Strict), in which case
  it is that device's own bucket. So someone failing on purpose locks the
  username, not the admin's browser, and gains no extra guesses. A trusted
  login clears only its own bucket, never the username's.
- ⚠️ **The attempt is TAKEN before the answer is checked** (`takeLoginAttempt`
  in `lib/loginThrottle.ts`: one locked read-modify-write that refuses when the
  bucket is full). The earlier shape was "locked yet? → check → count if
  wrong", and every request of a burst sent at once passed the first step
  before any reached the third: 20 wrong codes fired together were all checked
  (`__tests__/api/lockout-burst.test.ts`). A right answer then resets its
  bucket; an outcome that was not a guess (2FA setup not started) hands its
  attempt back (`refundLoginAttempt`). Any new "N wrong answers" limit must
  take before it checks; there is deliberately no "is it locked?" read to
  build the old shape from.
- ⚠️ **The username's bucket is `login_fail_u_<username>` — the "u_" is a
  namespace, keep it.** The username is the one bucket name a stranger
  chooses. Unprefixed, the username "2fa_admin-001" was the admin's 2FA bucket
  (his id is the fixed `admin-001`): five wrong passwords for that made-up name
  locked his code step without knowing anything. No other bucket starts "u_".
- **Per-IP brake, in front of the lockout** (`app/lib/loginThrottle.ts`):
  10 attempts / minute per `clientKey` (in memory, per instance), checked
  after the body's type check and before the lockout row is read or bcrypt
  runs. It exists because the lockout alone never stops a caller who makes up a
  new username for every attempt: each name is its own bucket, and every
  attempt still costs ~0.25 s of bcrypt (cost 12) and one `settings` row. Not a
  replacement for the lockout (an IP is not an identity, and the counter is per
  instance). Failures for unknown usernames are still recorded, so the
  lockout does not reveal which usernames exist.
- **Lockout rows are purged nightly.** Rows are `login_fail_u_<username>` /
  `login_fail_dev_<deviceId>` (and the 2FA ones below) = `"count|expiresAt"`. The cleanup cron's
  `purgeExpiredLoginFailures` deletes those whose window has ended (an ended
  window already counts as no failures, so no login's outcome changes). It
  reads them in keyset pages, with the prefix escaped in LIKE (`_` is a
  wildcard), and deletes a row only if its value is unchanged since the read.
  A failure recorded mid-purge has opened a new window and stays.
- **Revocation ("ออกจากระบบอุปกรณ์อื่นทั้งหมด", /settings):** every session
  and device token carries the **session epoch** it was issued under
  (`settingsStore`: `session_epoch` row, cached, tag `session_epoch`).
  `getSession()` rejects an older one; `POST /api/auth/logout-others` bumps it
  atomically, busts the tag, and re-issues the caller's own session and device
  token under the new epoch (passed explicitly, not read back through the
  cache). Tokens from before epochs existed read as 0. The epoch is read only
  when a valid session cookie is present, and a read error fails open (0) so a
  DB blip does not log everyone out. `proxy.ts` (no DB, by choice) checks only
  the signature, so a revoked browser may still load a page shell — every
  protected API goes through `getSession()` and rejects it (the one admin page
  that reads server-side, `/documents`, reads the list `GET /api/documents`
  already serves publicly). On the client, `AuthContext` reads `/api/auth/me`
  once per page load, **only in a browser carrying the `has_session` hint**
  ([`lib/sessionHint.ts`](./app/lib/sessionHint.ts)). It is a script-readable
  cookie that only says a session cookie was issued: no secret, grants
  nothing. Without it there is no session to find, and asking was one function
  run per page view of every visitor. `createSession` sets it with the session's
  expiry and `deleteSession` removes it. `/api/auth/me` clears it when the
  session behind it is gone, and `proxy.ts` gives one to a valid session that
  lacks it (sessions from before the hint). Even so, a tab open during a revocation still says logged in:
  `/loginlol` calls `refresh()` before redirecting a "logged-in" visitor to
  /lol, or a revoked tab sent there by a 401 would bounce straight back
  (`__tests__/pages/loginRevokedSession.test.tsx`).
  The page's OWN login is left out of that check: a `signingIn` ref (`app/loginlol/page.tsx`)
  is true from just before `login()` / `verifyTwoFactor()` until the attempt turns out
  not to have signed in (wrong password, the code step next, wrong code), and stays
  true after a success. A successful login sets the user, which wakes the check; with
  the ref up it does nothing, at its start or in its `.then`, so the handler's own
  destination wins — after a backup code `/settings#two-factor`, not a
  `replace("/lol")` (`__tests__/pages/loginTwoFactor.test.tsx`).
- **Two addresses moved (the owner, 2026-12-21): the admin hub is `/lol`, the login
  page is `/loginlol`.** The hub was `/adminpanel` (and `/showcase` before that); the
  login page was `/login`. `/lol` is short and not one bots try. **The login is the
  protection; the address only keeps the noise away** — it is not a secret. The
  rule behind the choices below: **a visitor who is not logged in is never told the
  hub's address by the server** — not in robots.txt, not by a redirect from the old
  address. (It is in the site's JavaScript, for the links a logged-in admin sees.)
  The API (`/api/auth/login…`) and its cookies' `Path`, and `/forgot-password`, did
  not move.
  - `proxy.ts` gates `/lol` and, still, `/adminpanel`. Without a validly signed
    session both go to `/loginlol?next=<what was asked for>` — `?next=/adminpanel`
    for the old one, never `/lol`. A valid session on `/adminpanel…` is moved on
    (307) to `/lol…`, the rest of the path and the query kept; whole path segments
    (`/adminpanelx` is not it); the `has_session` hint is given on that redirect too.
  - `next.config.ts`: `/showcase` (exact) still goes to `/adminpanel`, which the
    proxy then handles — straight to `/lol` would name it to anybody who typed
    `/showcase`. `/login` (exact) goes to `/loginlol` (`permanent: false`, the query
    kept) for bookmarks and open tabs. The login address is not hidden from anybody:
    every admin page sends a logged-out visitor to it.
  - `robots.ts` does **not** list `/lol` (robots.txt is public); the page has its own
    `robots: { index: false, follow: false }` (`app/lol/page.tsx`). It still lists
    `/adminpanel`, and `/login` — a prefix, so it covers `/loginlol` too.
    `__tests__/robots.test.ts` holds ONE named exception for `/lol` and fails if
    robots.txt ever contains it.
  - `LOGIN_PATH` (`app/lib/loginPath.ts`, pure; `proxy.ts` imports it) is the login
    page's address: every link, `router.replace` and redirect to it reads the
    constant. The hub's is `ADMIN_HOME_HREF` (`AdminHomeButton`);
    `loginDestination` falls back to `/lol`, still accepts `?next=/adminpanel` (the
    proxy moves it on once the visitor is in), and never follows `/login` or
    `/loginlol` (nor a path under them).
  - `__tests__/adminAddresses.test.ts` keeps it from spreading: under `app/` the old
    hub address is written only in `robots.ts` (`proxy.ts` and `next.config.ts` are the
    only other source files with it), and no file under `app/` or `proxy.ts` writes the
    login page as a literal `"/login"` except `robots.ts` and `loginDestination.ts`.
  - A sticker's QR or an e-mailed link holding an old address keeps working:
    `/assets/…` and `/stock/…` are still gated and bounced to `/loginlol?next=…`
    (`__tests__/proxy.test.ts`).
- **A logged-in browser is in Next's Draft Mode** — that is how an admin gets
  fresh renders of pages cached for visitors (`/showcase/[id]` is ISR, §14).
  `createSession` calls `enableDraftMode(expiresAt)` and `deleteSession` calls
  `draftMode().disable()` (every caller is a Route Handler, the only place they
  are allowed). The `__prerender_bypass` cookie is a per-build secret that
  grants nothing: a page still decides from `getSession()` what an admin may
  see. Next sets it as a browser-session cookie with SameSite=None. That
  outlives the session in a browser that restores its tabs, leaving every page
  uncached with nothing to turn it off. `enableDraftMode` re-issues it with the
  **session's expiry and SameSite=Lax**, so it lives exactly as long as the
  session and the hint. A live session can still lack it: sessions from before
  this, or a cookie from an earlier build. `/api/auth/me` turns Draft Mode back
  on for such a session (until its expiry) and answers `draftStarted: true`.
  `AuthContext` then calls `router.refresh()` once, because the page it landed
  on was the visitor's copy (a hidden product's page is a 404 there).
  `/api/auth/me` also turns Draft Mode off when the session behind it is gone. **Cost, by design:** Draft Mode
  skips `unstable_cache` and ISR for that browser, in pages and Route Handlers
  alike. Every request from a logged-in admin reads the DB directly. That is
  one admin against every visitor; the bell polls every 5 minutes. The PDF
  proxy's own `Cache-Control` is untouched (dynamic Route Handlers return
  before Next's Draft Mode header).
- ⚠️ The device key is `"login-device:" + SESSION_SECRET`, deliberately NOT the
  session key: `getSession()` and `proxy.ts` check only the signature, so a
  token signed with the session key would be accepted as a session. Tests pin
  both directions (`__tests__/lib/loginDevice.test.ts`).

**Two-factor login (TOTP, schema v45)** — opt-in per account, from /settings →
"ยืนยันตัวตน 2 ขั้น". A 6-digit code from an authenticator app (Google
Authenticator, Authy, Microsoft Authenticator…) on top of the password.
Self-hosted, free: RFC 6238 in [`lib/totp.ts`](./app/lib/totp.ts) over
`node:crypto` (pinned to the RFC test vectors), the QR drawn by the `qrcode`
package. Storage and checks in [`lib/twoFactor.ts`](./app/lib/twoFactor.ts).
- **The login is two requests.** `POST /api/auth/login` with a right password
  on a 2FA account answers `{ twoFactorRequired: true }` and sets only a
  **pending** cookie (`login_2fa`, 5 min, httpOnly, SameSite=Strict,
  `Path=/api/auth/login`, [`lib/twoFactorPending.ts`](./app/lib/twoFactorPending.ts)).
  `POST /api/auth/login/2fa { code }` checks the code and only then issues
  the session and device cookies. Because the session cookie exists only after
  both factors, **`proxy.ts` and `requireAuth()` are unchanged and no request
  pays anything extra.**
  Both signed-in answers (the password step of an account without 2FA, and
  `…/2fa`) carry `userId` next to `username`; the `twoFactorRequired` answer never does.
  `AuthContext` puts it in `user.userId` (it was `""` until the next
  `/api/auth/me`); the quotation and purchase-order drafts are filed under it.
- ⚠️ The pending token's key is `"login-2fa:" + SESSION_SECRET` with its own
  audience — same reason as the device key: signed with the session key it
  WOULD be a session, and the code step would be decoration. It carries the
  session epoch, so "log out other devices" voids a half-finished login too.
- **A code works once.** `users.totpLastStep` records the 30-second step of the
  last accepted code; the accepting `UPDATE … WHERE totpLastStep < ?` refuses
  the same (or an older) step, so a code shoulder-surfed or replayed within its
  ±30 s window is rejected, and two racing requests cannot both win. The code
  that confirms setup is recorded the same way.
- **Backup codes:** 10 × `ABCD-EFGH` (31 symbols, no 0/O/1/I/L), shown once at
  setup or on "สร้างรหัสสำรองชุดใหม่", stored as HMAC-SHA256 in
  `user_backup_codes`, each spent by an `UPDATE … WHERE usedAt IS NULL` (once
  only). The same field takes either: six digits are TOTP, anything else is
  tried as a backup code. Logging in with one sends the admin to
  `/settings#two-factor`, where the remaining count is.
- **Lockout:** wrong codes count in `login_fail_2fa_<userId>` — or
  `login_fail_2fa_dev_<deviceId>` for a browser with a device cookie, so someone
  who has the password cannot keep the admin's own browser locked out of the
  code step. Same 5 / 15 min and the same per-IP brake as the password step;
  the nightly purge cleans these rows by the shared `login_fail_` prefix.
- **Turning it on/off needs more than a session** ([`lib/twoFactorReauth.ts`](./app/lib/twoFactorReauth.ts)):
  `enable` needs the password + a code from the new secret (proof the phone
  holds it); `disable` and `backup-codes` need the password + a code. Otherwise
  a stolen session could switch 2FA on with an attacker's phone (locking the
  admin out) or switch it off. Wrong answers count in **the settings' own
  per-user buckets**, `login_fail_reauth_pw_<userId>` and
  `login_fail_reauth_2fa_<userId>` (5 / 15 min), which only a logged-in session
  reaches. They used to share the login page's buckets, and anyone who sent
  five wrong logins as "admin" kept the admin, logged in on his own browser,
  out of these settings. The trade: a stolen session gets these five guesses
  besides the login page's. `setup` refuses while 2FA is on — a
  live secret is replaced only by turning it off first. **Enabling bumps the
  session epoch**: every session issued on the password alone is voided.
- **Secrets at rest:** `users.totpSecret` / `totpPendingSecret` are AES-256-GCM
  ("v1:" + base64(iv‖tag‖ciphertext)); the AES key and the backup-code HMAC key
  are HKDF-derived from SESSION_SECRET. A database copy alone yields neither.
  ⚠️ **Rotating SESSION_SECRET makes every stored secret and backup code
  unreadable** — the code step then answers "ยืนยันรหัสไม่ได้" and the server
  log says to reset 2FA. Reset it and set it up again.
- **Recovery (phone AND backup codes lost), deliberately not a button** — a
  bypass in the app is a new way in. Whoever has TiDB console access runs:
  ```sql
  UPDATE users SET totpEnabled = 0, totpSecret = NULL, totpPendingSecret = NULL,
         totpLastStep = NULL WHERE username = 'admin';
  DELETE FROM user_backup_codes WHERE userId = (SELECT id FROM users WHERE username = 'admin');
  ```
  then logs in with the password and sets 2FA up again.
- Only one admin account exists today (`admin-001`, seeded from env). If several
  people share it, they all scan the same QR — it is per ACCOUNT, not per
  person. Per-person codes need per-person accounts first.

**Login record and the new-device email (schema v49, table `login_events`)**
— [`lib/loginEvents.ts`](./app/lib/loginEvents.ts), the row shapes in
[`lib/loginHistory.ts`](./app/lib/loginHistory.ts). ⚠️ The /settings box
"ประวัติการเข้าสู่ระบบ" (and `GET /api/auth/login-history`) was **REMOVED
2026-12-22** — the owner does not use it ("ไม่ได้ใช้"); nothing in the app reads
the rows any more. They are **still written and still pruned to 365 days**
because the email's cap (below) counts them, so do not drop the table or the
`noteLoginEvent` calls. If the history is ever needed it can be read in the
TiDB console: `SELECT username, outcome, method, newDevice, alert, ip,
location, userAgent, createdAt FROM login_events ORDER BY createdAt DESC LIMIT
100;` (columns: `id, userId, username, outcome, method, newDevice, alert,
attemptId, ip, location, userAgent, createdAt`).
- **Every step that got past the password is stored:** a session on the
  password alone (`signed_in` / `password`), a right password on a 2FA account
  (`password_ok`), and its code step (`signed_in` / `totp` | `backup`). The
  routes call `noteLoginEvent` only after the step succeeded; the write and the
  email run in `after()`, so the login waits for neither and neither can fail
  it. **Wrong passwords are not stored** — the lockout counts those, and rows
  anyone could add by typing made-up usernames would be a way to fill the
  database. Pruned to 365 days on each write.
- **The email** goes when the PASSWORD step succeeds in a browser with no valid
  device cookie for that account — never logged in there, cookies cleared, a
  private window, or trust voided by "ออกจากระบบอุปกรณ์อื่นทั้งหมด" / a password
  change. It goes to `PASSWORD_OTP_EMAIL`, never the editable contact email
  (same reason as the codes). **On a 2FA account it goes at the password step
  too**: a right password that no code follows means the password has leaked,
  and that login never reaches a session. The code step never emails again.
- **At most 5 emails an hour and 20 a day** (counted from rows with
  `alert = 'sent'`). Someone with the password could otherwise log in over and
  over and spend Gmail's daily sending limit — the mailbox the password-reset
  codes come from. Past the cap the step is stored as `capped`. A failed count
  sends anyway; a step that cannot be stored still gets its email.
- **`attemptId` is still stored with both steps of a 2FA login:** the password
  step makes a UUID, the pending token carries it as its jti
  (`readTwoFactorPendingToken` refuses a token without one), and the code step
  stores the same id. Nothing pairs the steps on screen now (the old
  `mergeLoginSteps` went with the box), but the id is what tells the two steps
  of one login from another login's. ⚠️ Never pair by time: one account can
  have several attempts open at once (a shared account, or a stranger typing
  the password while the owner logs in), and "the latest password step before
  the code" would join the owner's code to the stranger's step.
- Address, place and browser are for reading only: `clientKey`, Vercel's
  `x-vercel-ip-city` / `-country`, and Next's `userAgent()` for "Chrome บน
  Windows". Nothing decides anything from them.

**Emailed one-time codes (OTP)** gate the actions a stolen session should
not be able to take alone: changing the contact email, the company profile,
maintenance mode, deleting equipment with service history, and deleting
unused Cloudinary images. Five `…/otp` routes issue codes, and the matching
route verifies them. All go through
[`app/lib/otpAttempts.ts`](./app/lib/otpAttempts.ts):
- Codes are **6 digits** (`crypto.randomInt(100000, 1000000)`) everywhere.
  The orphan-image code was 5 digits until September 2026; its screen, route
  and email say 6 now.
- **Guesses:** 5 per code. Each guess is TAKEN before the code is compared
  (`takeOtpAttempt`, one locked read-modify-write; it refuses once five are
  taken), and the fifth wrong one wipes the code. Taking after comparing — the
  earlier `recordOtpFailure` — let a burst of parallel guesses all compare
  before any failure was counted. Each new code starts from 0
  (`resetOtpAttempts`).
- **Issuing:** because of that reset, `claimOtpIssue(otpKey)` must come
  before any new code: at most one a minute per `otpKey`
  (settings row `<otpKey>_issued`, under a row lock). The logged-in flows have no
  other cap (the owner, 2026-12-31: never wait more than 1 minute — at most 300
  guesses an hour at a 6-digit code, every code an email to the owner). The public
  "ลืมรหัสผ่าน" code passes `{ hourlyLimit: true }` and also stops at 5 an hour,
  because anyone who knows a username can ask for it. Refused →
  `otpIssueRefused` = 429 + `Retry-After` + a Thai "wait N" message, and no
  code stored, no email sent. It is called after the request validates, so a
  bad request uses nothing up. A new OTP route must call it.
- **Users of this machinery in the accounting module** (each with its own `otpKey`, so a code asked
  for one can never be spent on another): the commission rate table (`commission_rates_otp`, §8h) and
  deleting an issued or voided accounting document, one or a batch of them (`acc_delete_otp`, §8g, Q6 and Q8).

**Changing the password, and "ลืมรหัสผ่าน"** ([`lib/passwordReset.ts`](./app/lib/passwordReset.ts),
rules in [`lib/passwordRules.ts`](./app/lib/passwordRules.ts)):
- **The 6-digit code goes to ONE fixed address, `PASSWORD_OTP_EMAIL`
  (ampumin@gmail.com), never to the contact email.** The contact email can be
  edited from /settings; a stolen session that pointed it at its own inbox
  could then mint its own password. The fixed address changes only with a
  deploy. Codes for the two pages are separate (`password_change_otp` /
  `password_reset_otp`); each follows the OTP rules above (issue throttle,
  5 guesses taken before compared, 10 minutes).
- **Change** (/settings → เปลี่ยนรหัสผ่าน, `POST /api/auth/password/otp` then
  `POST /api/auth/password`) needs the session, the current password
  (`requirePassword`, the settings' own re-auth bucket), the emailed code and,
  while 2FA is on, an app or backup code. The current password is checked
  when the code is ASKED FOR too, so a wrong one is reported before an email
  goes out. It is checked again at the end, because the field stays editable.
  The refusal says "รหัสผ่านปัจจุบันไม่ถูกต้อง". A bare "รหัสผ่านไม่ถูกต้อง"
  next to an OTP and a 2FA code was read as "the code is wrong". **Forgot** (/forgot-password, public,
  `POST /api/auth/forgot-password/otp` then `POST /api/auth/forgot-password`)
  needs the emailed code and, while 2FA is on, an app or backup code (its own
  bucket, `login_fail_reset_2fa_<id>`). Inbox access alone cannot take over a
  2FA account.
- **The public page has a daily budget of wrong codes:** 10 per account per
  24 hours, across every code issued (`RESET_OTP_DAILY_LIMIT`,
  `login_fail_reset_otp_<id>`; a right code hands its attempt back). Five
  guesses a code is no limit there on its own: each new code resets the count,
  and anyone may ask for five codes an hour (the public page keeps that cap). That was 25 guesses an hour,
  indefinitely, at a 6-digit code (roughly one chance in five of a hit within a
  year on an account without 2FA). The price is that a stranger can use the ten
  up and close the page for that account for a day. Every code he asks for
  emails the admin, and the logged-in change is unaffected.
- **Nothing is spent until every check passes**, and the emailed code is then
  consumed atomically (`UPDATE … WHERE value = <the code read>`). Two requests
  with the same right code set ONE password, and a mistyped 2FA code does not
  cost a new email.
- **The forgot page tells a stranger nothing.** "Send a code" answers the same,
  and in the same time, for a real and a made-up username, for a throttled
  request and for a failed send (logged). Issuing the code and sending the
  email run in `after()` (Next's post-response hook, `waitUntil` on Vercel).
  Done before the reply, the SMTP round trip made a real username answer a
  second or two later. The password rules are judged before the lookup, and
  **every refusal of the emailed code is one message**
  (`PASSWORD_RESET_OTP_REFUSED`): unknown username, no code asked for,
  expired, wrong, five wrong, daily budget spent. Separate messages were an
  oracle. Ask for a code for "admin", send a wrong one, and "wrong code"
  (where a made-up name got "no code asked for") said the account was real.
  A made-up username still has the code row read. The one difference left is
  that a real account with a live code also spends a guess (two short
  transactions, milliseconds). "This account needs a 2FA code" is said only to
  whoever holds the emailed code. There is no "same as the old password?" check there:
  without the old password it would be a free password oracle.
- **New password:** at least 5 characters (the owner's choice; online guessing
  stays capped by the lockout and 2FA) and at most 72 BYTES (bcrypt
  silently ignores the rest; 24 Thai characters), no leading or trailing
  space, not the username. Hashed with bcrypt cost 12.
- **Afterwards every earlier session and trusted device is void** (session
  epoch). Change re-issues this browser's session and device token. Forgot
  issues none (log in again) and clears the username's login lockout. A notice
  email ("รหัสผ่านถูกเปลี่ยนแล้ว") goes to the same address.
- The seeded admin is inserted only when `admin-001` does not exist, so a
  password changed here is not overwritten by `ADMIN_PASSWORD` on a deploy, and
  that env var no longer says what the password is.

### 11. Shared UI components — don't re-implement inline
[`app/components/`](./app/components/): `ConfirmDialog`, `Toast` (success /
error / warning, a ✕ that closes it, 8 seconds for an error — see "The corner
toast" below), `PictureViewer` (the full-screen picture viewer of a content
page — see "A content picture opens full screen" below), `Spinner`,
`ColorPickerDropdown`, `BlockRangeControl` (image-size / block-spacing slider with
−/+ steps + live readout), `RichTextEditor`, `PasswordInput` (a password field
with an eye button that shows what was typed), `Pagination` (a table pager:
"แสดง a ถึง b จาก n", first / previous / next / last and a page-number box),
`SortableTh` (a header that sorts its column, with `aria-sort`), `CopyText` (a
phone or e-mail that copies itself on click, without opening the row around
it), `SupplierInfo` (a supplier's contact / address / tax ID as Thai label:value
rows, each copyable — /suppliers' window and the showcase's §8e), `RowActions` (a clickable row's copy / edit / delete icons, delete only on
hover or focus; its `openOnKey` opens the row on Enter / Space),
`NavButton` (any "go back to …" link drawn as a bordered button with an orange
home / dashboard / back icon, e.g. "กลับไป Dashboard"; pass `onNavigate` for a
page's leave guard. `NavButton.test.tsx` fails if the old faint grey "← กลับไป …"
text-link style comes back), `AdminHomeButton` (the way back to /lol on
every admin page — `NavButton` with the home icon, "กลับหน้าระบบจัดการ".
`AdminHomeButton.test.tsx` fails if a page links to /lol by hand),
`SearchBox` (a list's search field with a magnifier and ✕ to clear),
`LineMark` / `LineBadge` (`components/LineMark.tsx`: the LINE speech-bubble mark,
written once, and the 28px green badge with it; `LineQrModal`, the home page's
last call and the footer use it — the older copies in Hero and Contact are left as
they are), `useModalEscape` (Esc closes a window — only the one on top: the last
`aria-modal="true"` in the document, with no dropdown list open; see
[`lib/dialogLayer.ts`](./app/lib/dialogLayer.ts)). Import the shared version
instead of defining a local one. A client reading a failed response's message
uses [`lib/apiErrorMessage.ts`](./app/lib/apiErrorMessage.ts)'s `errorMessageOf`.

**A code asked too soon counts down** — [`useOtpWait`](./app/components/useOtpWait.ts) (the deadline from the clock,
so a background tab is right when it comes back) with `OtpWaitLine` (the ticking red line; a screen reader hears it
once) and [`lib/otpWait.ts`](./app/lib/otpWait.ts) (`retryAfterSecondsOf` reads a 429's `Retry-After`, `waitText`
says it). The asking button is off and shows the wait; a failure with no `Retry-After` is a toast / inline error as
before. Used by `EmailCodeConfirmDialog` (document delete and bulk delete), the commission rate table (`RatesView`),
`PasswordSettings`, the delete code on /customers' `EquipmentTab` (also its 60 s after a send), /settings (contact
email, company profile, unused pictures, maintenance mode — one wait each, as the server counts them) and
/forgot-password (the per-network limit only; a success starts nothing, so it says nothing about the username).

**The corner toast — one box, one hook, one set of times**
([`Toast.tsx`](./app/components/Toast.tsx); the owner, 2026-12-16: a red toast now
carries a real reason ("ไฟล์ขนาด 10.4 MB ใหญ่เกินไป …") and 3 seconds was too short
to read it — "ยืดเวลาเป็นประมาณ 8 วินาที แต่ก็กดปิดได้เองด้วย"). Every page that
shows a corner message uses **`useToastMessage(successMs = 3000)`** →
`{ toast, show(message, type = "success"), close() }` and draws
`<Toast message type onClose={close} />`; **no page keeps a timer of its own** (a
test walks `app/` and fails on a `<Toast` without `onClose`, or a `setToast(null)`
outside `Toast.tsx`). The times are in ONE place: `TOAST_LONG_MS = 8000` for an
error and a warning, and `toastDuration(type, successMs)`; a success keeps the time
its page gives it (3000, or 3500 on Products, /purchase-order and /assets + /stock,
where `inventoryUi.tsx`'s `useToast(ms)` wraps the hook as `[toast, show, close]`).
`show` replaces the toast and restarts the one timer (an old timer can never hide
a newer toast); `close()` hides it at once and stops the timer; the timer is
cleared on unmount; both keep their identity, so they may go in a dependency array
or down as props (`onToast`, `EquipmentTab`'s `showToast`). A page keeps its own
`showToast` name (`const { toast, show: showToast, close: closeToast } = …`).
**The ✕**: `onClose` given → a `type="button"` "ปิดข้อความ" at the box's right end —
white, a visible focus ring, a 28px target. It is an SVG, so the box's
`textContent` is still exactly the message (tests read it); the message sits in
its own `<span>`. **`placement="top"`** (default `"bottom"`) is for /dashboard and
/expenses, which draw top right (`top-6 right-6 z-[110] animate-fade-in`, emerald
for success, no icon in the words), after their dialogs so the z-order holds.
/quotation keeps `showToast` as a hoisted `function` around the hook's `show`: as a
plain const the React compiler lint starts reporting 4 old errors there (a ref read
in render, `Date.now()`) that the hoisting had hidden. Tests: `Toast.test.tsx`
(box, ✕, placement, `toastDuration`, the hook on fake timers),
`toastEverywhere.test.ts` (the walk), `helpers/toastTimers.ts` (a fake clock
without `waitFor`), the 7.9 s / 8.1 s / ✕ checks beside the upload-failure tests
(create-content, create-product, edit-product, quotation, showcase),
`catalogHidden.test.tsx` (/catalog + /documents), `expensesToast.test.tsx`,
`dashboardToast.test.tsx`.

**"กลับขึ้นด้านบน" — the back-to-top button**
([`BackToTopButton`](./app/components/BackToTopButton.tsx); the owner, 2026-12-15:
every page longer than one screen gets a button at its foot that goes back to the
top). It is mounted **once**, in the root layout (`app/layout.tsx`) right after
`{children}` inside the providers — `<BackToTopButton yieldToSiteFooter />` — and
the layout also draws an invisible `<div id="page-top" tabIndex={-1}>` at the very
top of `<body>`: a click scrolls to the top (smoothly, or at once for
`prefers-reduced-motion`) and then focuses that target with `preventScroll`, so
keyboard focus is back at the top without a second jump. It draws **only while the
page is taller than the window** — nothing on the server's first paint (so no
hydration mismatch), measured after mount, again on a window resize, when `<body>`
changes size (a `ResizeObserver`; pages such as /dashboard load their data after
mount) and when the route changes; its own height is taken off the page's, so a
page that is only "tall" because of the button loses it. It sits in the page's
flow, centred (nothing floats, so it never lands on the admin bell or the "opening
a sale" pill), and is `print:hidden`. Its words follow the visitor's language on the
public pages (`translations.footer.backToTop`: Thai, English, Chinese, read by the
footer's copy), while the layout's copy stays Thai whatever language is saved — it
is drawn under the admin pages, which are Thai only. **The layout's copy is a full-width white bar
with a thin top border** — a deliberate foot under the grey admin pages, where a
bare button would be a stray white strip. **On the public pages the site footer's
own copy is used instead**: `Footer.tsx` renders the button just above itself, on
the page's own background, and carries `data-site-footer`, which makes the
layout's copy draw nothing — so there is never a second one. No page mounts its
own (a test walks `app/` and fails if any file but the layout and the footer
contains `<BackToTopButton`). Tests:
`__tests__/components/BackToTopButton.test.tsx` (when it shows, the click, the
look, the words in three languages, where it is mounted), the "back to top" block of `Footer.test.tsx`, and
"draws no … of its own" in `dashboardOverview.test.tsx`.

**Dropdowns are always [`SearchableDropdown`](./app/components/SearchableDropdown.tsx),
never a native `<select>`.** The OS paints a native one, so on a dark-mode machine
it opens as a dark grey popup inside a white form — the reason this rule exists.
The shared component also portals its panel to `<body>`, so a scrolling modal
can't clip it. `searchable={false}` drops the search box for a few fixed options;
wrap it in `<fieldset disabled>` for the disabled state (it takes no `disabled`
prop). Money inputs are [`FormattedNumberInput`](./app/components/FormattedNumberInput.tsx)
(thousands separators) and dates are [`DatePicker`](./app/components/DatePicker.tsx)
(month/year dropdowns, portalled to `#root-portal`) for the same reason: a raw
`<input type="number">` or `type="date"` looks nothing like the rest of the admin UI.
`FormattedNumberInput` shows exactly the number it reports: one decimal point
(a second one is dropped from the text too, not just from the number) and every
decimal the value has — `toLocaleString`'s default of 3 showed 1.23456 as
"1.235", and leaving the field then saved that.

**Product and content photos show a loading skeleton** until they have
loaded — never an empty box the photo pops into. Use
[`SkeletonImage`](./app/components/SkeletonImage.tsx) (next/image with the
shimmer from [`lib/imageSkeleton.ts`](./app/lib/imageSkeleton.ts) as its
`placeholder`) for every product / content photo;
[`ResponsiveImage`](./app/components/ResponsiveImage.tsx) (the showcase's
content-block photos, no stored dimensions) paints the same shimmer in an
`aspect-ratio: auto 4 / 3` box. Both paint it as the `<img>`'s own
background: it is in the first HTML, needs no JavaScript, and never hides the
photo (hiding it until a fade-in would delay LCP); the background is dropped
on load, on error, and for a photo that loaded before hydration. It needs
`data:` in the CSP's `img-src`. Not for the site's fixed images (hero,
about, logo, the LINE QR), nor for images on documents printed to PDF
(quotation, PO, service job), where a half-loaded image would print
the shimmer. `__tests__/components/SkeletonImage.test.tsx` fails if a display
page goes back to a plain next/image.

**Dates** ([`lib/dateFormat.ts`](./app/lib/dateFormat.ts)): "today" on the
SERVER is `bangkokDateString(new Date())` — Vercel's clock is UTC, still
yesterday in Bangkok until 07:00 (a sale or expense saved without a date used to
get yesterday's). `isValidDateString` is the one validator for a
`YYYY-MM-DD` input and refuses a day that does not exist ("2026-02-31": `new
Date()` rolls it over into March instead of failing, and a DATE column then
rejects it with a 500).

**How a date is WRITTEN for a person** (owner's decision, 2026-12-23): ONE
shape for the whole site — screens, Excel exports, e-mails, error messages and
printed papers — **day + Thai short month + CHRISTIAN year**, "7 ธ.ค. 2026".
No Buddhist year (พ.ศ.) and no English month anywhere (the old English
`DISPLAY_MONTHS`, `formatThaiDate`, `thaiDateTimeParts` and
`BUDDHIST_ERA_OFFSET` are deleted). Display only: stored values stay
`YYYY-MM-DD` / ISO-UTC, and document numbers (already Christian) are untouched.
- `formatDisplayDate(value)` — "2026-06-12" → "12 มิ.ย. 2026" (day without a
  leading zero). A full instant is read on BANGKOK's calendar
  ("2026-12-31T18:00:00Z" → "1 ม.ค. 2027"); nothing → ""; anything unparseable,
  or a month that does not exist, comes back unchanged.
- `formatDisplayDateTime(value)` / `displayDateTimeParts(value)` —
  "24 ก.ย. 2026 14:30" in Bangkok time; the day IS zero-padded here ("05 ก.ย.")
  so a column lines up; the parts are `{ day, month, year, time }` for a table
  that lays them out itself (`NoteUpdatedAt`). "" / null when unparseable.
- `THAI_SHORT_MONTHS` — the one month list (exported; January first).
- `formatSlashDate(value)` — "07/12/2026", Christian year, for the accounting
  papers only; unchanged by the decision above.
Do not add a second month list, a `+ 543`, or `toLocaleDateString("en-GB" / "th-TH")`
for a date a person reads — call these.

**No screen, paper or file shows a Buddhist year** (finished 2026-12-23, step 2
of the date work). Every spot that used to add 543 itself now writes the
Christian year, and a **guard test**
([`__tests__/lib/noBuddhistYear.test.ts`](./__tests__/lib/noBuddhistYear.test.ts))
keeps it so: it reads every `.ts` / `.tsx` under `app/` and fails on `+ 543`
(also `+543`, `- 543`), `BUDDHIST`, `buddhistYear`, `toLocaleDateString(`,
`toLocaleTimeString(`, `new Date(…).toLocaleString(`, and a `toLocaleString(` /
`Intl.DateTimeFormat(` whose options name `day`, `month`, `year`… (a NUMBER's
`toLocaleString("th-TH", { minimumFractionDigits: 2 })` is fine). The `th-TH`
locale is the trap: its default calendar IS the Buddhist one, so
`toLocaleDateString("th-TH")` prints "23/12/2569". What the spots write now:
- **Dashboard** — period names ([`dashboardPeriod.ts`](./app/lib/dashboardPeriod.ts)
  `periodLabel`): "ปี 2026", "ไตรมาส 4 ปี 2026", "เดือน ต.ค. 2026"; the year picker's
  options ("ปี 2026"), the PO chart's year heading ("ปี 2022–2026"), the sales
  table's dates and the sale window (`formatDisplayDate`), and the table search
  (`salesFilters.matchesSearch`: it matches the date as shown, "7 ธ.ค. 2026" — a
  Buddhist year finds nothing). `buddhistYear()` and `fmtThaiDate()` are gone;
  `MONTHS_TH` (dashboardPeriod.ts and dashboard/types.ts) is now an alias of
  `THAI_SHORT_MONTHS`.
- **PO chart bars** ([`orderChart.ts`](./app/lib/accounting/orderChart.ts)): "ธ.ค. 2026",
  "ไตรมาส 4/2026" (the bar's own label across years is "ไตรมาส 4/26", the last two
  digits of the CHRISTIAN year), "2026", "ปี 2026".
- **Excel / month pickers** — `monthLabel()` ([`exportRules.ts`](./app/lib/accounting/exportRules.ts)):
  "พฤศจิกายน 2026" (the tax month line, the commission month pickers and
  e-mails, the audit line of an export).
- **Task board** — `formatDueDate` ("5 ก.ย. 2026") and the closed-at line
  ("ปิดงานเมื่อ 17 ธ.ค. 2026 10:32", `formatDisplayDateTime`, Bangkok time).
- **PO list / draft** — `poThaiDate` ("17 ธ.ค. 2026") and `poDraftTimeLabel`
  ("17 ธ.ค. 2026 10:32", "-" for a time that cannot be read).
- **Quotation** — the paper's Thai date under the date box (`thaiDate`, testid
  `quote-date-thai`: "3 พ.ย. 2026"), the draft offer's "แก้ไขล่าสุด …" time, and the
  sale form's quotation picker ("ออกเมื่อ 23 ธ.ค. 2026").
- Free-text examples (the placeholders "เช่น แฟ้ม 50 ทวิ ปี 2026") say 2026 too.

Not changed on purpose: stored values (`YYYY-MM-DD` / ISO UTC), API answers and
document numbers (a number someone typed from a paper, e.g. an external
"IV-2569/0042", is data, not a date the system writes).

**The content editors save in one place** (`/showcase/[id]` in edit mode and
`/create-content`; 2026-12). Nothing is lost, nothing is published by mistake:
- **Showcase edit mode has ONE write: "บันทึก" (`handleSaveEdit` → one PUT).**
  Moving a block, deleting one (after its confirm dialog), replacing / adding a
  picture and the gallery ✕ only change `editBlocks` in the browser — a picture
  is still uploaded to Cloudinary at once (that is how its address is had), but
  the page is not saved by it. There used to be an auto-save (`saveBlocks`)
  with a rollback behind each of these; it is gone. The save takes the server's
  returned row as the new saved page (not the editor's own HTML, §5), then offers
  to delete from Cloudinary exactly the pictures the SAVED page had and the new
  one does not (`ImageDeleteConfirmDialog`; the rule is
  [`lib/blockImageUrls.ts`](./app/lib/blockImageUrls.ts) `removedPictures`: Cloudinary
  URLs only, once each, never one still used by another block). A failed save
  offers nothing and keeps every edit; a picture uploaded in an edit that was
  cancelled is never offered (the orphan scan, §7, finds it). `collectContentImageUrls`
  (`cloudinaryHelper.ts`, server) walks the same URLs through `collectBlockImageUrls`:
  the client cannot import `cloudinaryHelper` (it imports the `cloudinary` SDK, and
  `cloudinaryDeleteSource.test.ts` forbids that import anywhere else).
  `editSession` (a ref bumped when an edit starts or ends) drops an upload that
  finishes after its edit was saved or thrown away.
- **Cancel asks, leaving warns.** "Dirty" = title, blocks or product differ from the
  saved page (`useLeaveGuard<EditData>`; while not editing it watches a constant, so
  it is clean). Quill rewrites stored HTML as it opens it with source `"api"`: that
  goes into the baseline through `patchSnapshot` (its function form updates one
  block) so opening the editor is not "unsaved". "ยกเลิก" when dirty opens a
  `ConfirmDialog` (ทิ้งการแก้ไข / แก้ต่อ). While dirty, `beforeunload` warns and
  `useLinkLeaveGuard(isDirty, guardedNavigate)` (in `LeaveGuard.tsx`) holds back a
  plain left click on a same-site `<a href>` anywhere (the navbar too) and opens
  `LeaveGuardModal`; "บันทึกแล้วออก" saves first and goes to the held link
  (`pendingHref`) only if the save landed. **Not covered: the browser's Back
  button** (no event the page can cancel). Same-page links (any #hash included),
  new-tab, download, modified clicks, mailto and other sites are left alone.
  `/create-content` uses the same hook.
- **`EditorSaveBar`** ([`components/EditorSaveBar.tsx`](./app/components/EditorSaveBar.tsx)):
  fixed to the bottom of the screen, `z-40` — under every dialog (ErrorModal
  z-50, ConfirmDialog z-100, the leave / picture-deletion dialogs z-9999) and
  under SearchableDropdown's open panel (z-9999). A bar covers the corner toast
  at the bottom, so both pages pass `Toast placement="top"` while it shows (the
  showcase page only while editing). Left: a `role="status"` line (uploading > unsaved >
  nothing changed); right: an optional secondary button and the orange primary,
  which is off while saving or uploading. "Uploading" is a picture really on its
  way (`uploadingBlockId` / `addingImage` / `isUploading`) — not
  `galleryUploadingId`, which stays set when a file picker is closed without a file.
  **Room for it is made by the document, not by the page**: a fixed bar takes no space,
  and what comes AFTER the page component (the layout's `BackToTopButton`, the showcase
  page's `Footer`) would stay hidden behind it at the end of the scroll — a `pb-*` on
  the page cannot help. While at least one bar is mounted it sets
  `data-editor-save-bar="<number of bars>"` on `<html>` (counted, so two bars or a
  remount do not clear it early) and its measured height in `--editor-save-bar-height`
  (a `ResizeObserver` keeps it right when the bar wraps on a phone). Two unlayered
  rules at the end of `globals.css` read them: `html[data-editor-save-bar] body`
  pads the bottom by that height (fallback 4.5rem), and `html[data-editor-save-bar]
  .global-admin-bell` lifts the bell (`GlobalAdminBell`'s wrapper carries that class;
  it is fixed bottom-left, z-90) to bar height + 1rem. They are unlayered on purpose:
  the bell's own `bottom-8` / `md:bottom-10` are utilities, and a layered rule would
  lose to them. A page therefore adds **no** bottom padding for the bar. Tests:
  `EditorSaveBar` (the mark, the count, the height), `editorSaveBarCss` (the two rules
  exist and are outside every `@layer`), `GlobalAdminBell` (the class).
- **The block list and the add bar are shared components** (editor steps 3.1 and 3.2, 2026-12), in
  [`components/contentBlocks/`](./app/components/contentBlocks/): `ContentBlockList` (every
  block type — text, image, text-image, gallery, YouTube, spec table — each block's wrapper and its
  ▲ ▼ ✕, the per-block gap control, the empty state), `GalleryViewer`, `AddBlockBar` (the
  six "add block" buttons), `columnSizes.ts` (`COLUMN_PX` + `columnSizes()`) and
  `enlargeIcon.tsx`. They keep **no page state** (step 3.3 adds two UI bits: which block's ⚙ panel and which "+ เพิ่มตรงนี้" row is open): what the page decides (the blocks, edit or
  view, the picture's alt text, which block is uploading) comes in as props, and every
  change goes out through a callback (`onUpdateBlock`, `onBlockText`, `onMoveBlock`,
  `onDeleteBlock`, `onPickPicture`, `onPickGalleryPictures`, `onOpenPicture`; the bar:
  `onAddText` … `onAddYoutube`, `addingImage`). `/showcase/[id]` renders them in view mode (the
  visitor's page) AND in edit mode, with the page's HTML exactly what it was before the code
  moved; `ShowcaseClient` keeps the state, the handlers, the hidden file inputs, the dialogs
  and the save bar. `/create-content` draws its blocks with the same list (next bullet), so a
  change to a block's look is made once. Tests: `ContentBlockList`, `AddBlockBar`, and every
  `Showcase*` test (they render the whole page).
- **Both editors are one editor** (editor step 3.2, 2026-12). `/create-content` has no block
  markup of its own any more: it renders `ContentBlockList` (`editing` always on) and
  `AddBlockBar`, wired to its own state — `onBlockText` is `updateBlock(id, { content })` (no
  snapshot patch: the new page's baseline is empty, so adding a block already makes it dirty),
  `onPickPicture` sets `replacingBlockId` and opens the replace input, `onPickGalleryPictures`
  sets `galleryUploadingId` and opens the gallery input, and `onOpenPicture` is a no-op (a picture
  only opens full screen on the visitor's page). What stays in the page: the upload code, the
  three hidden file inputs (add / replace / gallery, in that DOM order, rendered whether or not
  there is a block), the toast, the leave guard, the save bar and the publish. `imageAlt` is
  `showcasePageTitle(title, selectedProduct)`, else "Profin Lab Scale" — what the real page will
  give its pictures (it used to be `alt="Content"`).
  - **`newBlocks.ts`**: the ONE set of starting values (`newTextBlock`, `newTextImageBlock`,
    `newGalleryBlock`, `newYoutubeBlock`, `newSpecTableBlock`, `newImageBlock(url)`), each with a fresh
    `crypto.randomUUID()` id. A text block starts EMPTY (the editor's Thai placeholder shows);
    nothing starts with "Edit this text" any more, and the text colour is the page's `#111827`.
  - **`deleteBlockQuestion.ts`**: `blockHasContent(block)` (text with any visible text after
    `htmlToText` — `<p><br></p>` and `&nbsp;` are nothing —, a picture, a gallery picture, a
    YouTube link, a spec table with a row to show) and `deleteBlockQuestion(block, { savedLater })`, the Thai question by kind
    ("ต้องการลบบล็อกข้อความนี้ใช่ไหม?", …, the gallery's with its number of pictures), with
    " การลบจะมีผลเมื่อกดบันทึก" added when `savedLater`. On BOTH pages ✕ on a block with nothing in
    it removes it at once; a block with something asks with `ConfirmDialog`. Showcase:
    `savedLater: true`, and its toast "ลบบล็อกแล้ว — กดบันทึกเพื่อยืนยัน" follows every delete (an
    empty block's too). `/create-content`: `savedLater: false` (nothing is saved yet), no toast.
  - **`addBlockButtons.ts` + `BlockStartPanel.tsx`**: the six buttons' icon, name and one-line
    hint are ONE list (`ADD_BLOCK_BUTTONS`) that `AddBlockBar` (small row, "icon name") and
    `BlockStartPanel` (large buttons, 1 / 2 / 3 columns) both read, so their names cannot drift;
    both take the same handlers (`AddBlockHandlers`) and show the same spinner on the picture
    button. **While EDITING with no block**, the panel is shown in place of the list's empty state
    (`ContentBlockList`'s `emptyEditing` prop) and the `AddBlockBar` row is not rendered; with one
    block or more it is the row, as before. The visitor's "ไม่มีบล็อกใดแล้ว" is unchanged. Editor step 4.2 puts a
    template card above the six buttons (its paragraph, below).
  - **`RichTextEditor compact`**: the editing area's minimum height is 56px instead of 150px.
    Used by the TITLE editor of both pages only; without it the class string is exactly what it
    was (the class is chosen between two literal strings, so Tailwind sees both).
  - **`/create-content` is in Thai** ("สร้างเนื้อหาใหม่", the line under it that names the
    publish button — both read `PUBLISH_LABEL` —, the label "หัวข้อ", "พิมพ์หัวข้อ...", "← กลับหน้าแรก",
    "กำลังโหลด..."). It shares the real page's column: `COLUMN_CLASS` / `SAVE_BAR_COLUMN_CLASS`
    are the same classes as `ShowcaseClient`'s container and its `EditorSaveBar`
    `containerClassName`, so a text wraps in the editor as it will on the page — change one,
    change the other. The words "Product" / "content" inside Thai labels ("ผูกกับ Product
    (จำเป็น)", the picker's placeholder) are the showcase page's words too and are left as they
    are.
  - Tests: `newBlocks`, `deleteBlockQuestion`, `BlockStartPanel`, `RichTextEditorCompact`,
    `ContentBlockList` (`emptyEditing`), `createContentSharedEditor` and `ShowcaseEditorStart`
    (the start panel, the question, the starting values, the compact title, the column).
- **Block frame, settings and inserting** (editor step 3.3, 2026-12). Edit mode only: a visitor's page
  is byte-for-byte what it was (a `ContentBlockList` test compares its HTML with and without the add handlers, and
  pins the wrapper's class, `relative group transition-all duration-300 py-2`).
  - **A header row in every block's frame**, in place of the ▲ ▼ ✕ that floated on its corners. Left: the
    block's type, from the ONE constant `BLOCK_TYPE_LABELS` (`addBlockButtons.ts`: "📝 ข้อความ", "🖼️ รูปภาพ",
    "📝🖼️ ข้อความและรูปภาพ", "🖼️🖼️ แกลลอรี่", "▶️ วิดีโอ YouTube", "📋 ตารางสเปก"); it is `min-w-0 truncate`, so on a 390 px phone the
    label gives way and the buttons never wrap. Right, in this order: ▲ ▼ ⚙ ✕, each 32×32 and `shrink-0`, all
    `type="button"`, `aria-label` = `title`. The frame is `p-4 sm:p-6` (it was `p-6`) to leave a phone more room.
  - **⚙ ตั้งค่า** (the block's settings) is closed to start with. It opens a panel in the flow right under the
    header, INSIDE the frame (no portal, nothing to clip), and pressing ⚙ again closes it. The button has
    `aria-expanded` / `aria-controls` and is orange while open; the panel's id is `settings-<block id>` (never
    `block-…`: scripts and tests look for `[id^="block-"]`). It holds: **ขนาดรูป** (image blocks; text-image only
    with a picture), **ตำแหน่งรูป** (text-image: two buttons, รูปอยู่ซ้าย / รูปอยู่ขวา, `aria-pressed` on the
    chosen one, no `imagePosition` = right — this REPLACES the old `SearchableDropdown`, so `ContentBlockList` no
    longer imports it) and **ระยะห่างล่าง** (every block). They used to sit at the foot of each block and next to
    "🔄 เปลี่ยนรูป"; "🔄 เปลี่ยนรูป" and "+ เพิ่มรูปภาพ" stay where they were (an action, not a setting).
    `ContentBlockList` now keeps two bits of UI state, both "the id of the one that is open" (one ⚙ panel at a
    time, one inserter at a time, independent of each other); the blocks themselves are still props and callbacks.
    Both start closed again when `editing` changes (state adjusted while rendering, not an effect): the showcase
    page keeps the list mounted when edit mode ends, so a panel left open would come back open at the next แก้ไข.
  - **"+ เพิ่มตรงนี้"** ([`BlockInserter.tsx`](./app/components/contentBlocks/BlockInserter.tsx)): a thin row above
    EVERY block (the first too) — a dashed line with a small pill — rendered only when the page passes
    `addBlockHandlers` to the list. It is a sibling of the `block-<id>` frame, not inside it. Pressing the pill swaps
    it for the six add buttons (`AddBlockBar` with `beforeId`) and ยกเลิก; choosing a kind of block calls the
    page's handler with the id of the block the row sits above and closes the row; ยกเลิก and Escape close it
    without adding; focus goes to the first button when it opens and back to the pill on cancel.
  - **`beforeId`**: every handler of `AddBlockHandlers` is `(beforeId?: string) => void`. `AddBlockBar` calls
    `props[handler](props.beforeId)` (no prop = `undefined` = the end) and `BlockStartPanel` calls with no argument —
    never `onClick={handler}`, or the click event would be taken for an id. `insertBlockBefore(blocks, block,
    beforeId?)` (`newBlocks.ts`, pure) returns a NEW array with `block` right before the block with that id, at the
    end for no id or an id no block has (deleted meanwhile); both pages add through it, then scroll to the new block.
    A picture goes through a ref (`addImageBeforeRef`): `onAddImage(beforeId)` sets it and opens the file picker,
    and `handleAddImage` / `handleImageUpload` read it ONCE at their start, before the upload's `await`, and clear
    it. A picker closed without a file leaves the ref set, and the next press of any picture button overwrites it
    (the bar and the start panel pass `undefined`, so their picture goes to the end). A place deleted while the
    picture uploads sends the picture to the end.
  - **The bar that adds to the END of the page moved from above the list to under it** (both pages; edit mode with
    at least one block), under the grey line "เพิ่มบล็อกท้ายหน้า". Above the list it would sit next to the first
    "+ เพิ่มตรงนี้", which adds at the START. With no block only the start panel shows. The orange note on the
    showcase page stays at the top.
  - Tests: `newBlocks` (`insertBlockBefore`), `AddBlockBar`, `BlockStartPanel`, `ContentBlockList` (the header, ⚙,
    the rows, a visitor's HTML), `createContentSharedEditor` and `ShowcaseEditorInsert` (insert at a place, a
    picture at a place, the bar under the blocks).
- **Gallery controls and picture descriptions** (editor step 3.4, 2026-12). Edit mode only: a visitor's gallery
  renders as it did (a `GalleryViewerEdit` test pins the thumbnail's classes, `relative w-16 h-16 sm:w-24 sm:h-24 …`,
  and its wrapper, `relative group`, with nothing else inside), except that a picture's alt is its description when it has one.
  - **A tile for every thumbnail.** The picture is `w-24 h-24` at every width (the visitor's is 64 px on a phone), and
    under it a row of three always-visible 28 px buttons (`h-7 w-7`, `type="button"`, `aria-label` = `title`): ◀
    "เลื่อนรูปที่ N ไปทางซ้าย", ▶ "เลื่อนรูปที่ N ไปทางขวา", ✕ "ลบรูปที่ N" (red); N is the 1-based place. ◀ is `disabled` on
    the first picture, ▶ on the last. ◀ ▶ are written `"\u25C0\uFE0E"` / `"\u25B6\uFE0E"` (`ARROW_LEFT` / `ARROW_RIGHT` in
    `GalleryViewer.tsx`): both characters have an emoji presentation, drawn as blue emoji boxes on Windows and phones, and U+FE0E
    asks for the plain glyph, like the ▲ ▼ of a block's header — as escapes, so no invisible character is in the source. The old ✕ was `opacity-0 group-hover:opacity-100`, so it did not exist on a phone. The
    tile carries `data-testid="gallery-tile"` (edit mode only).
  - **"รูปแรก" and the preview are two different things.** The picture a visitor sees first (big) when the page opens is
    the block's `selectedImageIndex`, read as the gallery has always read it (past the end = the last picture, none =
    the first). Its tile has an orange badge "รูปแรก" on the picture's top-left corner, every OTHER tile a button
    "ตั้งเป็นรูปแรก", which MOVES that picture to place 1 and sets `selectedImageIndex: 0` (so the first picture is also
    first in the row). A click on a thumbnail in edit mode only PREVIEWS it in the big box: `GalleryViewer`'s own
    `localIndex` state (the one a visitor's click already used), never `onUpdateBlock`; the previewed tile keeps the orange
    border. The preview starts on "รูปแรก" and goes back to it whenever `editing` flips (state adjusted while rendering, like
    `ContentBlockList`'s open panels — the showcase page keeps the gallery mounted through แก้ไข / บันทึก / ยกเลิก, so a pick made
    before would carry over). After ◀ / ▶ the big box shows the picture that was moved, where it is now; after "ตั้งเป็นรูปแรก"
    place 1; after ✕ the same picture when one before it went, else the place that is left (`previewIndexAfterRemove`).
  - **[`galleryEdits.ts`](./app/components/contentBlocks/galleryEdits.ts)** — the order operations, pure: each takes the block and returns
    the `Partial<ContentBlock>` for `onUpdateBlock` (`{}` for a place that is not there), and never changes its input:
    `moveGalleryPicture(block, index, "left" | "right")`, `makeGalleryPictureFirst`, `removeGalleryPicture`,
    `setGalleryPictureAlt`. `imageUrls`, `selectedImageIndex` and `imageAlts` are kept in step: `selectedImageIndex`
    FOLLOWS ITS PICTURE when pictures move (the moved one, or another that went past it) and is one less when a picture
    BEFORE it is removed — the old ✕ kept the number, so the "first" silently became another picture; it is 0 when the
    first-shown picture itself goes, and never past the end. `imageAlts` is only in the result when the block has some
    (a block with none gets none), padded with "" / cut to the length of `imageUrls` first, then moved or removed with its
    pictures. "ลบรูป" still changes the screen only: Cloudinary is asked after บันทึก, when the page no longer shows the file.
  - **A description for every picture** (the alt text). Two optional `ContentBlock` fields (`app/lib/types.ts`):
    `imageAlt?: string` (image and text-image blocks) and `imageAlts?: string[]` (a gallery, parallel to `imageUrls`;
    shorter is fine = no description for the rest). Edit mode shows
    [`PictureDescriptionField`](./app/components/contentBlocks/PictureDescriptionField.tsx) (label "คำอธิบายรูป", a text input
    `maxLength` 200, a placeholder and a grey hint that says it is optional and what an empty one means; `w-full min-w-0`, so it
    fits a 320 px phone) under "🔄 เปลี่ยนรูป" of an image block and of a text-image block that has a picture, and ONCE under a
    gallery's big box, for the picture being previewed (label "คำอธิบายรูปที่ N", written through `setGalleryPictureAlt`).
    The text goes out as typed (`onUpdateBlock(id, { imageAlt })`; the server trims). A visitor's alt is
    [`pictureAlt(description, fallback)`](./app/components/contentBlocks/pictureAlt.ts): the description when it has text after
    trimming, else exactly what it was — the page's title, and for a gallery `"<title> – รูปที่ N"` (the title alone for the big
    picture of a one-picture gallery); the thumbnails follow the same rule. A page with no descriptions renders the same HTML
    as before (a `ContentBlockList` test compares it). `PictureViewer` (full screen) is not changed. **A description typed and
    deleted again leaves the page clean:** the unsaved-changes bar compares `JSON.stringify` of the blocks, which drops a key whose
    value is `undefined`, so an exactly-empty field sends `{ imageAlt: undefined }` (spaces stay as typed — the server trims), and
    `setGalleryPictureAlt` returns `{ imageAlts: undefined }` once EVERY description is `""` (the block then has none, like a gallery
    that never had any). A saved description that is deleted is still a real change.
  - **The server** (`sanitizeBlocks` in `app/lib/contentStore.ts`): `imageAlt` that is a string goes through `sanitizePlainText`,
    is trimmed and cut to 200 characters, and anything else is removed; `imageAlts` that is an array is cut to 50 elements and
    each is cleaned the same way (an element that is not text becomes "", so the places stay lined up), anything else is
    removed. It feeds `canonicalBlocksJson` too, so sending back a stored description with spaces or tags round it is not a
    change (no revision, no new `lastmod`), while a new description or a new gallery order is. Neither API route picks block
    fields (`POST /api/contents` and `PUT /api/contents/[id]` hand the body to the store whole), and neither page picks them
    when it saves (`PUT` of `/showcase/[id]`, `POST` of `/create-content`), so no other list needed the two names.
  - Tests: `galleryEdits`, `pictureAlt`, `GalleryViewerEdit` (the tiles, the badge, the preview, the field, a visitor's gallery),
    `ContentBlockList` (the field on image / text-image blocks, the alt a visitor gets), `contentStore` (`picture descriptions`),
    `ShowcaseEditorPictureNotes` and `createContentPictureNotes` (what บันทึก / เผยแพร่ send). The helper `thumbnailCrosses`
    (`__tests__/helpers/showcaseEditorPage.tsx`) finds the gallery's ✕ by its name "ลบรูปที่ N", not by "no title".
- **Preview — "👁 ดูตัวอย่าง"** (editor step 3.5, 2026-12). Both editors show the page as a visitor will see it, from the edit as it is
  now, without saving or sending anything; "✏ กลับไปแก้ไข" returns to the editors with everything as it was.
  - **The editors stay MOUNTED and are only HIDDEN.** Each page has `previewing` (state). While it is on, every edit-only part
    carries the `hidden` attribute (display none, and out of the accessibility tree): on `/showcase/[id]` the header (title
    editor and product picker) and the blocks' container (orange note, the editing list, the "เพิ่มบล็อกท้ายหน้า" bar); on
    `/create-content` the whole form column (heading, title and product cards, the three file inputs, the list, the end bar).
    The attribute is not set when `previewing` is false, so a visitor's HTML and the editors' HTML are unchanged (a dump of the
    page before and after is identical). **Why not unmount:** Quill would be rebuilt on the way back — its undo history lost, and its
    HTML re-normalised, which could mark a clean page as changed. The upload code, the leave guard and the save all keep running.
  - **A second list with its own ids.** The preview section draws `ContentBlockList` again with `editing={false}` and the edit's
    blocks. The two lists would both write `id="block-<id>"`, so the list has an optional prop **`blockIdPrefix`** (default
    `"block-"`); the preview passes `"preview-block-"`. Scripts and tests that look for `[id^="block-"]` therefore still see only
    the editors' blocks. Nothing else differs between the preview's list and a visitor's (a test compares the HTML, ids renamed).
    The preview's heading is the visitor's `<h1 className="rich-text text-3xl sm:text-4xl …">` from `richTextHtml(title)`, laid out
    in the same column and paddings (`COLUMN_CLASS` on both pages; `pt-8 sm:pt-12 pb-3 sm:pb-4` for the header, `pt-3 sm:pt-4 pb-6 sm:pb-10`
    for the blocks). The related products, the footer links and the header's แก้ไข / ลบ buttons stay away while editing, preview included.
  - **[`ContentProductBadge`](./app/components/contentBlocks/ContentProductBadge.tsx)** (props: the product id, the products, the language)
    is the product's badge, moved out of `ShowcaseClient` unchanged and used by the visitor's page, the showcase preview (the EDIT's
    product, not the saved one) and the create page's preview — one markup, so the preview cannot drift. A test pins its HTML.
  - **The save bar**: `EditorSaveBar` takes two optional props, `onPreview` and `previewing`. Given `onPreview` a button sits LEFT of
    ยกเลิก: "ดูตัวอย่าง", or "กลับไปแก้ไข" while previewing, `aria-pressed`, off while saving (on while a picture uploads). Below `sm:` only its
    icon shows and the words are its `aria-label`, so a phone's bar is not crowded. Without `onPreview` the buttons are exactly as they were (the wrapping below applies to every bar).
    **A narrow phone:** the row wraps (`flex-wrap`, `gap-x-3 gap-y-2`), the state has `grow basis-24 min-w-0` and the buttons' box `ml-auto`: with less than 6rem left
    the state takes a line of its own ABOVE the buttons, which stay at the right (at 320 / 360 px; measured in Chrome with three buttons the words had
    47 / 87 px and the unsaved state broke into 5 lines); from about 390 px, and on every desktop, it is one row as before. A bar without `onPreview` stays one row.
    The words and icons are ONE set, [`previewLabels.ts`](./app/components/contentBlocks/previewLabels.ts) (icons as escapes: the eye `\u{1F441}`,
    the pencil `\u270F\uFE0F`).
  - **The banner** ([`EditorPreviewBanner`](./app/components/contentBlocks/EditorPreviewBanner.tsx)): an orange-tinted box at the top of the
    preview — "👁 ตัวอย่าง — หน้าตาแบบที่ลูกค้าจะเห็น ยังไม่ได้บันทึก" (create page: "…ยังไม่ได้เผยแพร่") and a "กลับไปแก้ไข" button. It has no
    `role` on purpose: the save bar's `role="status"` must stay the only one on the page.
  - **What ends a preview.** The toggle (bar or banner), scrolling to the top both ways (`window.scrollTo({ top: 0 })`); on the showcase
    page also entering edit mode, leaving it (save, ยกเลิก, discard) and a successful save. A full-screen picture the preview opened
    (the same `PictureViewer`; the create page loads it with `next/dynamic`) is closed with it.
  - **The primary button from the preview** (บันทึก / เผยแพร่เนื้อหา) sends exactly what it sends from the editors (they read the edit's
    state). Every early return that shows a message — no title, a title over 255, no product, an upload still running, no block — first
    LEAVES the preview, then shows its toast / error box and scrolls as it did. The create page's missing-product case scrolls to the
    product card, which is `hidden` while previewing: it leaves with `flushSync`, so the card is on the screen when it is scrolled to.
    A failed request leaves the preview up. A successful publish on the create page navigates away and leaves the preview as it is.
  - Tests: `EditorSaveBar` (the button), `EditorPreviewBanner`, `ContentProductBadge` (the visitor's markup), `ContentBlockList`
    (`blockIdPrefix`), `ShowcaseEditorPreview` and `createContentPreview` (the pages: what the preview shows, the editors still mounted and
    hidden, nothing sent, the state unchanged, the checks, ยกเลิก, the picture viewer).
- **Spec table — "📋 ตารางสเปก"** (editor step 4.1, 2026-12). A sixth kind of block: a product's specifications as a two-column table
  (หัวข้อ and ค่า) with optional group-heading rows. **No schema change** (`contents.blocks` is JSON; `SCHEMA_VERSION` is not bumped).
  - **The data** (`app/lib/types.ts`): `ContentBlock.type` gains `"spec-table"`; `specRows?: SpecRow[]` with
    `SpecRow { label: string; value: string; heading?: boolean }` (the server keeps `heading` only when it is exactly `true`). A `heading` row is a group heading (its text is in `label`, its `value` is
    ""); a normal row with an empty `label` and a `value` is a value-only row (drawn across both columns). A block starts with 3 empty rows
    (`newSpecTableBlock()`), and an editor with no rows at all shows ONE empty row without writing anything.
  - **[`specTable.ts`](./app/components/contentBlocks/specTable.ts)** — pure, no React, so the server may import it: the three limits
    (`SPEC_LABEL_LIMIT` 200, `SPEC_VALUE_LIMIT` 500, `SPEC_ROWS_LIMIT` 200 — `contentStore.ts` reads them from here, the only import of
    `components/` in `app/lib`), the row operations (`emptySpecRow`, `emptySpecHeading`, `updateSpecRow`, `moveSpecRow`, `removeSpecRow`,
    `insertSpecRowAfter` — each returns a NEW array), `parseSpecPaste`, `pasteSpecRows`, and what a visitor sees: `shownSpecRows` (the rows with
    text, junk tolerated) and `specRowsWithContent` (their count — what `blockHasContent` and the delete question use).
  - **[`SpecTableBlock`](./app/components/contentBlocks/SpecTableBlock.tsx)** (props `block`, `editing`, `onUpdateBlock`; no data of its own — every
    change goes out as `onUpdateBlock(id, { specRows })`). **View** (a visitor, the admin's view and the editors' preview — one markup): a
    `<table>` in a rounded, `overflow-x-auto` box; `<th scope="row">` for the label, a heading row is `<th scope="colgroup" colSpan=2>` on orange-50,
    the stripes (`bg-gray-50`) count from the top of each group, so they start again after a heading; the texts are React text (escaped, never HTML);
    a table with nothing to show renders nothing (and since editor step 4.2 `ContentBlockList` does not draw its block at all — see the next paragraph). **Edit:** an input pair per row (stacked below `sm`, side by side from `sm`; a heading row is one wide
    input; **on a phone each row is one unit:** the rows sit in their own list (`gap-3`, `sm:gap-2`) and every row's box has a thin
    `border-gray-200` divider and `pb-3` below `sm` — none from `sm`, none under the last row — and the two inputs of a pair are closer (`gap-1.5`)
    than the rows are; the column heads are hidden there, so **every empty box names itself**: the first row shows the examples
    "เช่น พิกัดน้ำหนัก" / "เช่น 220 g" (a heading that is the first row "เช่น ข้อมูลทั่วไป"), every other row "หัวข้อ" / "ค่า", and a heading
    "หัวข้อกลุ่ม"), `maxLength` 200 / 500, ▲ ▼ ✕ on every row (28 px, `aria-label` = `title`: "เลื่อนแถวที่ N ขึ้น/ลง", "ลบแถวที่ N"), "+ เพิ่มแถว" and
    "+ เพิ่มหัวข้อกลุ่ม" (both disabled at 200 rows, title "ครบ 200 แถวแล้ว"), and a grey line saying a paste from Excel makes rows. **Enter** never submits:
    in a label it moves to its value; in a value or a heading it adds an empty row after and puts the cursor in its label (not while an input method —
    Thai, Chinese, Japanese — is confirming a word). **Paste:** a clipboard with several lines, or any tab (rows copied from Excel or a web table),
    becomes rows (`parseSpecPaste` → `pasteSpecRows`: blank lines dropped; a line with a tab = its first cell is the label and the other non-empty
    cells, joined with a space, the value; else a line with ":" = the text before the first ":" and the text after it; else the whole line is the label;
    the row pasted into is replaced when it is empty, else the rows go after it; never more than 200 rows — existing rows are never cut); a paste that is
    one line without a tab (a single cell, which Excel ends with a line break) is left to the browser. **Row keys:** rows have no ids, so the editor keeps its own local keys in state (made again, while
    rendering, when the page hands over a different number of rows), so a row moved with ▲ ▼ takes its inputs with it; the cursor is put back on the
    pressed arrow only when that button had it (Safari does not focus a clicked button), an arrow that cannot move any more hands it to the other one,
    and ✕ puts it in the label of the row that took the place.
  - **Wiring:** `ADD_BLOCK_BUTTONS` has a sixth entry (📋 "เพิ่มตารางสเปก", hint "หัวข้อกับค่า 2 ช่อง วางจาก Excel ได้"), `AddBlockHandlers` gains
    `onAddSpecTable`, `BLOCK_TYPE_LABELS["spec-table"]` is "📋 ตารางสเปก", `BlockInserter` / `BlockStartPanel` / `AddBlockBar` read the one list so
    they show it without code of their own (`BlockInserter` maps the new handler), `ContentBlockList` draws `SpecTableBlock` (before the YouTube `else`),
    both pages add it through `insertBlockBefore` (`ShowcaseClient`: `addSpecTableBlock`; `/create-content`: `addBlock(newSpecTableBlock(), beforeId)`).
    `blockHasContent` is true for a table with a row a visitor would see; the delete question is "ต้องการลบตารางสเปกนี้ (N แถว) ใช่ไหม?"; a table
    with nothing in it is deleted at once.
  - **The server** (`sanitizeBlocks`): `specRows` that is an array is cut to 200 rows and each row cleaned — `label` and `value` through
    `sanitizePlainText` and trimmed (so `<5 g` and `&` stay as characters and no tag survives), cut to 200 / 500, anything that is not text becomes ""; `heading`
    is kept only when it is exactly `true`, and a heading's `value` is ""; `specRows` that is not an array is removed. It feeds `canonicalBlocksJson` too, so
    sending back a stored table with spaces round its texts is not a change (no revision, no new `lastmod`). Neither API route nor either page picks
    block fields, so no other list needed the new name. **Search:** `getContentTextIndex` also reads `JSON_EXTRACT(blocks, '$[*].specRows')` (an array of
    arrays, one per spec table) and adds every label and value to the content's texts, so searching "220 g" finds the product whose table says so.
  - Tests: `specTable`, `SpecTableBlock`, `addBlockButtons`, `newBlocks`, `deleteBlockQuestion`, `AddBlockBar`, `BlockStartPanel`, `ContentBlockList` (the
    spec-table block), `contentStore` (`spec tables`, `a spec table`, `spec table rows`), `ShowcaseEditorSpecTable` and `createContentSpecTable` (the pages:
    add, add at a place, type, paste, save / publish body, the preview).
- **Template and empty blocks** (editor step 4.2, 2026-12). Two things, no schema change: a template an admin starts a product's page from,
  and a rule that a visitor never sees an empty picture box.
  - **The product-page template.** `productPageTemplate()` (`newBlocks.ts`) returns five NEW blocks (new ids every call, nothing shared
    between two calls), in this order: a text block `<h2>จุดเด่นของสินค้า</h2><p><br></p>`, an empty gallery (the product's pictures), a text
    block `<h2>ข้อมูลทางเทคนิค</h2>`, a spec table (its three empty rows) and a YouTube block. `<h2>` is what the editors' heading picker
    writes (`header: [false, 2, 3]` in `RichTextEditor`; the page has its own h1, its title). **What the real Quill does with them**
    (`RichTextEditorTemplateRealQuill`): the second block loads as it is and nothing is reported; the first loses its empty paragraph —
    Quill reports `<h2>จุดเด่นของสินค้า</h2>` ONCE, with the source "api" (not "user"), and then rests. Nothing keeps re-normalising, and
    the template is an ordinary unsaved change: `onBlockText` patches the saved baseline only for block ids the baseline has, and none of
    the new blocks is in it.
  - **The start panel.** `BlockStartPanel` takes an optional `onUseTemplate`. Without it the panel is exactly as it was (heading
    "เริ่มจากเลือกบล็อกแรก", the six buttons; a test pins its HTML). With it: the heading is "เริ่มสร้างหน้านี้", the FIRST button is a wide
    orange card (✨, "เริ่มจากแม่แบบหน้าสินค้า" and one line saying what is in it), then a grey "หรือเลือกบล็อกแรกเอง" and the six buttons
    in their own grid; while a picture uploads (`addingImage`) the card is `disabled` too. Both pages pass it as `startFromTemplate`
    (`/create-content`, and `ShowcaseClient` through `setEditBlocks`): it adds `productPageTemplate()` to the blocks (with no block the
    page's blocks ARE the template) and scrolls to the first block. It is ONE change: the page is unsaved, ยกเลิก and the leave guard
    ask, บันทึก / เผยแพร่เนื้อหา send the five blocks.
  - **A visitor never sees an empty box.** In VIEW mode (`ContentBlockList` with `editing` off: a visitor, the admin's view mode and the
    editors' preview) a block with nothing a visitor would see is NOT drawn — no wrapper, no id, no gap below. The one rule is
    `blockShownToVisitor(block)` in [`blockShownToVisitor.ts`](./app/components/contentBlocks/blockShownToVisitor.ts) (pure; with
    `hasBlockText` / `hasBlockPicture`; it reads the same `hasText` / `hasValue` / `specRowsWithContent` as `blockHasContent`, so what ✕
    calls "something in it" and what a visitor is shown cannot disagree): a text block is ALWAYS drawn (an empty one as it ever was); a
    picture block needs a picture; text + picture, some text or a picture; a gallery, a picture; a spec table, a row to show; YouTube
    (and any kind this code does not know, which the list draws as YouTube), a link. A text + picture block with text and no picture is its
    text alone — the same `visitorText(block)` markup a text block and the text side use, full width, no picture column and no
    "ยังไม่มีรูปภาพ" box (the box is gone from the list in view mode; `GalleryViewer` still has it for edit mode). **"The first
    block" now means the first block DRAWN:** the list maps over `drawn` (= `blocks` in edit mode, the filtered list in view mode), so the
    eager picture (`blockIndex === 0`) and the gallery's `isFirstBlock` belong to the first block a visitor SEES. Edit mode draws every
    block, as before: the empty boxes there are the "+ เพิ่มรูปภาพ" targets. The empty state "ไม่มีบล็อกใดแล้ว" still depends only on
    `blocks.length === 0`, so a page whose blocks are all empty shows a visitor nothing at all.
  - Tests: `newBlocks` (`productPageTemplate`), `BlockStartPanel` (the card; the HTML without it pinned), `blockShownToVisitor`,
    `ContentBlockListEmptyBlocks` (the HTML of a list of full blocks pinned byte for byte in `__tests__/components/fixtures/contentBlockListView.html`,
    made with the list as it was before this step; the skipped blocks, text alone, "first", edit mode), `RichTextEditorTemplateRealQuill`,
    `ShowcaseEditorTemplate` and `createContentTemplate` (the pages: the card, the five blocks, unsaved, ยกเลิก / leave, the save / publish
    body, the preview).
- **/create-content needs a product**: a publish with none picked is refused before it
  takes its lock — no POST, a Thai toast, the picker's card scrolled into view.
  Tests: `ShowcaseEditorSave`, `ShowcaseEditorLeave`, `ShowcaseClientSaveBlocks`,
  `ShowcaseTextImageDelete`, `ShowcaseSmallPictureWarning`, `EditorSaveBar`,
  `editorSaveBarCss`, `LeaveGuard`, `LeaveGuardLinks`, `blockImageUrls`, `createContentSubmit`
  (the helper `__tests__/helpers/showcaseEditorPage.tsx` renders the editor page).

### 12. i18n strings
Add UI copy to [`app/i18n/translations.ts`](./app/i18n/translations.ts) and read
it with `useT()` / `useLanguage()`. Don't hardcode user-facing strings in
components.

### 13. ใบ Job — the printed service job sheet (schema v38)

**It is a piece of paper.** The office fills it in from data the system already
holds, prints it, the technician carries it to the customer's site, writes what
he did on it **by hand**, and the customer signs it **with a pen**. The signed
paper comes back and is filed in a folder. Nothing is scanned, uploaded or
signed on a screen — there is no signature pad and no attachment step, by the
owner's explicit decision.

| Piece | Where |
| --- | --- |
| Builder + A4 sheet + PDF download | `app/service-job/page.tsx` (the form, and the save-first พิมพ์ / ดาวน์โหลด PDF buttons); the A4 sheet itself is `app/service-job/JobSheetPaper.tsx` + `jobSheetParts.ts` (the pure parts) on the shared `SheetPaper` (§8g) |
| What is missing, the bar and the pop-up (S.1) | `app/service-job/jobChecks.ts` (pure), `app/components/MissingListBar.tsx`, `app/components/RequiredDialog.tsx` |
| Register of issued sheets, and the **only** ปิดงาน button | `app/service-job/saved/page.tsx` |
| Closing (the work done per machine) and the PDF of a finished sheet | `app/service-job/CloseJobDialog.tsx`, `useFinishedJobPdf.tsx`; shared with the builder: `WorkTextBox.tsx`, `jobSheetShared.ts` |
| Store | `app/lib/serviceJobStore.ts` |
| Number (`JOB<DDMMYY>-NN`, shared `used_docnos` ledger) | `app/lib/serviceJobNumber.ts` |
| Routes | `app/api/service-jobs/` (`route.ts`, `[id]/`, `[id]/complete/`, `[id]/cancel/`) |

Tables: `service_jobs` (one row per sheet), `service_job_equipments`
(`PRIMARY KEY (jobId, equipmentId)` — that composite key is what makes the same
machine twice on one sheet impossible *by structure*, not by an if-statement a
future form can forget) and, since v71, `service_job_contacts` (`PRIMARY KEY
(jobId, customerId)`, `sortOrder`, an index on `customerId`; no foreign key — see
"The people under the main contact are saved" below). `service_logs` gained `equipmentId` + `jobId` with a
**UNIQUE `(jobId, equipmentId)`**, and its `scheduleId` became nullable, because
a walk-in repair is a real visit with no appointment behind it.

> ⚠️ **SERVICE HISTORY IS WRITTEN WHEN THE JOB IS CLOSED, NEVER WHEN THE SHEET IS
> ISSUED.** This is the rule someone will "simplify" away. `createJob` writes
> **zero** `service_logs` rows; `completeJob` writes one per machine, with
> `serviceReportNumber = jobNo`, and closes the linked appointment — all in one
> transaction. A sheet that was printed and never taken is not a visit, and a
> service record claiming otherwise can never afterwards be told apart from a
> true one. Closing twice writes nothing extra (row read `FOR UPDATE`, the flip
> is `WHERE status = 'issued'` and a zero-row result stands down, and the UNIQUE
> index is the last line).

> ⚠️ **Nothing in this feature touches `customer_equipments.calibrationDate`** —
> the store never issues a write against that table at all, and two tests assert
> it. The work description is handwriting on paper, or free text typed on closing; the system cannot know
> whether the visit was a calibration or a five-minute lamp check, and guessing
> would push the next calibration reminder out — silencing an alert that should
> ring (see §Recent Changes, calibration reminders).

Two more rules that look like styling and are not: **the serial number is never
typed onto the sheet** (it is read off the chosen `customer_equipments` row; the
only box for it is "+ เครื่องใหม่", which registers a machine first — below), and **the sheet's blank areas are the product** — the งานที่ทำ
column stays empty unless the office typed something for that machine before
issuing ("งานที่ทำ typed by the office", below), the description block is *ruled* — real bordered lines, not
a gradient, because "Background graphics" is off when the owner prints (unlined
paper makes handwriting drift) — and the number of ruled lines grows as the
machine table shrinks so a one-machine sheet does not print a third of an A4 page
as unusable white. `scheduleId` is a plain id + index, **never an FK**: deleting
the appointment must leave the sheet whole (`getJob` LEFT JOINs it and reports
`scheduleExists: false`).

**The paper (2026-12-17, the owner: "ออกแบบใบจ๊อบใหม่ทั้งหมด ให้ใช้ฟอนต์และหน้าตา
คล้ายๆ กับใบเสนอราคา แต่เป็น function ใบจ๊อบ").** The sheet is
[`JobSheetPaper.tsx`](./app/service-job/JobSheetPaper.tsx) on the shared
`SheetPaper` (§8g, "The sheet machinery is shared"); *what* it prints is the pure,
unit-tested [`jobSheetParts.ts`](./app/service-job/jobSheetParts.ts), and
`service-job/page.tsx` no longer draws or paginates anything — it hands the form's
data to `<JobSheetPaper ref={paperRef} … />` (the machines as `{ productName,
serialNumber }`, the serial always the machine row's own).
- **Look.** CS ChatThai, the quotation's purple `#462279`, the new PROFINLAB logo
  ABOVE our name, the title ใบบันทึกงานบริการ, **nothing in English** (no "SERVICE
  REPORT", no English company name), **one paper** (no copy, no ต้นฉบับ / สำเนา
  word) and **no totals box** (no money on a job sheet).
- **Details** (the ruled box): เลขที่ — the number the server minted, or
  "— ออกเลขที่เมื่อบันทึก —" until the first save (the ledger's *preview* is never
  printed) —, วันที่เข้าบริการ (dd/mm/yyyy) and ช่างผู้ปฏิบัติงาน. The date and the
  technician are `blank` rows: left empty, each prints as a **line to write on**
  (`.bn-blank`), never an empty gap.
- **Customer:** the company, then ONE "ผู้ติดต่อ คุณ… โทร. …" line per contact
  (the คุณ is display only).
- **Machine table** (`bn-docs bn-job`): ลำดับ / ชื่อเครื่อง / หมายเลขเครื่อง / งานที่ทำ,
  one row per machine in the picked order, each **17 mm tall** (at least), the งานที่ทำ cell
  **blank** — or the note the office typed, below — with a rule down its left edge. With many machines the table runs
  over a second sheet, the heading repeated; the signature always goes with a
  listed machine (§8g, `closingWithLastRow`).
- **Ruled area** under the table — "รายละเอียดงานที่ทำ / หมายเหตุ": **at least
  `descriptionLines(n)` lines** (12 down to 3 as machines are added, 8.5 mm each),
  and on the *closing* sheet grown into the room above the signature, **up to
  12** (`ruledNote.fillTo`). In jsdom nothing is measured, so a test sees exactly
  `descriptionLines(n)`.
- **ONE signature block**, the customer's — ในนาม <company>, ผู้รับบริการ, a วันที่
  line — signed and dated by hand (no picture, no date printed). The technician's
  block was removed on purpose (2026-09).
- **A cancelled sheet** is stamped ยกเลิก (`job-void-mark`); an issued or a closed
  one is not.
- **On paper.** The paper is the print root. **พิมพ์** and **ดาวน์โหลด PDF** both
  go through ONE gate (`saveBeforePaper`) — save first, refuse in Thai with no
  number — so a sheet is never printed or downloaded under a number the ledger
  never minted. พิมพ์ then waits for the paper (`prepareForPrint`) and calls
  `window.print()`, the title reading `ServiceJob-<number>` so "Save as PDF"
  suggests the PDF's name. The PDF is `paperToPdf` of `[data-testid="job-paper"]`
  (the quotation's exporter; no hand-made pagination any more), saved as
  `ServiceJob-<number>.pdf`. Ctrl+P prints the paper straight off the screen, so an
  *unsaved* sheet prints with the "— ออกเลขที่เมื่อบันทึก —" placeholder — accepted;
  the buttons are the saved route. Tests: `serviceJobSheet.test.tsx` (the page),
  `jobSheetPaper.test.tsx` (the paper), `lib/jobSheetParts.test.ts` (the parts).

**As easy as the quotation (step S.1, 2026-12-17; the owner: "ใบงานบริการด้วยทำให้ใช้งานง่ายเหมือนใบเสนอราคา").** The purchase order's wiring (§8i, P.1–P.2) on this
page; every rule above — the serial never typed, the งานที่ทำ column blank, the ruled area, issuing writes no history, the server's number, save-first — is untouched.
- **A click on the paper jumps to the box that makes it.** `jobSheetJump(input)` (`jobSheetParts.ts`, pure) is the paper's `jump`; `JobSheetPaper` takes `jumps` (default
  false) and passes it (memoised) only when true. `buyer` → "customer"; the three rows of the ruled box (`details`, label and value) → "jobNo", "jobDate", "technician";
  `tableHead` → "machines"; `tableRows` — each machine's row key `m<i>` → `machine:<equipmentId>`, the row "ยังไม่ได้เลือกเครื่อง" (key `none`) and a machine with no
  `equipmentId` → "machines"; `signatures` → ["customer"]. Nothing on the ruled area or the logo. The machine input gained an OPTIONAL `equipmentId` (the page passes it; it
  is never printed). `SheetPaper` learned `tableHead` / `tableRows` for this (§8g, `SheetPaperJump`).
- **The page** (`page.tsx`; ids `job-section-customer|info|machines`, `job-company`, `job-contact`, `job-date` (the DatePicker's `id`), `job-technician`, `job-add-machine`, and per
  machine `<li id="job-machine-<equipmentId>" tabIndex={-1}>`). `jumpTo(target, fieldId?)` sets a FRESH `focusRequest`; the focus effect (the PO's) focuses
  `getElementById(id) ?? getElementById(section)` and scrolls it to the centre. "customer" → the company box, or the contact box once the company is chosen and the
  contact is not; "jobNo" → the info SECTION only (the number is the server's: nothing editable is focused); "jobDate", "technician", "machines" (the add-machine dropdown, which
  is `disabled` until a contact is chosen — the scroll still lands), `machine:<id>` → that card. `onSheetClick` (not while text is selected) reads `closest("[data-jump]")`;
  the paper sits in `#job-paper-live` (class `job-preview-live` with the PO's hover hint under `.job-preview-live [data-jump]`) and gets `jumps={!locked}` — a closed or cancelled
  sheet has no `data-jump` at all.
- **What is missing** — [`jobChecks.ts`](./app/service-job/jobChecks.ts) (pure, never throws on odd values; `JobProblem` IS `QuoteProblem`; the input is structural
  `{ companyId, customerId, jobDate, machines: { equipmentId, serialNumber }[], mainContact?: { name, phone } }` — the page hands it the contact's name and phone from the customer
  list, and none while that list has not arrived). `jobBlockers` is what holds a save, a print and a PDF back — exactly the four rules of the old toast: no company
  (key `company`, target "customer"), no contact (`contact`, "customer"), no date or one that is not a real yyyy-mm-dd (`jobDate`, "jobDate"), no machine (`machines`, "machines").
  `jobProblems` = the blockers, then each picked machine whose register row has no serial (`serial:<equipmentId>`, target `machine:<equipmentId>`, "เครื่องที่ N: ไม่มีหมายเลขเครื่องในทะเบียน
  (แก้ได้ที่หน้าจัดการลูกค้า)"; a machine with no usable id is keyed `#<n>`), then the MAIN contact with no phone (`contactPhone`, "customer", "ผู้ติดต่อ <name>: ไม่มีเบอร์โทร (แก้ได้ที่หน้าจัดการลูกค้า)").
  Those two only WARN. The technician is NEVER a problem (blank is on purpose: the paper prints a line to write on); an ADDITIONAL contact's phone is not asked about.
- **The bar** — [`MissingListBar`](./app/components/MissingListBar.tsx), generic and with NO money (`QuoteSummaryBar` without its figures; that one is untouched): sticky at the bottom of the form column,
  `idPrefix="job"` → `job-missing-bar`, `job-missing-list`, `job-missing-complete`; "ข้อมูลครบแล้ว", or one button "ยังขาด N อย่าง" that opens the list, each entry a jump
  (`jumpToProblem(p)`: the box from the problem's KEY — `boxOfProblem` — plus the red marks). Not shown while locked. **Red marks** are the PO's scheme: `marksFor` = `docKey` (`jobId || "new"`) once the
  admin was sent to a problem; while it is the sheet on screen, every box whose key is in the CURRENT problems wears `PROBLEM_BOX` (the company, contact, add-machine dropdowns' buttons, the machine
  card; the date's wrapper `job-date-box` gets a red ring) and a `PROBLEM_TEXT` line `data-testid="problem-<key>"`. Everything fixed, a locked sheet, or a save (the sheet then has an id) ends the marking.
- **The pop-up** — [`RequiredDialog`](./app/components/RequiredDialog.tsx) (the PO's `PoRequiredDialog` generalised, §8i; `intro` here "ก่อนบันทึก พิมพ์ หรือดาวน์โหลดใบงาน ต้องมี"): the blockers
  with ไปกรอก (→ `jumpToProblem` of the first) and ปิด, no "go on anyway". It replaced the toast ("กรุณาเลือกบริษัทลูกค้า"…).
- **When it asks** — `requestAction("save" | "print" | "pdf")` stands in front of the three buttons (the save button's text is unchanged), on a sheet that is NOT locked:
  a blocker → the pop-up and nothing happens; else a warning AND this press WILL SAVE → the ConfirmDialog "ยังขาดข้อมูลบางอย่าง" ("ใบงานนี้ยังขาด N อย่าง", the first 8 as "• …",
  "…และอีก M อย่าง", "จะ<บันทึก|พิมพ์|ดาวน์โหลด>ต่อเลยก็ได้ หรือกลับไปแก้ก่อน"; บันทึกต่อ / พิมพ์ต่อ / ดาวน์โหลดต่อ, or กลับไปแก้ → nothing saved + `jumpToProblem` of the first); else straight on.
  "Will save" is `savesBeforePaper` — `!locked && (isDirty || !jobId)`, the very condition of `saveBeforePaper` — or the save button, which always saves. So **reprinting a saved,
  unchanged sheet never asks**, and a **locked sheet (closed / cancelled) never asks and never blocks**. Going on calls `runAction` directly, so the save inside print and PDF does not ask twice;
  `save()` itself keeps a defensive blocker check (it opens the pop-up instead of the old toast), which also covers the leave guard's save (its button is disabled with a blocker).
- Tests: `lib/jobChecks.test.ts`, `lib/jobSheetParts.test.ts` (`jobSheetJump`), `pages/jobSheetPaper.test.tsx` (`jumps`), `pages/sheetPaperTableJump.test.tsx`,
  `components/MissingListBar.test.tsx`, `components/RequiredDialog.test.tsx`, `pages/serviceJobJump.test.tsx` (the ids, the clicks on the paper, the bar and the red marks, the pop-up on
  save / print / PDF, the question on a new or changed sheet and never on a reprint, a locked sheet). `serviceJobSheet.test.tsx`: the contact fixture now has a phone (a save with the
  main contact's phone missing asks), and the "validation problem" test reads the pop-up.

**The form like the quotation's (step S.2, 2026-12-18; the second half of "ใบงานบริการด้วยทำให้ใช้งานง่ายเหมือนใบเสนอราคา").** The purchase order's step P.5 (§8i) on `page.tsx`;
every rule above, and every id, `aria-label` and test id of S.1, is untouched.
- **Numbered sections.** The three cards are the quotation's `SECTION` with `SectionHeading` (the round orange badge, `data-testid="section-badge"`, `aria-hidden`):
  1 ลูกค้า (`job-section-customer`), 2 ข้อมูลใบงาน (`job-section-info`), 3 เครื่องในใบงานนี้ (`job-section-machines`; its "N เครื่อง" count is the heading's `actions`). The boxes wear
  the shared `formStyles`: `LABEL` on every label, `PICKER` on every dropdown (the red `PROBLEM_BOX` appended as before), `INPUT` on the technician, `DATE_INPUT` on the DatePicker
  (the red ring is still the `job-date-box` wrapper's, now `rounded-lg`), `HINT` on the small print. The local `inputCls` / `labelCls` are gone.
- **Edit / preview tabs below xl** (the PO's and the quotation's, copied): `view` state, a `role="tablist"` "มุมมอง" with `#job-tab-edit` / `#job-tab-preview` (`aria-controls` the two
  panes `#job-edit-pane` / `#job-preview-pane`, roving `tabIndex`, ←/→/Home/End), in the toolbar (`xl:hidden`; below sm the toolbar is `max-sm:contents` and only the strip is
  `max-sm:sticky`). The other view is hidden by CLASS only — the form `max-xl:hidden`, the paper's pane `max-xl:fixed max-xl:-left-[10000px] max-xl:top-0 max-xl:w-[900px]
  max-xl:invisible` — **never display:none: the paper measures its own copy to cut its sheets.** `switchView` remembers the page's scroll in each view and `useLayoutEffect([view])`
  goes back there; `jumpTo` (a click on the paper, the bar's list, the pop-ups' ไปกรอก and กลับไปแก้) calls `switchView("edit")` first (an unknown target does nothing, so it does not
  switch either). At xl and up nothing changes.
- **A locked sheet keeps its look**: the same two-column grid (`data-testid="job-layout"`, `xl:grid-cols-[420px_1fr]`, `items-start`) with the form read-only (disabled fieldsets, the
  amber notice, no bar) beside its paper — it is NOT centred like a viewed PO — so it has the tabs too, opening on แก้ไข (the notice and the read-only form). It has no jumps, so a click
  on its paper never switches the tab.
- **The paper's column** (`#job-preview-pane`) keeps `overflow-x-auto xl:sticky xl:top-[90px] xl:max-h-[calc(100vh-100px)] xl:overflow-y-auto`; the tab strip is `xl:hidden`, so the
  toolbar is no taller at xl and the 90 px still clears it.
- **Printing.** The paper's print root is `position: absolute` (§8g, `PAPER_PRINT_CSS`) — placed against the nearest positioned ancestor — and a print page is narrower than xl, so
  in the แก้ไข view the pane would be `position: fixed` at -10000px *while printing* and the paper would land off the page. The page's `<style>` therefore has
  `@media print { #job-preview-pane { position: static !important; left/top/width: auto; max-height: none; overflow: visible } }`, the quotation's `#quote-preview-pane` rule.
- Tests: `pages/serviceJobLayout.test.tsx` (S.2: the numbered headings and badges and the shared styles; the tabs — classes, keys, scroll memory, a jump from the preview back to
  แก้ไข by a click on the paper and by the pop-up's ไปกรอก, the toolbar, the print rule; the paper's sticky classes; a locked sheet's layout, tabs and no jumps).

**"+ เครื่องใหม่" — a machine not bought from us, added from the sheet
(`NewMachineForm.tsx`).** The button (`job-new-machine`) under the add-machine
dropdown, and the same offer under the dropdown's "ไม่พบข้อมูลที่ค้นหา"
(`SearchableDropdown`'s optional `noResultsAction`, which passes the search text
as the name), open an inline form: name (required) and serial (required unless
"ไม่มี / อ่านหมายเลขไม่ได้" is ticked). It `POST`s `/api/admin/equipments` with
the MAIN contact of the moment of the press, `productId: "_custom"` (stored
`""`), `ownershipSource: "customer_owned"`, `warrantyAlertEnabled: false`; the
row joins the page's machine list and the sheet. The machine stays in the
register — removing it from the sheet deletes nothing.
- **Same serial first.** `serial-check` plus the machines already loaded (the
  lookup is advisory and splits on commas), trimmed and case-insensitive; matches
  are offered ("ใช้เครื่องเดิม") beside "เป็นคนละเครื่อง เพิ่มใหม่".
- **A late answer** goes on the sheet only if the contact is the same and the
  sheet is not locked (`sheetRef`); the machine is registered either way.
- The button is off only on a locked sheet. With no main contact the press opens
  nothing: a toast says what to choose and `jumpTo("customer")` goes to the box
  (no red marks). It works while the register loads — that answer (or its
  failure) is merged with the rows already on the page, never replacing them.
- A machine added with the box ticked is not warned about for the rest of the
  visit (`serialNotExpected` in `jobChecks`' input); reopened later it warns as
  usual. Tests: `pages/serviceJobNewMachine.test.tsx`.

**Another company, no contacts left over (2026-12-20).** `requestCompany` (`service-job/page.tsx`) changes the company at once when no machine is
picked and now clears `additionalContacts` as well as the main contact — `applyPartySwitch` (a machine is picked, after the question) always did —
so company A's people never print on company B's sheet. Picking the company already chosen changes nothing. Test: `serviceJobSheet.test.tsx`
("changing the company with no machine picked").

**"งานที่ทำ" typed by the office (schema v73; the owner's order).** Each machine card of the form has an optional textarea (`job-work-note-<equipmentId>`). What is typed prints in that
machine's งานที่ทำ cell (line breaks kept: `white-space: pre-line`, scoped to `.bn-docs.bn-job`); blank prints as before, 17 mm for the technician's pen.
- **Column** `service_job_equipments.workNote TEXT NULL` (read as `""`). Removed with its machine. Closing never changes it (a reprint must match the paper the customer signed).
- **Contract** — `ServiceJobInput.workNotes?: Record<equipmentId, string>`: **`undefined` = the caller does not know about notes, an edit leaves the saved ones alone** (an older open tab;
  the upsert then does not name `workNote`); a map is the full replacement for the sheet's machines (missing = empty). Something that is not a map reads as no key. Keys are looked up as own properties.
- **Limits** in [`lib/serviceJobNote.ts`](./app/lib/serviceJobNote.ts) (page, API, store): 500 characters and 10 lines after CRLF → LF and trimming the ends. Longer is **refused** in Thai, never cut.
  The page holds a save / print / PDF back with a toast and jumps to the box (`holdBackForNotes`).
- **Page** — `workNotes` is in `formData` and every `setSnapshot`, and `save()` always sends it.
- **Paper** — long notes make rows taller, so the reserved ruled lines give way (`reservedLines`, `jobSheetParts.ts`): a note's printed lines are estimated (breaks + wrapping at ~38 characters),
  and one line is given back per 1.6 beyond the 3 that fit a 17 mm row, never below `MIN_DESCRIPTION_LINES`. With no notes the count is `descriptionLines(n)`.

**The work done, recorded on closing (no schema change).** ปิดงาน on `/service-job/saved` opens [`CloseJobDialog`](./app/service-job/CloseJobDialog.tsx): the confirm's warning, then one
box "สรุปงานที่ทำ (ไม่ใส่ก็ได้)" per registered machine, prefilled with its `workNote` (same limits as above). ยกเลิก and ลบ keep `ConfirmDialog`.
- **Dialog** — the sheet is loaded from `GET /api/service-jobs/[id]` (the close button waits; a failed load offers ลองใหม่ and still closes, sending no `results`). A failure keeps the
  typed text and shows the server's sentence; Esc / ยกเลิก ask once before dropping changed text; a backdrop click does nothing; it is keyed by the sheet's id. After success the same
  dialog offers "⬇️ บันทึก PDF", and stays although the list reloads behind it.
- **Contract** — `POST …/complete` takes an optional `results: Record<equipmentId, string>` (not a map = absent). `completeJob` writes each machine's `service_logs.resultDetails`: with
  `results`, exactly that machine's text (`""` when missing or cleared); without, `workSummary` if given, else the machine's `workNote`. Over the limits = a Thai 400 before anything is
  written. One transaction, idempotent and replay-safe as before: closing a closed sheet writes nothing (a second set of texts is not saved).
- **Closed elsewhere** — `completeJob` answers a closed sheet with `alreadyClosed: true`: the dialog then says the typed texts were NOT saved (kept readable) unless every returned `workDone` equals what it sent (its own retry). A sheet no longer `issued` when the dialog loads gets no boxes and no ปิดงาน.
- **Read back** — `ServiceJobEquipment.workDone` is this sheet's own log of the machine (`LEFT JOIN service_logs` on `jobId` + `equipmentId`), `null` when there is none;
  `listJobsForEquipment` summaries carry it too (`listJobs` does not), and `EquipmentDetailsModal` shows "งานที่ทำ: …" under a closed sheet. ⚠️ Logs linked to an appointment are
  removed with it (`fk_sl_schedule` is `ON DELETE CASCADE`), and `workDone` is then `null`.
- **PDF of a finished sheet** — "⬇️ PDF สรุปงาน" on a completed row (and the dialog's button), [`useFinishedJobPdf`](./app/service-job/useFinishedJobPdf.tsx): the sheet, companies,
  customers and company profile fetched fresh (a missing sheet, list or customer fails it; only the profile has a fallback), `JobSheetPaper` with `printable={false}` mounted off-screen
  (never `display:none`), `paperToPdf` of that element, saved as `ServiceJob-<number>-สรุปงาน.pdf`. The งานที่ทำ cell is `workDone`, else `workNote`. One at a time. The builder's own
  พิมพ์ / ดาวน์โหลด PDF still print the sheet as issued (`workNote` only).
- Tests: `pages/serviceJobClose.test.tsx`, `lib/jobSheetShared.test.ts`, `lib/serviceJobStore.test.ts` ("the work done, per machine"), `api/serviceJobs.test.ts`,
  `components/EquipmentDetailsModal.test.tsx`, `pages/serviceJobWorkNote.test.tsx` ("the sheet as issued").

**The people under the main contact are saved (schema v71; the owner decided it on 2026-12-20).** The "ผู้ติดต่อเพิ่มเติม" picked under the main contact
used to be on the screen and the paper only: reopen the sheet and they were gone, so a reprint differed from the paper the customer had signed. They are now part of the document.
- **Table** `service_job_contacts (jobId VARCHAR(36), customerId VARCHAR(255), sortOrder INT, PRIMARY KEY (jobId, customerId), INDEX idx_sjc_customer (customerId))` — **ids and print order
  only**: the name and phone on the paper are read live from `customers`, exactly as the main contact's are. The composite key makes the same person twice impossible by structure; no
  foreign key (like the rest of the group). Sheets issued before v71 have no rows — they were never saved with people, so they reopen with none.
- **Contract** — the same as `customEquipments`: `ServiceJobInput.additionalContactIds` **`undefined` = "this caller does not know about them" and an edit leaves the saved list alone; `[]`
  clears it.** `sanitizeJobBody` keeps an absent key (or `null`) as `undefined`, a non-array as `[]`, otherwise each id cleaned and blanks dropped — and does **not** cut the list.
  `normalizeInput` drops blanks, repeats (keeping the first) and the sheet's own main contact silently; more than `MAX_ADDITIONAL_CONTACTS` (20) is refused in Thai ("ใบงานบริการหนึ่งใบใส่ผู้ติดต่อเพิ่มเติมได้ไม่เกิน 20 คน"), never cut, so a sheet
  cannot quietly leave somebody off the paper. A person who is not in `customers` is refused in Thai ("ไม่พบผู้ติดต่อเพิ่มเติมที่เลือกในระบบ", `assertContactsExist`, on the transaction's connection, in
  `createJob` before the number is claimed — a refused sheet burns none — and in `updateJob`). The server still does **not** check that a person belongs to the company (as for the main contact).
- **Writes** — `createJob`: one multi-row `INSERT … ON DUPLICATE KEY UPDATE sortOrder = VALUES(sortOrder)` (`writeContacts`, re-runnable because `withTransaction` may replay the callback) after the
  machines. `updateJob`, only when the key was sent: delete the rows not in the new list (`customerId NOT IN (…)`; an empty list → `DELETE … WHERE jobId = ?`), then upsert the order. `deleteJob` deletes the
  sheet's rows in the same transaction. `completeJob` / `cancelJob` do not touch them (they return `getJob`). A closed or cancelled sheet is still refused before any person is written.
- **Reads** — `getJob` reads them beside the machines (`Promise.all`): `service_job_contacts JOIN customers ORDER BY sortOrder, customerId`, leaving out an id equal to the sheet's own `customerId` (an edit by a
  caller that sent no list may have made one of them the main contact; the paper must not print the same person twice). `ServiceJob.additionalContactIds: string[]` is always an array. `listJobs` summaries do not carry them.
- **The page** — `additionalContacts` is in `formData` (the leave guard's fingerprint, `JSON.stringify`, so **every `setSnapshot({…})` on the page must have exactly the keys of `formData`, in the same
  order** — a difference makes a clean sheet look changed and saves it again before every print), is always in `save()`'s body (`[]` when none — only an explicit empty list clears), and `adopt()` sets it from the
  saved sheet (`[]` for an answer without the key). Adding or removing one (or putting one back in another place) is a change, so a print or a PDF saves the sheet first; a reopened, untouched sheet — closed or cancelled ones too — shows the
  chips, prints the people, and never asks or saves. The × stays hidden on a locked sheet.
- **A person on a sheet cannot be deleted** — `DELETE /api/customers/[id]` refuses a customer who is in `service_job_contacts` (see §5c "Deleting").
- Tests: `lib/db.test.ts` (v71), `lib/serviceJobStore.test.ts` ("additional contacts"), `api/serviceJobs.test.ts`, `api/customers.test.ts` (DELETE), `lib/deleteBlockers.test.ts`, `api/linksRoutes.test.ts`,
  `lib/customersLinkHelpers.test.ts`, `pages/customersSafety.test.tsx`, `pages/serviceJobSheet.test.tsx` ("additional contacts are part of the sheet").

### 14. SEO — public pages, links and metadata

**Metadata: every public page uses [`pageMetadata()`](./app/lib/pageMetadata.ts).**
Next merges metadata *shallowly*: a page without its own `openGraph` shares the
root layout's — og:url and og:title of the **home page**, which is what LINE and
Facebook showed when someone shared /about — and a page *with* its own
`openGraph` loses the file-based image (`app/opengraph-image.tsx` is merged only
at the segment it lives in). `pageMetadata` sets title, description, canonical,
Open Graph (with the image) and Twitter together. Give it the bare title: the
root template appends " | Profin Lab Scale" (writing the brand too gave /catalog
and /document a doubled brand). Keep descriptions ≤ 160 characters — Google
drops the rest; the home page's is `SITE_META_DESCRIPTION` (the long
`SITE_DESCRIPTION` is for JSON-LD). There is no `keywords` meta: Google ignores it.

**Rich text in plain-text places goes through `htmlToText()`** (`lib/stripHtml.ts`),
not `stripHtml`: sanitize-html stores `&` as `&amp;`, so stripHtml alone put
"&amp;" into `<title>`, descriptions, alt text and slugs. Structured data is
rendered with `jsonLdHtml()` (`lib/jsonLd.ts`, escapes `<`).

**Product links go straight to the content page** — `productHref()` in
[`lib/productLinks.ts`](./app/lib/productLinks.ts), fed by
`getProductsData().contentIdByProduct` (public products only; built per request
from `getAllContentsMeta`, cached under the `products` tag every content write
busts). `getProductsData` catches failures **outside** its cache, like
`getCompanyInfo`: its entry has no TTL, so a cached fallback used to pin an
empty catalog until someone edited a product. `/showcase/product/[id]` is
only a gateway for products without a content page; its redirect stays
**temporary (307) on purpose** — where a product leads can change, and browsers
cache a 308 forever.

**The crawlable catalog.** The old home page showed 9 products at a time and
filtered in the browser, so most product pages had no link from anywhere but the
sitemap; the home page now shows the categories (each a crawlable link) and a few
recommended products, and these pages carry every product:
- `/products` — every category and product; linked from the footer on every page
  and from the home page's category sheet.
  **It is also the search.** The home page's box and the one in `/products`' header
  are the same component, `CatalogSearchForm`: a `next/form` to `/products?q=…`
  (it works without JavaScript). The page itself stays
  ISR and reads no `searchParams`, so its HTML always holds every product link (what
  search engines read). `ProductCatalogBrowser` (client) draws it: a tiny child,
  `QueryReader`, inside its own `<Suspense fallback={null}>`, is the only caller of
  `useSearchParams()`; it hands `cleanQuery(q)` up in a **layout effect** — before
  the first paint — so a visitor arriving with `?q=` sees the results at once and
  never the full list first (the server render has no query).
  **Typing searches by itself.** The names need no request; the text of the product
  pages is fetched once (see "It also searches what each product's pages say" below).
  `ProductCatalogView` gives the box
  `onSearch` / `onSubmitSearch` (the home page's `HomeSearch` gives its own, below). `SEARCH_DELAY_MS` (500 ms,
  `lib/catalogSearch.ts`) after the last key the box calls `onSearch` with the
  cleaned words, unless they are the ones asked for already; Enter and the button
  call `onSubmitSearch` at once, always, in place of the navigation to
  `/products?q=…` (the input is blurred, so a phone's keyboard closes).
  `ProductCatalogBrowser` turns both into the address with the History API:
  `window.history.pushState` for the first search after the whole catalog (Back
  gives the whole catalog again), `replaceState` for a search that follows another
  and for clearing the box (Back does not step through half-typed words);
  `productsSearchPath` (`lib/catalogPaths.ts`) writes it as a plain form would.
  Next's router picks both up, `useSearchParams` follows and `QueryReader` hands the
  new query up — every product is in the page already, so nothing is fetched. The
  link "ดูสินค้าทั้งหมด" is still a real `<Link href="/products">`; its `onNavigate`
  shows the whole catalog at once with `pushState`, and a Ctrl/middle click still
  opens a tab. The input is **uncontrolled** (a ref, never `value=`) and is never
  rewritten while somebody types, trimming included: words typed before React
  started are not wiped when the page hydrates (they are searched for once it is
  alive), and the caret never jumps. It is written only when the `query` it is given
  changes to something that was not asked for (Back, a link). The box does **not**
  hold back while a keyboard is composing a word: Android composes every Thai word,
  so the search would never run. The form has no `key`, so its element and its focus
  stay while the results change, and the browser's own X is hidden
  (`[&::-webkit-search-cancel-button]:hidden`). In `ProductCatalogView` the box is the
  first thing in the header, ABOVE the heading — the heading and the line under it
  change length with a search (on a phone the box once jumped 125 px), and the box
  must not move under a typing finger — and the count and the nothing-found lines
  sit in ONE `<div role="status">` that is always in the page for `/products` (empty
  without a search), so a screen reader hears the new count. With a query
  `ProductCatalogView` shows the heading `ผลการค้นหา “{q}”`, the count, a link to all
  products and ONE grid of the products found (`lib/catalogSearch.ts`: every word
  must match, in titles / category names / descriptions of all three languages,
  title matches first; a word of 3+ letters or digits also matches with `-`, spaces
  and the like left out, so `dls07` finds `DLS-07`; a known misspelling of a brand
  in the data, `OHUAS`, is read as `OHAUS` on both sides, as a whole word only;
  the query is always shown as text, never as HTML). Nothing found: the message, a hint, the way to all products
  and the contact block. A category page has no search.
  **It also searches what each product's own pages say** (`/showcase/{id}`), which
  `/products` does not carry. `GET /api/catalog-search`
  (`app/api/catalog-search/route.ts`: `force-static`, `revalidate = 60`, no session,
  cookie or header read — the same answer for everybody, so the CDN keeps it) returns
  `catalogIndex()` (`lib/catalogIndex.ts`): `{ sections, contentIdByProduct, texts }`.
  `texts[productId]` is the content's title and every text body
  (`getContentTextIndex()`: `JSON_EXTRACT(blocks, '$[*].content')` — and the labels and values of the spec tables' `specRows` —, `htmlToText`, cached
  under the `products` tag, `revalidate: 300`) plus each full description the card cuts
  (`BLURB_LENGTH`), all through `searchableText`. Only PUBLIC products get one, so a
  hidden or pending-delete product is nowhere in it; a failed text read is logged and
  gives `{}` (the names still work). It is one small file and not a search on the
  server: fetched once, then every search is instant and works on a bad connection.
  Being static, `GET` takes no parameter and passes no request to `withRoute` (§2: Next
  gives a static route a proxy that throws when read on the newer Node, and the build fails).
  `useCatalogIndex` (`app/hooks`) holds ONE copy per page load at module level
  (`useSyncExternalStore`); `load()` is the only thing that requests it — two at once are one
  request, a copy under 60 s old is left alone, an older one is refreshed in the
  background and stays in use meanwhile or if that fails; a failed request (network,
  non-200, wrong shape, or no answer in 20 s — `AbortSignal.timeout`, body included, so a
  lost connection does not leave "searching the details" on screen) leaves it null, `loading`
  false, says nothing, and the next
  `load()` tries again. `ProductCatalogBrowser` calls `load()` when the box gets the focus
  (`CatalogSearchForm` `onFocus`) and when the page has a query; it passes only
  `index.texts` on (the products are the page's own).
  **The home page's box shows a short list under it** (`components/home/HomeSearch.tsx`,
  client, `HomeCategories` uses it in place of the bare form). It is
  `CatalogSearchForm` with `onSearch`, `onSubmitSearch`, `onFocus` and `busy`, in a
  `relative` box. `SEARCH_DELAY_MS` after the last key it keeps the words and, when the
  focus is inside the box, calls `load()` and opens a panel under it with the first 5 of
  `searchCatalog(index.sections, query, index.texts)`: a link each (`productHref`,
  `prefetch={false}`: five pages for nothing on every pause) with a 48 px picture, the
  title on ONE line (its line breaks are spaces) and the category's name under it, then
  ONE link "ดูผลทั้งหมด {n} รายการ" (`productPages.seeAllResults`, the full count) to
  `productsSearchPath(query)` — on screen, so Next loads that page ahead by itself and
  Enter is quick. While the copy is on its way the panel says `productPages.searching`;
  nothing found: `noResults` and its hint, no link; the copy could not be loaded: only a
  link to the results page, which can still search. Enter or the button:
  `startTransition(() => router.push(productsSearchPath(words)))`; `pending` is the
  form's `busy` (the button says `productPages.searching`, `aria-busy="true"`, the phone's
  magnifier pulses, and it stays pressable). It closes on Escape (`preventDefault`, since
  Chrome empties a search box on Escape; a second Escape is the browser's), on a
  `pointerdown` outside (a listener on `document`, only while the panel is open), when the
  focus goes to an element OUTSIDE it, on a press on a link and on an emptied box. **A blur
  with no `relatedTarget` must not close it**: Safari does not focus a link that is pressed,
  and closing then removes the link before the click lands. The focus or a click on the box
  opens it again while there are words. The links are ordinary links in a plain list (Tab,
  Ctrl-click), not an ARIA listbox; the arrow keys are a shortcut on top (ArrowDown from the
  box goes to the first link, up and down move between them, ArrowUp on the first goes
  back). ONE live region (an `sr-only` `role="status"`) says searching, the count or
  nothing found, so nothing is spoken twice.
  **Only a person who is in the box gets the list.** A browser may put old words back
  into the box on a reload or on Back (Firefox does), and the box then searches half a
  second after the mount with nobody there; likewise somebody may click away within the
  half second. `handleSearch` remembers the words either way, but calls `load()` and opens
  the panel only when `wrapperRef.current.contains(document.activeElement)`; the focus
  coming later (`handleInputFocus`) opens it with those words. Words typed before React had
  started still work: the box is `document.activeElement` though React heard no focus
  event. Enter remembers its words too (`handleSubmit` sets the query), so the box, pressed
  again while the page is on its way, lists what was submitted and not an older search.
  **The panel is brought into sight.** An effect, run while it is open and whenever the
  view or the query changes (the "searching" line becoming the list), measures it against
  `window.visualViewport` (on a phone, the part above the keyboard; the window without it)
  and calls `window.scrollBy(0, by)` with `by = min(hidden, room)`: `hidden` is the panel's
  bottom + 16 px of air − the visible bottom, `room` is the box's top − (the visible top +
  `TOP_CLEARANCE`, 112 px: the fixed bar and some air). So the box never slides under the
  bar and nothing moves when the panel is in sight. No `behavior` is passed: globals.css
  makes page scrolling smooth and leaves a person's own setting alone.
  `CatalogSearchForm`'s input has `autoComplete="off"`: Chrome's own list of old entries for
  a field called `q` would cover the panel and take the arrow keys.
  `searchCatalog(sections, query, texts)` has a fourth tier, last: every word is in a
  name, category or short description OR in the text, at least one only in the text — so
  the products found by name come first. `texts` is read with `Object.hasOwn`. A word is
  looked for in a text by other rules than in a name, because the texts are long and
  mostly English ("iso" must not find "comparison", "ยา" must not find "ขยาย"): a word
  that starts with a Latin or Greek letter or a digit must start at a word start (3+
  letters/digits: a prefix, "calib" finds "calibration"; 1–2: the whole word, "ph" finds
  "pH meter", not "phase") and is found as written and, when it has a letter, with the
  punctuation ignored (`d882` finds `D-882`, `iso9001` finds `ISO 9001`, `500n` finds
  `500 N`; `0.01` finds `0.01` and never `001`); any other word (Thai, Chinese) is a plain
  "contains" with 3+ letters, marks and digits (Han: 2). One RegExp per word per search,
  every character written as `\u{…}`, no look-behind (older Safari), only single optional
  characters (no backtracking on a 100-character query over 100 KB). While the texts are
  on their way and nothing is found by name the status region says
  `productPages.searchingDetails` instead of "nothing found"; the ones found by name show
  at once and the rest are added after them.
  **The admin's product tools live here too.** `ProductsAdminView` (client) wraps
  the catalog and returns it
  untouched — no extra element, no request, no manager code — until `useAuth()` says
  an admin is there (false on the server render and the first paint). Then it shows
  a top area (`AdminHomeButton`, the one `h1` "จัดการสินค้า", and the switch
  จัดการสินค้า / หน้าที่ลูกค้าเห็น) and, first, `ProductManager`, loaded with
  `next/dynamic` + `ssr: false` so its code (and the editor behind it) never reaches a
  visitor. **An admin who arrives with a real `?q=` (the home page's box sends
  admins there too) starts on หน้าที่ลูกค้าเห็น, the results, not on the tools**;
  what they pick afterwards beats the address, and arriving that way is no switch (no
  refresh). Once the address has had a real query while they are on the page, the
  customer's view stays their starting view (`hasSearched` state, set while
  rendering): the box searches while they type, and clearing it takes `?q=` off the
  address, which must not throw them to the tools. The address is read only in
  `AdminTools`, inside its own `<Suspense>` —
  never in the prerender, never for a visitor. `ProductManager` fetches `GET
  /api/products` (every product, hidden too) and
  `GET /api/products/categories` once, together, then renders `<Products>`
  (no section title, no link to `/products`, small top padding in classes) over a promise made
  once per loaded result (it reads it with `use()`). A failed, non-OK or non-list
  answer shows a Thai message with ลองใหม่ — never an empty list. It keeps the
  content map from its first render: `<Products>` calls `router.refresh()` after a
  category is renamed or deleted and after a reorder (not after hide / publish /
  delete), which hands it a new map object, and a reload for that would cover the
  admin's work with the skeleton. **The switch to หน้าที่ลูกค้าเห็น calls
  `router.refresh()`** (in the click handler; only that switch — not on mount, not
  on the way back, never for a visitor): the catalog it shows is the server's copy
  from when the page was opened, and hide / publish / delete in the manager do not
  refresh it, so without this the admin would see a product they just hid or
  deleted still there. The top area's vertical padding sits on an outer div, with
  `section-wrapper` alone on an inner one: `globals.css` has an unlayered
  `.section-wrapper { padding: 0 1.5rem }`, which beats Tailwind's `py-*` / `pt-*` on
  the same element (`ProductsAdminView.test.tsx` checks both component sources).
  The create / edit product forms return to `/products` (`PRODUCTS_PATH`), and the
  admin panel has the card "จัดการสินค้าหน้าเว็บ" for it.
- `/products/{id}-{slug}` — one per category with ≥ 1 public product (else 404).
  The id identifies the page; the slug (English name, `lib/catalogPaths.ts`) is
  for reading, and a stale slug **308s** to the current one. ISR with
  `generateStaticParams() → []`, so the build needs no database.
- `/services/{slug}` — one per home-page service row. The copy lives in
  `translations.ts` (`servicePages.pages`), the list in `lib/servicePages.ts`.
  Every claim in it is taken from copy the site already made (the service rows,
  `SITE_DESCRIPTION`, the Organization JSON-LD) — **add facts only from the
  owner**, never invent certifications, years or numbers.
- Each `/showcase` page links "สินค้าที่เกี่ยวข้อง" (same category first,
  `lib/showcaseSeo.ts`) and its category page — built from **public products
  only**, even for an admin. Its title adds the product's Thai/English names
  when the content title is only a model number; image alt text is that title.
- Data for these pages is converted to plain text and clipped on the server
  (`lib/catalogPages.ts`) — see "Page weight" above.
- `/showcase/[id]` is **ISR (`revalidate = 60`), not force-dynamic.** It is
  the page search results send visitors to, and force-dynamic made every view
  a server render no CDN could hold. Every content, product, category and
  revision-restore write calls `revalidateTag("products")`. The page reads
  tagged data (`getAllProducts` / `getAllCategories` / `getAllContentsMeta`),
  so an edit shows at once and 60 s is only the backstop. ⚠️ **Keep a
  `products`-tagged read in this page:** `getContent` itself is uncached, so
  without one a content edit would wait out the 60 s. What only an admin may see
  is rendered **only in Draft Mode** (§10). `adminSession()` does not even read
  the session outside it, so the cached copy never depends on who asked: a
  hidden product's page is a 404 in it, and the edit picker lists public
  products only. `ShowcaseClient` is keyed on the copy it was given
  (`adminView`), since it seeds its state from props once. When it has a
  copy made for the other kind of viewer, it calls `router.refresh()` once
  per mount, after the login check settles. That covers a copy prefetched
  before logging in, an admin's copy kept in the tab after logging out, and a
  session that lacked Draft Mode until `/api/auth/me` restored it. `__tests__/pages/showcasePayload.test.tsx` and
  `__tests__/components/ShowcaseClientViewerCheck.test.tsx` pin this.

**The site is Thai until a visitor picks another language** (`LanguageContext`).
The language is client-side state on one URL per page — the server always
renders Thai — and it used to be guessed from `navigator.language` after
hydration. Googlebot renders as an en-US browser, so every page it indexed
turned English under a Thai `<html lang>`, title and description. Only a
language the visitor chose (saved in `localStorage` `idkt-lang`) is applied
now; never re-add a guess. Indexing English/Chinese separately would need
per-language URLs and hreflang — not built.

**The maintenance overlay is part of the HTML** of the pages it covers
(`MAINTENANCE_BLOCKED_PATHS`: `/`, `/contact`, `/catalog`) — `app/layout.tsx`
passes the flag down, so a visitor never reads the page first. ⚠️ Vercel's
cached copy of the home page (ISR) is rendered with the path **`/index`**:
`usePathname()` says `/index` on the server and `/` in the browser (the live
page's flight data reads `"c":["","index"]`). Match a page with
`isMaintenanceBlockedPath()` (`lib/maintenanceConfig.ts`), never the list alone.
Matching the list left the overlay out of the home page's HTML, and the
browser's first render, overlay shown, no longer matched it: React threw the
whole server-rendered page away and drew it again on every visit (hydration
error #418, found 2026-11-07 by a headless-browser pass over the live site).
`__tests__/components/MaintenanceOverlay.test.tsx` renders it as `/index` and
hydrates it as `/`.

**The admin's reminder** (`MaintenanceBanner`, logged-in admins only, every page
while the mode is on) is one slim line centred at the bottom edge: `z-30`, under
the bell (which starts 32px up), the bottom bars (`z-40`, which hide it) and every
dialog; not clickable, not dismissable, not printed. It was a box at the top right
and covered real buttons.

**A service-area business.** Customers never come to the premises: the
equipment is delivered and serviced at theirs, anywhere in Thailand. Its
Google Business Profile hides the address, and the site must say the same:
the Organization JSON-LD (`ProductsJsonLd`) is `["Organization",
"LocalBusiness"]` — never "Store", a shop people walk into — with
`areaServed: "TH"` and no `hasMap`; the contact page shows the address as
text with no map. The address itself stays (it is on every quotation and
invoice). No `geo` either. With the map gone nothing frames Google, so the
CSP `frame-src` allows YouTube (video blocks) only.

**Image sitemap.** Each sitemap URL lists the pictures that page shows
(`images`, through `lib/sitemapImages.ts`), so product photos reach Google
Images: `/products` every public product photo, a category page its own,
`/showcase/{id}` its blocks' pictures (`getContentImageIndex` — JSON_EXTRACT
of `imageUrl` / `imageUrls`, never the bodies; cached under `products`),
`/catalog` the covers of shown catalogs. ⚠️ Next writes `<image:loc>` WITHOUT
escaping it, so a URL with `& < > " '` is left out — one would make the whole
sitemap unreadable. A failed image read costs a page its pictures, never its
place in the sitemap.

**Sitemap.** No `lastModified` on static pages (it was "now" on every fetch,
which Google learns to ignore). Content pages use **`contents.updatedAt`**
(schema v43) — stamped by `updateContent` only when a column it writes actually
changes (the same rule as its revision snapshot), backfilled from `revisions`,
NULL = fall back to `createdAt`. It is also the Article's `dateModified`.

**PDF catalogs.** `robots.ts` allows `/api/documents/proxy` (the rest of `/api/`
stays disallowed) so the catalogs' text can be indexed; `/document/[id]` links
the PDF plainly for crawlers, and the `download=1` copy sends
`X-Robots-Tag: noindex` (same file, second URL).

**The /catalog page** (`app/catalog/`). One centred column, `mx-auto max-w-5xl`,
holds the breadcrumb, the header (navy h1 and intro in the look of `/products`)
and the list, so they share a left edge. The list is a `ul` of
`flex flex-wrap justify-center gap-8` and each card an `li` a third of the row
from `lg`, a half from `sm`, the whole row on a phone (the widths are
`calc`s that count the gaps) — three to a row, and an incomplete last row is
centred. A cover is a portrait, so it is shown **whole**: an `aspect-[4/5]` box
on a soft ground, the picture inside an inset box with `object-contain` and a
`drop-shadow` filter (not `shadow-*`: the image box is bigger than the picture),
and a `sizes` so a phone does not fetch a full-width picture. The card is ONE
link: the title (an h2) holds a `Link` stretched over the card with
`after:absolute after:inset-0`, opening `/document/[id]` in the **same tab** (the
viewer has a back arrow to `/catalog`; no `target="_blank"`). The two buttons
"เปิดดู" and "ดาวน์โหลด PDF" are always visible (there is no hover-only hint, so a
phone sees them) and sit above the stretched link (`relative z-10`); the
download is `documentDownloadUrl` from `lib/documentLinks.ts` with
`rel="nofollow"`. The admin's hide/show button and the "ซ่อนอยู่" badge are
`z-20`, beside every link and never inside one (no `<a>` in an `<a>` anywhere).
`loading.tsx` mirrors this layout. Under the list, `catalog/layout.tsx` renders
**`CatalogContact`** after `{children}`: a peach box "ต้องการราคาหรือคำแนะนำ?" with
the quotation link (`/contact`), the LINE button (`useLineContact` +
`LineQrModal`, as the home page's last call) and the company phone through
`PhoneText` (no phone line when the setting is empty). It follows the Footer's
maintenance rule (`hideContact = maintenanceOn && !isLoggedIn`): the layout reads
the flag on the server and the box renders nothing for a visitor while it is on;
the maintenance-mode removal deletes the prop with the check.

**The viewer page** (`app/document/[id]/`). Same brand as `/catalog`: navy
(`--brand-navy`) and orange (`--brand-orange`, with NAVY words, hover
`--brand-orange-hover`), no blue anywhere. The top bar (`page.tsx`) holds, in
order: a bordered **back pill** to `/catalog` ("แคตตาล็อกทั้งหมด" from `sm` up, the
arrow alone in a 44x44 square on a phone; `aria-label="กลับไปหน้าแคตตาล็อก"`),
the navy h1 (still `line-clamp-1` + `min-w-0`, so a long title gives way, not
the buttons), then three buttons that share `BAR_BUTTON` (`min-h-11`, `shrink-0`,
`whitespace-nowrap`, `rounded-[10px]`, an orange focus ring; the display class is
kept OUT of the shared string because "เปิดไฟล์ PDF" is `hidden lg:inline-flex`).
"เปิดไฟล์ PDF" is the crawler link, a navy outline shown from `lg`; the download is a
navy outline too, the word from `sm` up and the icon alone on a phone
(`aria-label="ดาวน์โหลด PDF"`, `rel="nofollow"`); and the **quote button**, the
primary — orange, a `Link` to `/contact`, "ขอใบเสนอราคา" from `sm` up and the
shorter "ขอราคา" on a phone, so back square + title + download icon + the button
fit a 320px screen. The quote button follows the Footer's maintenance rule: the
page reads `isMaintenanceMode()` beside the document and the session and omits
the button when `maintenanceOn && !session` (this route is not in
`MAINTENANCE_BLOCKED_PATHS`, so the page applies the rule itself; the
maintenance-mode removal deletes the check). `PdfViewerClient`'s toolbar is navy
with the normal font (no `font-mono`), the zoom buttons are at least 36px
(`bg-white/10`) with an orange focus ring, and both loading spinners are orange.
The drawing of the pages (`LazyPage`, `lib/pdfViewerSizing.ts`) is untouched.
Tests: `__tests__/pages/documentViewerLooks.test.tsx`.

**Hiding a catalog** (schema v48, `documents.isPublished`, default TRUE). A
hidden catalog does not exist for a visitor: not on `/catalog`, not at
`/document/[id]` (404, title included), not in the sitemap, not in the public
`GET /api/documents`. The one rule is `isDocumentPublic` in
`documentStore.ts`. An admin sees every catalog, the hidden ones marked, and
switches one with `PATCH /api/documents/[id] { isPublished }` — from the card
on `/catalog` or on `/documents`. `/catalog` is ISR like `/showcase/[id]`
and follows the same rule: the admin's copy is rendered **only in Draft Mode**,
the session is read only there, and `CatalogClient` is keyed on the copy and
refreshes once when it holds the other viewer's. **The PDF proxy follows it
too**: `/document/[id]` links its PDF through `/api/documents/proxy` for
crawlers, so a PDF belonging only to hidden catalogs is a 404 there for a
visitor — matched on the FILE (the URL's last segment, the upload's random
id), because Cloudinary serves one file with or without its /v123/ version,
with transformations and with any query string — and is served to an admin with
`Cache-Control: private, no-store` so no shared cache keeps it. A copy the CDN
already holds from before the hiding lives out its `s-maxage` (a day at most —
the same window as a deleted document). It is a visibility rule, not a privacy
boundary: the file stays public on Cloudinary, and when the catalog list cannot
be read the proxy serves the PDF rather than failing every catalog. Not a
revision, and a revision restore never changes it (`updateDocument` does not
write the column).

**Content images** render through `ResponsiveImage`: Cloudinary resizes and
re-encodes them from the URL (`lib/cloudinaryUrl.ts`, `f_auto,q_auto,c_limit,w_…`
+ srcset), the stored URL never changes, and if the resized URL fails (an
account with strict transformations) the image falls back to the original.

**A content picture opens full screen** (`components/PictureViewer.tsx`): a
gallery picture sits in a box at most 512px high, so an A4 page (text) was too
small to read. The showcase page (`ContentBlockList` / `GalleryViewer`, §11) shows a "ขยายภาพ" button on the gallery's big box
(and a small round icon on each `image` / `text-image` block's picture — a
wrapper carries the `imageWidth` %, the picture fills it), plus a click on the
picture itself; **not in edit mode**. The viewer is loaded with `next/dynamic`
(`ssr: false`) only when pressed, and is mounted outside every clickable element
(React events bubble through a portal). It draws the picture at (nearly) its own
size — `cloudinaryResized(url, 4000, "q_auto:best")`, original URL as the
fallback — sized by real `width` / `height` and moved with a translate, **never
`transform: scale` / `will-change`** (the browser would enlarge an already-drawn
small copy and the text goes blurry). The maths is `lib/pictureZoom.ts` (fit
≤ 2×, zoom relative to fit up to `max(4, 2 / fit)`, clamped pan); zoom buttons,
wheel (non-passive), `+ − 0`, pinch, double tap (detected from `pointerup`, one
path for mouse and touch), drag when zoomed, swipe at fit, ← →. It closes with
Esc / ✕ and tells the gallery the picture last looked at. Texts are
`translations.pictureViewer`.
**A small picture is warned about on upload** (`lib/pictureSize.ts`): the chosen
file is measured in the browser with `createImageBitmap` while it uploads; a
longer side under 1000px gives an amber `Toast type="warning"` (8s) —
"{usual words} — ภาพนี้เล็ก (595×842) ขยายแล้วอาจไม่ชัด" in the showcase editor
(the usual words are "เปลี่ยนรูปแล้ว (ยังไม่ได้บันทึก)" and its two siblings, since
an upload no longer saves the page), the warning alone in `/create-content`. The upload and the save never depend on
it (no `createImageBitmap`, an unreadable file or a stalled browser → no warning).
Content pictures only.

**The /showcase/[id] column widens with the screen** (`ShowcaseClient.tsx`):
max-w-4xl, then lg max-w-5xl, xl max-w-6xl, 2xl max-w-7xl (the 1280px of
`.section-wrapper`). That gives 960, 1088 and 1216px of content. It was one
864px column on every screen, which left a large monitor mostly empty. Header
and blocks share the container. Every image `sizes` there comes from
`COLUMN_PX` through `columnSizes()` (`components/contentBlocks/columnSizes.ts`), so a photo is fetched as wide as it is
shown. Change the container and you must change `COLUMN_PX` with it — and the same classes in
`/create-content` (`COLUMN_CLASS`, `SAVE_BAR_COLUMN_CLASS`), which uses the real page's column
so its text wraps as it will on the page. The product badge under
the title is a box (`rounded-xl`), not a pill: product titles are often
several lines (brand / type / model).

**Public pages on a phone** (admin pages are desktop-only by design). Rules
the public pages follow; `__tests__/components/MobileLayout.test.tsx` pins them:
- **Screen heights use `svh` / `dvh`, never `h-screen` / `100vh`.** On a
  phone 100vh is the height WITHOUT the browser's bars. The home Hero (laid
  out from the bottom) put its buttons under the toolbar, and the PDF viewer
  and the phone menu had their bottoms out of reach. The Hero is `min-h-svh`
  with no max height, so a short screen grows it rather than cutting the top.
  **Always keep the 100vh value as a fallback** and apply svh/dvh through
  `supports-[height:100dvh]:`. Chrome < 108, Safari < 15.4 and older in-app
  browsers drop a bare `h-dvh`. Without the fallback the `/document` column
  had no height at all, and its PDF viewer collapsed.
- **Every section the menu links to (`/#services`, `/#products`) carries
  `scroll-mt-20 md:scroll-mt-24`**, the fixed bar's height. The phone padding
  is smaller than the bar, so an anchor jump otherwise lands with the heading
  under it. `/#products` is the home page's category section
  (`home/HomeCategories.tsx`, padding `py-14 min-[760px]:py-24`); its skeleton
  (`HomeCatalogSkeleton`) has the same id, scroll margin and padding, and
  `MobileLayout.test` compares the two.
- **The full menu shows from `lg` (1024px)**, the menu button below that. It
  needs about 1,000px (6 links + language), and from `md` it crowded an iPad
  held upright. While the phone menu is open the page behind it does not
  scroll, and widening to desktop closes it.
- **Phone numbers are `tel:` links** (`PhoneText` → `lib/phone.ts`
  `phoneParts`): each number in the company phone field, extension kept on
  screen but not dialled. Only a number of a real Thai shape is linked
  (landline 0[2-7]+7 digits, mobile 0[689]+8). "02-123-4567-8" (4567 or 4568)
  would otherwise dial a wrong number. `toThaiE164` moved to `lib/phone.ts`, because client
  components need it, and is re-exported from `settingsStore`.
- **The PDF viewer draws each page as wide as it is shown, and only pages
  near the screen** (`lib/pdfViewerSizing.ts`, `PdfViewerClient` → `LazyPage`).
  A page not drawn yet is a box sized by page 1. Once a page has loaded, its
  box keeps that page's own proportions, also after the canvas is dropped, so
  a landscape page in a portrait catalog does not leave a gap or jerk the view.
  The device pixel ratio is capped at 2, and lower when zoomed far, to keep
  one canvas under iOS Safari's limit. It used to draw every page at scale
  1.5 and shrink it with CSS: on a phone, canvases several times the screen,
  for every page of a catalog at once. 100% means fit to width.
- **Section spacing is smaller on a phone** (`py-16` and `mb-12` where the
  desktop has `py-28`/`py-48` and `mb-20`/`mb-24`). Desktop values start
  at `md`.

---

## Database (`lib/db.ts`)

- A single pooled connection, TLS required. **`connectionLimit: 3` and
  `maxIdle: 3` must stay equal** — with `maxIdle < connectionLimit`, mysql2's
  eviction timer tears down surplus sockets after every request, so a page that
  opens several connections at once pays a full ~1s+ TiDB TLS reconnect on the
  next view. The pool is cached on `globalThis` so Next.js dev HMR reuses it.
- **Always query through `query<T>(sql, params)` — not `pool.query`.** It retries
  transient connection errors (`ECONNRESET`, `PROTOCOL_CONNECTION_LOST`, …). TiDB
  Cloud closes idle connections server-side, so a pooled socket can be dead when
  grabbed; mysql2 drops it on error and the retry gets a fresh one. Retry is safe
  because INSERTs use explicit primary keys and UPDATE/DELETE are idempotent.
- **⚠️ A cached total recomputed in a transaction must lock its parent row
  FIRST and then sum with a locking read (`FOR UPDATE`).** A plain SELECT reads
  the transaction's snapshot (on TiDB, the one taken when it began), which
  misses rows another transaction committed meanwhile. The old billing
  module's `recomputePaidAmount` summed that way: two payments recorded on one
  invoice at once each counted only their own, and the cached `paidAmount`
  lost one of them. The fix — lock the invoice row, then sum `FOR UPDATE` — is
  the rule the accounting module's `recomputePaidSatang` follows
  ([`paymentLedger.ts`](./app/lib/accounting/paymentLedger.ts)). `FOR UPDATE`
  alone is not enough, because it does not wait for another transaction's
  uncommitted INSERT; the parent lock does.
- **`withTransaction` replays a transaction the database rolled back to break
  a DEADLOCK** (`ER_LOCK_DEADLOCK`), as it does after a dropped connection.
  The sum above locks an invoice and then its payments, while a void locks a
  payment and then its invoice, so two changes to one invoice at once can
  deadlock. The loser used to surface as a 500; now it waits for the winner and
  works on what it committed. A lock-WAIT timeout is not retried: the row is
  still held. Only the transaction level retries; `query()` does not.
  So a callback must reach the same result when it runs twice — also when the first
  run's COMMIT did happen and only its answer was lost. An id is made ONCE, outside the
  callback (`createSalesOrder`'s `docId`), and an insert that may be replayed recognises
  its own row instead of writing again: `insertPurchaseOrderOnce` (a duplicate id with the
  same number and content is a success that writes nothing), `createSalesOrder`
  (`duplicateOf(…) === docId`), `supersedePurchaseOrder` (the old row already naming THIS
  replacement). TiDB takes no gap lock on a row that does not exist, and a plain SELECT in
  a transaction reads the snapshot from its start: only a unique key, or a lock on an
  EXISTING row followed by a locking re-read, stops two inserts racing
  (`lockSalesOrders`).
- **Schema-version bootstrap:** on the first `query()`, `db.ts` lazily creates
  tables if missing and seeds default categories/products/admin, then writes
  `settings.schema_version`. A cold instance whose stored version already matches
  `SCHEMA_VERSION` skips the whole seed in a single SELECT.

> ⚠️ **Bump `SCHEMA_VERSION` in `db.ts` whenever you change the schema**, or
> existing databases will skip the (idempotent) migration and never get the new
> columns/tables.

- **Migrations fail loud, not silent.** The `ADD COLUMN` / `CREATE INDEX` steps
  swallow only *benign* errors (already-exists / unsupported-syntax); a real
  failure (lock timeout, permission) rethrows so `schema_version` is never
  stamped over a half-applied migration. v44's entity decode
  (`decodeStoredPlainText`, §5) is a DATA backfill and must not take the site
  down: a column that fails is logged (`[db:bootstrap] … FAILED`), the site
  carries on — and the version is left **unstamped**, so the next cold start
  runs the bootstrap again. Per-column progress in a `settings` row
  (`plaintext_decode_v44_done`) means that run decodes only the columns left.
  At most `PLAIN_TEXT_DECODE_MAX_ATTEMPTS` (5) such bootstraps, counted in
  `plaintext_decode_v44_attempts`: a column that fails every time then gets a
  "giving up" log line and the version is stamped, so cold starts stop
  re-running the whole bootstrap.
- **v46 widens the rich-text columns** (`RICH_TEXT_COLUMNS`: product
  titles/descriptions, category names, content title — VARCHAR(255) → TEXT,
  descriptions → MEDIUMTEXT) and mends the values the old cut left broken:
  only a value EXACTLY at the old cap (255 / 10,000 — what `.substring` left)
  and only if `repairTruncatedRichText` finds it broken, written with a guard
  on the value it read. A column that cannot be widened is logged and skipped,
  like the task-board charset widening: the site stays up, and a save too long
  for the old column is refused by the database instead of cut.
- **Preview deploys never mutate the DB.** Bootstrap (CREATE/ALTER/seed) is
  skipped when `VERCEL_ENV === "preview"`, because previews share the production
  database — a branch bumping `SCHEMA_VERSION` must not alter prod before merge.
  Set `ALLOW_DB_BOOTSTRAP=1` for an environment with its own throwaway DB.
- **v65** adds `salespeople.signatureUrl` (`VARCHAR(1000) DEFAULT NULL`) — an `ALTER … ADD COLUMN IF NOT EXISTS`, additive only, nothing is read back or rewritten. A preview deploy of the branch never bootstraps (below), so it meets the live database WITHOUT the column until production's first cold start after the merge runs v65 — saving a salesperson or asking whether a picture is in use would fail on that preview until then.
- **v66** adds the table `acc_retention_notices` (§8g Q7.2 — who the owner has been told about before the 6-year delete: one row per set of documents, `idsHash CHAR(64)` UNIQUE) — one `CREATE TABLE IF NOT EXISTS` with its two indexes inside, nothing existing altered, nothing written by the bootstrap. Only the nightly cron reads or writes it, and Vercel Cron runs on production alone — whose first cold start after the merge runs v66 before the next night's run (and if it ever did not, the notice would fail and be logged, with nothing else affected).
- **v67** adds the column `acc_documents.buyerNoTaxId TINYINT(1) NOT NULL DEFAULT 0` (§8g, "Customer tax id — or the tick": the tick "ลูกค้าไม่มีเลขผู้เสียภาษี" that lets a document be issued without the customer's tax id) — an `ALTER TABLE … ADD COLUMN IF NOT EXISTS`, additive only, nothing existing altered and nothing written by the bootstrap; the column is also in the base `CREATE TABLE`. A deploy that meets a database without the column (a Vercel preview on the live database before production's first cold start) fails on it until v67 has run.
- **v68** adds four columns to `acc_documents` — `signerId VARCHAR(255)`, `signerName VARCHAR(255)` (utf8mb4), `signatureUrl VARCHAR(1000)` and `signDate VARCHAR(10)`, all `DEFAULT NULL` (§8g, "Our side's signature and date on a paper": whose signature picture prints over OUR sign line, and the date beside it) — each an `ALTER TABLE … ADD COLUMN IF NOT EXISTS`, additive only, nothing existing altered and nothing written by the bootstrap; the four are also in the base `CREATE TABLE`. A preview deploy of the branch never bootstraps (above), so it meets the live database WITHOUT the columns until production's first cold start after the merge runs v68 — saving a signature or asking whether a picture is in use would fail on that preview until then.
- **v69** adds the column `suppliers.email VARCHAR(255) DEFAULT NULL` (§8e "E-mail", §8i "The supplier's half of a save": a supplier's e-mail, which picking the supplier on a purchase order fills the PO's contact e-mail from) — an `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS`, additive only, nothing existing altered and nothing written by the bootstrap; the base `CREATE TABLE suppliers` is unchanged (as for v41's `address` / `taxId`), so a fresh database gets the column the way an existing one does. Not in `PLAIN_TEXT_COLUMNS` (that is the v44 backfill of rows written before `sanitizePlainText` stopped escaping; a column added after it has no such rows). A preview deploy of the branch never bootstraps (above), so it meets the live database WITHOUT the column until production's first cold start after the merge runs v69 — reading suppliers (`SELECT *`) works, but adding a supplier, or saving one with an e-mail, would fail on that preview until then (a purchase order's own save is not affected: it is saved all the same, and says the supplier list was not updated).
- **v70** adds the column `sales_records.creditProfitLoss DECIMAL(12,2) DEFAULT NULL` (§8h "A credit note's กำไรลดไปเท่าไหร่": on a credit note's sale — a negative `totalAmount` — how much profit the credit really took, 0 up to its amount ex VAT; NULL = the full credit amount, as before) — an `ALTER TABLE sales_records ADD COLUMN IF NOT EXISTS`, additive only, nothing existing altered and nothing written by the bootstrap, run after the `sales_records` table exists; the base `CREATE TABLE sales_records` is unchanged (as for v33's `quotationId` and v51's `dealId`), so a fresh database gets the column the way an existing one does. A preview deploy of the branch never bootstraps (above), so it meets the live database WITHOUT the column until production's first cold start after the merge runs v70 — and the commission month (`commissionMonth`) and a PO's costs (`commissionCosts` / `commissionCostsFor`) SELECT the column, so on that preview the commission screen fails, not just the new editor, until then.
- **v71** adds the table `service_job_contacts` (§13 "The people under the main contact are saved": the "ผู้ติดต่อเพิ่มเติม" printed under a job sheet's main contact, saved with the sheet — `jobId VARCHAR(36)`, `customerId VARCHAR(255)` (the size of `service_jobs.customerId`), `sortOrder INT`, `PRIMARY KEY (jobId, customerId)` and an inline `INDEX idx_sjc_customer (customerId)`, no foreign key) — one `CREATE TABLE IF NOT EXISTS`, right after `service_job_equipments`, nothing existing altered and nothing written by the bootstrap (sheets saved before v71 simply have no rows). A preview deploy of the branch never bootstraps (above), so it meets the live database WITHOUT the table until production's first cold start after the merge runs v71 — and `getJob` (opening a job sheet, and the read-back that ends every save, so issuing one too), `updateJob` (the page always sends the list), `deleteJob` and the customer DELETE check (`SELECT … FROM service_job_contacts`) would fail on that preview until then.
- **v73** adds the column `service_job_equipments.workNote TEXT NULL` (§13 "งานที่ทำ typed by the office") — in the `CREATE TABLE` and as `ALTER TABLE … ADD COLUMN IF NOT EXISTS`, additive only. A preview deploy of the branch never bootstraps (above), so until production's first cold start after the merge, opening or saving a job sheet fails there.
- Tables (`db.ts` is the authoritative list): `users`, `product_categories`,
  `products`, `product_specs`, `contents`, `documents`, `settings`, `quotations`,
  `used_docnos`, `contact_messages`, `revisions`, plus the CRM/sales family —
  `customers`, `companies`, `salespeople`, `suppliers`, `product_suppliers`,
  `customer_equipments`, `service_schedules`,
  `service_logs`, `sales_records`, **`sales_record_items`** (v33 — one row per
  product line under a sale, see §8a), `sale_cost_items`, `expenses`,
  `recurring_expenses`, `alert_snoozes`, plus the manual task board (v35) —
  **`task_topics`**, **`crm_tasks`**, **`task_links`** (see §8c; `task_links`
  has a composite PK and, like the rest of that group, no foreign keys), plus
  the printed service job sheet (v38) — **`service_jobs`**,
  **`service_job_equipments`** (composite PK `(jobId, equipmentId)`, no foreign
  keys; see §13), **`service_job_contacts`** (v71 — composite PK `(jobId,
  customerId)`, the people printed under a sheet's main contact, ids and order
  only, no foreign keys; see §13), plus **`login_events`** (v49 — the login record behind the new-device email, §10), plus
  the accounting module's `acc_*` tables (§8g). `billing_documents` and
  `billing_payments` (the old /billing) were dropped in v55.

> ⚠️ The seed inserts an `admin` user (id `admin-001`) from `ADMIN_USERNAME` /
> `ADMIN_PASSWORD` (env, **not** source) — but only if the row doesn't already
> exist, and it **skips seeding entirely when `ADMIN_PASSWORD` is unset** (no weak
> default). Changing `ADMIN_PASSWORD` does **not** rotate an already-seeded
> password — change it from /settings → เปลี่ยนรหัสผ่าน, or /forgot-password (§10).

---

## Environment variables

```
# Database (TiDB Cloud / MySQL)
DB_HOST=          DB_PORT=4000     DB_USER=
DB_PASSWORD=      DB_NAME=

# Auth — REQUIRED (session.ts throws without it). Also the root of the keys that
# encrypt 2FA secrets and hash backup codes (§10): changing it logs everyone out
# AND makes every account's 2FA unusable until reset.
SESSION_SECRET=

# Admin seed — set ADMIN_PASSWORD to seed/create the admin user on DB init.
# If ADMIN_PASSWORD is unset the admin user is NOT seeded (no weak default).
ADMIN_USERNAME=admin     ADMIN_PASSWORD=

# Cloudinary
CLOUDINARY_CLOUD_NAME=   CLOUDINARY_API_KEY=   CLOUDINARY_API_SECRET=

# Set by Vercel itself (production | preview | development), never by hand.
# Two things hang on it: only "production" may delete from Cloudinary (§7,
# lib/cloudinaryDeleteGuard.ts — unset, as in local dev and tests, is "no"), and
# on "preview" the database bootstrap is skipped (Database section).
VERCEL_ENV=

# Email (contact form) — Gmail App Password by default; host/port optional.
SMTP_USER=        SMTP_PASS=       SMTP_HOST=smtp.gmail.com   SMTP_PORT=465

# Cron — protects /api/quotations/cleanup (Vercel Cron sends this as a Bearer token).
CRON_SECRET=

# Canonical site URL (optional; falls back to VERCEL_PROJECT_PRODUCTION_URL /
# VERCEL_URL, then localhost:3000)
NEXT_PUBLIC_SITE_URL=
```

---

## Commands

```bash
npm run dev            # local dev
npm run build          # production build (needs DB env to prerender data routes)
npm run start          # serve the build
npm run lint           # eslint

npm test               # vitest in WATCH mode (dev)
npm run test:run       # vitest one-shot (what the pre-push hook runs)
npm run test:coverage  # one-shot + coverage report + thresholds

npx tsc --noEmit       # typecheck (also checks the test files)
npx next typegen       # regenerate route types (run if route handlers change)
```

After changing Route Handlers, run `npx next typegen && npx tsc --noEmit` —
Next.js validates handler signatures via generated types.

---

## Testing

- **Runner:** Vitest + `@testing-library/react`, v8 coverage. Global mocks
  (`next/navigation`, `next/headers`, `server-only`, `SESSION_SECRET`) live in
  [`__tests__/setup.ts`](./__tests__/setup.ts).
- **Scope:** unit tests cover the **logic surface** — everything in `app/lib/**`
  and `app/api/**`. The large React UI pages/components are not unit-tested (a few
  shared components have targeted tests). Coverage is scoped via
  `coverage.include` in [`vitest.config.ts`](./vitest.config.ts), which makes v8
  report **every** matching file (even untested ones at 0%), gated by thresholds
  set to just below the real, currently-measured numbers (see the comment next
  to `thresholds` in `vitest.config.ts` for the exact figures and date — they
  drift as tests are added, so treat that comment as the source of truth, not
  this doc). Several stores/routes genuinely sit at 0% today (e.g.
  `expenseStore.ts`, `supplierStore.ts`, the
  `/api/suppliers`, `/api/salespeople` and `/api/product-specs` routes) —
  the threshold is deliberately set low enough to pass with that gap still
  open, rather than pretending otherwise. Closing it means adding real tests
  and then raising the threshold in the same change; lowering the threshold
  to make a failing push pass is not an acceptable fix.
- **Patterns** (copy these):
  - Lib/route tests start with `// @vitest-environment node` and import via the
    `@/` alias.
  - Drive the **real** `requireAuth`/`withRoute` by mocking
    `@/app/lib/session` → `{ getSession }` (null = anonymous → 401, object =
    admin). Don't stub `requireAuth`.
  - Stores: `vi.mock('@/app/lib/db', () => ({ query: vi.fn() }))`; `query()`
    resolves a tuple `[rows, fields]`.
  - Mutating route requests need matching `origin` + `host` headers (the CSRF
    guard). Dynamic params are passed as `{ params: Promise.resolve({ id }) }`.
- **Pre-push gate:** [`.githooks/pre-push`](./.githooks/pre-push) runs
  `vitest run --coverage` before every push and **blocks** the push on any test
  failure OR on a coverage threshold miss — the thresholds in
  `vitest.config.ts` are not just documentation, this is where they're
  actually enforced. It's wired via `core.hooksPath` (set automatically by the
  `prepare` script on `npm install`), so it's version-controlled — no husky
  needed. Emergency bypass: `git push --no-verify`.

---

## Known cleanup opportunities (good first refactors)

Tackle in small, verifiable steps — the test suite is now a safety net for these:

1. **Client data fetching is raw `fetch` everywhere.** A small typed client
   (`lib/api.ts`) wrapping `fetch` + JSON-error handling would remove the
   repeated `res.ok` / `res.json()` boilerplate across pages.
2. **`create-content/page.tsx` and the showcase editor are large** and duplicate
   block-styling controls (font size/weight/align/color repeated for `text` and
   `text-image` blocks). Extract a shared `BlockEditor` / `BlockToolbar`. (The block
   markup is done: both pages draw their blocks with the one list in `components/contentBlocks/`
   — §11. What each page still has of its own is the state: uploads, the save, the leave guard.)
3. **Auth redirect is duplicated** in admin pages
   (`useEffect(() => { if (!loading && !loggedIn) router.replace(LOGIN_PATH) })`).
   Extract a `useRequireAuth()` hook.
4. **DB bootstrap/seed runs on first request.** Move to an explicit migration +
   seed step for production (the `SCHEMA_VERSION` sentinel already makes it cheap
   to skip, but first-request seeding is still implicit).
5. **A single content is read fresh; the page around it is cached.**
   `getContent` is not in `unstable_cache`, but `/showcase/[id]` is ISR and its
   cache entry carries the `products` tag through the lists it also reads. Every
   content write calls `revalidateTag("products")` (it also busts
   `getAllContentsMeta`). Any new content writer must do the same (§14).
6. **Pre-existing lint debt** (`<a>` instead of `<Link>`, `<img>` instead of
   `next/image`) remains in some components — fix opportunistically. The site
   navigation is `next/link` already (menu, hero button, footer links): a plain
   `<a>` reloaded the whole page on every click. Because the page now changes in
   place, the Navbar closes the phone menu on every page change. It also forces
   scroll-to-top only on the document's first load, so Next can restore the
   back button's position.

---

## Recent Architectural Changes (July 2026)

**1. Product Soft-Deletion (`pendingDeleteAt`)**
- A product's deletion is now a 2-stage process: "Soft Delete" (marks `pendingDeleteAt` timestamp) and "Hard Delete" (removes from DB + Cloudinary).
- **Important Invariant:** All public endpoints (`getProductsData.ts`, `GET /api/products`, `GET /api/products/[id]`) MUST filter out products where `pendingDeleteAt !== null`. This ensures that items marked for deletion are invisible to the public. If you write new fetch logic for products, you must respect both `isPublished !== false` AND `!pendingDeleteAt`.

**2. Quotation Generation (PDF DoS Protection)**
- Quotation PDFs are generated entirely on the client side using `jspdf` and `html2canvas-pro`. The server only stores the JSON blob.
- To prevent database/memory bloat, the `POST /api/quotations` route strictly enforces a payload size limit (`JSON.stringify(body).length <= 200000` bytes). Do not increase this arbitrarily without checking memory impacts.

**3. Product Search Performance**
- Global search in `app/components/Products.tsx` (the admin's list on `/products`) is performed on the client-side across all products and languages.
- To prevent UI freezing (especially on low-end devices), the search input is governed by a 300ms debounce (`debouncedSearchProduct`). When modifying this component, maintain the use of the debounced value for any filtering logic.
- The visitors' search (`/products?q=…`, `lib/catalogSearch.ts` through `ProductCatalogView`) is a different one: it runs over the plain-text catalog the page already holds (no request for the names; the text of the product pages is fetched once through `useCatalogIndex`), `SEARCH_DELAY_MS` (500 ms) after the last key or at once on Enter / the button, with its own timer inside `CatalogSearchForm` (not `debouncedSearchProduct`); the query is cut to 100 characters (`cleanQuery`).

**4. Testing Updates & Mocks**
- The `updateProduct` mock in Vitest needs to be carefully constructed because it runs within `withTransaction`. When testing API routes that mutate products, use `mockImplementation` or ensure you return the exact object properties requested (e.g. `pendingDeleteAt`).

---

## Recent Architectural Changes (September 2026)

**1. Equipment Calibration Reminders**
- `CustomerEquipment.calibrationDate` (`YYYY-MM-DD`, nullable) records the date of the equipment's most recent calibration — entered by hand in `EquipmentEditModal.tsx`, either an exact date or an approximate one (e.g. when the customer had it calibrated by a different vendor). The logic treats both identically; there's no separate "approximate" flag.
- **Business rule (do not "simplify" this without re-reading the constants):** a calibration is valid for `CALIBRATION_VALIDITY_MONTHS = 12` months (defined in `app/lib/types.ts`, since a client component needs it too). The system must start alerting `CALIBRATION_ALERT_LEAD_MONTHS = 2` months (defined in `app/lib/crmStore.ts`, server-only) *before* that 12-month due date — i.e. the alert fires once `today >= calibrationDate + 10 months`. The "10" is `12 - 2`, not an independently-chosen number; if either constant changes, the trigger point changes with it.
- **No upper bound, unlike warranty alerts:** the `nearingCalibration` query in `getAlerts()` (`app/lib/crmStore.ts`) has only a lower bound (`DATE_ADD(calibrationDate, INTERVAL 10 MONTH) <= today`). Warranty alerts stop firing once `status = 'Expired'`, but nothing marks a calibration "handled" except recording a new `calibrationDate` — so once overdue, it must keep alerting indefinitely (shown as "เลยกำหนดสอบเทียบ" in `app/crm/alerts/page.tsx`) rather than silently disappearing after some window.
- The due date shown to admins (`calibrationDueDate()` helper in `app/crm/alerts/page.tsx`) is `calibrationDate + CALIBRATION_VALIDITY_MONTHS` (12 months, via `addMonthsToDateString()` in `app/lib/dateFormat.ts`) — this is the true due date the customer sees, not the 10-month alert-trigger point. Don't conflate the two when touching this UI.
- Related but separate: `declineWarrantyRenewal()` in `crmStore.ts` is a warranty-only flow (flips equipment `status` to `Expired` + appends a note) triggered from the warranty alert card in `app/crm/alerts/page.tsx`. It has no calibration equivalent — a calibration alert can only be cleared by entering a new `calibrationDate`.
- **The alert cards on `/crm/alerts` (card fixes, 2026-12-23).** The days-left line comes from `warrantyDaysText()` / `calibrationDaysText()` (`app/lib/alertCardText.ts`): "เหลือ N วัน", "หมดวันนี้" / "ครบกำหนดวันนี้" on day 0, "หมดมาแล้ว N วัน" / "เลยมาแล้ว N วัน" once past, and a "not set" text for a null — never "เหลือ -3 วัน". The card order is `sortAlertsByUrgency()` (`app/lib/alertSort.ts`, pure — the page passes `today` and the days-left numbers in): tier 0 overdue visit/call, 1 visit/call due today, 2 `missing_doc` and a `billing_due` whose day has come, 3 warranty/calibration with 0 or fewer days left, 4 the rest; tiers 0 and 1 go oldest first, every other tier keeps the server's order (stable sort — the date compare is deliberately NOT applied in tier 4, where it would only order some pairs). The warranty and calibration action rows are always visible (they were `opacity-0 group-hover:opacity-100`, so a phone could never reach the snooze button). The card is a `<div onClick>` for the mouse and must not get `role="button"` (buttons inside a button); the keyboard reaches a card through its name line instead — `AlertCardName` (a real `<button>` that stops the click and opens the details window), or a `<Link>` to the invoice on a วางบิล card — and the inner "ดูรายละเอียด →" / "ใส่ Serial Number" / "ตามเอกสาร →" buttons set the details window themselves rather than relying on the click bubbling up. Every ⏱️ snooze button carries `aria-label="เลื่อนแจ้งเตือน"`.
- **How `/crm/alerts` looks (looks, 2026-12-23).** `app/crm/alerts/alertStyles.ts` (a Next page may export only its page component, so the styles sit beside it, like `app/customers/listStyles.ts`) holds `alertTone()` — pure: it takes the alert, `today` (Bangkok's day) and the days-left number the page already computes, and returns `"late" | "today" | "normal"` — and the class maps every row takes from that one word (`TONE_BAR`, `TONE_CARD`, `TONE_CHIP`, `TONE_PILL`, with `ROW_BASE` / `CARD_BUTTON` for the shared layout, and `GROUP_DOT` for the dot before a group heading), plus `PRIMARY_BUTTON` (brand orange with NAVY words) and `SECONDARY_BUTTON` (white, gray border). **Red means late and nothing else**; there is no per-type colour any more — the type is said by the chip's emoji and words. The rules: late = a visit/call with `overdue`, a warranty/calibration with days left < 0, a bill whose `billingDate` is before today, every missing-document card; today = a visit/call dated today (not overdue), 0 days left, a bill dated today; everything else (incomplete cards included) is normal. The warranty/calibration chip words follow the same days-left number: หมดประกันแล้ว / หมดประกันวันนี้ / ประกันใกล้หมด and เลยกำหนดสอบเทียบ / ครบกำหนดสอบเทียบวันนี้ / ใกล้ถึงกำหนดสอบเทียบ. Every date on the page and in `AlertDateSearchPanel` is `formatDisplayDate` ("23 ธ.ค. 2026"; `saleDate` and the details window too) — the site's one date helper, the same for Excel, e-mails and printed papers. The visit chip and the details window say "เข้าบริการ", not "Service". The header is `py-4`: the to-do link is the primary button "สิ่งที่ต้องทำ" with a navy count chip (the strip at the bottom keeps "ไปที่หน้าสิ่งที่ต้องทำ"), and the guide and refresh are 40×40 icon buttons named by `aria-label`, wrapped in one `sm:order-last` group straight after the to-do link (a phone's first row is [สิ่งที่ต้องทำ 📖 ⟳], the Dashboard / back buttons take the second). The bar is `sm:sticky` — sticky from `sm` up only, because on a phone it is two button rows plus the tabs and pinned there it covered a third of the screen. The tab strip sits on a gray rounded box, the selected tab white with `--brand-orange-text` (like `/customers`); the date search is one "ค้นหาตามวันที่" button after the strip on the SAME row at every width (the row never wraps; the strip is `flex-1 min-w-0` — on a phone it scrolls sideways, from `sm` up it WRAPS onto a second line (`sm:flex-wrap sm:overflow-visible`, tabs `px-3`) because a cut-off last tab with nothing saying the strip scrolls hid "วางบิล" at 1440px — and the button is `self-start` on its first line; the button is an ICON until `2xl` — 40×40 below `sm`, 44×44 square from `sm` — because its words took ~150px and pushed one tab alone onto a second line at 1280 and 1440px; the words sit in an `sr-only 2xl:not-sr-only` span, so they show from `2xl` and its accessible name stays "ค้นหาตามวันที่" at every width. `CARD_BUTTON` is `whitespace-nowrap px-2.5`, so "เสร็จแล้ว" never breaks onto two lines — the alerts themselves are rows in groups, see the next bullet) — while the panel is open the row gets `hidden` INSTEAD of `flex` (two display utilities fight on source order), and the panel stays mounted. The three indigo buttons inside the panel are `PRIMARY_BUTTON` (imported from `alertStyles.ts`, which imports only a TYPE from `lib/alertGroups.ts` and nothing else, so no cycle). The snooze button is one `SnoozeButton` (icon + the word "เลื่อน", `aria-label="เลื่อนแจ้งเตือน"`). The bottom "สิ่งที่ต้องทำ" strip is inside the page's `max-w-7xl` box (it used to sit outside, wider than the cards), and the page root has `pb-32` so the site-wide bell (bottom left, about 90px tall) never covers the last row. Tests: `__tests__/pages/alertTone.test.ts` (the rules and class maps) and `alertsLooks.test.tsx` (dates, words, tones, no old colours, tabs, buttons, header, the date-search button, the strip); the groups and rows are in the next bullet.
- **How `/crm/alerts` groups and lists its alerts (step 3, 2026-12-23).** The feed is no longer one mixed grid of tall cards (23 alerts made a phone page 6,500 px long): it is split into GROUPS by urgency, each a one-column list of compact ROWS. `app/lib/alertGroups.ts` is pure: `alertGroupOf(tone, daysAhead)` says `late` (the late tone) / `today` (the today tone) / `week` (any other tone with `daysAhead` an integer 1..7) / `later` (everything else: no date, 8+ days, 0, negative, NaN); `ALERT_GROUP_ORDER` = late → today → week → later; `ALERT_GROUP_LABEL` = เลยกำหนด / วันนี้ / ภายใน 7 วัน / ภายหลัง; `groupAlerts(items, groupOf)` returns `{ group, items }[]` in that order, EMPTY groups left out, and each group keeping the input order — the list is already `sortAlertsByUrgency`'d, so grouping never re-sorts. The page works out `daysAhead` next to the tone (`daysAheadOf` in `page.tsx`): visit/call → days from `today` to `scheduledDate`; warranty/calibration → the days-left number it already computes (`daysLeftOf`, shared with the sort); bill → days to `billingDate`; incomplete and missing document → `null` (a missing document is late by tone, an incomplete machine is `later`). A consequence worth knowing: because the groups come first, a call dated TODAY now sits BELOW the overdue items and the expired warranties / missing documents (those are all in เลยกำหนด), where the old single list put it above the missing documents. Each non-empty group is a `<section data-testid="alert-group-<group>">` with an `<h3>` (a `GROUP_DOT` dot — red / amber from the tone bars, gray after — the label, a count chip) and a `<ul class="flex flex-col gap-2">`; the whole feed is `data-testid="alert-feed"`. A ROW is `app/crm/alerts/AlertRow.tsx` — ONE component for all seven types, each type only fills its slots (`chip`, `pill` + `pillTitle`, `name`, `sub`, `detail`, `extra`, `actions`, `onClick`, `testId`); the page builds them in `renderAlertRow`. The root is a `<li onClick>` with `ROW_BASE` + `TONE_CARD` (still `group`, `rounded-2xl`, `cursor-pointer`, the `w-1 h-full` tone bar; NO `role="button"` — buttons inside — and no `mt-auto`, no `p-5`); the name stays a real button (`AlertCardName`) or link inside an `<h4>`, so the keyboard path is unchanged. On a phone (below `md`) `ROW_BASE` is a 3-column GRID (`grid-cols-[auto_minmax(0,1fr)_auto]`) and AlertRow places the pieces on three short lines — [name … pill], [chip, the grey facts, the amount of a bill], [the detail line when there is one], then the buttons across the full width (`max-md:flex-1`); the two wrappers around the chip/pill and the name/facts are `contents` there, so their children are the grid items. From `md` the root is `md:flex` — one band: chip over pill in a `md:w-52` column, name + facts taking the rest, the amount (bills, `extra`) and the buttons at the right (the grid placement classes are inert in a flex row). Measured in headless Chrome with the repo's own Tailwind on a 24-alert payload (the same payload on the old page was 6,692 px at 390 px wide, matching the owner's "6,500 px"): a phone row is 110 px (132-148 px with a detail line) and the whole page is 3,908 px at 390 px (58% of before; the feed alone is about half), a desktop row 74 px (86 px with a detail line) and the page 2,728 px at 1280 px; no row overflows at 360 / 390 / 800 / 1024 / 1280 / 1440 px. `sub` is the ONE grey line of facts joined with " · " (each fact in its own `<span>`, the separators `aria-hidden`), `line-clamp-1` — clipped from the right, so the most important fact goes FIRST (a call: the date, then who, then the note; a bill: how far the billing day is, then the document number); `detail` is a second, smaller line (`line-clamp-2` on a phone, 1 from md) used only where one line cannot hold it — incomplete machines (the missing fields, where it came from, "บันทึกเมื่อ …") and missing documents (the "ขาด…" reasons). Nothing a card said is dropped, and every button, handler and `stopPropagation()` is the one the card had; the bill row keeps `data-testid="billing-due-card"`, its links and its click to the invoice. The tab strip on a phone: below `sm` it has a soft fade on its right edge (`max-sm:[mask-image:linear-gradient(...)]`) with `max-sm:pr-8` so the last tab clears the fade when scrolled to the end, and a `useEffect` on `activeTab` calls `scrollIntoView({ block: "nearest", inline: "nearest" })` on the active tab (`data-active="true"`; guarded with `typeof … === "function"` because jsdom has none). From `sm` up nothing changes — it wraps. Tests: `__tests__/lib/alertGroups.test.ts` and `__tests__/pages/alertsGroups.test.tsx` (the group headings and counts, who is in which group, empty groups, rows not a grid, the buttons and clicks, nothing a card said is lost, the phone strip); `alertsLooks.test.tsx` reads the whole feed through `data-testid="alert-feed"`.

**2. The schedule alert is now TWO categories, split by scope**
`getAlerts()` runs the same joined SELECT (`SCHEDULE_ALERT_SELECT`) twice; the
two feeds differ **only** in their `WHERE` clause:

| Key | Rows | Window |
| --- | ---- | ------ |
| `upcomingSchedules` | `s.equipmentId IS NOT NULL`, pending | due within `scheduleDays` (default 7, `?scheduleDays=` widens **this one only**) or already overdue — unchanged behaviour |
| `customerCallFollowUps` | `s.equipmentId IS NULL AND s.customerId IS NOT NULL`, pending | **none at all** — capped at 100 rows, with `customerCallFollowUpsTotal` carrying the true count |

- `customerCallSnoozedTotal` counts the same pending customer calls whose snooze
  is still running (`snoozeUntil > now`), from the SAME count query as the total
  (two `SUM(CASE …)`; NULL over no rows reads 0). It is not an alert: the feed,
  the tab counts and the bell leave it out. `/crm/alerts` only says it, in one
  line under the list on "ทั้งหมด" and "นัดโทรลูกค้า", the empty box included.

- **Why they differ:** an equipment-scoped visit is service work that only
  becomes actionable near its date, so a window keeps the grid readable. A
  customer follow-up call booked six months out is a promise made to a customer
  and has to be visible the moment it is booked — under the old shared 7-day
  window, booking one looked like it had done nothing.
- The split is by **scope, not `scheduleType`**: a `phone_call` booked against a
  machine stays in the equipment feed on the 7-day window.
- ⚠️ **Both feeds still snooze under `alertType = "schedule"`** — one shared
  `LEFT JOIN alert_snoozes`. Keep it that way. Giving the customer-scoped feed
  its own alertType would silently **un-snooze** every call an admin had already
  snoozed, because those existing rows are keyed on `"schedule"`.
- Both mark `overdue = scheduledDate < today` (Bangkok date), so a future call is
  shown but is not overdue.

**3. What the bell actually counts**
`GlobalAdminBell` sums these keys from `GET /api/admin/alerts`, each read
defensively (a missing key counts as 0 — a tab left open across a deploy is still
talking to the old build):
`expiringWarranties` + `nearingCalibration` + `upcomingSchedules` +
`incompleteEquipmentsTotal` + `missingDocuments` + `customerCallFollowUpsTotal` +
`dueTaskCount`. Where a list is capped at 100 the **total** is used, never
`.length`.
- `dueTaskCount` (`countDueTasks()` in `taskStore.ts`, §8c) counts **only tasks
  whose due date has arrived** — `status = 'pending'` AND a non-empty `dueDate`
  `<=` today in Asia/Bangkok. Undated tasks and tasks due later are excluded on
  purpose: the bell means "act now", and a to-do list must not inflate it into a
  number nobody trusts. That is why the API sends a count instead of a task total.

**4. Equipment ownership + a per-machine warranty-alert switch (v35)**
`customer_equipments` gained two columns:
- `ownershipSource VARCHAR(20) NOT NULL DEFAULT 'sold_by_us'` —
  `sold_by_us` | `customer_owned` (`EQUIPMENT_OWNERSHIP_SOURCES` in `types.ts`).
  Descriptive metadata: on its own it changes no alert (with the switch below off, see the note on incomplete records).
- `warrantyAlertEnabled TINYINT(1) NOT NULL DEFAULT 1` — the per-unit off switch.

The migration is **additive only — no `UPDATE` of existing rows anywhere on that
path**. Every pre-existing machine takes the defaults (`sold_by_us`, alerts on),
which is exactly how the system behaved before the columns existed. Nothing was
reclassified automatically, on purpose: guessing the source from
`salesRecordId`/`quotationNumber` was rejected because plenty of units we really
did sell were hand-entered before sales records existed and have an empty
`salesRecordId`, so a heuristic would mislabel them as customer-owned with no way
to tell a guess from a confirmed value. Reclassifying is a per-unit admin
decision.

> 🔎 **Debugging "why does this machine never alert?" — check
> `warrantyAlertEnabled` first.** The `expiringWarranties` query ANDs
> `e.warrantyAlertEnabled = 1`, so a machine that is well inside the 30-day
> window still shows nothing when the switch is off. It silences the **warranty**
> alert: the calibration query deliberately ignores it, and so does the
> incomplete-record one — except that a `customer_owned` machine with the switch
> off is not "incomplete" for a missing `warrantyStartDate` (a missing serial
> still counts). The list and its count share `INCOMPLETE_WHERE` in `getAlerts`;
> the alert page's "what is missing" text uses `lib/equipmentIncomplete.ts`. The older suspects are still
> worth a look after that — `status = 'Expired'` (also excluded), a live row in
> `alert_snoozes` for `('warranty', <equipmentId>)`, or simply no
> `warrantyEndDate`.

**5. Alert date search + bulk reschedule — no schema change**
Two routes let an admin see everything dated on/around a chosen day, past or
future, and move several dates at once. `SCHEMA_VERSION` is untouched by this
feature — do not go looking for a migration.

- `GET /api/admin/alerts/search` (`app/lib/alertSearchStore.ts`,
  `searchDatedAlerts`) and `POST /api/admin/alerts/reschedule`
  (`rescheduleDatedAlerts`). The proposal that designed this
  (`openspec/changes/add-alert-date-search`) named them `date-search` and
  `bulk-reschedule`; the routes were built under these shorter names instead,
  and the code — not the proposal — is the source of truth.
- Five sources (six until the old billing receivables went, v55), each matched
  on the date that means something for it, never the
  first date column in its table (`DATED_ALERT_KINDS` in `app/lib/alertDateSearch.ts`):

  | Kind | Table | Date matched |
  | --- | --- | --- |
  | `schedule` | `service_schedules` (`equipmentId IS NOT NULL`) | `scheduledDate` |
  | `customer_call` | `service_schedules` (`equipmentId IS NULL`) | `scheduledDate` |
  | `task` | `tasks` | `dueDate` |
  | `warranty` | `customer_equipments` | `warrantyEndDate` |
  | `calibration` | `customer_equipments` | `calibrationDate + CALIBRATION_VALIDITY_MONTHS` — the due date, not the date of the last calibration |

- **Calibration searches on 12 months, the feed alerts at 10 — this is not a
  bug.** The feed asks "has the reminder started ringing yet?" (a lead-time
  artifact, `CALIBRATION_VALIDITY_MONTHS − CALIBRATION_ALERT_LEAD_MONTHS` =
  `12 − 2`, §1 above). The search asks "what falls due on that day?" — the
  anniversary itself. Searching 12 Jun 2026 must return machines *due* that
  day, not machines calibrated that day.
- `evaluateMovability()` (`alertDateSearch.ts`) is the single place that
  decides whether a found row's date may move, and returns the Thai refusal
  reason alongside the verdict. The results table greys a checkbox with it and
  the reschedule route refuses with it **against the status it re-read from the
  database**, never against what the client claimed — so a stale screen can
  disable the wrong checkbox but can never talk the server into moving a date
  it shouldn't. `schedule` and `customer_call` are movable while `pending`;
  `task` is movable while `pending` and dated; `warranty` and `calibration`
  are never movable — their dates are facts, not reminders someone set — and a
  kind it does not know (an old tab's `receivable` row) is refused like them. Debugging "why won't this date move" starts at `movable`/
  `immovableReason` on that row, not in the UI.
- The reschedule route writes at most two columns per row inside one
  transaction (the date column plus, for `schedule`/`customer_call`, nothing
  else — no side effects on `status` or `notes`).
- Four caps, all in `app/lib/alertDateSearch.ts`. The proposal had put them in
  `alertThresholds.ts` instead, but this feature owns neither that file nor
  `types.ts` (where the proposal put its result types), so both live in
  `alertDateSearch.ts` — still with no imports, same reason `alertThresholds.ts`
  has none: the in-page guide (a client component) has to read the exact
  numbers the queries run on. Rendered into the guide from those constants
  rather than typed a second time as numbers in copy: `DATE_SEARCH_ROW_CAP`
  (200 rows per category — matches the bulk-move
  cap on purpose, so a category you can see in full is one you can act on in
  full), `DATE_SEARCH_MAX_RANGE_DAYS` (366 — a year is the longest span that
  still means something operationally here; wider is a report, not a search),
  `BULK_RESCHEDULE_MAX_ITEMS` (200 — refuses the whole request over the cap,
  never truncates), `BULK_RESCHEDULE_MAX_SHIFT_DAYS` (3650, ≈10 years — catches
  a fat-fingered shift and keeps every result inside a 4-digit year, which the
  lexical `YYYY-MM-DD` comparisons these VARCHAR date columns depend on require).
- `getAlerts()` and the default feed are untouched by any of this — same
  thresholds, same snooze keys, same number on the bell. A row reschedule does
  not touch `alert_snoozes`; a snoozed item can still turn up in a search and
  moving its date does not un-snooze it.

## Recent Architectural Changes (October 2026)

From the whole-project adversarial review. Each is pinned by tests that fail
when the fix is removed.

**1. Hard-deleting a product keeps the customers' machine names.**
`deleteProduct` (`productStore.ts`) runs in one transaction: it copies the
product's plain-text name (`htmlToText`, first non-empty of th/en/zh) into
`customer_equipments.productName` for every machine linked to it that has no
name of its own, **then** deletes. `customer_equipments.productId` has no
foreign key and the CRM reads a linked machine's name from the product, so the
delete used to leave those machines nameless. `updateEquipment` (`crmStore.ts`)
treats a `productId` whose product no longer exists as unlinked
(`productExists`), so editing such a machine keeps the stored name instead of
blanking it.

**2. A customer or company with a ใบ Job cannot be deleted.** `service_jobs`
reads both names live (§13) and has no foreign key, so the DELETE routes in
`app/api/customers/[id]` and `app/api/companies/[id]` check it alongside the
equipment / sales / schedule guards and refuse with 400 in Thai. Since
2026-12-20 the same three routes (and the salesperson's) also refuse while an
accounting document names the record, any status (§5c "Deleting"). And since v71
the customer route also refuses a customer who is listed on a ใบ Job as an
*additional* contact (`service_job_contacts`, checked right after `service_jobs`):
the sheet reads their name and phone live, so deleting them would take a person
off a signed paper (§13, "The people under the main contact are saved").

**3. Every amount and date is checked, never quietly fixed.**
- **Expenses** (`app/api/admin/expenses`): `parsePositiveMoney` and
  `isValidDateString` on POST, and on PUT for whichever is sent. The store's
  own fallbacks had turned "abc" into ฿0, "1e3" into ฿1,000 and a date that
  does not exist into today, all with a 201. The text fields go through
  `expenseTextError` (`lib/expenseInput.ts`) in all four expense routes,
  recurring included: the title is required text on create and cannot be
  blanked on edit; category and note are text or absent.
- **Salespeople**: `salespersonInputError` (`salesStore.ts`) — every field must
  be text; a number reached `.trim()` and came back a 500.
- **Documents** (`POST /api/documents`): the id must be a plain URL segment
  (`/^[A-Za-z0-9_-]{1,100}$/`, it is the page's address), both files must be in
  **our** Cloudinary cloud (the only thing the PDF proxy will fetch; fails
  closed without `CLOUDINARY_CLOUD_NAME`), `sortOrder` must be an integer, and
  a duplicate id is 409 instead of a 500.

**4. A saved billing document keeps its type.** `saveBillingDocumentAtomic`
reads the row's `docType` under `FOR UPDATE` (after the docNo reservation, so
the lock order stays used_docnos → billing_documents) and throws
`BillingDocTypeChangeError` if a re-save names another one; the route answers
409. /billing never changes a type, but the API took the upsert's word for it,
so an invoice with payments could be turned into a "receipt".

**5. A missing customer is a 404, not a saved edit.** `PUT /api/customers/[id]`
used to answer 200 for a customer deleted in another tab — the UPDATE matched
nothing and the admin was told the edit was kept.

**6. A sale's cost item is reached only through its own sale.**
`updateCostItem(salesRecordId, id, …)` / `deleteCostItem(salesRecordId, id)`
scope every SELECT / UPDATE / DELETE to `salesRecordId`, and a synthetic
`product-cost:<saleId>` id must name the same sale. The route only checked that
the sale in the URL existed, so /sales/A/costs/<an item of B> edited B's costs.

**7. Totals add up on paper for new documents** — `totalsVersion`, §8.

**8. Revision restore checks what it brings back** — §9a.

**9. PDF editor: text is styled in its own dialog** (`app/tools/pdf-editor`).
Size, bold, italic, colour, alignment and angle are one component,
`TextStyleControls`, used by BOTH the toolbar (how the next text looks) and
the text dialog (`TextDraftDialog`, how this text looks). A new text starts
from the toolbar, at a snapped line's size and angle, and placing it makes the
toolbar remember its look (`textDraft.ts`). **An edit starts from the text's
own style** (`styleOfText`): saving used to take colour, bold and alignment
from the toolbar, restyling text the admin only meant to retype. Italic
(`TextAnnotation.italic`, optional, missing = upright) is the upright Sarabun
face slanted `ITALIC_SLANT_DEG` (12°), since only Regular and Bold ship. The
slant is a `cm` shear along each line's own baseline, about its start, built
in the rotated frame. pdf-lib's `xSkew`/`ySkew` adds to the rotation matrix,
which is a slant only at 0°. A slant keeps advance widths, so wrapping is the
same as upright; the preview uses CSS `font-style: italic`. The angle field
is labelled "มุม", because "เอียง" now means italic (ตัวเอียง).
A page wider than the view (zoomed in, a landscape spread) scrolls left and
right: the page column is `w-max min-w-full` inside the `overflow-auto` view.
A view-wide `items-center` column overflowed both sides, and the left half
could never be reached, because scrollLeft does not go negative.

**10. A stored instant is shown on Bangkok's calendar** (`lib/dateFormat.ts`).
`formatDisplayDate` converts a full ISO instant (`…Z` / `…+07:00` —
createdAt, completedAt) to the Bangkok day; its first ten characters are the
UTC day, still yesterday here until 07:00 (a job closed at 03:00 read as the
day before). A plain date, a zone-less date-time and a DATE column arriving as
midnight UTC keep their own day. `bangkokDayOf(value)` is the same rule as a
`YYYY-MM-DD` string, for code that needs the day itself (the task picker,
a receipt's fallback payment date). Never `createdAt.slice(0, 10)`.

**11. A sale edit checks its numbers like a new sale.** `saleNumbersError`
(`lib/saleInput.ts`) is shared by POST /api/admin/sales (every line) and PUT
/api/admin/sales/[id] (whatever the edit sends): a quantity of at least 1, and
money that is a non-negative number or absent. The store turns anything it
cannot read into ฿0 (or a quantity of 1) and saves it without a word.
