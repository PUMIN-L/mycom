"use client";

// The admin's product list on /products: every product (hidden ones too) and
// every category (empty ones too), loaded from the authenticated API, shown by
// <Products> with its tools (hide / publish, reorder, rename or delete a
// category, open a product to edit or delete).
//
// Only ever loaded by ProductsAdminView, through next/dynamic with ssr: false,
// once the login check has said an admin is there — so none of this, nor the
// editor behind <Products>, reaches a visitor of /products.

import { Suspense, useEffect, useState } from "react";
import Products from "./Products";
import ProductsSkeleton from "./ProductsSkeleton";
import type { ProductCategory, ProductData } from "../lib/types";

type Loaded = {
  categories: ProductCategory[];
  products: ProductData[];
  contentIdByProduct: Record<string, string>;
};

type State =
  | { status: "loading" }
  | { status: "failed" }
  // The promise is made once per loaded result: <Products> reads it with use(),
  // which needs the SAME promise on every render.
  | { status: "ready"; data: Promise<Loaded> };

/** The list in the answer, or a throw: a refusal, or a body that is no list, must
 *  never pass for "no products". */
async function readList<T>(res: Response): Promise<T[]> {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body: unknown = await res.json();
  if (!Array.isArray(body)) throw new Error("the answer is not a list");
  return body as T[];
}

export default function ProductManager({
  contentIdByProduct,
}: {
  contentIdByProduct: Record<string, string>;
}) {
  // Taken once. <Products> calls router.refresh() after a category is renamed or
  // deleted and after a reorder (not after hide / publish / delete); that hands
  // this component a new map object, and reloading the list for it would put the
  // skeleton over the admin's work.
  const [contentIds] = useState(contentIdByProduct);
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // False once this load is no longer wanted: the page went away, or a retry
    // began. Its answer is then dropped, never set on the screen.
    let wanted = true;
    (async () => {
      try {
        const [products, categories] = await Promise.all([
          fetch("/api/products").then((res) => readList<ProductData>(res)),
          fetch("/api/products/categories").then((res) => readList<ProductCategory>(res)),
        ]);
        if (!wanted) return;
        setState({
          status: "ready",
          data: Promise.resolve({ categories, products, contentIdByProduct: contentIds }),
        });
      } catch (err) {
        if (!wanted) return;
        console.error("ProductManager: loading the lists failed", err);
        setState({ status: "failed" });
      }
    })();
    return () => {
      wanted = false;
    };
  }, [attempt, contentIds]);

  if (state.status === "failed") {
    return (
      // py-10 is on the outer div: .section-wrapper's own (unlayered) padding in
      // globals.css beats Tailwind's py-* on the same element.
      <div className="py-10">
        <div className="section-wrapper">
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
            <p className="font-semibold text-red-700">โหลดรายการสินค้าไม่สำเร็จ</p>
            <p className="mt-1 text-sm text-red-600">กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง</p>
            <button
              type="button"
              onClick={() => {
                setState({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
              className="mt-4 rounded-lg bg-orange-500 px-5 py-2 font-semibold text-white transition-colors hover:bg-orange-600"
            >
              ลองใหม่
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state.status === "loading") return <ProductsSkeleton embedded />;

  return (
    <Suspense fallback={<ProductsSkeleton embedded />}>
      <Products dataPromise={state.data} embedded />
    </Suspense>
  );
}
