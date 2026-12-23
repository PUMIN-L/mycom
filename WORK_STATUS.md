# Work status: what is done, cancelled, on hold, or waiting on the owner

**Read this before you start a task. Update it when a task ends or changes.**
It exists so an AI that picks up the work later is not confused about what was left half-way.
- How the code works: [`ARCHITECTURE.md`](./ARCHITECTURE.md).
- How work is done (the 8-step loop, Opus plans and checks while Sonnet writes): [`AGENTS.md`](./AGENTS.md).

The owner is not technical and works in Thai. Report to them in Thai, plainly.

Last updated: 2026-12-23 (Bangkok), `main` = `fa26006`, LIVE since 2026-12-23 00:22 (pushed on the owner's "อะไรเสร็จแล้ว push ก่อน"; Vercel built it, the public pages answer 200 and the admin ones send to /loginlol): the Next.js 16.5.3 upgrade (item 7), the whole content editor job (item 8: steps 1, 2, 3.1–3.5, 4.1 and 4.2; 4.3, several languages, not wanted for now), item 9 the `/dashboard` second round (368cdc3, 934e250, c3a931c), item 10 the login-history box hidden (81caa29), item 11's step 1 (b28c111), and fa26006 (a test that failed only in a fresh CRLF checkout — the push was made from a clean copy of the saved work, so the hook ran there). **Not pushed:** item 11's steps 2 (4c002c6), 3 (fa11fc3) and 4 (1e352ea) — item 11 is DONE. **Not pushed either:** item 12 step 1 (e6206b3). **In progress:** item 12 (`/crm/alerts` and `/crm/tasks`, 5 steps, approved 2026-12-23), step 2; then the maintenance-mode removal (own branch, not pushed). Before that, on 2026-12-22 00:09, the search (item 6); on 2026-12-21, in two pushes: the test fix under "Known test quirk", all 4 steps of the code audit's fix plan, the whole home page plan (steps 1 to 5), the new addresses `/lol` and `/loginlol`, then the gold of the other public pages to orange (fd8b668).

---

## Live state

- `main` is the live site (Vercel deploys it). Push only when the owner says "push main". The pre-push hook runs the whole suite with coverage.
- Working branch: `work-queue-dec10`. It is pushed with `git push origin work-queue-dec10:refs/heads/main`.
- `SCHEMA_VERSION` = **71** (`app/lib/db.ts`), on `main` too since 2026-12-21:
  - v69 = `suppliers.email`;
  - v70 = `sales_records.creditProfitLoss`;
  - v71 = `service_job_contacts` (the audit plan's step 3). The live database gets it at the first cold start after the push.
  - A new schema change is v72.
- There is **no test database**. Step 7 of the work loop (try it on a test DB) is always skipped, and the report must say so. `.env.local` may point at the LIVE database: never run `next dev`, `next start` or `next build` against it, and never connect to it.
- Full suite at the last push: 559 files / 14,068 tests, all passing.

## Done in December 2026 (all live after the 2026-12-18 and 2026-12-19 pushes)

Purchase order page `/purchase-order` (owner: make it as easy as the quotation):
- P.1 `8390cea`: an approval date, the missing-list, click-to-jump on the paper.
- P.2 `9af477e`: click-to-jump, the missing-list bar, and the save / print / PDF gates. Only "no supplier" and "no items" block.
- P.3 `71e9833`: a supplier typed on a PO joins the supplier list on save. A changed picked supplier gets the checkbox "อัปเดตข้อมูลผู้ขายในรายชื่อด้วย". Suppliers get an e-mail column (schema v69).
- P.4 `2f0a575`: the saved POs have their own page, `/purchase-order/saved`.
- P.5 `fc8b58d`:
  - numbered sections, and edit / preview tabs below `xl`;
  - a leave guard;
  - a catalog product picker;
  - browser drafts (offered back with กู้คืน / ทิ้ง).
- `5a1d6bf`: printing from the edit view printed a blank page. The fix is an `@media print` rule for `#po-preview-pane`.
- `eae0b6e`: the draft autosave timer could write back the draft of a PO that was just saved. The timer now writes only while `draftPayloadRef` still holds its own payload.
- `12a4b97`: 5 s `waitFor` ceilings in the PO and service-job page tests.

Service job page `/service-job`:
- S.1 `e598bb2`: click-to-jump, the missing-list bar, and the save / print / PDF gates.
- S.2 `d334784`: numbered sections, and edit / preview tabs below `xl`.

Commission (`/accounting`, the commission tab):
- `f5ad188` (schema v70): a credit note's "กำไรลดไปเท่าไหร่" can be typed on the commission screen. Blank means the whole credit note amount is lost profit (the owner's choice).

Accounting papers:
- `7780575`: the new PROFINLAB logo (`BUILTIN_LOGO_URL`, fixed) sits ABOVE our company's name, as on the quotation. It is on:
  - the invoice / tax invoice, the receipt, the billing note, the credit note and the debit note;
  - the commission payout summary PDF.
  The website's small logo beside the name (`SellerLogo`) is now only SheetPaper's unused fallback.

Quotation and contact (pushed 2026-12-19):
- `3e163e3`, the quotation `/quotation` (owner, 2026-12-19): the word หมายเหตุ is on the paper from the start.
  - While editing, an empty one shows a gray line; a click puts the cursor in the note's box.
  - "Empty" means no condition with text AND a blank note: both print under หมายเหตุ.
  - Empty is only warned about (the bar, the question before a print / PDF). The plain save asks nothing.
  - An empty one is never in the print, the PDF or a viewed saved quotation.
- `e24aec7`, the LINE ID `@598bhfvv` (owner, 2026-12-19): in the LINE pop-up and in the LINE card of `/contact`, on phones too. It is the LINE Official Account's own ID; the old personal ID stays banned.

## Cancelled: do NOT restart unless the owner asks

- **Task M, a third commission kind "ลูกค้าติดต่อมาเอง"** (ฟอร์ด 25% / พี่ต่อ 25% flat, outside the ladder).
  - The owner asked for it on 2026-12-18. The same day, while step M.2 was being reviewed, they cancelled it: "หยุดทำลูกค้าติดต่อมาเอง ไม่เอาแล้ว".
  - Step M.1 (`802b7ee`) was reverted by `d18ed13`. Both commits are in `main`, and together they change nothing.
  - The unfinished screen work (M.2) was never committed. It is only in a local `git stash` on the owner's PC, named "task M.2 commission direct kind - screens, cancelled by the owner 2026-12-18". Another machine or a cloud session will not have it.
  - The commission program has exactly two kinds: `ford` (ลูกค้าฟอร์ด, the ladder) and `tor` (ลูกค้าพี่ต่อ, flat 15 / 35).

## Decided by the owner (do not ask again)

- The rule "every PO of the month must have its cost typed before any commission of that month is paid" applies to **ALL POs**, not only Ford's (2026-12-18: "ทุก po"). It is already built that way; no change is needed.
- A blank "กำไรที่ลด" on a credit note counts as the full credit note amount.
- The default approver is filled in on a new PO. The PO terms are printed with no default text, and a warning shows when they are blank.
- A company, customer or salesperson that still has accounting documents **cannot be deleted** (2026-12-20: "ให้ห้ามลบบริษัท ลูกค้า หรือเซลล์ที่ยังมีเอกสารบัญชี"). Built in step 1 of the audit plan below.

## On hold

- **50 ทวิ** (the withholding-tax certificate): on hold by the owner. If it is restarted, its schema change takes the next free number (v72 or later; v71 is taken).

## Planned, waiting on the owner's go (do NOT start until told)

The owner asked for these two plans on 2026-12-18 and said "เก็บแผนไว้ก่อน เดี๋ยวบอกให้ทำ". Nothing has been built. **Item 1 is now APPROVED (2026-12-23) — see its first bullet.**

1. **Remove maintenance mode** (โหมดปรับปรุง).
   - **APPROVED 2026-12-23, at the END of the queue (after items 12 and 13), on its OWN branch, NOT pushed** — the owner: "ทำต่อท้ายคิว แยกกิ่งไว้ยังไม่ push (ให้ลบโค๊ด ปิดโหมดปรับปรุงเว็บ ไปเลย แต่เขียนบันทึกไว้ด้วยเผื่อจะเอาโค๊ดกลับมาใช้อีก แค่เขียนเป็นแนวทางไว้ว่าเคยทำไว้ยังไง)". So: remove the code for good (not the /settings switch), on a branch of its own (e.g. `remove-maintenance-mode`, from the work branch at that time) that the normal pushes do NOT include; it goes live only when the owner says, after merging it with the latest work and running every check again. Also write a short guide (a file in the repo, e.g. `docs/maintenance-mode-how-it-worked.md`) of HOW the mode worked — the setting, the overlay, the OTP-guarded switch, who could still see the site, the footer/SEO behaviour — and where the old code is in git (the commit before the removal), so it can be brought back; a guide, not a copy of the code.
   - **Before the deploy:** the owner must fix the placeholder phone 0888888888 and the house number in `/settings`, because the footer shows them to everyone the moment the mode is gone.
   - **Suggested trial:** switch the mode off in `/settings` first. That can be undone at once; removing the code cannot.
   - [`MAINTENANCE-MODE-REMOVAL.md`](./MAINTENANCE-MODE-REMOVAL.md) is **out of date**. Besides its list:
     - delete `__tests__/api/settings-maintenance-otp.test.ts` and `__tests__/lib/maintenanceConfig.test.ts`;
     - drop the two overlay cases in `__tests__/lib/siteThaiFont.test.ts`;
     - remove `maintenanceOn={false}` from `ClientNavigation`, `MobileLayout` and ten `Showcase*.test.tsx` files;
     - remove the `isMaintenanceMode`-only `settingsStore` mocks in six page tests and `pageMetadata.test.ts`;
     - update `ARCHITECTURE.md` in 3 places: the font section, the OTP list ("Five …/otp routes" becomes four), and the overlay `/index` paragraph, which goes.
   - **Move, do not delete,** the OTP burst-attack test in `__tests__/api/lockout-burst.test.ts`. It uses the maintenance route today; point it at another OTP route.
   - **Keep:**
     - `otpAttempts.ts`;
     - "maintenance" where it means ซ่อมบำรุง (`translations.ts`, `ProductsJsonLd.tsx`);
     - `/catalog` in the sitemap;
     - `useAuth` in `Footer`.
   - **No schema bump.**
2. **SEO after the removal.** The technical base is already done (ARCHITECTURE §14), so most of the work is facts and content.
   - **A, the owner:**
     - Search Console: submit the sitemap, request indexing of `/`, `/contact` and `/catalog`, and take a baseline;
     - a Google Business Profile as a service-area business, with the same name and phone as the site, plus customer reviews.
   - **B, code and content:**
     - B1: `sameAs` URLs;
     - B2: real facts and an FAQ on the 3 service pages;
     - B3: a read-only audit of every page (thin text, duplicate titles, alt text, broken links), then fill the thin showcase pages;
     - B4: measure speed with PageSpeed first, then fix;
     - B5: internal links between services, categories and showcase;
     - B6: knowledge articles.
   - **C, off-site:** brand and distributor links, Facebook, YouTube.
   - **Ask the owner first** for the Facebook / YouTube / Business Profile URLs, the service facts (standards, years, customers that may be named, brands), who writes articles, and who holds Search Console.
   - **Never invent facts, reviews or prices; never change existing URLs.**
3. **A better-looking home page** (asked 2026-12-20, "ทำอะไรได้บ้าง บอกมาก่อนยังไม่ต้องแก้ code": a plan only). Best done BEFORE maintenance mode is removed: visitors cannot see `/` now, a logged-in admin can.
   - Seen on the live page (headless Chrome, 1440 and 390 wide):
     - the hero's `h1` is 24px, smaller than the section headings under it (48px), and sits at 40px while the sections start at 104px;
     - gold headings, orange brand names and page buttons, navy card titles: no one main colour. The footer shows a "PF" square, not the real logo;
     - the product section is the whole catalogue (75 products, search, 9 pages): 4,713px of the phone's 8,739px, and it repeats `/products`;
     - after the products comes the footer: no reasons to choose us, no brands, no steps, no last call to action;
     - "VIEW DETAILS", "CONNECT" and 73 of the 75 product names / descriptions are English on the Thai page.
   - Plan: H1 colours, type and spacing; H2 the hero; H3 the services; H4 categories + best sellers (`bestSellerRank`, 9 are set) in place of the full list, which stays at `/products`; H5 new sections (reasons, brands, steps, last call to action); H6 the footer; H7 phone and speed.
   - **Careful with H4:** logged-in admins manage products inside `Products.tsx` on this page (publish, reorder, rename a category). That must move to `/products` or stay reachable before the list is shortened.
   - **Careful with H5:** `Clients.tsx` (SCG, PTT, CP …) and the hidden "15+ / 500+" figures are placeholders. Never show them; only facts the owner gives.
   - Data, for the owner to correct in the product editor: 14 products said "OHUAS"; the brand is OHAUS. (The owner began correcting them on 2026-12-20.)
   - A small bug to fix with H4: the home card's grey English line joins the paragraphs of a title ("MitutoyoThickness"), because it uses `stripHtml` where `htmlToText` puts a space. The owner's data is right. One product shows it today; quotations and POs use the Thai title and are not affected.
   - 2026-12-20: the owner chose **orange with navy** and asked for two mockups to pick from ("ทำภาพตัวอย่าง 2 แบบเลย ใช้สีส้มคู่สีกรม"). Mockups only; no site code until they pick one.
   - 2026-12-20: both mockups are DONE, desktop and phone each, on one private page (only the owner can open it): https://claude.ai/artifact/2LWLjEbfP1a4862p6kwdT2. **A "ผู้เชี่ยวชาญ"**: dark navy, led by the photos, a ruler line as the ornament. **B "แคตตาล็อก"**: light, led by the products, with a search box in the hero and the categories grouped by kind of work. Both leave out the customer logos and the "15+ / 500+" figures, and leave the phone number and the e-mail blank.
   - 2026-12-21: the owner picked **B, with changes**, and asked for a new mockup of it:
     - the top of the page (the big picture of the woman, the menu over it, the words, both buttons) stays EXACTLY as it is on the live site, so **H2 is dropped**: do not touch `Hero.tsx` or the look of `Navbar.tsx` on `/`;
     - the words "สินค้าขายดี" go. The mockup says "สินค้าแนะนำ". Ask, when H4 is built, whether the "Best Seller 🌟" badge on the public product cards (`Products.tsx`) goes too;
     - no "เลือกจากงานที่ต้องทดสอบ" and no groups: the grouping was invented for the mockup and put machines in the wrong group. Only the site's own categories, with its own names, in its own order (23 with products today);
     - the LINE ID is not shown on the home page. The button opens the pop-up with the QR code and the ID. `LineQrModal` does this already on a computer; on a phone the button opens the LINE app (`useLineContact`). The ID on `/contact` stays (the owner asked for it on 2026-12-19).
   - 2026-12-21: the second mockup ("แบบ B ปรับใหม่": desktop, phone, and the LINE pop-up) is DONE, first on the same private page as the first two. The search box moved from the hero to the heading "หมวดหมู่สินค้า"; the categories are one sheet of 4 × 6 cells (23 + "ดูสินค้าทั้งหมด"), the first 8 and a button on a phone.
   - 2026-12-21: the owner approved it ("แบบนี้ใช้ได้เลย วางแผนและทำทีละขั้น"). **The build, one step at a time, a report and a wait after each** (this replaces H1 to H7). `/` is still behind maintenance mode, so a half-changed page is not seen by visitors; best pushed when all five are done:
     1. the admin's product tools get a home on `/products` (they live in `Products.tsx`, in the home page's list). Visitors see no change. **DONE 2026-12-21** (ef1911b). For a logged-in admin `/products` opens on the tools, with a switch to "หน้าที่ลูกค้าเห็น"; the admin panel has the card "จัดการสินค้าหน้าเว็บ"; the create / edit forms come back there. The home page's list still has the tools too, until step 2 replaces it. Looked at in a real browser, offline, on saved public data (desktop and phone); no TEST DB, so not tried with a real login
     2. the home page: `หมวดหมู่สินค้า` (the site's own categories, one sheet), the search box, `สินค้าแนะนำ` (the ranked products) in place of the full list; the search needs a results view on `/products`. **DONE 2026-12-21** (30be48b; the LINE pop-up change below is 5939904). Looked at in a real browser, offline, on saved public data: 1440, 1366, 1000, 820, 390 and 360 wide, Thai / English / Chinese, with and without an admin. No TEST DB. 13 of the 14 OHAUS products are spelled "OHUAS" in the data: the search and the home cards read it as OHAUS (`MISSPELLINGS` in `app/lib/brands.ts`), but /products and Google still show the wrong word until the owner corrects the titles; then delete the row. The category pictures are the first product's picture of each category;
     3. the services as rows, the four steps, the brands, the last call for a quotation. **DONE 2026-12-21** (54b2f65). `Services.tsx`, `HomeSteps`, `HomeBrands`, `HomeLastCall` in `app/components/home/`. 11 brands show their logo, 7 their name; how to add a logo is at the top of `app/lib/brandLogos.ts`. Looked at in a real browser, offline: 1440 to 360 wide, three languages. No TEST DB;
     4. the footer (shared by every public page). **DONE 2026-12-21** (aac9091). White, four columns: the logo (the link home), the menu, the three service pages (new: only the home page linked to them), the contact. LINE is one link that opens the pop-up. Looked at in a real browser, offline: home, about, contact and a service page, 1440 to 360 wide, three languages, with an admin and in maintenance mode. No TEST DB;
     5. a check of the whole page: desktop, phone, three languages, speed; and ask about the gold accent on the other public pages. **DONE 2026-12-21** (448002f): five small touches (the back-to-top button in the visitor's language, the flags skipped by a screen reader, the photo's gap on a phone, a model name cut in two, the picture size on a wide screen). Looked at in a real browser, offline: 1920 to 360 wide, three languages, an automatic accessibility check (nothing left on the home page), no broken picture, no layout movement. Measured on the live site after the push, from the office computer: the home page draws its main part in 0.7 s and fetches about 0.5 to 0.6 MB; six public pages have no console error and no broken picture. /, /contact and /catalog are still under the maintenance cover for visitors. No TEST DB.
     - **The build is finished and pushed (2026-12-21).** The other public pages still have the gold: see item 5 below.
     - Decided by the owner 2026-12-21: (1) the "Best Seller 🌟" badge STAYS on the product cards, and the admin goes on turning it on per product (all ranked products have it off today); (2) the LINE button goes on opening the LINE app on a phone; on a computer the pop-up with the QR also asks whether to open the LINE app. LINE's documents say its https links do not open LINE for PC; LINE for Windows registers `line://`, so the button uses that, with the QR and the web link beside it for a computer without the program.
     - Asked by the owner 2026-12-21: (3) the NUMBER of brands goes ("จาก 18 แบรนด์" is off the line under หมวดหมู่สินค้า; do not bring a count back in step 3 either); (4) in step 3 the brands under "แบรนด์ที่เราจำหน่าย" are shown as LOGOS, not words. Logos were looked for on the brands' OWN websites only:
       - usable as they are (11): A&D (weighing.andonline.com), Binder (binder-world.com, the svg in the header), CanNeed (canneed.com), GBPI (gbpitester.com), GESTER (gester-instruments.com), IMADA (forcegauge.net), LONROY (lonroy.com), Memmert (memmert.com), Mitutoyo (mitutoyo.co.jp), SUMSPRING (sumspring.com), YASUDA (yasudaseiki.com);
       - found, but only in a version for another ground (2): OHAUS (us.ohaus.com serves a pale grey one), COMETECH (cometech.com.tw, invisible on white): the colour version is needed;
       - not found (5): 3NH (its site refuses automated visits), NEXTECH, MI-TECH, Shounuo, Yuanyao. **Do not take** nextech.co.th (a till-system company) or mi-tech.co.jp (water treatment): same name, other companies. The owner can ask the suppliers for the files;
       - a brand without a logo stays as a word in the same row, so the row can go live before the last file arrives. Logos are trademarks: the owner was told that a brand may have rules on how a dealer shows its logo.

4. **The admin hub moves from `/adminpanel` to `/lol`** (asked 2026-12-21; `/admin`, `/bg` and `/cat` were named first, `/lol` is the last word). **And the login page from `/login` to `/loginlol`** (asked the same day; `/login` redirects there). **DONE 2026-12-21** (e70ce8f, pushed). A logged-in admin on `/adminpanel` is moved on to `/lol`; a visitor who is not logged in gets the login page and is never told the new address (not in robots.txt, not by a redirect). The stickers' QR codes go on working. No TEST DB, so not tried with a real login. How it works: `ARCHITECTURE.md` §10, "Two addresses moved". `npx tsc` shows 4 errors in `.next/types/validator.ts` (a generated file that still names the old folders) until Next writes it again; they are not in the source.

5. **The gold of the other public pages becomes the home page's orange. DONE 2026-12-21 (fd8b668), pushed the same evening.** The owner first said yes (2026-12-21), then the same evening: "แผนเปลี่ยนสี ยังไม่ต้องทำ เดี๋ยวบอกให้ทำค่อยทำ". Later that evening: "เริ่มทำงานเปลี่ยนสีทองเป็นสีส้ม". The plan, colours only (no size, shape, wording or layout):
   - Pages: about, contact, the services, /products and its category pages, the catalogue, a product's page (its related products), the menu, 404 and the error pages, the picture LINE / Facebook show for a shared link (`opengraph-image.tsx`), `manifest.ts`.
   - `globals.css`: `--accent` = `--brand-orange-text` (the accent as text), `--accent-light` = `--brand-orange-on-navy`, `--accent-dark` = `#8f3700`, `--bg-secondary` = `--brand-tint`. Delete the unused gold: `--accent-gradient(-hover)`, `--border-color-hover`, `.premium-glass`, `.premium-card`, `.gradient-text` (grep first).
   - Filled buttons: `--brand-orange` with NAVY words (white on it is only 2.98:1). The outlined button on a service page: navy. Lines and dots: `--brand-orange`. Round grounds behind icons and numbers: `--brand-peach`. The menu's hover over the big photo: `--brand-orange-on-navy`; at rest the menu stays exactly as it is.
   - Too pale today, fix together: the English name under a product (/products, related products) and under a category's heading (2.6:1), and the small gold heading on /contact (4.4:1). The rule is 4.5:1.
   - Not part of it: `/dashboard` has its own gold in the title.
   - Checked in a real browser, offline: every page above at 1440 and 390 wide, the hovers, the share picture; no gold left, and the automatic accessibility check finds only LINE's own green button (white words, 2.25:1) on /contact. No TEST DB (no data is touched).

6. **The search: while typing, and in the text of the product pages. DONE 2026-12-21, LIVE 2026-12-22** (the owner: "เริ่มทำทั้ง 3 ขั้นเลย"). How it works: `ARCHITECTURE.md` §14, "The crawlable catalog".
   - Step 1 (`f938d94`): `/products` searches by itself 0.5 s after the last key. The box sits ABOVE the heading there, so it does not move while the results change. The little X the browser draws in a search box is hidden, on both pages (the owner asked for it the same day).
   - Step 2 (`607a1ce`): the search also looks in the text of the product pages (`/api/catalog-search`, a static file of about 130 KB, 32 KB compressed, asked for only when somebody is in the box). The products found by name come first. No schema change.
   - Step 3 (`c1acc02`): the home page shows up to 5 products in a list under the box (`app/components/home/HomeSearch.tsx`); Enter or the button goes to all the results. **Visitors do not see it while maintenance mode covers `/`**; they do see steps 1 and 2 on `/products`.
   - Tried in a real browser at 1440 and 390 wide, on a separate small app with saved public data: slow and failing requests, no internet, Back / Forward, words typed before the page was ready, an admin. The full suite: 558 files / 14,054 tests. No TEST DB. Not tried on a real phone with its keyboard open, nor in Safari.
   - **The two failed deployments** (`2cef7c1` 23:12 and `c03f129` 23:28 Bangkok): **cause found, fixed in `4f2a1e7`, live.** The owner sent the build log. `/api/catalog-search` is the only static `route.ts`; for a static route Next hands the handler a proxy in place of the request, `withRoute` read its `method`, and on Node 24 that throws. This PC has Node 22, where it does not, so every check passed here. `__tests__/lib/staticRoutes.test.ts` now refuses such a route. The fixed code was built (152 of 152 pages) and served on Node 24 in a separate copy, and the file refreshed itself after 60 seconds.
     - **For the next AI:** the tests and the pre-push hook run on this PC's Node 22; Vercel runs a newer one. Before a push that adds or changes a static page or route, build a clean copy on Node 24 with a stand-in database (never in the repo: `.env.local` may point at the live one).
     - After a push, check the deployment and not only the push: `https://api.github.com/repos/PUMIN-L/mycom/commits/{sha}/status` says whether it passed, without a login; `/api/catalog-search` is 404 on the old version.
   - Checked on the live site after the push, 1440 and 390 wide: ohaus 14, ASTM 15, usb 22, กระดาษ 2; the search file is 33 KB and is asked for only when the box is used; the home page is still under the maintenance cover.
   - Not a bug: "ยา" finds nothing in the texts (a Thai word needs three letters there, or half the catalogue would match).
7. **Next.js 16.4.1 → 16.5.3. DONE 2026-12-22, NOT pushed** (the owner: "เริ่มอัปเดต Next.js เป็น 16.5.3ได้เลย"). Only `package.json`, `package-lock.json` (`next`, `@next/env`, `eslint-config-next` pinned to the same version, the `@next/swc-*` binaries, sharp 0.35.6) and the new test `__tests__/lib/nextVersion.test.ts` (installed next ≥ 16.5.2, the lockfile matches, the three stay on one version). React is unchanged.
   - Why: 16.4.1 has 15 published advisories. Seven moderate ones from November are fixed in 16.4.5. Eight from 2026-12-15 (5 high, 3 moderate) are fixed only from **16.5.2**, the Active LTS line; 16.4.6 does not have them. Checked against this code, 14 of the 15 need something the site does not use (Server Actions, `use cache`, a self-hosted server, a custom `distDir`, edge runtime, proxy query matchers, wide `remotePatterns`). The one that applies is moderate: `next/font/google` fetching fonts at build time.
   - Checks: full suite 560 files / 14,078 tests; `tsc` only the 4 old `.next/types/validator.ts` errors; ESLint on the whole project 834 errors / 76 warnings, the same as before the upgrade. Built in a clean copy on Node 24 with a stand-in database: 152/152 pages. Served there: every public page 200, admin pages redirect to `/loginlol`, a cross-origin POST 403, a foreign image refused, the search file 75 products, the ISR refresh STALE → HIT after 60 s. The home-page list and the `/products` search tried in a real browser at 1440 and 390: the same as before. No TEST DB.
   - From 16.5, `next dev` rewrites the managed block at the top of `AGENTS.md` at every start; commit that change with the work.
   - `npm audit` still lists items outside Next (dompurify, quill, semver under sharp). Not part of this upgrade.
   - After the push: check the deployment (see item 6), then ask the owner to log in, open a quotation and save one.
8. **The content editor and the content page** (`/create-content` and the edit mode of `/showcase/[id]`). Asked 2026-12-22, a plan first, then "ทำตาม คำแนะนำแบ่งเป็นขั้น ทั้งหมด" (all four steps). **DONE 2026-12-22, not pushed** (4.3 not wanted for now).
   - Step 1, nothing lost by mistake. **DONE 2026-12-22, not pushed.** In the edit mode, moving, deleting, adding or replacing a picture no longer saves the page on its own (each used to PUT the whole page, half-typed text included); everything waits for บันทึก; the pictures the saved page no longer has are offered for deletion only after that save (the gallery ✕ used to offer it before anything was saved); ยกเลิก asks when there are changes; a warning before leaving (tab close / reload, and any link of the site; not the browser's Back button); `EditorSaveBar` fixed at the bottom of the screen on both pages (the body is padded and the admin bell lifted while it shows); `/create-content` asks for the product first; an emptied title is refused in Thai. How it works: `ARCHITECTURE.md` §11, "The content editors save in one place". Checks: full suite 566 files / 14,220 tests, tsc, lint no file worse, a clean build on Node 24, and 28 scenarios in a real browser on that build with a stand-in database and a signed test session (the saves answered by the test, never by a server). No TEST DB.
   - Step 2, what visitors see. **DONE 2026-12-22, not pushed.**
     - **Headings and links:** the text of a text / text-image block on `/showcase/[id]` is `rich-text content-body`. Its headings are sized, bold and dark, and its links are orange and underlined. Nothing else on the site changes.
     - **Empty lines:** runs show as one, and none at the start or end of a block. This is display only; the stored text is unchanged.
     - **Space under the title:** 32 px on a phone and 40 px from `sm` up (it was 64 / 96).
     - **Editor buttons** (block editors only, not the titles or the product editors): a heading picker (ข้อความ / หัวข้อ / หัวข้อย่อย) and a link button.
       - The link box opens empty unless the selected text is an address, and its example address is our own.
       - "www.x.com" is saved as https://www.x.com.
       - The box stays inside the editor frame.
     - **Paste:** a paste is cleaned BEFORE the editor puts it in (a Quill Clipboard subclass). The caret lands right after the pasted text, and one Ctrl+Z removes it. A first design cleaned the whole block after the paste; the browser showed the caret landing in the next line, so it was replaced.
     - **Words:** the editor's pickers and link box are in Thai.
     - **How it works:** `ARCHITECTURE.md` §5, "What a visitor sees of a content block, and the content editors' extras".
     - **Checks:**
       - full suite 575 files / 14,472 tests; tsc; lint, no file worse;
       - a clean build on Node 24;
       - a real browser on that build: 30 step-2 scenarios plus 10 for a paste in the middle of a block (computer and phone sizes), and the 28 step-1 scenarios again.
       - No TEST DB.
   - Step 3, easier to use: one shared editor in Thai for both pages, "+" between blocks, a settings menu per block, a preview, the gallery (buttons always visible, order, first picture), a description for each picture, a shorter title box, a better empty start. Split in five, told to the owner:
     - 3.1 **DONE 2026-12-22, not pushed.** The block list and the add-block bar of `/showcase/[id]` moved to `app/components/contentBlocks/` (`ContentBlockList`, `GalleryViewer`, `AddBlockBar`, `columnSizes`). Nothing visible changed: a canonical dump of the page's DOM (visitor, admin, edit mode, at 1440 and 390 px) is identical before and after on a Node 24 build, and the step 1–2 browser runs pass again. Suite 577 files / 14,525 tests.
     - 3.2 **DONE 2026-12-22, not pushed.** `/create-content` now uses the shared block list and add bar, so it looks like the edit mode and the real page (same width). In Thai; the title box is short (the `compact` prop of `RichTextEditor`); a page with no block shows big buttons for the first block (`BlockStartPanel`, on both pages). New blocks start empty (`newBlocks.ts`). ✕ on a block with something in it asks first, by block type (`deleteBlockQuestion.ts`); an empty block goes without asking. Checks: suite 583 files / 14,630 tests; tsc; lint, no file worse; a clean build on Node 24; a real browser on it: 26 step-3.2 scenarios (computer and phone sizes) and the step 1–2 runs again (28, 30, 10). No TEST DB.
     - 3.3 **DONE 2026-12-22, not pushed.** Edit mode only (a visitor's page is identical: a DOM dump before and after, at 1440 and 390 px). Every block's frame has a header: its type ("📝 ข้อความ", "🖼️ รูปภาพ", …) and ▲ ▼ ⚙ ✕ in one row. "⚙ ตั้งค่า" opens the block's settings under the header (picture size, which side the picture is on as two buttons, the gap below); one open at a time; on a phone the controls fit the panel. "+ เพิ่มตรงนี้" above every block adds a block right there (`insertBlockBefore`; a picture too). The bar that adds at the end moved from above the blocks to under them ("เพิ่มบล็อกท้ายหน้า"). Checks: suite 585 files / 14,745 tests; tsc; lint, no file worse; a clean build on Node 24; a real browser on it: 45 step-3.3 scenarios (1440, 390 and 320 px, a picture inserted in the middle and saved), and the earlier runs again (28, 30, 10, 26). No TEST DB.
     - 3.4 **DONE 2026-12-22, not pushed.** Gallery, edit mode: every thumbnail is a tile with ◀ ▶ ✕ always visible (no more hover-only ✕), a "รูปแรก" badge on the picture a visitor sees first and "ตั้งเป็นรูปแรก" on the others (moves it to the front); a thumbnail click only previews (`galleryEdits.ts`, pure). Fixed on the way: deleting a picture BEFORE the first-shown one used to make another picture "first". A description for every picture (`imageAlt` on image / text-image blocks, `imageAlts` on a gallery, a field under the picture): it becomes the picture's alt text; empty = the old alt (the page title); a field typed and emptied again leaves the page clean; the server cleans them (`sanitizeBlocks`: plain text, trimmed, 200 characters, at most 50). No schema change. A visitor's page with no descriptions is unchanged (DOM dumps of two pages before and after). Checks: suite 590 files / 14,896 tests; tsc; lint, no file worse; a clean build on Node 24; a real browser on it: 30 step-3.4 scenarios (1440 and 390 px, saved and read back), and the earlier runs again (28, 30, 10, 26, 45). No TEST DB.
     - 3.5 **DONE 2026-12-22, not pushed.** "ดูตัวอย่าง" on both pages: a button on the save bar (icon only on a phone) shows the page as a visitor will see it, from what is typed, with an orange banner and "กลับไปแก้ไข"; nothing is saved or sent. The editors stay mounted and are only hidden (Quill keeps its undo; a clean page stays clean). บันทึก / เผยแพร่เนื้อหา works from the preview; a refused check leaves the preview first. A picture opens full screen in the preview. The product badge is one shared component (`ContentProductBadge`), so the preview cannot drift from the page. The save bar wraps on a 320–360 px phone (the state on its own line above the buttons). A visitor's page and the admin's view are unchanged (DOM dumps of two pages before and after, 1440 and 390 px). Checks: suite 594 files / 14,979 tests; tsc; lint, no file worse; a clean build on Node 24; a real browser on it: 32 step-3.5 scenarios (1440 and 390 px, the create page too), the bar measured at 320/360/390/414 px, and every earlier run again (28, 30, 10, 26, 45, 30). No TEST DB.
   - Step 4, larger: split in three:
     - 4.1 **DONE 2026-12-22, not pushed.** A sixth kind of block, "📋 ตารางสเปก": rows of หัวข้อ | ค่า, group-heading rows, ▲ ▼ ✕ per row, "+ เพิ่มแถว" / "+ เพิ่มหัวข้อกลุ่ม", Enter to move on, and a paste of several rows from Excel or a web page (tabs, or "label: value" lines) becomes rows. A visitor sees a striped two-column table (empty rows left out; text, never HTML). On a phone the two inputs of a row stack and the rows are divided. The server cleans the rows (plain text, 200 / 500 characters, 200 rows); the product search reads them. No schema change; a visitor's existing pages are unchanged (DOM dumps). Checks: suite 599 files / 15,216 tests; tsc; lint, no file worse; a clean build on Node 24; a real browser on it: 47 step-4.1 scenarios (1440 and 390 px, both pages, the search), and every earlier run again. No TEST DB.
     - 4.2 **DONE 2026-12-22, not pushed (706f7a1).** An empty page opens with "เริ่มสร้างหน้านี้": a wide card "เริ่มจากแม่แบบหน้าสินค้า" puts in five blocks (a จุดเด่นของสินค้า heading, a gallery, a ข้อมูลทางเทคนิค heading, a spec table, a YouTube block; `productPageTemplate()` in `newBlocks.ts`), unsaved like any other block; then the six single-block buttons under "หรือเลือกบล็อกแรกเอง". A visitor no longer sees a block with nothing in it (`blockShownToVisitor.ts`: a picture block without a picture, an empty gallery, a spec table without rows, a YouTube block without a link); a text + picture block without a picture shows its text at full width, and the "ยังไม่มีรูปภาพ" box is gone; the editor still shows every block. The first block a visitor sees loads its picture at once. An untouched template saved as is shows a visitor only the two headings. Checks: suite 604 files / 15,346 tests; tsc; lint, no file worse (ContentBlockList 4 → 0); a clean build on Node 24; a real browser on it: 34 step-4.2 scenarios (1440 and 390 px, both pages, saved), every earlier run again (three old scripts updated for the new panel heading), and the DOM dumps of two existing pages unchanged. No TEST DB.
     - 4.3 content in several languages: **NOT NOW — the owner chose "ยังไม่ทำ" on 2026-12-22** (offered: type each language in tabs, or AI translation, or not now; told that Google sees only Thai today because the language is picked in the visitor's browser). Do not start it unless asked.
9. **The `/dashboard`, a second round. ALL 3 STEPS DONE 2026-12-22, not pushed (368cdc3, 934e250, c3a931c)** (asked 2026-12-22, "ทำให้สวยและดูง่ายขึ้น ใช้ง่ายขึ้นได้ยังไงบ้าง"; then "ต่อคิว dashboard ไว้เลย ทำทั้ง 3 ขั้น"). An earlier 12-item round was done in November (`ARCHITECTURE.md` §8f). No figure is computed differently. The permanent note under the charts must stay visible (it may become short lines under the chart, never hidden).
   - Step 1 **DONE 2026-12-22, not pushed (368cdc3).** As planned below, with these choices: the hub button (`AdminHomeButton`) stays on the row, because it is the same on every admin page; the "หน้าอื่น" menu holds อุปกรณ์ที่ขาย, บันทึกรายจ่าย and รายการขาย (with its count). Chart colours in `app/dashboard/chartColours.ts` (money in orange `#e85a00`, ต้นทุนสินค้า light violet `#8b7be0`, รายจ่าย deep violet `#5b45c4`; checked with the dataviz colour-blindness validator). Also translated: Serial Number → หมายเลขซีเรียล, Invoice → ใบแจ้งหนี้, Service → บริการ; the Excel column อัตรากำไร% and sheet "ยอดขาย …". Left as they were: the sale form's shared parts (`QuotationPickerSection`, `QuotationLineItemsEditor`, `DatePicker`, `SaleAccountingLockNotice`) still have indigo accents — shared with other pages. Seen on a phone, not changed in step 1: the period bar wraps into two untidy lines at 390 px, and Excel sits alone on a row of the header — both for step 2 (the period bar is redone there). Checks: suite 607 files / 15,402 tests; tsc; lint, no file worse; a clean build on Node 24 WITH accounting on (`NEXT_PUBLIC_ACCOUNTING_ENABLED=1`); a real browser on it with every API call answered by the test: 74 checks at 1440 / 390 / 320 px (`dash1.run.mjs`). No TEST DB.
   - Step 1 plan, looks and words: one set of colours like `/lol` (orange as the main colour; green and red only for up and down), Thai names in place of "Profit Margin", "Conversion Rate", "Top 10", "Margin", the header down to the main button + Excel with the other links in one menu, the category pie as horizontal bars, the note as short lines under the chart.
   - Step 2 **DONE 2026-12-22, not pushed (934e250).** As planned below. Choices: the ยอดขาย and กำไร cards open the รายการขาย tab with the period's WHOLE list (the table's search and Top-10 narrowing are cleared); เงินเข้าจริง has no change line (the API has no previous figure for it); ยอดรอส่งของ in whole baht on its card (the section keeps satang); on a phone the period controls are a card that scrolls away and only a short ◀ period ▶ strip with the tabs stays pinned (the card has no ◀ ▶ of its own there); Excel is a 40 px icon below sm. Fixed after the first browser run: Excel still wrapped at 390 px, the period showed three times on a phone, the backlog card showed .00. At 360 px the hub, หน้าอื่น and Excel no longer fit one row (they wrap; fine). Checks: suite 609 files / 15,463 tests; tsc; lint no file worse; a clean Node 24 build with accounting on; a real browser, 82 checks at 1440 / 768 / 390 / 320 px (`dash2.run.mjs`), and the step-1 checks again (`dash1.run.mjs`, 68 pass; the 6 others expected two money charts, now one with a switch). No TEST DB.
   - Step 2 plan, layout: three tabs under the period bar (ภาพรวม / อันดับ / รายการขาย), four big cards (ยอดขาย, เงินเข้าจริง = the `received` figure the second chart already plots, กำไร, ยอดรอส่งของ) with the other five in a small row, the two money charts as one chart with a switch, the period bar fixed at the top while scrolling, cards that open their detail.
   - Step 3, convenience: the period remembered and kept in the address, the sales table sortable by its columns, a small 6-month trend line in the big cards, a comparison with the same period a year before. Added while testing step 2: the sales table on a phone gets a minimum width (it scrolls sideways instead of breaking a name letter by letter). The brief is written (`brief-dash3.md` in the session's scratchpad).
   - Step 3 **DONE 2026-12-22, not pushed (c3a931c).** As planned (details in `ARCHITECTURE.md`, round 2 step 3). Choices: the address is `?period=&value=&tab=`, read once on arrival (a bad one is ignored without a word and left as it is) and written with replaceState (Back still leaves the page; `?edit=` is kept); the table's sort is NOT kept in the address and does not change the Excel export; a sale with no cost typed yet counts as the lowest margin; the trend line is drawn in ยอดขาย, เงินเข้าจริง and กำไร (not ยอดรอส่งของ), over the six months that end at the period (or this month, if earlier); the last-year line is on ยอดขาย and กำไร for a month or a quarter only (a year's previous period already is last year). The overview's three periods now come from one helper, `periodFigures` (the same SQL, asked together). Fixed in review: after a client navigation (a link from another page) the first render still saw the OLD page's address — Next writes the new one in an insertion effect — so the address is only read on `/dashboard` itself; and the trend lines sat at different heights in a row of cards (the card spread its spare height between every line). Checks: suite 612 files / 15,564 tests; tsc; lint no file worse; a clean Node 24 build (151 pages); a real browser, 52 checks at 1440 / 390 px (`dash3.run.mjs`: arrival, a bad address, writing, reload, a client navigation and Back, sorting, trend lines, last year, the phone table), and steps 2 and 1 again (82 pass; 68 + the same 6 expected). No TEST DB.

10. **Hide "ประวัติการเข้าสู่ระบบ" on `/settings`. DONE 2026-12-22, not pushed (81caa29).** Checks: suite 608 files / 15,439 tests; tsc (a fifth stale `.next/types` line names the removed route until Next writes that file again); lint no file worse; a clean Node 24 build (151 pages; the route answers 404); /settings in a real browser at 1440 / 390 px (`set.run.mjs`): no box, never asks for it. No TEST DB. Also removed, as nothing else used them: `listLoginHistory`, `mergeLoginSteps`, the labels and the row-reading helpers (`lib/loginHistory.ts` keeps three types). Approved 2026-12-22 (the owner: "ลบเก็บประวัติเข้าสู้ระบบออกด้วยไม่ได้ใช้"; asked which kind, chose "ซ่อนกล่องอย่างเดียว"). Only the box goes, with what only it uses: `LoginHistorySettings.tsx`, the route `GET /api/auth/login-history` and their tests. **Kept:** `login_events` still records every login for 365 days, and the new-device email still goes — its 5-an-hour / 20-a-day cap counts those rows (`lib/loginEvents.ts`; `lib/loginHistory.ts` stays, `loginEvents.ts` uses its labels). The email's last line "ดูประวัติการเข้าสู่ระบบทั้งหมดได้ที่หน้า \"ตั้งค่าระบบ\"" (`lib/mailer.ts`) goes too. No schema change. The other two choices offered were declined: stop recording and drop the table (keeping the email), or drop the email as well.

11. **`/customers`, all four tabs. DONE 2026-12-23 (step 1 b28c111, live; steps 2, 3 and 4 4c002c6, fa11fc3, 1e352ea, not pushed). Approved 2026-12-22, after dashboard step 3** (asked "หน้านี้ทั้งหมด บริษัท พนักงานขาย อุปกรณ์ที่ขาย สามารถทำให้ใช้ง่ายขึ้น สวยขึ้นได้อีกหรือป่าว"; then "ให้ต่อคิวงาน /customers ทั้ง 4 ขั้น ต่อจาก dashboard ขั้นที่ 3 เลย"). Seen in a real browser on a built copy with sample data (1440 and 390 px). No schema change in any step.
   - Step 1, fixes: at 1440 px the customers and companies tables are wider than their box (1,311 / 1,390 px), so the จัดการ column (edit / delete) is off the right edge and the companies' note is cut; make them fit (secondary facts as a second line under the name). On a phone the equipment tab makes the WHOLE page wider than the screen (772 px at 390) and squeezes its three top buttons.
   - Step 1 **DONE 2026-12-22, LIVE since 2026-12-23 00:22 (b28c111).** Customers: แผนก is a gray line under the company (not a column), the name and company cells wrap, the last-note time is a small second line under its date; companies: หมายเหตุ is one gray line under the name (whole note on hover), not a column; cell padding px-3. The equipment tab widened a phone page to 772 px because the จัดการ header's `sr-only` span (absolute) had no positioned ancestor inside the scroll box: the box is now `relative`. Every tab's header buttons wrap to a second row. Note (said wrongly to the owner at first): the companies search never matched the note — unchanged. Checks: suite 613 files / 15,593 tests; tsc; lint no file worse; a clean Node 24 build (151 pages); a real browser, 35 checks (`cust1.run.mjs`): the two tables fit at 1440 / 1280 / 1024 px with จัดการ in view, no tab wider than a 390 or 320 px phone, header buttons one line each. No TEST DB.
   - Step 2 **DONE 2026-12-23, not pushed (4c002c6).** As planned below. Added: `formatThaiDate` and `thaiDateTimeParts` (`lib/dateFormat.ts`); the equipment tab's count comes from `GET /api/admin/equipments?count=1` (`countEquipments`, a COUNT(*), admin login still needed) until the tab has loaded, then from the tab's own list; no number if the count fails. The Thai month sits in a 2em box so the years line up in a column (widest month เม.ย. is 1.92 em). Checks: suite 614 files / 15,660 tests; tsc; lint no file worse; a clean Node 24 build (151 pages); a real browser: `cust2.run.mjs` 25/25 (brand colours, count 26, headings gray-600, Thai dates, expired said once, still fits at 1024 px, nothing wider than a 390 px phone) and `cust1.run.mjs` 35/35 again. No TEST DB. Seen in the screenshots, not changed (it was like this before): the equipment tab's 🔕 ปิดเตือนประกัน chip breaks onto two lines at 1440 px — fold into step 3.
   - Step 2, the plan: filled orange buttons with navy words (the brand rule; they are white now); Thai dates in พ.ศ. ("22 ธ.ค. 2569", not "22 Dec 2026") — NOT by changing `formatDisplayDate` (`lib/dateFormat.ts`): it is shared by 59 files, including Excel exports, e-mails, error messages and the printed commission payout paper, so changing it would change documents too (found 2026-12-22 while planning; the owner had been told the whole back office would change — step 2 does /customers' screens only and the report says so); the equipment tab says "expired" once, not twice, and gets a count on its tab; darker table headings; a shorter page header.
   - Step 3 **DONE 2026-12-23, not pushed (fa11fc3).** Below 1,024 px every tab is cards (one column, two from 640 px), the table from 1,024 px; `useMinWidth` renders ONE of the two (the table without matchMedia: server, jsdom). โทร (`callHref`), อีเมล (`mailtoHref`), edit, delete (always visible on a card, `RowActions size="card"`), ใบ Job on a machine; "เรียงตาม" dropdown over the cards sets the headers' sort. Checks: suite 617 files / 15,793 tests; tsc; lint no file worse; a clean Node 24 build (151 pages); a real browser `cust3.run.mjs` 49/49 (390 / 320 / 768 / 1023 px cards, 1024 / 1440 table, a resize swaps them without a reload, tel/mailto do not open the window, the card does, delete asks, the sort works, the 🔕 chip one line) and `cust1` 35/35; `cust2`'s 390 px heading check now finds no table — expected, the cards replaced it. No TEST DB. Seen, for step 4: at 768 px the customers search box is squeezed by the green-card legend on the same row, and the site-wide bell button (bottom left) covers part of a card while scrolling on a phone.
   - Step 3, the plan: cards instead of the wide tables on all four tabs, with a call button (`tel:`) and a mail link.
   - Step 4 **DONE 2026-12-23, not pushed (1e352ea).** Checks: tsc 0 extra, lint no worse (18 files), suite 621 files / 15,907 tests, Node 24 build 151/151, browser `cust4.run.mjs` 20/20 (one check first failed on the script's own selector: a filter that is on shows only the name, so it is found by its group label), `cust1` 35/35, `cust3` 49/49. TEST DB skipped (none). The jump to the equipment tab searches by name, so a similar name ("คุณสมชาย" / "คุณสมชาย ใจดี") shows too — it is a search, accepted.
   - Step 4, the plan: filter customers by เซลล์ผู้ดูแล and by จังหวัด; the customer window shows their company (address, phone, caretaker) and their machines with the warranty state; the company window lists its machines; the salespeople tab shows how many companies each looks after, leading to the companies tab filtered to them.
12. **`/crm/alerts` (ศูนย์แจ้งเตือน) and `/crm/tasks` (สิ่งที่ต้องทำ). IN PROGRESS (steps 1 e6206b3 and 2 7bae011 done, not pushed; then item 13 (Christian-year dates) BEFORE step 3), after item 11. Approved 2026-12-23** (asked "หน้าศูนย์แจ้งเตื่อนกับ … หน้าสิ่งที่ต้องทำ ยังดูยากๆใช้งานยาก และไม่สวย แก้ไขให้ดีขึ้นหน่อย จะทำอะไรได้บ้าง"; then "ต่อคิวงาน /crm/alerts และ /crm/tasks ทั้ง 5 ขั้นนี้ ต่อจาก /customers ขั้นที่ 4 ได้เลย"). Seen in a real browser on a built copy with sample data (`crmlook.run.mjs`, 1440 and 390 px). No schema change; the alert queries stay as they are.
   - Step 1 **DONE 2026-12-23, not pushed (e6206b3).** `lib/alertCardText.ts` (days text), `lib/alertSort.ts` (tiers: overdue visit/call → today's → missing doc / due bill → expired warranty / overdue calibration → rest; tiers 0–1 oldest first, else server order), action rows always visible, `AlertCardName` (a real button in each card's h4; a Link on a bill) + named snooze buttons. Checks: tsc 0 extra, lint no worse, suite 15,967, Node 24 build 151/151, browser `crm1.run.mjs` 17/17 (two script fixes: Chrome reports the ring colour as `lab()`, and a smooth scroll needs ~1 s before a tap). TEST DB skipped.
   - Step 1, the plan: an expired warranty says "เหลือ -3 วัน" (should be "หมดมาแล้ว 3 วัน"); the warranty and calibration cards' buttons (ดูรายละเอียด, ⏱) are `opacity-0 group-hover:opacity-100` — never seen on a phone; a call due TODAY sorts near the end (only overdue items are pulled up; the rest are in fetch order); the cards are `div onClick`, not reachable by keyboard.
   - Step 2 **DONE 2026-12-23, not pushed (7bae011).** `app/crm/alerts/alertStyles.ts` (`alertTone()`: late / today / normal, and the class maps), Thai dates and words, red only for late, nothing pulses, the snooze button says "เลื่อน", brand-orange primary buttons with navy words; header ~35% shorter (to-do link with count, guide and refresh as icon buttons, sticky from sm up); the date-search box became a button on the tab row (an icon until 2xl); tabs wrap from sm up (one line at 1280/1440); cards 2 columns at md/lg, 3 from xl; card buttons `whitespace-nowrap`; the bottom strip inside the page box. Checks: tsc 0, lint no file worse, 16,056 tests, Node 24 build 151/151, browser 28/28 + 17/17 at 1440/1280/1024/768/390; TEST DB skipped (none).
   - Step 2, alerts looks: Thai พ.ศ. dates everywhere (now "19 Dec 2026", "2026-12-03", "บันทึกเมื่อ 3 Nov 2026" mixed), Thai words ("Service" → "เข้าบริการ"); brand colours (each type and each button has its own colour, the selected tab is indigo) — red kept for overdue only; the ⏱ button says "เลื่อน"; a shorter header (5 buttons); the date-search box folded into a button; the "สิ่งที่ต้องทำ" strip at the bottom is wider than the content.
   - Step 3, alerts use: grouped by urgency with headings (เลยกำหนด / วันนี้ / 7 วันนี้ / ภายหลัง) instead of one mixed grid; compact one-line rows (23 alerts are 6,500 px on a phone now); the tab strip on a phone is cut off.
   - Step 4, tasks looks: the title and its sentence appear twice (page header and board box); "บันทึกเอง" on every card (every task here is); the dashed yellow frame and a colour per topic are noisy; a tick box before the title instead of the big green "✓ เสร็จแล้ว" button, with a short "ยกเลิก" after ticking.
   - Step 5, tasks use: grouped by due date (เลยกำหนด / วันนี้ / 7 วันนี้ / ภายหลัง / ไม่มีกำหนด); compact rows; quick add (type a title, Enter); a search box; on a phone the topic filter is one scrollable row (four rows now).
   - Both pages: the site-wide bell (bottom left) covers the cards' edge — leave room for it.
13. **Christian-year dates across the whole site. IN PROGRESS (step 1 done 78c4bcb, step 2 being written), runs right after item 12 step 2 and BEFORE its step 3. Approved 2026-12-23.** The owner: "เปลี่ยนเป็นวันที่แบบ ค.ส. ทั้งเว็ป"; format chosen "7 ธ.ค. 2026" (day, Thai short month, Christian year) for screens, Excel, e-mails, error messages and papers. `formatSlashDate` ("07/12/2026", the accounting papers) stays. Stored values unchanged; no schema change.
   - Document numbers: the owner answered "เปลี่ยนเลขเอกสารด้วย" to a question whose example (QT-2569-0118) was WRONG — every number already uses the Christian year (QT231226-22, INV2026120001, PO/job sheet DDMMYY), so nothing changes there; the owner was told.
   - Step 1 **DONE 2026-12-23, not pushed (78c4bcb).** Checks: tsc 0, lint no file worse, 16,049 tests (7 fewer: the removed Buddhist-year helper's tests), Node 24 build 151/151, browser dates 9/9 + 23/23, alerts 28/28, customers 35/35 + 49/49; TEST DB skipped. Audit-log rows written before keep their English dates (stored text).
   - Step 1, the plan: `app/lib/dateFormat.ts` — formatDisplayDate / formatDisplayDateTime / displayDateTimeParts in Thai month + Christian year; formatThaiDate and thaiDateTimeParts removed (their callers use the two above); ~60 files follow. Brief: scratchpad `brief-ad-dates-1.md`.
   - Step 2: the spots that add 543 themselves — dashboard (period names, year picker, chart labels, `dashboardPeriod.ts`, `orderChart.ts`, `types.ts`, the date search), the PO list (`poSavedFilter.ts`, `poDraft.ts`), the quotation paper and draft time (`quotation/page.tsx`), the task board (`taskBoard.ts`, `TaskBoardSection.tsx`), Excel month labels (`exportRules.ts`), `QuotationPickerSection.tsx`; plus a guard test that no Buddhist-year math or `th-TH` date call comes back.

## Fixes from the code audit of 2026-12-20: all 4 steps DONE and pushed 2026-12-21

Another AI audited the code. All 19 findings were checked by reading the code; 15 have a real part. The owner first asked for a plan only, then (2026-12-20) said to fix all 4 steps in order: "วางแผนแก้ให้ครบทั้ง 4 ขั้นเรียงตามลำดับ opus คิด วางแผน ตรวจสอบ sonnet ทำเหมือนเดิม". No push until they say "push main". The commits: step 1 `640c03a`, step 2 `0042488`, step 3 `2725585`, step 4 the commit "audit plan, step 4".

The unused-picture delete in `/settings` (C-1) was unsafe until step 1 went live with the push of 2026-12-21.

1. **Step 1, data that can be lost. DONE 2026-12-20, pushed 2026-12-21.**
   - C-1: `purchase_orders.data.approverSignatureUrl` is not scanned by `imageUsageHelper.ts` (`isCloudinaryImageInUse`, `getAllUsedImageUrls`) nor by `imageReferences.ts` (`listImageReferences`), so an old PO's signature can be offered as unused.
   - C-2: block the deletes decided above, in the DELETE routes and `deleteBlockers.ts`. Every status counts, drafts and cancelled ones too. `deleteSalesperson` clearing `companies.salespersonId` is by design.
   - L-3: deleting a salesperson who is already gone answers 500; it should be 404.
   - H-1: `POST /api/products` drops `supplierIds`.
   - H-2, first part: `requestCompany()` in `app/service-job/page.tsx` does not clear `additionalContacts` when no machine is picked.
2. **Step 2, wrong or broken screens. DONE 2026-12-20, pushed 2026-12-21.**
   - H-3: `mapRow` in `saleLineItemStore.ts` clamps on read, so a credit note's lines show 1 / ฿0.00. Also guard the cost APIs against a credit note's sale.
   - M-3: new customers and quotations on the dashboard are 7 hours off (UTC ISO against Bangkok dates). The audit's other half, `getSmartInsights` (top category, "เดือนนี้"), is NOT shown anywhere: the page dropped it long ago, so it is left as it is.
   - Found while reading: opening a sale from /crm/alerts when its COSTS fail to load gave a form with no costs, and saving it deleted the stored ones. Now the form does not open: it says so, with ลองใหม่.
   - Found while reading: saving a debit note's sale (quantity 0) from the dashboard or the CRM writes quantity 1, on the sale and on its line (`cleanInput`, `recalcSaleTotalsTx`).
   - M-1: `EquipmentEditModal` and `SalesRecordEditModal` crash on a failed load when opened from /crm/alerts and /crm/tasks.
   - H-5: after a backup-code login, `router.replace(afterLogin())` can override the move to `/settings#two-factor`; return `userId` from both login routes.
3. **Step 3, save a job sheet's additional contacts. DONE 2026-12-20, pushed 2026-12-21** (H-2, second part; schema v71, the new table `service_job_contacts`). The owner said yes on 2026-12-20.
   - Saved, reopened and reprinted in the order they were picked; names and phones are read live, like the main contact's.
   - Old sheets cannot get back names that were never saved.
   - A person who is an additional contact on a sheet cannot be deleted; /customers says why.
   - **After the push, the first visit to the live site creates the table.** A Vercel preview never does, so job sheets fail on a preview until then.
4. **Step 4, small ones. DONE 2026-12-20, pushed 2026-12-21.**
   - M-6, the product pages:
     - the "unsaved" warning compares with what was LOADED or SAVED. `/edit-product` was "unsaved" from the moment it opened;
     - a category the page picks, and stored text the editor rewrites as it opens it, are not edits;
     - the Best Seller badge and a new category's names are watched too.
   - M-6, `/create-content`: one press publishes once, and the refusals are in Thai.
   - Found while reading: a new category was created again when the product save failed and the admin pressed save again. It is kept and picked now.
   - Found while reading: on a showcase page, the picture of a deleted "ข้อความ + รูป" block is offered for deletion like the others.
   - L-1: the alert bell shows on `/accounting` too.
   - M-5, first part: in the PDF editor, an edit that changes nothing no longer joins the next real edit to the step before it, so one undo takes back one edit.
   - M-4: a refund needs a real calendar date and an invoice that is issued (not a draft, not cancelled). Two saves at once can no longer double a customer PO number: a lock row in `settings`, so there is **no schema change**.
   - H-4: a stored PO is never overwritten by another PO with the same id. The same content again is a success (a replay); different content, or a PO that was cancelled or replaced, is refused. Only "the number is taken" moves the number on the page.
   - L-4: **no change needed.** `/service-job` never had a screen for typed machines, so no sheet has any.

Seen while working, NOT fixed (offer them to the owner):
- (The full suite after step 4: 530 files / 13,240 tests, all passing.)
- `/create-content` labels the product "ผูกกับ Product (จำเป็น)", but publishing does not check that one is picked.

Left out on purpose:
- H-6: cannot happen.
- M-2: no effect in Thai time.
- M-5, second part: development mode only.
- M-7: the test is already fixed, and the suggested effect change would pull the list back on every reload.
- L-2: harmless.
- The document number gap in M-4: by design. The suggested fix would reuse deleted documents' numbers.

## Offered to the owner, not requested (do not build unless asked)

- Print the credit note's "กำไรลดลง X" line in the commission Excel and PDF. Today the totals are right, but that line is not shown.
- A locked service job could open on the "ดูตัวอย่าง" tab on a phone.

## Not yet checked on a real device

- The PO and service-job pages' tabs on a phone. They were checked in tests and in headless Chrome, not on a real phone.

## The owner's own to-dos (outside the code; remind them when relevant)

- Fix the placeholder phone number 0888888888 and the house number in `/settings`. The live address there starts at "ถนนงามวงศ์วาน". The full one, confirmed by the owner on 2026-12-20: "93 ซอยงามวงศ์วาน 6 แยก 19 ถนนงามวงศ์วาน ตำบลบางเขน อำเภอเมืองนนทบุรี จ.นนทบุรี 11000" (the papers already have it). The phone, real photos and business figures: "ที่เหลือยังไม่มี" (none yet).
- Maintenance mode is still ON. See [`MAINTENANCE-MODE-REMOVAL.md`](./MAINTENANCE-MODE-REMOVAL.md) before removing it.
- Set `CRON_SECRET`.
- Turn on 2FA on the site, Gmail, GitHub, Vercel, TiDB and Cloudinary.
- Set up database backups.

## Known test quirk

- `__tests__/pages/productSpecsPage.test.tsx` failed now and then in a full run (scrollTop 0 vs 40), and blocked a push on 2026-12-19. **Fixed 2026-12-19, in the tests only.**
  - Cause: the test waited for the dialog to close, then at once checked something the page does in a `useEffect`, which runs just after that commit.
  - Fix: `await waitFor(...)` around that check. The `beforeunload` test in the same file had the same fault and got the same fix.
  - The same pattern in another page test is the first thing to look for when a test fails only now and then.
- If a test fails twice the same way under the pre-push hook, do not blame slowness. Run the full suite with `--coverage` and `DEBUG_PRINT_LIMIT=300000` to see the whole DOM. That is how the draft-timer bug (`eae0b6e`) was found.
- Run vitest from PowerShell, not Git Bash: from Git Bash every test file fails, and it is not a code bug.
