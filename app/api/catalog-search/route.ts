import { NextResponse } from "next/server";
import { withRoute } from "../../lib/apiHelpers";
import { catalogIndex } from "../../lib/catalogIndex";
import { getContentTextIndex } from "../../lib/contentStore";
import { getProductsData } from "../../lib/getProductsData";

// Who calls it: the search on /products, through hooks/useCatalogIndex — only
// when somebody goes to the search box or arrives with ?q=…, never on a page
// load. It is the catalog plus the TEXT of each product's own pages
// (/showcase/{id}), which is what lets a search for "ASTM" or "USB" find the
// products that say it only there.
//
// Why one small file, and not a search on the server: it is about 130 KB, about
// 32 KB compressed, fetched once. After that every search is instant, and works
// on a bad connection — a request per search would stall on a phone with one bar.
//
// The same answer for everybody, so it is cached like the /products page: static,
// rebuilt every 60 seconds (and whenever a write busts the "products" tag the
// reads below hang off), and kept by the CDN. Nothing here reads a session, a
// cookie or a header — an admin sees what a visitor sees, and a hidden product
// or one waiting to be deleted is nowhere in it (getProductsData is the public
// products only, and catalogIndex gives a text to no one else).
export const dynamic = "force-static";
export const revalidate = 60;

// Why GET takes no request and passes none on to withRoute: for a static route
// Next hands the handler a Proxy around the request, not the request. Reading
// anything from it (withRoute reads `method` and `json` first thing) goes through
// Reflect.get with the proxy as the receiver, and on the newer Node that Vercel
// runs that throws "Cannot read private member #state…", before withRoute's own
// try — so the prerender, and with it the whole deployment, fails. Nothing here
// needs the request, so withRoute is kept for its error answer only.
// __tests__/lib/staticRoutes.test.ts fails on any static route that does otherwise.
const answer = withRoute("โหลดข้อมูลสำหรับค้นหาไม่สำเร็จ", async () => {
  const [data, texts] = await Promise.all([
    getProductsData(), // public products only; degrades to an empty catalog by itself
    // The names still work without the texts: a failure here is logged, not an error.
    getContentTextIndex().catch((error: unknown) => {
      console.error("Error fetching the text of the product pages:", error);
      return {} as Record<string, string>;
    }),
  ]);
  return NextResponse.json(catalogIndex(data.categories, data.products, data.contentIdByProduct, texts));
});

export function GET() {
  return answer();
}
