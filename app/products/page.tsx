import type { Metadata } from "next";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import ProductCatalogBrowser from "../components/ProductCatalogBrowser";
import ProductsAdminView from "../components/ProductsAdminView";
import { getProductsData } from "../lib/getProductsData";
import { getCompanyInfo } from "../lib/companyInfo";
import { isMaintenanceMode } from "../lib/settingsStore";
import { pageMetadata } from "../lib/pageMetadata";
import { catalogSections } from "../lib/catalogPages";
import { PRODUCTS_PATH } from "../lib/catalogPaths";
import { jsonLdHtml } from "../lib/jsonLd";
import { SITE_URL } from "../lib/site";

// /products — every public product, by category, each linking to its content
// page, so every product page is one crawlable link away from the site's
// navigation. Linked from the footer on every page, and from the home page's
// categories. Same caching as the home page.
// It is also the search: the home page's box (and the one on this page) is a
// form to /products?q=…, and ProductCatalogBrowser draws the results in the
// browser. The page itself does not read the query string — it is the same for
// everybody, stays cacheable, and its HTML holds every product.
// The admin's product tools are on this page too, but only in the browser:
// ProductsAdminView hands a visitor the catalog below as it is, and loads the
// tools for a logged-in admin after the page has arrived.
export const revalidate = 60;

export const metadata: Metadata = pageMetadata({
  title: "สินค้าทั้งหมด – เครื่องมือวัดและเครื่องทดสอบ",
  description:
    "รวมเครื่องมือวัดและเครื่องทดสอบทุกหมวดจาก Profin Lab Scale — Tensile Tester, เครื่องทดสอบฟิล์ม, Viscometer, เครื่องวัดสี, เครื่องชั่ง พร้อมติดตั้งและสอบเทียบ",
  path: PRODUCTS_PATH,
});

const breadcrumbLd = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
    { "@type": "ListItem", position: 2, name: "สินค้าทั้งหมด", item: `${SITE_URL}${PRODUCTS_PATH}` },
  ],
};

export default async function ProductsPage() {
  const [{ categories, products, contentIdByProduct }, info, maintenanceOn] = await Promise.all([
    getProductsData(), // public products only
    getCompanyInfo(),
    isMaintenanceMode(),
  ]);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(breadcrumbLd) }} />
      <Navbar />
      <main className="bg-white">
        <ProductsAdminView contentIdByProduct={contentIdByProduct}>
          <ProductCatalogBrowser
            sections={catalogSections(categories, products)}
            contentIdByProduct={contentIdByProduct}
          />
        </ProductsAdminView>
      </main>
      <Footer email={info.email} phone={info.phone} address={info.address} maintenanceOn={maintenanceOn} />
    </>
  );
}
