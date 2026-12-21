"use client";

// /products around the public catalog. The admin's product tools live here, on a
// page that stays plain and cacheable for everybody else:
//   * a visitor — and an admin's browser until the login check has answered,
//     which is also the server render and the first paint — gets `children`
//     (the catalog, rendered on the server) and nothing else: no wrapper, no
//     request, no manager code;
//   * a logged-in admin gets a top area and, first, the manager. The other
//     button shows the catalog as a customer sees it. That catalog is the
//     server's copy from when the page was opened, and hiding or deleting a
//     product in the manager does not refresh it, so switching to it calls
//     router.refresh() (only that switch) to make it the current one.
//
// The home page's search box sends everybody to /products?q=…, an admin too. An
// admin who arrives that way wants the results, not the tools, so the view
// they start on is the customer's when the address has a real query, else the
// manager; what they pick afterwards beats the address. The box on the results
// searches while the person types, and clearing it takes the ?q= off the
// address: so once the address has had a real query while the admin is here,
// the customer's view stays their starting view (it is remembered in state) and
// they are not thrown to the tools in the middle of typing. The address is read
// only in AdminTools — the part a logged-in admin renders, inside its own
// <Suspense> — never in the prerender and never for a visitor.

import { Suspense, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import { cleanQuery } from "../lib/catalogSearch";
import AdminHomeButton from "./AdminHomeButton";

// next/dynamic with ssr: false, never a static import: the manager and the rich
// text editor behind it are a separate download that only an admin makes.
const ProductManager = dynamic(() => import("./ProductManager"), {
  ssr: false,
  // The padding is on the outer div: .section-wrapper's own (unlayered) padding in
  // globals.css beats Tailwind's py-* / pt-* on the same element.
  loading: () => (
    <div className="pt-6" aria-busy="true" aria-label="กำลังโหลดสินค้า">
      <div className="section-wrapper">
        <div className="h-96 animate-pulse rounded-2xl bg-gray-100" />
      </div>
    </div>
  ),
});

type View = "manage" | "public";

const VIEWS: { id: View; label: string }[] = [
  { id: "manage", label: "จัดการสินค้า" },
  { id: "public", label: "หน้าที่ลูกค้าเห็น" },
];

interface ViewProps {
  children: ReactNode;
  contentIdByProduct: Record<string, string>;
}

export default function ProductsAdminView({ children, contentIdByProduct }: ViewProps) {
  const { isLoggedIn } = useAuth();

  if (!isLoggedIn) return <>{children}</>;

  return (
    <Suspense fallback={null}>
      <AdminTools contentIdByProduct={contentIdByProduct}>{children}</AdminTools>
    </Suspense>
  );
}

function AdminTools({ children, contentIdByProduct }: ViewProps) {
  const router = useRouter();
  const searched = cleanQuery(useSearchParams().get("q")) !== "";
  // What the admin picked; null until they pick, and then it beats the address.
  const [picked, setPicked] = useState<View | null>(null);
  // Set the first time the address has a real query, and never taken back:
  // clearing the search box must not change the view. Adjusted while rendering
  // (React's way to derive state from what a render has just read), not in an effect.
  const [hasSearched, setHasSearched] = useState(searched);
  if (searched && !hasSearched) setHasSearched(true);
  const view: View = picked ?? (searched || hasSearched ? "public" : "manage");

  // Only the switch FROM the manager TO the customer's view refreshes the page:
  // not the first paint (nor arriving on the results), not the way back, not a
  // press on the view already shown.
  const show = (next: View) => {
    if (next === "public" && view !== "public") router.refresh();
    setPicked(next);
  };

  return (
    <>
      {/* pt-32 clears the fixed menu bar, as the catalog's own top does; pb-6
          keeps the switch off the edge of what comes under it. */}
      <div className="pt-32 pb-6">
        <div className="section-wrapper">
          <AdminHomeButton className="mb-6" />
          {/* One h1 on the page: the catalog has its own, so ours is only on the manager. */}
          {view === "manage" && (
            <h1 className="mb-4 text-3xl font-bold leading-tight text-[var(--brand-navy)] md:text-4xl">
              จัดการสินค้า
            </h1>
          )}
          <div
            role="group"
            aria-label="เลือกมุมมอง"
            className="inline-flex items-center overflow-hidden rounded-xl border border-gray-200 bg-white p-0.5 shadow-sm"
          >
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={view === v.id}
                onClick={() => show(v.id)}
                className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                  view === v.id ? "bg-orange-50 text-orange-600" : "text-gray-500 hover:text-gray-700"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {view === "manage" ? (
        <ProductManager contentIdByProduct={contentIdByProduct} />
      ) : (
        // The catalog starts with its own pt-32 for the menu bar, which the top
        // area above has already cleared: turn that one down (pt-4 on top of the
        // area's pb-6), so the space is not doubled. Only here — a visitor's
        // catalog is untouched.
        <div className="[&>div]:pt-4">{children}</div>
      )}
    </>
  );
}
