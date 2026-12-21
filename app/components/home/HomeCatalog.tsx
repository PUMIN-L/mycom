// Server component — the home page's catalog part: the site's categories with
// the search box, then the recommended products. It awaits the public product
// data (cached, shared with /products and the JSON-LD) inside its own
// <Suspense> on the home page, so the rest of the page streams first and only
// this area shows a skeleton while the data loads.
//
// It reads no session: the home page stays ISR (revalidate = 60) and is the
// same for everybody. The admin's tools are on /products.
//
// WHAT IT HANDS TO THE TWO CLIENT PARTS IS PLAIN TEXT, never the raw products:
// their rich-text titles and descriptions would be serialized into every
// visitor's page (ARCHITECTURE "Page weight"). lib/homeCatalog.ts does the
// cutting; the content map is turned into each card's `href`, so it is not sent
// either.
import { getProductsData } from "../../lib/getProductsData";
import { catalogSections } from "../../lib/catalogPages";
import { homeCategories, homeRecommended } from "../../lib/homeCatalog";
import HomeCategories from "./HomeCategories";
import HomeRecommended from "./HomeRecommended";

export default async function HomeCatalog() {
  const { categories, products, contentIdByProduct } = await getProductsData();
  const sections = catalogSections(categories, products);
  const productCount = sections.reduce((total, section) => total + section.products.length, 0);

  return (
    <>
      <HomeCategories categories={homeCategories(sections)} productCount={productCount} />
      <HomeRecommended products={homeRecommended(categories, products, contentIdByProduct)} />
    </>
  );
}
