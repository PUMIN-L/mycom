import type { MetadataRoute } from "next";
import { SITE_URL } from "./lib/site";
import { getAllContentsMeta, getContentImageIndex } from "./lib/contentStore";
import { getAllDocuments, isDocumentPublic } from "./lib/documentStore";
import { getAllProducts, isProductPublic } from "./lib/productStore";
import { isMaintenanceMode } from "./lib/settingsStore";
import { getProductsData } from "./lib/getProductsData";
import { PRODUCTS_PATH, categoryPath } from "./lib/catalogPaths";
import { SERVICE_PAGES, servicePath } from "./lib/servicePages";
import { sitemapImages } from "./lib/sitemapImages";
import type { DocumentData } from "./lib/types";

// { images } for the pictures a page shows, or nothing (lib/sitemapImages.ts):
// the image sitemap is how product photos reach Google Images.
function withImages(urls: Iterable<unknown>): { images?: string[] } {
  const images = sitemapImages(urls);
  return images ? { images } : {};
}

// Generated at request time so newly-added content/documents appear without a rebuild.
export const dynamic = "force-dynamic";

// { lastModified } for a stored ISO date, or nothing — an entry without a
// lastmod is better than a wrong one (an unparseable date, or "now").
function lastModified(iso: string | null | undefined): { lastModified?: Date } {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? { lastModified: date } : {};
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // /catalog is covered by the maintenance overlay (MAINTENANCE_BLOCKED_PATHS),
  // so while that is on there is nothing for a crawler to index there — asking
  // Google to come back weekly for a page that only shows "กำลังปรับปรุง" is
  // what turns a maintenance window into a ranking problem.
  //
  // `/` and `/contact` are blocked by the same overlay but stay listed on
  // purpose — the overlay itself carries the business name and services for
  // exactly this case (see MaintenanceOverlay.tsx), so those URLs still return
  // something worth indexing. /catalog has no such copy.
  //
  // Deliberately NOT wrapped in a try/catch, unlike the reads below:
  // isMaintenanceMode() cannot reject — it catches a failed read itself and
  // returns false, with that catch kept OUTSIDE its cache so a failure is
  // never stored (see settingsStore.ts). A settings-table blip therefore
  // leaves /catalog listed rather than quietly shrinking the sitemap on an
  // ordinary day, which is the behaviour we want here anyway.
  const maintenanceOn = await isMaintenanceMode();

  // Read before the routes they decorate: /products and the category pages
  // show the product photos, /catalog the catalog covers. getProductsData
  // returns public products only and never throws (an empty catalog on a
  // failed read), so a DB hiccup drops these entries rather than the sitemap.
  const catalog = await getProductsData();
  let publicDocuments: DocumentData[] = [];
  try {
    publicDocuments = (await getAllDocuments()).filter(isDocumentPublic);
  } catch (err) {
    console.error("sitemap: failed to load documents:", err);
  }

  // No lastModified on these. It used to be "now" on every fetch, which tells
  // Google nothing — it learns to ignore a lastmod that always changes — and
  // these pages change when the code does, not on a clock.
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "weekly", priority: 1 },
    {
      url: `${SITE_URL}${PRODUCTS_PATH}`,
      changeFrequency: "weekly",
      priority: 0.8,
      ...withImages(catalog.products.map((p) => p.image)),
    },
    ...SERVICE_PAGES.map((s) => ({
      url: `${SITE_URL}${servicePath(s.slug)}`,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    { url: `${SITE_URL}/about`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/contact`, changeFrequency: "monthly", priority: 0.7 },
    ...(maintenanceOn
      ? []
      : [
          {
            url: `${SITE_URL}/catalog`,
            changeFrequency: "weekly" as const,
            priority: 0.7,
            ...withImages(publicDocuments.map((d) => d.coverUrl)),
          },
        ]),
  ];

  // Category pages /products/{id}-{slug} — only categories with at least one
  // PUBLIC product: the others 404 (app/products/[slug]).
  const categoryRoutes: MetadataRoute.Sitemap = catalog.categories
    .filter((c) => catalog.products.some((p) => p.categoryId === c.id))
    .map((c) => ({
      url: `${SITE_URL}${categoryPath(c)}`,
      changeFrequency: "weekly",
      priority: 0.8,
      ...withImages(catalog.products.filter((p) => p.categoryId === c.id).map((p) => p.image)),
    }));

  // The pictures each content page shows. Best-effort on its own: a failed
  // read costs the content pages their images, not their place in the sitemap.
  let contentImages: Record<string, string[]> = {};
  try {
    contentImages = await getContentImageIndex();
  } catch (err) {
    console.error("sitemap: failed to load content images:", err);
  }

  // PUBLIC content pages /showcase/{id} — the ones with Article JSON-LD that
  // actually rank. (The admin hub now lives at /lol — never in the sitemap, and
  // not in robots.txt either; only the individual content pages belong here.) Each DB read
  // is best-effort: a hiccup falls back to the static routes rather than 500-ing
  // the sitemap (which Google reports as "couldn't fetch").
  let contentRoutes: MetadataRoute.Sitemap = [];
  try {
    const [contents, products] = await Promise.all([
      getAllContentsMeta(),
      getAllProducts(),
    ]);
    // Content linked to a hidden (unpublished / pending-delete) product is a
    // 404 for anonymous callers — see isHiddenFromAnonymous in
    // app/showcase/[id]/page.tsx — and Googlebot is always anonymous. Listing
    // it here asks Google to crawl a URL we then refuse to serve, which lands
    // in Search Console as "Submitted URL not found (404)".
    //
    // Matches that helper exactly: hidden only when the product EXISTS and is
    // not public. A productId pointing at a deleted product leaves the page
    // reachable, so it belongs in the sitemap.
    const hiddenProductIds = new Set(
      products.filter((p) => !isProductPublic(p)).map((p) => p.id)
    );
    contentRoutes = contents
      .filter((c) => !c.productId || !hiddenProductIds.has(c.productId))
      .map((c) => ({
        url: `${SITE_URL}/showcase/${c.id}`,
        // When it last CHANGED (contents.updatedAt, v43), else when it was
        // created — never "now", which says nothing.
        ...lastModified(c.updatedAt || c.createdAt),
        changeFrequency: "monthly",
        priority: 0.7,
        ...withImages(contentImages[c.id] ?? []),
      }));
  } catch (err) {
    // Either read failing skips content routes entirely rather than emitting an
    // unfiltered list: a products read that failed cannot vouch for visibility.
    console.error("sitemap: failed to load contents:", err);
  }

  // Public document preview pages (downloadable catalogs shown on /catalog).
  // No images: the page shows the PDF, its cover is on /catalog.
  const documentRoutes: MetadataRoute.Sitemap = publicDocuments.map((d) => ({
    url: `${SITE_URL}/document/${d.id}`,
    ...lastModified(d.createdAt),
    changeFrequency: "monthly",
    priority: 0.5,
  }));

  return [...staticRoutes, ...categoryRoutes, ...contentRoutes, ...documentRoutes];
}
