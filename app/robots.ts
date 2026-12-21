import type { MetadataRoute } from "next";
import { SITE_URL } from "./lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // The one API path crawlers may read: the PDF catalogs, served inline by
      // the proxy (/document/[id] shows them). Their text — product names and
      // specs — is worth indexing, and "/api/" below would block it. The
      // longer, more specific rule wins over "Disallow: /api/" in robots.txt.
      allow: ["/", "/api/documents/proxy"],
      // Keep admin/auth, internal tools, and API endpoints out of the index.
      //
      // The admin hub (/lol) is NOT listed, on purpose: robots.txt is public,
      // and a line for it would announce its address to every crawler and
      // every curious visitor. The page has its own `robots: noindex`, and a
      // crawler that asks for it is only ever redirected to the login page by
      // proxy.ts. (Its old address, /adminpanel, is listed below: naming the
      // old address gives nothing away.) __tests__/robots.test.ts holds this
      // to ONE named exception, and fails if "/lol" ever shows up here.
      disallow: [
        "/api/",
        // The login page. A disallow rule is a prefix, so this also covers its
        // address now, /loginlol — it need not be listed on its own.
        "/login",
        "/forgot-password",
        "/create-product",
        "/create-content",
        "/edit-product",
        // The admin hub's old address (moved from /showcase, then to /lol).
        // /showcase/{id} content pages are PUBLIC (in the sitemap, Article
        // JSON-LD) and stay fully crawlable — never add a /showcase rule back
        // here.
        "/adminpanel",
        "/customers",
        "/suppliers",
        "/product-specs",
        "/quotation",
        "/purchase-order",
        // ใบ Job (service job sheets). Every path proxy.ts gates must also be
        // listed here — __tests__/robots.test.ts compares the two lists (bar
        // the one named exception, /lol, above).
        "/service-job",
        "/settings",
        "/documents",
        "/dashboard",
        "/crm",
        "/expenses",
        "/accounting",
        "/assets",
        "/stock",
        "/tools",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
